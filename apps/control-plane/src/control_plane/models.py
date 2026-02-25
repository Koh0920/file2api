from __future__ import annotations

from dataclasses import dataclass
from typing import Any


JsonValue = Any


@dataclass(slots=True)
class ResourceEntry:
    name: str
    description: str
    primary_key: str
    items: list[dict[str, JsonValue]]


@dataclass(slots=True)
class ExtractionResult:
    resources: list[ResourceEntry]


@dataclass(slots=True)
class BuildArtifacts:
    extraction_result: dict[str, Any]
    openapi_spec: dict[str, Any]
    llms_text: str
    search_doc: dict[str, Any]
    manifest: dict[str, Any]
    meta: dict[str, Any]
    quality_report: dict[str, Any]
