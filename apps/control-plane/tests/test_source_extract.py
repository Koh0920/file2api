from pathlib import Path

from control_plane.source_extract import detect_content_type, extract_text


def test_extract_text_from_txt(tmp_path: Path) -> None:
    p = tmp_path / "note.txt"
    p.write_text("hello world", encoding="utf-8")
    text, meta = extract_text(p)
    assert text == "hello world"
    assert meta["extractor"] == "plain_text"


def test_extract_text_from_md(tmp_path: Path) -> None:
    p = tmp_path / "readme.md"
    p.write_text("# Title\n\nBody", encoding="utf-8")
    text, meta = extract_text(p)
    assert "Title" in text
    assert meta["extractor"] == "plain_text"


def test_extract_text_from_rtf(tmp_path: Path) -> None:
    p = tmp_path / "doc.rtf"
    p.write_text(r"{\rtf1\ansi Hello\par World}", encoding="utf-8")
    text, meta = extract_text(p)
    assert "Hello" in text
    assert "World" in text
    assert meta["extractor"] == "rtf"


def test_detect_content_type() -> None:
    assert detect_content_type(Path("a.pdf")) == "application/pdf"
    assert detect_content_type(Path("a.md")) == "text/markdown; charset=utf-8"
    assert detect_content_type(Path("a.txt")) == "text/plain; charset=utf-8"
    assert detect_content_type(Path("a.rtf")) == "application/rtf"
