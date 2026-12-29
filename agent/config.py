"""Modele i bazy wiedzy. Ustawienia modeli można nadpisać zmiennymi środowiskowymi RB_*."""
import argparse
import json
import os
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
BASES_DIR = ROOT / "bazy"              # opis każdej bazy: bazy/<id>/baza.yaml
BASES_DATA_DIR = ROOT / "data" / "bazy"  # to, czego agent się nauczył: data/bazy/<id>/
DEFAULT_BASE = os.environ.get("RB_BAZA", "releaseboss")

CHAT_MODEL = os.environ.get("RB_CHAT_MODEL", "qwen3:8b")
LEARN_MODEL = os.environ.get("RB_LEARN_MODEL", CHAT_MODEL)
EMBED_MODEL = os.environ.get("RB_EMBED_MODEL", "bge-m3")
# Jak długo Ollama trzyma modele w pamięci po ostatnim użyciu; ponowne wczytanie to kilkanaście sekund czekania
KEEP_ALIVE = os.environ.get("RB_KEEP_ALIVE", "2h")
# Okno kontekstu rozmowy. Ollama rezerwuje je razy OLLAMA_NUM_PARALLEL, więc za duże wypycha z pamięci bge-m3
NUM_CTX = int(os.environ.get("RB_NUM_CTX", "8192"))


def base_ids() -> list[str]:
    return sorted(p.parent.name for p in BASES_DIR.glob("*/baza.yaml"))


class Base:
    """Baza wiedzy: źródła tekstów, sposób rozmowy o nich i pliki z tym, czego agent się nauczył."""

    def __init__(self, base_id: str):
        if base_id not in base_ids():
            raise ValueError(f"Nie ma bazy wiedzy „{base_id}”. Dostępne: {', '.join(base_ids()) or 'żadna'}")
        self.id = base_id
        self.dir = BASES_DIR / base_id
        cfg = yaml.safe_load((self.dir / "baza.yaml").read_text(encoding="utf-8"))
        self.name: str = cfg["nazwa"]
        self.intro: str = cfg["wstep"]
        self.guidance: str | None = cfg.get("prowadzenie")
        self.learn_subject: str = cfg.get("nauka") or f"dokumentacji: {self.name}"
        self.roles: dict[str, dict] = cfg.get("role") or {}
        context = cfg.get("kontekst") or {}
        self.context_name: str | None = context.get("nazwa")
        self.context = (self.dir / context["plik"]).read_text(encoding="utf-8") if context else ""

        sources = cfg["zrodla"]
        self.docs_dir = (ROOT / os.environ.get("RB_DOCS_DIR", sources["katalog"])).resolve()
        folders = os.environ.get("RB_DOC_FOLDERS")
        self.folders: list[str] = folders.split(",") if folders else sources.get("foldery") or []
        self.files: list[str] = sources.get("pliki") or []

        data = BASES_DATA_DIR / base_id
        self.sections_file = data / "sections.jsonl"
        self.notes_file = data / "notes.jsonl"
        self.index_file = data / "index.npy"
        self.index_meta_file = data / "index.jsonl"
        self.questions_file = self.dir / "pytania_testowe.json"


def base_parser(description: str) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("--baza", default=DEFAULT_BASE, choices=base_ids(), help="baza wiedzy (katalog w bazy/)")
    return parser


def read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
