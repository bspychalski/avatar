"""Ścieżki i modele. Każdą wartość można nadpisać zmienną środowiskową RB_*."""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"

# Instrukcja ReleaseBoss (repo obok: ../repo/docs)
DOCS_DIR = Path(os.environ.get("RB_DOCS_DIR", ROOT.parent / "repo" / "docs"))
# Foldery z instrukcją dla użytkowników; pełna instrukcja:
# RB_DOC_FOLDERS=szybki-start,instrukcja-pluginu,instrukcja-ustawien
DOC_FOLDERS = os.environ.get("RB_DOC_FOLDERS", "szybki-start").split(",")
# Pojedyncze pliki dołączane zawsze (słowniczek pojęć)
EXTRA_FILES = ["instrukcja-pluginu/020-slowniczek.md"]

CHAT_MODEL = os.environ.get("RB_CHAT_MODEL", "qwen3:8b")
LEARN_MODEL = os.environ.get("RB_LEARN_MODEL", CHAT_MODEL)
EMBED_MODEL = os.environ.get("RB_EMBED_MODEL", "bge-m3")
# Jak długo Ollama trzyma modele w pamięci po ostatnim użyciu; ponowne wczytanie to kilkanaście sekund czekania
KEEP_ALIVE = os.environ.get("RB_KEEP_ALIVE", "2h")
# Okno kontekstu rozmowy. Ollama rezerwuje je razy OLLAMA_NUM_PARALLEL, więc za duże wypycha z pamięci bge-m3
NUM_CTX = int(os.environ.get("RB_NUM_CTX", "8192"))
WHISPER_MODEL = os.environ.get("RB_WHISPER_MODEL", "mlx-community/whisper-large-v3-turbo")
VOICES_DIR = DATA_DIR / "voices"  # głosy Piper: pl_PL-<nazwa>-medium.onnx

SECTIONS_FILE = DATA_DIR / "sections.jsonl"
NOTES_FILE = DATA_DIR / "notes.jsonl"
INDEX_FILE = DATA_DIR / "index.npy"
INDEX_META_FILE = DATA_DIR / "index.jsonl"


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
