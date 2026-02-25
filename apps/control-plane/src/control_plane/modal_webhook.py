from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from typing import Any

import requests
from fastapi import BackgroundTasks, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field


class ModalWebhookPayload(BaseModel):
    job_id: str = Field(min_length=1)
    tenant_id: str = Field(min_length=1)
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    public: bool
    source_key: str = Field(min_length=1)
    source_url: str = Field(min_length=1)
    source_content_type: str | None = None
    source_filename: str | None = None
    callback_url: str = Field(min_length=1)
    callback_token: str = Field(min_length=1)


app = FastAPI(title="file2api-modal-webhook")


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/webhook")
def webhook(
    payload: ModalWebhookPayload,
    background_tasks: BackgroundTasks,
    authorization: str | None = Header(default=None),
) -> dict[str, str]:
    expected_secret = os.getenv("MODAL_WEBHOOK_SECRET")
    if expected_secret:
        token = _extract_bearer_token(authorization)
        if token != expected_secret:
            raise HTTPException(status_code=401, detail="unauthorized")

    background_tasks.add_task(process_job, payload)
    return {"status": "accepted", "job_id": payload.job_id}


def process_job(payload: ModalWebhookPayload) -> None:
    _notify_callback(
        callback_url=payload.callback_url,
        callback_token=payload.callback_token,
        data={
            "job_id": payload.job_id,
            "status": "running",
        },
    )

    with tempfile.NamedTemporaryFile(suffix=_infer_temp_suffix(payload), delete=True) as tmp:
        try:
            _download_source_file(payload.source_url, tmp.name)
            parsed = _run_control_plane_cli(payload, tmp.name)
            _notify_callback(
                callback_url=payload.callback_url,
                callback_token=payload.callback_token,
                data={
                    "job_id": payload.job_id,
                    "status": "succeeded",
                    "result": parsed,
                },
            )
        except Exception as err:
            _notify_callback(
                callback_url=payload.callback_url,
                callback_token=payload.callback_token,
                data={
                    "job_id": payload.job_id,
                    "status": "failed",
                    "error": str(err),
                },
            )


def _download_source_file(source_url: str, path: str) -> None:
    resp = requests.get(source_url, timeout=120)
    if not resp.ok:
        raise RuntimeError(f"failed to download source file: status={resp.status_code}")
    with open(path, "wb") as f:
        f.write(resp.content)


def _run_control_plane_cli(payload: ModalWebhookPayload, source_path: str) -> dict[str, Any]:
    cmd = [
        sys.executable,
        "-m",
        "control_plane.cli",
        "--tenant-id",
        payload.tenant_id,
        "--input",
        source_path,
        "--title",
        payload.title,
        "--description",
        payload.description,
        "--public",
        "true" if payload.public else "false",
    ]
    completed = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if completed.returncode != 0:
        stderr = (completed.stderr or "").strip()
        raise RuntimeError(f"control-plane failed: code={completed.returncode}, stderr={stderr[:2000]}")
    return _parse_cli_json(completed.stdout)


def _parse_cli_json(raw: str) -> dict[str, Any]:
    first = raw.find("{")
    last = raw.rfind("}")
    if first < 0 or last < 0 or last < first:
        raise ValueError("Invalid control-plane output")
    return json.loads(raw[first : last + 1])


def _infer_temp_suffix(payload: ModalWebhookPayload) -> str:
    source_name = (payload.source_filename or "").lower()
    for ext in (".pdf", ".txt", ".md", ".rtf"):
        if source_name.endswith(ext):
            return ext

    content_type = (payload.source_content_type or "").lower()
    if "markdown" in content_type:
        return ".md"
    if "rtf" in content_type:
        return ".rtf"
    if content_type.startswith("text/"):
        return ".txt"
    if "pdf" in content_type:
        return ".pdf"
    return ".bin"


def _notify_callback(*, callback_url: str, callback_token: str, data: dict[str, Any]) -> None:
    resp = requests.post(
        callback_url,
        headers={
            "Content-Type": "application/json",
            "x-process-callback-token": callback_token,
        },
        data=json.dumps(data, ensure_ascii=False).encode("utf-8"),
        timeout=60,
    )
    if not resp.ok:
        raise RuntimeError(f"callback failed: status={resp.status_code}, body={resp.text[:500]}")


def _extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    prefix = "Bearer "
    if not authorization.startswith(prefix):
        return None
    return authorization[len(prefix) :].strip() or None
