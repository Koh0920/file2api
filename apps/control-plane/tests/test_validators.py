from control_plane.validators import build_manifest, verify_openapi_types, with_index_state


def test_verify_openapi_types_ok() -> None:
    extraction = {
        "resources": [
            {
                "name": "products",
                "description": "Product catalog",
                "primary_key": "id",
                "items": [
                    {"id": "p1", "price": 10.0, "active": True},
                    {"id": "p2", "price": 12.5, "active": False},
                ],
            }
        ]
    }

    openapi = {
        "openapi": "3.1.0",
        "info": {"title": "x", "version": "1.0.0"},
        "paths": {},
        "components": {
            "schemas": {
                "products_item": {
                    "type": "object",
                    "required": ["id", "price", "active"],
                    "properties": {
                        "id": {"type": "string"},
                        "price": {"type": "number"},
                        "active": {"type": "boolean"},
                    },
                }
            }
        },
    }

    verify_openapi_types(extraction, openapi)


def test_verify_openapi_types_mismatch() -> None:
    extraction = {
        "resources": [
            {
                "name": "products",
                "description": "Product catalog",
                "primary_key": "id",
                "items": [{"id": "p1", "price": 10.0}],
            }
        ]
    }

    openapi = {
        "openapi": "3.1.0",
        "info": {"title": "x", "version": "1.0.0"},
        "paths": {},
        "components": {
            "schemas": {
                "products_item": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "price": {"type": "string"},
                    },
                }
            }
        },
    }

    try:
        verify_openapi_types(extraction, openapi)
    except ValueError as err:
        assert "type mismatch" in str(err)
    else:
        raise AssertionError("Expected mismatch error")


def test_build_manifest_and_index_state() -> None:
    extraction = {
        "resources": [
            {
                "name": "products",
                "description": "Product catalog",
                "primary_key": "id",
                "items": [{"id": "p1", "price": 10.0}],
            }
        ]
    }
    manifest = build_manifest(
        "tenant_a",
        extraction,
        "2026-01-01T00:00:00+00:00",
        [
            {
                "file_id": "source-1",
                "r2_key": "tenant/tenant_a/source/source-1.pdf",
                "filename": "source.pdf",
                "content_type": "application/pdf",
                "size_bytes": 120,
                "public": True,
                "sha256": "a" * 64,
                "uploaded_at": "2026-01-01T00:00:00+00:00",
            }
        ],
        public=True,
        llms_url="https://api.file2api.com/v1/tenant_a/llms.txt",
        base_url="https://api.file2api.com/v1/tenant_a",
        openapi_url="https://api.file2api.com/v1/tenant_a/openapi.json",
        index_status="pending",
        index_updated_at=None,
    )
    assert manifest["tenant_id"] == "tenant_a"
    assert manifest["resources"][0]["r2_key"] == "tenant/tenant_a/data/products.json"
    assert manifest["files"][0]["file_id"] == "source-1"
    assert manifest["index_status"] == "pending"

    indexed = with_index_state(
        manifest,
        index_status="indexed",
        index_updated_at="2026-01-01T00:01:00+00:00",
    )
    assert indexed["index_status"] == "indexed"
    assert indexed["index_updated_at"] == "2026-01-01T00:01:00+00:00"
