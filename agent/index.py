"""Krok 3: wektory (bge-m3) dla treści sekcji, notatek i pytań → data/index.npy + index.jsonl.
Każdy wektor wskazuje na sekcję, więc pytanie użytkownika trafia w sekcję także przez
podobne pytanie z fazy nauki."""
import numpy as np
import ollama

from .config import (EMBED_MODEL, INDEX_FILE, INDEX_META_FILE, KEEP_ALIVE, NOTES_FILE, SECTIONS_FILE,
                     read_jsonl, write_jsonl)

BATCH = 32


def embed(client: ollama.Client, texts: list[str]) -> np.ndarray:
    vectors = []
    for i in range(0, len(texts), BATCH):
        vectors += client.embed(model=EMBED_MODEL, input=texts[i:i + BATCH], keep_alive=KEEP_ALIVE).embeddings
    v = np.asarray(vectors, dtype=np.float32)
    return v / np.linalg.norm(v, axis=1, keepdims=True)


def main() -> None:
    sections = read_jsonl(SECTIONS_FILE)
    notes = {n["hash"]: n for n in read_jsonl(NOTES_FILE)}
    items = []  # (id sekcji, rodzaj, tekst)
    for s in sections:
        items.append((s["id"], "sekcja", f"{s['path']}\n{s['text']}"))
        if note := notes.get(s["hash"]):
            items.append((s["id"], "notatka", f"{s['path']}\n{note['odpowiedz']}"))
            # Rozdział przed pytaniem: ogólne „co zrobić, gdy nie wychodzi?” nie pasuje wtedy do wszystkiego
            items += [(s["id"], "pytanie", f"{s['path']}: {q}") for q in note["pytania"]]

    vectors = embed(ollama.Client(), [text for _, _, text in items])
    np.save(INDEX_FILE, vectors)
    write_jsonl(INDEX_META_FILE, [{"id": sid, "kind": kind} for sid, kind, _ in items])
    print(f"{len(items)} wektorów dla {len(sections)} sekcji ({len(notes)} z notatkami) → {INDEX_FILE}")


if __name__ == "__main__":
    main()
