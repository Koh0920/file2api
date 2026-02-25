from control_plane.llms_manifest import build_search_doc, render_llms_txt


def test_render_llms_txt_sections() -> None:
    txt = render_llms_txt(
        tenant_id="tenant_a",
        extraction_time="2026-02-25T15:00:00Z",
        llms_blueprint={
            "tenant_name": "Coffee Roasters",
            "context": "Use this API for factual catalog and FAQ answers.",
            "tool_summaries": [
                {"path": "/products", "description": "Get products and prices"},
                {"path": "/faq", "description": "Get FAQ answers"},
            ],
            "agent_instructions": [
                "Always call openapi.json first.",
                "Do not hallucinate data.",
            ],
        },
        base_url="https://api.file2api.com/v1/tenant_a",
        openapi_url="https://api.file2api.com/v1/tenant_a/openapi.json",
        llms_url="https://api.file2api.com/v1/tenant_a/llms.txt",
    )

    assert "# Coffee Roasters Official AI API" in txt
    assert "## Context" in txt
    assert "## Connection Info" in txt
    assert "## Available Tools" in txt
    assert "## Instructions for AI Agent" in txt


def test_build_search_doc() -> None:
    doc = build_search_doc(
        tenant_id="tenant_a",
        tenant_name="Coffee Roasters",
        llms_blueprint={"summary": "Official coffee catalog API"},
        llms_url="https://api.file2api.com/v1/tenant_a/llms.txt",
        base_url="https://api.file2api.com/v1/tenant_a",
        openapi_url="https://api.file2api.com/v1/tenant_a/openapi.json",
        updated_at="2026-02-25T15:00:00Z",
        public=True,
    )
    assert doc["tenant_id"] == "tenant_a"
    assert doc["public"] is True
    assert "summary" in doc
