from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run control_plane.cli as async job")
    parser.add_argument("--job-id", required=True)
    parser.add_argument("--status-path", required=True, type=Path)
    parser.add_argument("--tenant-id", required=True)
    parser.add_argument("--input", required=False, type=Path)
    parser.add_argument("--pdf", required=False, type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--title", default="DB-Nexus Public API")
    parser.add_argument("--description", default="Public API generated from uploaded document")
    parser.add_argument("--public", choices=["true", "false"], default="true")
    parser.add_argument("--dry-run", action="store_true")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    status_path: Path = args.status_path

    status = _read_status(status_path)
    status["status"] = "running"
    status["updated_at"] = _now_iso()
    _write_status(status_path, status)

    source_path = args.input or args.pdf
    if source_path is None:
        raise ValueError("--input is required")

    cmd = [
        sys.executable,
        "-m",
        "control_plane.cli",
        "--tenant-id",
        args.tenant_id,
        "--input",
        str(source_path),
        "--title",
        args.title,
        "--description",
        args.description,
        "--public",
        args.public,
    ]
    if args.dry_run:
        cmd.append("--dry-run")

    try:
        completed = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if completed.returncode != 0:
            status["status"] = "failed"
            status["updated_at"] = _now_iso()
            stderr = (completed.stderr or "").strip()
            status["error"] = f"control-plane failed: code={completed.returncode}, stderr={stderr[:2000]}"
            _write_status(status_path, status)
            return

        parsed = _parse_cli_json(completed.stdout)
        status["status"] = "succeeded"
        status["updated_at"] = _now_iso()
        status["result"] = parsed
        status.pop("error", None)
        _write_status(status_path, status)
    except Exception as err:
        status["status"] = "failed"
        status["updated_at"] = _now_iso()
        status["error"] = str(err)
        _write_status(status_path, status)
    finally:
        try:
            source_path.unlink(missing_ok=True)
        except Exception:
            pass


def _parse_cli_json(raw: str) -> dict[str, Any]:
    first = raw.find("{")
    last = raw.rfind("}")
    if first < 0 or last < 0 or last < first:
        raise ValueError("Invalid control-plane output")
    return json.loads(raw[first : last + 1])


def _read_status(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def _write_status(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False)
    tmp.replace(path)


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


if __name__ == "__main__":
    main()
