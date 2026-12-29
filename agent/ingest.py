"""Krok 1: teksty bazy wiedzy (Markdown) → sections.jsonl."""
import sys

from .config import Base, base_parser, write_jsonl
from .markdown import doc_sections


def main() -> None:
    base = Base(base_parser("Wczytanie tekstów bazy wiedzy").parse_args().baza)
    files = [f for folder in base.folders for f in sorted((base.docs_dir / folder).rglob("*.md"))]
    files += [base.docs_dir / f for f in base.files]
    files = list(dict.fromkeys(files))
    # Pusta lista sekcji skasowałaby notatki w fazie nauki
    if not files:
        sys.exit(f"Nie znaleziono plików .md w {base.docs_dir} (foldery: {', '.join(base.folders)})")
    sections = [s for f in files for s in doc_sections(f, base.docs_dir)]
    write_jsonl(base.sections_file, sections)
    total = sum(s["words"] for s in sections)
    print(f"{len(files)} plików → {len(sections)} sekcji, {total} słów → {base.sections_file}")


if __name__ == "__main__":
    main()
