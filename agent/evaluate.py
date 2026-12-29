"""Trafność wyszukiwania na pytaniach testowych (bazy/<id>/pytania_testowe.json).

    uv run python -m agent.evaluate              # porównanie: wektory, słowa, oba
    uv run python -m agent.evaluate --details    # plus pytania, w których wyszukiwanie chybia

Pytanie jest trafione, gdy wśród znalezionych sekcji jest któraś z oczekiwanych (`gold` — początek ścieżki
sekcji, np. „Rozpoczęcie wydania” obejmuje cały rozdział). Agent dostaje 4 sekcje, więc najważniejsze jest
trafienie w pierwszych 4.
"""
import json
import sys

import ollama

from .config import Base, base_parser
from .search import Knowledge

MODES = ["dense", "lexical", "hybrid"]


def rank_of_gold(found: list[tuple[dict, float]], gold: list[str]) -> int | None:
    for rank, (section, _) in enumerate(found, 1):
        if any(section["path"].startswith(g) for g in gold):
            return rank
    return None


def main() -> None:
    parser = base_parser("Trafność wyszukiwania sekcji")
    parser.add_argument("--details", action="store_true", help="pokaż pytania bez trafienia w pierwszych 4")
    args = parser.parse_args()

    base = Base(args.baza)
    if not base.questions_file.exists():
        sys.exit(f"Brak pytań testowych: {base.questions_file}")
    knowledge = Knowledge(ollama.Client(), base)
    questions = json.loads(base.questions_file.read_text(encoding="utf-8"))
    print(f"{len(questions)} pytań\n\n{'wyszukiwanie':12} {'trafienie #1':>13} {'w pierwszych 4':>15} {'MRR':>6}")
    misses = {}
    for mode in MODES:
        ranks = []
        for item in questions:
            found = knowledge.search([item["q"]], 10, mode)
            rank = rank_of_gold(found, item["gold"])
            ranks.append(rank)
            if rank is None or rank > 4:
                misses.setdefault(mode, []).append((item["q"], rank, [s["path"] for s, _ in found[:3]]))
        n = len(ranks)
        at1 = sum(r == 1 for r in ranks) / n
        at4 = sum(r is not None and r <= 4 for r in ranks) / n
        mrr = sum(1 / r for r in ranks if r) / n
        print(f"{mode:12} {at1:13.0%} {at4:15.0%} {mrr:6.2f}")

    if args.details:
        for mode, items in misses.items():
            print(f"\n{mode} — poza pierwszymi 4:")
            for q, rank, top in items:
                print(f"  [{rank or '–'}] {q}\n      znalezione: {' | '.join(top)}")


if __name__ == "__main__":
    main()
