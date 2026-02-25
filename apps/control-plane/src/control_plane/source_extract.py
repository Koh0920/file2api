from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from control_plane.pdf_extract import extract_text as extract_pdf_text


def extract_text(source_path: Path, min_chars: int = 200) -> tuple[str, dict[str, Any]]:
    suffix = source_path.suffix.lower()
    if suffix == ".pdf":
        return extract_pdf_text(source_path, min_chars=min_chars)
    if suffix in {".txt", ".md"}:
        return _extract_plain_text(source_path)
    if suffix == ".rtf":
        return _extract_rtf_text(source_path)
    raise ValueError(f"Unsupported file extension: {suffix}")


def detect_content_type(source_path: Path) -> str:
    suffix = source_path.suffix.lower()
    if suffix == ".pdf":
        return "application/pdf"
    if suffix == ".txt":
        return "text/plain; charset=utf-8"
    if suffix == ".md":
        return "text/markdown; charset=utf-8"
    if suffix == ".rtf":
        return "application/rtf"
    return "application/octet-stream"


def _extract_plain_text(source_path: Path) -> tuple[str, dict[str, Any]]:
    raw = source_path.read_bytes()
    text: str
    encoding = "utf-8"
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        encoding = "shift_jis"
        text = raw.decode("shift_jis")

    normalized = text.strip()
    return normalized, {
        "extractor": "plain_text",
        "encoding": encoding,
        "ocr_attempted": False,
        "ocr_used": False,
        "warnings": [],
        "text_length": len(normalized),
    }


def _extract_rtf_text(source_path: Path) -> tuple[str, dict[str, Any]]:
    raw = source_path.read_bytes()
    # RTF is usually ASCII-compatible; cp1252 fallback handles many exports.
    text = raw.decode("utf-8", errors="ignore")
    if "\\rtf" not in text:
        text = raw.decode("cp1252", errors="ignore")
    if "\\rtf" not in text:
        raise ValueError("Invalid RTF content")

    plain = _rtf_to_text(text).strip()
    if not plain:
        raise ValueError("RTF extraction produced empty text")

    return plain, {
        "extractor": "rtf",
        "ocr_attempted": False,
        "ocr_used": False,
        "warnings": [],
        "text_length": len(plain),
    }


def _rtf_to_text(rtf_text: str) -> str:
    # Minimal RTF cleanup for MVP: strips control words/groups and decodes hex escapes.
    text = rtf_text.replace("\r", "").replace("\n", "")
    text = re.sub(r"\\'[0-9a-fA-F]{2}", _decode_hex_escape, text)
    text = re.sub(r"\\par[d]? ?", "\n", text)
    text = re.sub(r"\\tab ?", "\t", text)
    text = re.sub(r"\\[a-zA-Z]+-?\d* ?", "", text)
    text = text.replace("{", "").replace("}", "")
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text


def _decode_hex_escape(match: re.Match[str]) -> str:
    value = match.group(0)[2:]
    try:
        b = bytes.fromhex(value)
        return b.decode("cp1252", errors="ignore")
    except Exception:
        return ""
