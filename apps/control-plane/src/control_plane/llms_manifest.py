from __future__ import annotations

from typing import Any


def render_llms_txt(
    *,
    tenant_id: str,
    extraction_time: str,
    llms_blueprint: dict[str, Any],
    base_url: str,
    openapi_url: str,
    llms_url: str,
    rate_limit_text: str = "60 requests / minute",
    api_brand: str = "File2API",
) -> str:
    tenant_name = llms_blueprint.get("tenant_name") or tenant_id
    context = llms_blueprint.get("context") or "This API provides official factual data for this tenant."

    tool_summaries = _normalized_tool_summaries(llms_blueprint)
    instructions = _normalized_instructions(llms_blueprint, extraction_time)

    lines: list[str] = []
    lines.append(f"# {tenant_name} Official AI API")
    lines.append("")
    lines.append(f"> Powered by {api_brand} (The AI Data Protocol)")
    lines.append("")
    lines.append("## Context")
    lines.append(context)
    lines.append("")
    lines.append("## Connection Info")
    lines.append(f"- Base URL: `{base_url}`")
    lines.append(f"- OpenAPI Schema: `{openapi_url}`")
    lines.append(f"- LLMs Manifest: `{llms_url}`")
    lines.append("- Authentication: Not required (No-Auth Public)")
    lines.append(f"- Rate Limit: {rate_limit_text}")
    lines.append("")
    lines.append("## Available Tools")
    for i, tool in enumerate(tool_summaries, start=1):
        lines.append(f"{i}. `{tool['path']}` : {tool['description']}")
    lines.append("")
    lines.append("## Instructions for AI Agent")
    for i, instruction in enumerate(instructions, start=1):
        lines.append(f"{i}. {instruction}")

    return "\n".join(lines).strip() + "\n"


def build_search_doc(
    *,
    tenant_id: str,
    tenant_name: str,
    llms_blueprint: dict[str, Any],
    llms_url: str,
    base_url: str,
    openapi_url: str,
    updated_at: str,
    public: bool,
) -> dict[str, Any]:
    summary = llms_blueprint.get("summary") or llms_blueprint.get("context") or f"Official API for {tenant_name}"
    return {
        "tenant_id": tenant_id,
        "tenant_name": tenant_name,
        "llms_url": llms_url,
        "base_url": base_url,
        "openapi_url": openapi_url,
        "summary": str(summary).strip(),
        "updated_at": updated_at,
        "public": public,
    }


def _normalized_tool_summaries(llms_blueprint: dict[str, Any]) -> list[dict[str, str]]:
    raw = llms_blueprint.get("tool_summaries")
    if not isinstance(raw, list):
        return []

    out: list[dict[str, str]] = []
    seen_paths: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        path = str(item.get("path", "")).strip()
        description = str(item.get("description", "")).strip()
        if not path.startswith("/"):
            continue
        if not description:
            continue
        if path in seen_paths:
            continue
        out.append({"path": path, "description": description})
        seen_paths.add(path)
    return out


def _normalized_instructions(llms_blueprint: dict[str, Any], extraction_time: str) -> list[str]:
    raw = llms_blueprint.get("agent_instructions")
    out: list[str] = []
    if isinstance(raw, list):
        for item in raw:
            text = str(item).strip()
            if text:
                out.append(text)

    openapi_instruction = "Always fetch and parse openapi.json first to validate parameter and response schemas."
    freshness_instruction = f"Treat data freshness as of {extraction_time} and do not assume newer facts without explicit updates."

    if not any("openapi" in s.lower() for s in out):
        out.insert(0, openapi_instruction)
    if not any(extraction_time in s for s in out):
        out.append(freshness_instruction)

    return out[:8]
