from pathlib import Path

import control_plane.pdf_extract as pdf_extract


class _Page:
    def __init__(self, text: str) -> None:
        self._text = text

    def extract_text(self) -> str:
        return self._text


class _Reader:
    def __init__(self, texts: list[str]) -> None:
        self.pages = [_Page(t) for t in texts]


def test_extract_text_without_ocr(monkeypatch) -> None:
    monkeypatch.setattr(pdf_extract, "PdfReader", lambda _: _Reader(["hello", "world"]))
    text, report = pdf_extract.extract_text(Path("dummy.pdf"), min_chars=3)
    assert "hello" in text
    assert report["ocr_used"] is False


def test_extract_text_with_ocr_fallback(monkeypatch) -> None:
    monkeypatch.setattr(pdf_extract, "PdfReader", lambda _: _Reader([""]))
    monkeypatch.setattr(pdf_extract, "_try_ocr_fallback", lambda *_args, **_kwargs: "ocr text")
    text, report = pdf_extract.extract_text(Path("dummy.pdf"), min_chars=10)
    assert text == "ocr text"
    assert report["ocr_used"] is True
