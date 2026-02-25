from __future__ import annotations

import argparse
import hashlib
import json
import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from control_plane.llm import LLMBuilder
from control_plane.llms_manifest import build_search_doc, render_llms_txt
from control_plane.schemas import load_schema
from control_plane.source_extract import detect_content_type, extract_text
from control_plane.storage import CloudflareConfig, CloudflareStorage
from control_plane.validators import build_manifest, validate_schema, verify_openapi_types, with_index_state


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Build DB-Nexus tenant API from document")
    parser.add_argument("--tenant-id", required=True)
    parser.add_argument("--input", required=False, type=Path)
    parser.add_argument("--pdf", required=False, type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--title", default="DB-Nexus Public API")
    parser.add_argument("--description", default="Public API generated from uploaded document")
    parser.add_argument("--upload-id", default=None)
    parser.add_argument("--model", default="gpt-4o-mini")
    parser.add_argument("--min-extract-chars", type=int, default=200)
    parser.add_argument("--public", choices=["true", "false"], default="true")
    parser.add_argument("--skip-source-upload", action="store_true")
    parser.add_argument("--skip-index-sync", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    is_public = args.public == "true"

    source_path = args.input or args.pdf
    if not source_path:
        raise SystemExit("--input is required")
    if not source_path.exists() or not source_path.is_file():
        raise SystemExit(f"Source file not found: {source_path}")

    extraction_schema = load_schema("extraction_result.schema.json")
    openapi_schema = load_schema("openapi_min.schema.json")
    openapi_template = load_schema("openapi_template.json")
    llms_blueprint_schema = load_schema("llms_blueprint.schema.json")
    search_doc_schema = load_schema("search_doc.schema.json")
    manifest_schema = load_schema("manifest.schema.json")

    extracted_text, extraction_meta = extract_text(source_path, min_chars=args.min_extract_chars)
    if not extracted_text.strip():
        raise SystemExit("No text extracted from source file.")

    now = datetime.now(UTC)
    timestamp_iso = now.isoformat()

    api_public_base = _normalize_base_url(os.getenv("API_PUBLIC_BASE_URL", "https://api.file2api.com"))
    tenant_base_url = f"{api_public_base}/v1/{args.tenant_id}"
    llms_url = f"{tenant_base_url}/llms.txt"
    openapi_url = f"{tenant_base_url}/openapi.json"

    source_file = build_source_file_meta(
        tenant_id=args.tenant_id,
        source_path=source_path,
        upload_id=args.upload_id,
        timestamp=now,
        uploaded_at=timestamp_iso,
        public=is_public,
    )

    source_file_url = f"{tenant_base_url}/files/{source_file['file_id']}"

    llm = LLMBuilder(model=args.model)

    extraction_result = llm.build_resources(
        tenant_id=args.tenant_id,
        document_text=extracted_text,
        extraction_schema=extraction_schema,
        source_file_url=source_file_url,
    )
    inject_source_file_url(extraction_result, source_file_url)
    validate_schema(extraction_result, extraction_schema, label="extraction_result")

    openapi_spec = llm.build_openapi(
        tenant_id=args.tenant_id,
        extraction_result=extraction_result,
        openapi_schema=openapi_schema,
        openapi_template=openapi_template,
    )
    validate_schema(openapi_spec, openapi_schema, label="openapi_spec")
    verify_openapi_types(extraction_result, openapi_spec)

    llms_blueprint = llm.build_llms_blueprint(
        tenant_id=args.tenant_id,
        title=args.title,
        description=args.description,
        extraction_result=extraction_result,
        llms_blueprint_schema=llms_blueprint_schema,
    )
    validate_schema(llms_blueprint, llms_blueprint_schema, label="llms_blueprint")

    llms_text = render_llms_txt(
        tenant_id=args.tenant_id,
        extraction_time=timestamp_iso,
        llms_blueprint=llms_blueprint,
        base_url=tenant_base_url,
        openapi_url=openapi_url,
        llms_url=llms_url,
    )

    search_doc = build_search_doc(
        tenant_id=args.tenant_id,
        tenant_name=str(llms_blueprint.get("tenant_name") or args.title),
        llms_blueprint=llms_blueprint,
        llms_url=llms_url,
        base_url=tenant_base_url,
        openapi_url=openapi_url,
        updated_at=timestamp_iso,
        public=is_public,
    )
    validate_schema(search_doc, search_doc_schema, label="search_doc")

    manifest = build_manifest(
        args.tenant_id,
        extraction_result,
        timestamp_iso,
        [source_file],
        public=is_public,
        llms_url=llms_url,
        base_url=tenant_base_url,
        openapi_url=openapi_url,
        index_status="pending" if is_public else "not_public",
        index_updated_at=None,
    )
    validate_schema(manifest, manifest_schema, label="tenant_manifest")

    meta = {
        "tenant_id": args.tenant_id,
        "title": args.title,
        "description": args.description,
        "updated_at": timestamp_iso,
        "public": is_public,
    }

    quality_report: dict[str, Any] = {
        "source": {
            "path": str(source_path),
            "file_id": source_file["file_id"],
            "content_type": source_file["content_type"],
            **extraction_meta,
        },
        "resources": len(extraction_result["resources"]),
        "model": args.model,
        "generated_at": timestamp_iso,
    }

    if not args.dry_run:
        storage = CloudflareStorage(load_cloudflare_config())
        write_artifacts(
            storage=storage,
            tenant_id=args.tenant_id,
            source_path=source_path,
            source_file=source_file,
            skip_source_upload=args.skip_source_upload,
            extraction_result=extraction_result,
            openapi_spec=openapi_spec,
            llms_text=llms_text,
            search_doc=search_doc,
            manifest=manifest,
            meta=meta,
        )

        if not args.skip_index_sync:
            sync_status, sync_error = sync_index(
                storage=storage,
                tenant_id=args.tenant_id,
                public=is_public,
                llms_text=llms_text,
                search_doc=search_doc,
            )
            manifest = with_index_state(
                manifest,
                index_status=sync_status,
                index_updated_at=datetime.now(UTC).isoformat(),
            )
            validate_schema(manifest, manifest_schema, label="tenant_manifest")
            storage.put_kv_json(f"tenant:{args.tenant_id}:manifest", manifest)
            if sync_error:
                quality_report["index_error"] = sync_error
            quality_report["index_status"] = sync_status
        else:
            quality_report["index_status"] = manifest["index_status"]
            quality_report["index_sync"] = "skipped"

    endpoints = {
        "openapi": f"/v1/{args.tenant_id}/openapi.json",
        "llms": f"/v1/{args.tenant_id}/llms.txt",
        "sample_list": f"/v1/{args.tenant_id}/{manifest['resources'][0]['name']}" if manifest["resources"] else None,
        "search": f"/v1/search?q={args.tenant_id}",
        "sample_file": f"/v1/{args.tenant_id}/files/{source_file['file_id']}",
    }

    result = {
        "tenant_id": args.tenant_id,
        "quality_report": quality_report,
        "manifest": manifest,
        "meta": meta,
        "search_doc": search_doc,
        "endpoints": endpoints,
        "dry_run": bool(args.dry_run),
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


def sync_index(
    *,
    storage: CloudflareStorage,
    tenant_id: str,
    public: bool,
    llms_text: str,
    search_doc: dict[str, Any],
) -> tuple[str, str | None]:
    try:
        if public:
            storage.sync_index_upsert(tenant_id, llms_text, search_doc)
            return "indexed", None

        storage.sync_index_delete(tenant_id)
        return "not_public", None
    except Exception as err:
        return "failed", str(err)


def write_artifacts(
    *,
    storage: CloudflareStorage,
    tenant_id: str,
    source_path: Path,
    source_file: dict[str, Any],
    skip_source_upload: bool,
    extraction_result: dict[str, Any],
    openapi_spec: dict[str, Any],
    llms_text: str,
    search_doc: dict[str, Any],
    manifest: dict[str, Any],
    meta: dict[str, Any],
) -> None:
    for resource in extraction_result["resources"]:
        r2_key = f"tenant/{tenant_id}/data/{resource['name']}.json"
        storage.put_r2_json(r2_key, resource["items"])

    if not skip_source_upload:
        storage.put_r2_file(source_file["r2_key"], source_path, source_file["content_type"])

    storage.put_kv_json(f"tenant:{tenant_id}:spec", openapi_spec)
    storage.put_kv_json(f"tenant:{tenant_id}:meta", meta)
    storage.put_kv_text(f"tenant:{tenant_id}:llms", llms_text)
    storage.put_kv_json(f"tenant:{tenant_id}:search_doc", search_doc)
    storage.put_kv_json(f"tenant:{tenant_id}:manifest", manifest)


def load_cloudflare_config() -> CloudflareConfig:
    account_id = _require_env("CLOUDFLARE_ACCOUNT_ID")
    api_public_base = _normalize_base_url(os.getenv("API_PUBLIC_BASE_URL", "https://api.file2api.com"))
    return CloudflareConfig(
        account_id=account_id,
        api_token=_require_env("CLOUDFLARE_API_TOKEN"),
        kv_namespace_id=_require_env("CLOUDFLARE_KV_NAMESPACE_ID"),
        r2_access_key_id=_require_env("CLOUDFLARE_R2_ACCESS_KEY_ID"),
        r2_secret_access_key=_require_env("CLOUDFLARE_R2_SECRET_ACCESS_KEY"),
        r2_bucket=_require_env("CLOUDFLARE_R2_BUCKET"),
        r2_endpoint=os.getenv("CLOUDFLARE_R2_ENDPOINT", f"https://{account_id}.r2.cloudflarestorage.com"),
        internal_api_base_url=_normalize_base_url(os.getenv("DATA_PLANE_INTERNAL_BASE_URL", api_public_base)),
        index_admin_token=os.getenv("INDEX_ADMIN_TOKEN"),
    )


def inject_source_file_url(extraction_result: dict[str, Any], source_file_url: str) -> None:
    for resource in extraction_result.get("resources", []):
        items = resource.get("items")
        if not isinstance(items, list):
            continue
        for item in items:
            if isinstance(item, dict):
                item["source_file_url"] = source_file_url


def build_source_file_meta(
    *,
    tenant_id: str,
    source_path: Path,
    upload_id: str | None,
    timestamp: datetime,
    uploaded_at: str,
    public: bool,
) -> dict[str, Any]:
    suffix = source_path.suffix.lower() or ".bin"
    raw = source_path.read_bytes()
    sha256 = hashlib.sha256(raw).hexdigest()
    short_hash = sha256[:12]
    file_id_base = upload_id or f"{timestamp.strftime('%Y%m%d%H%M%S')}-{short_hash}"
    file_id = sanitize_file_id(file_id_base)
    ext = suffix[1:] if suffix.startswith(".") else suffix
    filename = source_path.name
    r2_key = f"tenant/{tenant_id}/source/{file_id}.{ext}"
    return {
        "file_id": file_id,
        "r2_key": r2_key,
        "filename": filename,
        "content_type": detect_content_type(source_path),
        "size_bytes": len(raw),
        "public": public,
        "sha256": sha256,
        "uploaded_at": uploaded_at,
    }


def sanitize_file_id(value: str) -> str:
    out = "".join(ch.lower() if ch.isalnum() else "-" for ch in value).strip("-")
    while "--" in out:
        out = out.replace("--", "-")
    return out or "file"


def _require_env(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise SystemExit(f"Missing required environment variable: {name}")
    return value


def _normalize_base_url(value: str) -> str:
    return value.rstrip("/")


if __name__ == "__main__":
    main()
