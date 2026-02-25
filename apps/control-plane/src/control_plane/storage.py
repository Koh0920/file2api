from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import quote

import boto3
import requests


@dataclass(slots=True)
class CloudflareConfig:
    account_id: str
    api_token: str
    kv_namespace_id: str
    r2_access_key_id: str
    r2_secret_access_key: str
    r2_bucket: str
    r2_endpoint: str
    internal_api_base_url: str | None
    index_admin_token: str | None


class CloudflareStorage:
    def __init__(self, config: CloudflareConfig) -> None:
        self._config = config
        self._s3 = boto3.client(
            "s3",
            endpoint_url=config.r2_endpoint,
            aws_access_key_id=config.r2_access_key_id,
            aws_secret_access_key=config.r2_secret_access_key,
            region_name="auto",
        )

    def put_r2_json(self, key: str, payload: Any) -> None:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self._s3.put_object(
            Bucket=self._config.r2_bucket,
            Key=key,
            Body=body,
            ContentType="application/json",
        )

    def put_r2_file(self, key: str, path: Path, content_type: str) -> None:
        with path.open("rb") as f:
            self._s3.put_object(
                Bucket=self._config.r2_bucket,
                Key=key,
                Body=f,
                ContentType=content_type,
            )

    def put_kv_json(self, key: str, payload: dict[str, Any]) -> None:
        self.put_kv_text(key, json.dumps(payload, ensure_ascii=False, separators=(",", ":")))

    def put_kv_text(self, key: str, value: str) -> None:
        encoded_key = quote(key, safe="")
        url = (
            "https://api.cloudflare.com/client/v4/accounts/"
            f"{self._config.account_id}/storage/kv/namespaces/{self._config.kv_namespace_id}/values/{encoded_key}"
        )
        resp = requests.put(
            url,
            headers={
                "Authorization": f"Bearer {self._config.api_token}",
                "Content-Type": "text/plain; charset=utf-8",
            },
            data=value.encode("utf-8"),
            timeout=30,
        )
        if not resp.ok:
            raise RuntimeError(
                f"Cloudflare KV write failed for key={key}: status={resp.status_code}, body={resp.text[:500]}"
            )

    def sync_index_upsert(self, tenant_id: str, llms_text: str, search_doc: dict[str, Any]) -> None:
        self._post_internal(
            "/internal/index/upsert",
            {
                "tenant_id": tenant_id,
                "llms_text": llms_text,
                "search_doc": search_doc,
            },
        )

    def sync_index_delete(self, tenant_id: str) -> None:
        self._post_internal(
            "/internal/index/delete",
            {
                "tenant_id": tenant_id,
            },
        )

    def _post_internal(self, path: str, payload: dict[str, Any]) -> None:
        base = (self._config.internal_api_base_url or "").rstrip("/")
        token = self._config.index_admin_token
        if not base:
            raise RuntimeError("DATA_PLANE_INTERNAL_BASE_URL is required for index sync")
        if not token:
            raise RuntimeError("INDEX_ADMIN_TOKEN is required for index sync")

        url = f"{base}{path}"
        resp = requests.post(
            url,
            headers={
                "x-index-admin-token": token,
                "Content-Type": "application/json",
            },
            data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
            timeout=30,
        )
        if not resp.ok:
            raise RuntimeError(
                f"Index sync failed at {path}: status={resp.status_code}, body={resp.text[:500]}"
            )
