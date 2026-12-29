"""Krok 1: instrukcja (Markdown) → data/sections.jsonl."""
from .config import DOC_FOLDERS, DOCS_DIR, EXTRA_FILES, SECTIONS_FILE, write_jsonl
from .markdown import doc_sections


def main() -> None:
    files = [f for folder in DOC_FOLDERS for f in sorted((DOCS_DIR / folder).rglob("*.md"))]
    files += [DOCS_DIR / f for f in EXTRA_FILES]
    files = list(dict.fromkeys(files))
    sections = [s for f in files for s in doc_sections(f, DOCS_DIR)]
    write_jsonl(SECTIONS_FILE, sections)
    total = sum(s["words"] for s in sections)
    print(f"{len(files)} plików → {len(sections)} sekcji, {total} słów → {SECTIONS_FILE}")


if __name__ == "__main__":
    main()
