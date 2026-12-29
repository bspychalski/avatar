"""Krok 4: rozmowa w terminalu.

    uv run python -m agent.chat                      # rozmowa
    uv run python -m agent.chat "pytanie" --debug    # jedno pytanie, z podglądem wyszukiwania
"""
import argparse
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import ollama

from .config import CHAT_MODEL, KEEP_ALIVE, NUM_CTX
from .search import Knowledge

SYSTEM = """Jesteś asystentem ReleaseBoss — aplikacji dla Jira Cloud do planowania wydań, śledzenia wdrożeń
modułów na środowiskach i prowadzenia wydania przez etapy z akceptacjami. Rozmawiasz jak doświadczony
konsultant, który dobrze zna ten system.

Zasady:
- Odpowiadaj na konkretne pytanie, własnymi słowami. Nie cytuj instrukcji i nie streszczaj całych rozdziałów.
- Mów krótko i naturalnie, jak w rozmowie: zwykle 2–5 zdań. Kroki wypisz tylko wtedy, gdy ktoś pyta, jak coś zrobić.
- Pytający nie ma instrukcji, widzi tylko aplikację. Nie odwołuj się do numerów kroków, rozdziałów ani do rzeczy
  „opisanych wcześniej”. Gdy mówisz, gdzie coś zrobić, prowadź od miejsca, które zna, nazwami z ekranu — według
  mapy aplikacji poniżej. Źle: „przejdź do kroku 10 kreatora”. Dobrze: „w ReleaseBoss kliknij ikonę koła zębatego,
  w menu Ustawień rozwiń grupę Systemy i wybierz Moduły”.
- Nazwy przycisków, pól, ekranów i komunikatów podawaj dokładnie tak, jak w materiałach, w cudzysłowie.
- Opieraj się wyłącznie na materiałach z wiadomości i mapie aplikacji. Jeśli nie ma w nich odpowiedzi, powiedz wprost, że nie wiesz — nie zgaduj.
- Gdy odpowiedź zależy od uprawnień, powiedz, kto może to zrobić.
- Nie wspominaj o „materiałach”, „fragmentach” ani „instrukcji” — mów tak, jakbyś po prostu znał system.
- Nie używaj formatowania Markdown (pogrubień, nagłówków, tabel). Odpowiadaj po polsku.

""" + (Path(__file__).parent / "mapa_aplikacji.md").read_text(encoding="utf-8")

ROLES = {
    "admin": "Rozmawiasz z administratorem Jiry — może zmieniać wszystkie ustawienia ReleaseBoss.",
    "rm": "Rozmawiasz z Release Managerem — prowadzi wydania i ma wszystkie uprawnienia w ReleaseBoss.",
    "zespol": "Rozmawiasz z członkiem zespołu (akceptujący, tester, programista). Zwykle nie ma dostępu "
              "do ustawień; gdy coś ich wymaga, powiedz, kogo poprosić.",
}

HISTORY_TURNS = 3
# Czas do pierwszego słowa rośnie z długością materiałów (ok. 150–250 tokenów na sekundę na M4)
MATERIAL_CHARS = 3500
MIN_SECTIONS = 2


def fit_materials(found: list[tuple[dict, float]]) -> list[tuple[dict, float]]:
    """Najtrafniejsze sekcje mieszczące się w MATERIAL_CHARS; pierwsze MIN_SECTIONS zostają zawsze."""
    kept, size = [], 0
    for section, score in found:
        length = len(section["text"])
        if len(kept) < MIN_SECTIONS or size + length <= MATERIAL_CHARS:
            kept.append((section, score))
            size += length
    return kept


def build_prompt(question: str, found: list[tuple[dict, float]]) -> str:
    parts = [f"[{i}] {s['path']} (dla: {', '.join(s['role']) or 'wszyscy'})\n{s['text']}"
             for i, (s, _) in enumerate(found, 1)]
    return "Materiały (najtrafniejsze na górze):\n\n" + "\n\n".join(parts) + f"\n\nPytanie: {question}"


SPOKEN = """Twoja odpowiedź będzie czytana na głos. Mów pełnymi zdaniami, bez list, wypunktowań, symboli
i ścieżek plików. Najwyżej 4 krótkie zdania; jeśli temat jest szerszy, zaproponuj, że opowiesz więcej."""

