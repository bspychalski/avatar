"""Krok 3: wektory (bge-m3) dla treści sekcji, notatek i pytań → index.npy + index.jsonl.
Każdy wektor wskazuje na sekcję, więc pytanie użytkownika trafia w sekcję także przez
podobne pytanie z fazy nauki."""
import numpy as np
import ollama

from .config import EMBED_MODEL, KEEP_ALIVE, Base, base_parser, read_jsonl, write_jsonl

BATCH = 32


def embed(client: ollama.Client, texts: list[str]) -> np.ndarray:
    vectors = []
    for i in range(0, len(texts), BATCH):
        vectors += client.embed(model=EMBED_MODEL, input=texts[i:i + BATCH], keep_alive=KEEP_ALIVE).embeddings
    v = np.asarray(vectors, dtype=np.float32)
    return v / np.linalg.norm(v, axis=1, keepdims=True)


def main() -> None:
    base = Base(base_parser("Indeks wyszukiwania").parse_args().baza)
    sections = read_jsonl(base.sections_file)
    notes = {n["hash"]: n for n in read_jsonl(base.notes_file)}
    items = []  # (id sekcji, rodzaj, tekst)
    for s in sections:
        items.append((s["id"], "sekcja", f"{s['path']}\n{s['text']}"))
        if note := notes.get(s["hash"]):
            items.append((s["id"], "notatka", f"{s['path']}\n{note['odpowiedz']}"))
            # Rozdział przed pytaniem: ogólne „co zrobić, gdy nie wychodzi?” nie pasuje wtedy do wszystkiego
            items += [(s["id"], "pytanie", f"{s['path']}: {q}") for q in note["pytania"]]

    vectors = embed(ollama.Client(), [text for _, _, text in items])
    np.save(base.index_file, vectors)
    # Na końcu: po zmianie tego pliku działająca usługa wczytuje bazę od nowa
    write_jsonl(base.index_meta_file, [{"id": sid, "kind": kind} for sid, kind, _ in items])
    print(f"{len(items)} wektorów dla {len(sections)} sekcji ({len(notes)} z notatkami) → {base.index_file}")


if __name__ == "__main__":
    main()
