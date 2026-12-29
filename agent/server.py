"""Usługa agenta wiedzy: pytanie → odpowiedź strumieniem. Nie wie nic o głosie ani avatarach.

    uv run python -m agent.server        # http://127.0.0.1:8770, opis API: /docs

POST /ask odpowiada wierszami JSON (NDJSON): {"type": "delta", "text"}…, na końcu {"type": "done", "sources", "timing"}
albo {"type": "error", "message"}. Zerwanie połączenia przerywa generowanie.
"""
import asyncio
import json
import logging
import os
import threading
import time
from collections import OrderedDict
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import ollama
import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .chat import Agent
from .config import DEFAULT_BASE, Base, base_ids
from .search import Knowledge

log = logging.getLogger("rb-agent")

MAX_CONVERSATIONS = 100  # najdawniej używane rozmowy są zapominane


class Setup(BaseModel):
    base: str = DEFAULT_BASE
    role: str | None = None
    style: str = Field("", description="Dodatkowe wskazówki dla modelu, np. osobowość albo ton wypowiedzi")


class Question(Setup):
    question: str = Field(min_length=1)
    conversation: str | None = Field(None, description="Id rozmowy; bez niego pytanie nie ma historii")


_lock = threading.Lock()
_knowledge: dict[str, tuple[int, Knowledge]] = {}
_conversations: OrderedDict[tuple[str, str], Agent] = OrderedDict()


def get_knowledge(base: Base) -> Knowledge:
    """Wczytana baza; po ponownym zbudowaniu indeksu wczytuje się od nowa, bez restartu usługi."""
    if not base.index_meta_file.exists():
        raise HTTPException(409, f"Baza „{base.id}” nie jest jeszcze nauczona (brak indeksu)")
    version = base.index_meta_file.stat().st_mtime_ns
    with _lock:
        if base.id not in _knowledge or _knowledge[base.id][0] != version:
            _knowledge[base.id] = (version, Knowledge(ollama.Client(), base))
        return _knowledge[base.id][1]


def get_agent(setup: Setup, conversation: str | None = None) -> Agent:
    if setup.base not in base_ids():
        raise HTTPException(404, f"Nie ma bazy wiedzy „{setup.base}”")
    base = Base(setup.base)
    role = setup.role or None
    if role and role not in base.roles:
        raise HTTPException(422, f"Baza „{base.id}” nie ma roli „{role}”")
    knowledge = get_knowledge(base)
    if not conversation:
        return Agent(base, knowledge, role, setup.style)
    key = (base.id, conversation)
    with _lock:
        agent = _conversations.get(key)
        if agent is None:
            agent = _conversations[key] = Agent(base, knowledge, role, setup.style)
        _conversations.move_to_end(key)
        while len(_conversations) > MAX_CONVERSATIONS:
            _conversations.popitem(last=False)
    agent.knowledge = knowledge
    agent.configure(base, role, setup.style)
    return agent


def warm_up() -> None:
    """Wczytuje modele przy starcie, żeby pierwsze pytanie nie czekało na nie."""
    t0 = time.time()
    try:
        agent = get_agent(Setup())
        agent.knowledge.search(["start"], 1)  # model wektorów
        agent.warm()
        log.info("Modele wczytane w %.1f s", time.time() - t0)
    except Exception:
        log.exception("Nie udało się wczytać modeli przy starcie")


@asynccontextmanager
async def lifespan(_: FastAPI):
    asyncio.get_running_loop().run_in_executor(None, warm_up)
    yield


app = FastAPI(title="Agent wiedzy", lifespan=lifespan)


@app.get("/bases")
def bases() -> list[dict]:
    return [{"id": b.id, "name": b.name, "ready": b.index_meta_file.exists(),
             "roles": [{"id": r, "name": v["nazwa"]} for r, v in b.roles.items()]}
            for b in map(Base, base_ids())]


@app.post("/warm", status_code=204)
def warm(setup: Setup) -> None:
    """Przygotowuje model do rozmowy w tym stylu; warto wywołać, zanim padnie pytanie."""
    get_agent(setup).warm()


@app.post("/ask")
def ask(q: Question) -> StreamingResponse:
    return StreamingResponse(answer(get_agent(q, q.conversation), q.question), media_type="application/x-ndjson")


async def answer(agent: Agent, question: str) -> AsyncIterator[str]:
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    cancel = threading.Event()
    t0 = time.time()
    timing = {}

    def produce() -> None:
        stream = agent.stream(question)
        try:
            for delta in stream:
                if cancel.is_set():
                    break
                loop.call_soon_threadsafe(queue.put_nowait, delta)
        except Exception as e:
            log.exception("Błąd odpowiedzi")
            loop.call_soon_threadsafe(queue.put_nowait, e)
        finally:
            stream.close()  # zamyka strumień Ollamy, więc model przestaje generować
            loop.call_soon_threadsafe(queue.put_nowait, None)

    def line(**event) -> str:
        return json.dumps(event, ensure_ascii=False) + "\n"

    loop.run_in_executor(None, produce)
    try:
        while (delta := await queue.get()) is not None:
            if isinstance(delta, Exception):
                yield line(type="error", message=str(delta))
                return
            timing.setdefault("first_word", round(time.time() - t0, 1))
            yield line(type="delta", text=delta)
        timing["total"] = round(time.time() - t0, 1)
        yield line(type="done", sources=agent.sources(), timing=timing)
    finally:
        cancel.set()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("RB_AGENT_PORT", "8770")))


if __name__ == "__main__":
    main()
