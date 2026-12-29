"""Krok 4: rozmowa w terminalu.

    uv run python -m agent.chat                      # rozmowa
    uv run python -m agent.chat "pytanie" --debug    # jedno pytanie, z podglądem wyszukiwania
"""
import threading
import time
from collections.abc import Iterator

import ollama

from .config import CHAT_MODEL, KEEP_ALIVE, NUM_CTX, Base, base_parser
from .search import Knowledge

DEFAULT_GUIDANCE = ("Pytający nie ma dokumentacji. Nie odwołuj się do numerów kroków, rozdziałów ani do rzeczy "
                    "„opisanych wcześniej”.")


def system_prompt(base: Base) -> str:
    """Zasady rozmowy wspólne dla każdej bazy wiedzy, uzupełnione jej opisem i stałym kontekstem."""
    also = f" i {base.context_name}" if base.context_name else ""
    return f"""{base.intro}

Zasady:
- Odpowiadaj na konkretne pytanie, własnymi słowami. Nie cytuj instrukcji i nie streszczaj całych rozdziałów.
- Mów krótko i naturalnie, jak w rozmowie: zwykle 2–5 zdań. Kroki wypisz tylko wtedy, gdy ktoś pyta, jak coś zrobić.
- {base.guidance or DEFAULT_GUIDANCE}
- Nazwy przycisków, pól, ekranów i komunikatów podawaj dokładnie tak, jak w materiałach, w cudzysłowie.
- Opieraj się wyłącznie na materiałach z wiadomości{also}. Jeśli nie ma w nich odpowiedzi, powiedz wprost, że nie wiesz — nie zgaduj.
- Gdy odpowiedź zależy od uprawnień, powiedz, kto może to zrobić.
- Nie wspominaj o „materiałach”, „fragmentach” ani „instrukcji” — mów tak, jakbyś po prostu znał system.
- Nie używaj formatowania Markdown (pogrubień, nagłówków, tabel). Odpowiadaj po polsku.

{base.context}"""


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


warm_lock = threading.Lock()


class Agent:
    """Jedna rozmowa o bazie wiedzy. `style` to dodatkowe wskazówki od klienta (np. osobowość, odpowiedź do czytania
    na głos) — agent dokłada je do instrukcji modelu i nie interpretuje."""

    def __init__(self, base: Base, knowledge: Knowledge | None = None, role: str | None = None, style: str = "",
                 k: int = 4):
        self.client = ollama.Client()
        self.knowledge = knowledge or Knowledge(self.client, base)
        self.k = k
        self.configure(base, role, style)
        self.history: list[tuple[str, str]] = []
        self.found: list[tuple[dict, float]] = []

    def configure(self, base: Base, role: str | None = None, style: str = "") -> None:
        role_text = base.roles[role]["opis"] if role else ""
        self.system = "\n\n".join([system_prompt(base)] + [e for e in (style, role_text) if e])

    def warm(self) -> None:
        """Wczytuje model i instrukcje do pamięci podręcznej Ollamy, żeby pytanie nie czekało na ich czytanie.
        Gdy już tam są, trwa to ułamek sekundy."""
        with warm_lock:
            self.client.chat(model=CHAT_MODEL, messages=[{"role": "system", "content": self.system},
                                                         {"role": "user", "content": "Materiały"}],
                             think=False, options={"num_ctx": NUM_CTX, "num_predict": 1}, keep_alive=KEEP_ALIVE)

    def stream(self, question: str) -> Iterator[str]:
        """Odpowiedź kawałkami tekstu; znalezione sekcje zostają w `self.found`."""
        # Pytanie uzupełniające („a jak to cofnąć?”) szukamy też razem z poprzednim
        queries = [question] + ([f"{self.history[-1][0]} {question}"] if self.history else [])
        self.found = fit_materials(self.knowledge.search(queries, self.k))

        messages = [{"role": "system", "content": self.system}]
        for q, a in self.history[-HISTORY_TURNS:]:
            messages += [{"role": "user", "content": q}, {"role": "assistant", "content": a}]
        messages.append({"role": "user", "content": build_prompt(question, self.found)})

        with warm_lock:  # trwa rozgrzewanie — szybciej poczekać niż czytać instrukcje drugi raz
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
    parser = base_parser("Rozmowa z agentem wiedzy")
    parser.add_argument("pytanie", nargs="?", help="jedno pytanie zamiast rozmowy")
    parser.add_argument("--rola", help="kim jest pytający (role z baza.yaml)")
    parser.add_argument("-k", type=int, default=4, help="ile sekcji dać modelowi")
    parser.add_argument("--debug", action="store_true", help="pokaż znalezione sekcje i czasy")
    args = parser.parse_args()

    base = Base(args.baza)
    if args.rola and args.rola not in base.roles:
        parser.error(f"nieznana rola „{args.rola}”; dostępne: {', '.join(base.roles) or 'brak'}")
    agent = Agent(base, role=args.rola, k=args.k)
    if args.pytanie:
        ask(agent, args.pytanie, args.debug)
        return
    print(f"{base.name} — zadaj pytanie (pusta linia kończy).")
    while question := input("\nTy: ").strip():
        ask(agent, question, args.debug)


if __name__ == "__main__":
    main()
