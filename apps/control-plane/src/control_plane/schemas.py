from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def _repo_root() -> Path:
    # apps/control-plane/src/control_plane/schemas.py -> repo root
    return Path(__file__).resolve().parents[4]


def load_schema(filename: str) -> dict[str, Any]:
    schema_path = _repo_root() / "schemas" / filename
    with schema_path.open("r", encoding="utf-8") as f:
        return json.load(f)