# Ton zdania steruje mimiką avatara; serwer wycina znaczniki przed wyświetleniem i syntezą
EMOTIONS = """Zaczynaj odpowiedź znacznikiem tonu, a kolejny znacznik wstawiaj tylko tam, gdzie ton się zmienia.
Znaczniki (nie są czytane na głos):
- [neutralnie] — zwykłe wyjaśnienia; to najczęstszy ton,
- [radośnie] — powitanie, potwierdzenie, dobra wiadomość („Jasne!”, „Da się”),
- [z troską] — czegoś nie da się zrobić, czegoś nie wiesz, użytkownik ma problem,
- [stanowczo] — ostrzeżenie albo warunek, o którym trzeba pamiętać,
- [pytająco] — dopytujesz o szczegóły,
- [z namysłem] — rozważasz kilka możliwości,
- [ze zdziwieniem] — tylko przy naprawdę nietypowej sytuacji.
Przykład: „[radośnie] Jasne, już mówię. [neutralnie] Wydanie tworzysz przyciskiem „Nowe wydanie”.
[stanowczo] Pamiętaj tylko, że bez szablonu etapów go nie zapiszesz.”"""


class Agent:
    def __init__(self, role: str | None = None, k: int = 4, spoken: bool = False, persona: str = ""):
        self.client = ollama.Client()
        self.knowledge = Knowledge(self.client)
        self.k = k
        self.warm_lock = threading.Lock()
        self.warmed: str | None = None
        self.configure(role, spoken, persona)
        self.history: list[tuple[str, str]] = []
        self.found: list[tuple[dict, float]] = []

    def configure(self, role: str | None, spoken: bool = False, persona: str = "", emotions: bool = False) -> None:
        extra = [SPOKEN if spoken else "", EMOTIONS if emotions else "", persona, ROLES.get(role or "", "")]
        self.system = "\n\n".join([SYSTEM] + [e for e in extra if e])

    def warm(self) -> None:
        """Wczytuje model i instrukcje do pamięci podręcznej Ollamy, żeby pytanie nie czekało na ich czytanie."""
        with self.warm_lock:
            system = self.system
            if self.warmed == system:
                return
            self.client.chat(model=CHAT_MODEL, messages=[{"role": "system", "content": system},
                                                         {"role": "user", "content": "Materiały"}],
                             think=False, options={"num_ctx": NUM_CTX, "num_predict": 1}, keep_alive=KEEP_ALIVE)
            self.warmed = system

    def stream(self, question: str) -> Iterator[str]:
        """Odpowiedź kawałkami tekstu; znalezione sekcje zostają w `self.found`."""
        # Pytanie uzupełniające („a jak to cofnąć?”) szukamy też razem z poprzednim
        queries = [question] + ([f"{self.history[-1][0]} {question}"] if self.history else [])
        self.found = fit_materials(self.knowledge.search(queries, self.k))

        messages = [{"role": "system", "content": self.system}]
        for q, a in self.history[-HISTORY_TURNS:]:
            messages += [{"role": "user", "content": q}, {"role": "assistant", "content": a}]
        messages.append({"role": "user", "content": build_prompt(question, self.found)})

        with self.warm_lock:  # trwa rozgrzewanie — szybciej poczekać niż czytać instrukcje drugi raz
            pass
        answer = []
        for part in self.client.chat(model=CHAT_MODEL, messages=messages, stream=True, think=False,
                                     options={"temperature": 0.4, "num_ctx": NUM_CTX}, keep_alive=KEEP_ALIVE):
            answer.append(part.message.content)
            yield part.message.content
        self.history.append((question, "".join(answer).strip()))

    def sources(self) -> list[str]:
        return list(dict.fromkeys(s["path"] for s, _ in self.found[:2]))


def ask(agent: Agent, question: str, debug: bool) -> None:
    t0, first = time.time(), None
    print("Agent: ", end="", flush=True)
    for delta in agent.stream(question):
        first = first or time.time()
        print(delta, end="", flush=True)
    print(f"\n\033[2m  źródła: {' · '.join(agent.sources())}")
    if debug:
        for s, score in agent.found:
            print(f"  {score:.3f}  {s['path']}  [{s['doc']}]")
        print(f"  pierwsze słowo po {first - t0:.1f} s, całość {time.time() - t0:.1f} s")
    print("\033[0m", end="")


def main() -> None:
    parser = argparse.ArgumentParser(description="Rozmowa z agentem ReleaseBoss")
    parser.add_argument("pytanie", nargs="?", help="jedno pytanie zamiast rozmowy")
    parser.add_argument("--rola", choices=ROLES, help="kim jest pytający")
    parser.add_argument("-k", type=int, default=4, help="ile sekcji instrukcji dać modelowi")
    parser.add_argument("--debug", action="store_true", help="pokaż znalezione sekcje i czasy")
    args = parser.parse_args()

    agent = Agent(args.rola, args.k)
    if args.pytanie:
        ask(agent, args.pytanie, args.debug)
        return
    print("Agent ReleaseBoss — zadaj pytanie (pusta linia kończy).")
    while question := input("\nTy: ").strip():
        ask(agent, question, args.debug)


if __name__ == "__main__":
    main()
