from __future__ import annotations

from pathlib import Path
from typing import Any

from pypdf import PdfReader


MIN_EXTRACT_CHARS = 200


def extract_text(pdf_path: Path, min_chars: int = MIN_EXTRACT_CHARS) -> tuple[str, dict[str, Any]]:
    report: dict[str, Any] = {
        "extractor": "pypdf",
        "ocr_attempted": False,
        "ocr_used": False,
        "warnings": [],
    }

    reader = PdfReader(str(pdf_path))
    pages: list[str] = []
    for page in reader.pages:
        pages.append(page.extract_text() or "")

    text = "\n\n".join(pages).strip()
    report["page_count"] = len(reader.pages)
    report["text_length"] = len(text)

    if len(text) >= min_chars:
        return text, report

    report["warnings"].append(
        "Extracted text is short; attempting optional OCR fallback."
    )
    report["ocr_attempted"] = True

    ocr_text = _try_ocr_fallback(pdf_path, max_pages=min(len(reader.pages), 5))
    if len(ocr_text.strip()) > len(text):
        report["ocr_used"] = True
        report["extractor"] = "pypdf+ocr"
        merged = f"{text}\n\n{ocr_text}".strip()
        report["text_length"] = len(merged)
        return merged, report

    report["warnings"].append(
        "OCR fallback unavailable or did not improve extraction; continuing with pypdf output."
    )
    return text, report


def _try_ocr_fallback(pdf_path: Path, max_pages: int) -> str:
    try:
        from pdf2image import convert_from_path  # type: ignore
        import pytesseract  # type: ignore
    except Exception:
        return ""

    try:
        images = convert_from_path(str(pdf_path), first_page=1, last_page=max_pages, dpi=200)
    except Exception:
        return ""

    chunks: list[str] = []
    for image in images:
        try:
            chunks.append(pytesseract.image_to_string(image))
        except Exception:
            continue

    return "\n\n".join(chunks).strip()
