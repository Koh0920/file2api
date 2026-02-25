from __future__ import annotations

import json
from typing import Any

from openai import OpenAI


class LLMBuilder:
    def __init__(self, model: str) -> None:
        self._model = model
        self._client = OpenAI()

    def build_resources(
        self,
        tenant_id: str,
        document_text: str,
        extraction_schema: dict[str, Any],
        source_file_url: str,
    ) -> dict[str, Any]:
        system = (
            "You are a data extraction engine for DB-Nexus. "
            "Convert input document text into normalized API-ready resources. "
            "Return JSON only and strictly follow the supplied schema."
        )

        user = (
            f"Tenant ID: {tenant_id}\n"
            "Requirements:\n"
            "- resources[].name must be lowercase snake_case in English.\n"
            "- resources[].primary_key must exist in each item when possible.\n"
            "- Keep values faithful to source text; avoid fabrication.\n"
            "- Prefer compact but AI-agent-friendly field names.\n\n"
            f"- Every item must include source_file_url = {source_file_url}\n\n"
            "Document text:\n"
            f"{document_text[:150000]}"
        )

        return self._structured_call(
            schema_name="normalized_extraction",
            schema=extraction_schema,
            system_prompt=system,
            user_prompt=user,
        )

    def build_openapi(
        self,
        tenant_id: str,
        extraction_result: dict[str, Any],
        openapi_schema: dict[str, Any],
        openapi_template: dict[str, Any],
    ) -> dict[str, Any]:
        system = (
            "You are an OpenAPI 3.1 generator for DB-Nexus public APIs. "
            "Output must be valid OpenAPI JSON and strictly follow the schema."
        )

        resources_json = json.dumps(extraction_result, ensure_ascii=False)
        user = (
            f"Tenant ID: {tenant_id}\n"
            "Build OpenAPI 3.1 JSON with these rules:\n"
            "- Paths must include: /v1/{tenant_id}/openapi.json, /v1/{tenant_id}/files/{file_id}, /v1/{tenant_id}/{resource}, /v1/{tenant_id}/{resource}/{id}.\n"
            "- tenant_id path segment must be concrete for this tenant, not templated.\n"
            "- For each resource, define components.schemas.<resource>_item.\n"
            "- In each resource item schema, include required field source_file_url as string URI.\n"
            "- List endpoint supports query params limit and offset.\n"
            "- Add examples and clear descriptions optimized for AI agents.\n"
            "- Return only JSON.\n\n"
            "Start from this OpenAPI template and extend it:\n"
            f"{json.dumps(openapi_template, ensure_ascii=False)}\n\n"
            "Extraction result JSON:\n"
            f"{resources_json}"
        )

        return self._structured_call(
            schema_name="openapi_spec",
            schema=openapi_schema,
            system_prompt=system,
            user_prompt=user,
        )

    def build_llms_blueprint(
        self,
        tenant_id: str,
        title: str,
        description: str,
        extraction_result: dict[str, Any],
        llms_blueprint_schema: dict[str, Any],
    ) -> dict[str, Any]:
        system = (
            "You create concise llms.txt blueprints for AI agents. "
            "Output JSON only and strictly follow the given schema."
        )

        user = (
            f"Tenant ID: {tenant_id}\n"
            f"Tenant title: {title}\n"
            f"Tenant description: {description}\n"
            "Generate a blueprint with:\n"
            "- tenant_name\n"
            "- context that instructs agents to avoid hallucination\n"
            "- tool_summaries[] for important endpoints\n"
            "- agent_instructions[] including reading openapi first\n"
            "- summary for search index\n"
            "Keep statements factual and grounded in extraction_result.\n\n"
            "Extraction result JSON:\n"
            f"{json.dumps(extraction_result, ensure_ascii=False)}"
        )

        return self._structured_call(
            schema_name="llms_blueprint",
            schema=llms_blueprint_schema,
            system_prompt=system,
            user_prompt=user,
        )

    def _structured_call(
        self,
        *,
        schema_name: str,
        schema: dict[str, Any],
        system_prompt: str,
        user_prompt: str,
    ) -> dict[str, Any]:
        try:
            completion = self._client.chat.completions.create(
                model=self._model,
                temperature=0,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                response_format={
                    "type": "json_schema",
                    "json_schema": {
                        "name": schema_name,
                        "strict": True,
                        "schema": schema,
                    },
                },
            )
            content = completion.choices[0].message.content
            if not content:
                raise ValueError("LLM returned empty content")
            return json.loads(content)
        except Exception:
            response = self._client.responses.create(
                model=self._model,
                input=[
                    {
                        "role": "system",
                        "content": [{"type": "input_text", "text": system_prompt}],
                    },
                    {
                        "role": "user",
                        "content": [{"type": "input_text", "text": user_prompt}],
                    },
                ],
                text={
                    "format": {
                        "type": "json_schema",
                        "name": schema_name,
                        "strict": True,
                        "schema": schema,
                    }
                },
            )
            text = getattr(response, "output_text", "")
            if not text:
                raise ValueError("LLM fallback returned empty output_text")
            return json.loads(text)
