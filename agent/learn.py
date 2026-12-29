"""Krok 2 (faza nauki): dla każdej sekcji model pisze pytania użytkowników, krótką odpowiedź
i pojęcia → notes.jsonl. Można przerwać i wznowić; przy zmianie tekstów uczy się
tylko zmienionych sekcji."""
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import ollama

from .config import KEEP_ALIVE, LEARN_MODEL, NUM_CTX, Base, base_parser, read_jsonl, write_jsonl

MIN_WORDS = 25  # krótszych sekcji (np. sam odnośnik) nie ma czego uczyć
WORKERS = int(os.environ.get("RB_LEARN_WORKERS", "3"))  # równoległe zapytania do Ollamy

SCHEMA = {
    "type": "object",
    "properties": {
        "pytania": {"type": "array", "items": {"type": "string"}, "minItems": 3, "maxItems": 5},
        "odpowiedz": {"type": "string"},
        "pojecia": {"type": "array", "items": {"type": "string"}, "maxItems": 6},
    },
    "required": ["pytania", "odpowiedz", "pojecia"],
}

PROMPT = """Poniżej jest fragment {subject}.

Rozdział: {path}
Dla kogo: {role}

---
{text}
---

Przygotuj notatkę, która pomoże odpowiadać użytkownikom na pytania o ten fragment:
- "pytania": 3–5 pytań, które zadałby użytkownik własnymi słowami, nie znając instrukcji — potocznie,
  czasem opisując problem („czemu nie mogę…”, „co zrobić, gdy…”, „gdzie ustawić…”). Na każde pytanie
  musi być odpowiedź w tym fragmencie.
- "odpowiedz": najważniejsze informacje z fragmentu w 2–5 zdaniach, własnymi słowami. Nazwy przycisków,
  pól i komunikatów podawaj dokładnie tak, jak w tekście.
- "pojecia": do 6 pojęć {name}, których dotyczy fragment.
Pisz po polsku. Korzystaj tylko z informacji z fragmentu."""


def learn_section(client: ollama.Client, base: Base, section: dict) -> dict:
    prompt = PROMPT.format(
        subject=base.learn_subject, name=base.name,
        path=section["path"], role=", ".join(section["role"]) or "wszyscy", text=section["text"]
    )
    for attempt in range(2):
        resp = client.chat(
            model=LEARN_MODEL,
            messages=[{"role": "user", "content": prompt}],
            format=SCHEMA,
            think=False,
            options={"temperature": 0.3, "num_ctx": NUM_CTX},  # jak w rozmowie — bez przeładowania modelu
            keep_alive=KEEP_ALIVE,
        )
        try:
            return {"hash": section["hash"], "id": section["id"], **json.loads(resp.message.content)}
        except json.JSONDecodeError:
            if attempt:
                raise


def main() -> None:
    base = Base(base_parser("Faza nauki").parse_args().baza)
    sections = read_jsonl(base.sections_file)
    done = {n["hash"] for n in read_jsonl(base.notes_file)}
    todo = [s for s in sections if s["hash"] not in done and s["words"] >= MIN_WORDS]
    print(f"Sekcji: {len(sections)}, nauczonych: {len(done)}, do nauki: {len(todo)}")

    client = ollama.Client()
    start = time.time()
    pool = ThreadPoolExecutor(WORKERS)
    try:
        with base.notes_file.open("a", encoding="utf-8") as f:
            futures = {pool.submit(learn_section, client, base, s): s for s in todo}
            for i, future in enumerate(as_completed(futures), 1):
                section = futures[future]
                try:
                    note = future.result()
                except json.JSONDecodeError:
                    print(f"  pominięto {section['id']}: model nie zwrócił poprawnego JSON")
                    continue
                f.write(json.dumps(note, ensure_ascii=False) + "\n")
                f.flush()
                per = (time.time() - start) / i
                print(f"[{i}/{len(todo)}] {section['path'][:70]}  ({per:.1f} s/sekcję, "
                      f"zostało ~{per * (len(todo) - i) / 60:.0f} min)", flush=True)
    except KeyboardInterrupt:
        print("Przerwano — zapisane notatki zostają, kolejne uruchomienie dokończy resztę.")
    finally:
        pool.shutdown(wait=False, cancel_futures=True)

    # Notatki sekcji, których już nie ma w instrukcji, usuwamy
    current = {s["hash"] for s in sections}
    write_jsonl(base.notes_file, [n for n in read_jsonl(base.notes_file) if n["hash"] in current])


if __name__ == "__main__":
    main()
