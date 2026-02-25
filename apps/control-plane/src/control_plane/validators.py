from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from typing import Any, Literal

from jsonschema import Draft202012Validator

IndexStatus = Literal["not_public", "pending", "indexed", "failed"]


def validate_schema(payload: dict[str, Any], schema: dict[str, Any], label: str) -> None:
    validator = Draft202012Validator(schema)
    errors = sorted(validator.iter_errors(payload), key=lambda e: e.path)
    if not errors:
        return
    first = errors[0]
    path = ".".join(str(p) for p in first.path) or "<root>"
    raise ValueError(f"{label} schema validation failed at {path}: {first.message}")


def build_manifest(
    tenant_id: str,
    extraction_result: dict[str, Any],
    timestamp_iso: str,
    files: list[dict[str, Any]],
    *,
    public: bool,
    llms_url: str,
    base_url: str,
    openapi_url: str,
    index_status: IndexStatus,
    index_updated_at: str | None,
) -> dict[str, Any]:
    resources = extraction_result["resources"]
    manifest_resources: list[dict[str, Any]] = []
    for resource in resources:
        fields = infer_item_field_types(resource["items"])
        schema_hash = hashlib.sha256(
            json.dumps(fields, sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()
        manifest_resources.append(
            {
                "name": resource["name"],
                "description": resource["description"],
                "primary_key": resource["primary_key"],
                "r2_key": f"tenant/{tenant_id}/data/{resource['name']}.json",
                "item_count": len(resource["items"]),
                "schema_hash": schema_hash,
            }
        )

    return {
        "tenant_id": tenant_id,
        "updated_at": timestamp_iso,
        "public": public,
        "llms_url": llms_url,
        "base_url": base_url,
        "openapi_url": openapi_url,
        "index_status": index_status,
        "index_updated_at": index_updated_at,
        "resources": manifest_resources,
        "files": files,
    }


def with_index_state(
    manifest: dict[str, Any],
    *,
    index_status: IndexStatus,
    index_updated_at: str | None,
) -> dict[str, Any]:
    out = dict(manifest)
    out["index_status"] = index_status
    out["index_updated_at"] = index_updated_at
    return out


def infer_item_field_types(items: list[dict[str, Any]]) -> dict[str, list[str]]:
    by_field: dict[str, set[str]] = defaultdict(set)
    for item in items:
        for key, value in item.items():
            by_field[key].add(_json_type_of(value))

    out: dict[str, list[str]] = {}
    for key, values in by_field.items():
        normalized = set(values)
        if "integer" in normalized and "number" in normalized:
            normalized.remove("integer")
        out[key] = sorted(normalized)
    return out


def verify_openapi_types(extraction_result: dict[str, Any], openapi_spec: dict[str, Any]) -> None:
    schemas = openapi_spec.get("components", {}).get("schemas", {})
    mismatches: list[str] = []

    for resource in extraction_result["resources"]:
        schema_name = f"{resource['name']}_item"
        schema = schemas.get(schema_name)
        if not isinstance(schema, dict):
            mismatches.append(f"components.schemas.{schema_name} is missing")
            continue

        properties = schema.get("properties", {})
        required_fields = set(schema.get("required", []))
        inferred = infer_item_field_types(resource["items"])

        for field, actual_types in inferred.items():
            prop = properties.get(field)
            if not isinstance(prop, dict):
                mismatches.append(f"{schema_name}.{field} is missing in OpenAPI schema")
                continue

            expected_types = _openapi_types(prop)
            for t in actual_types:
                if t == "integer" and "number" in expected_types:
                    continue
                if t not in expected_types:
                    mismatches.append(
                        f"{schema_name}.{field} type mismatch: actual={actual_types}, expected={sorted(expected_types)}"
                    )
                    break

        for req in required_fields:
            if req not in inferred:
                mismatches.append(f"{schema_name}.{req} is required but missing from data")

    if mismatches:
        raise ValueError("OpenAPI type consistency check failed: " + " | ".join(mismatches))


def _openapi_types(schema_prop: dict[str, Any]) -> set[str]:
    out: set[str] = set()

    prop_type = schema_prop.get("type")
    if isinstance(prop_type, str):
        out.add(prop_type)
    elif isinstance(prop_type, list):
        out.update(t for t in prop_type if isinstance(t, str))

    for key in ("oneOf", "anyOf", "allOf"):
        options = schema_prop.get(key)
        if isinstance(options, list):
            for option in options:
                if isinstance(option, dict):
                    out.update(_openapi_types(option))

    if schema_prop.get("nullable"):
        out.add("null")

    return out


def _json_type_of(value: Any) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, int):
        return "integer"
    if isinstance(value, float):
        return "number"
    if isinstance(value, str):
        return "string"
    if isinstance(value, list):
        return "array"
    if isinstance(value, dict):
        return "object"
    return "string"
