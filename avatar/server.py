"""Serwer rozmowy z avatarem: przeglądarka ↔ WebSocket ↔ Whisper → usługa agenta wiedzy → Piper.

    uv run python -m avatar.server       # http://127.0.0.1:8765

Odpowiedź jest syntezowana zdanie po zdaniu w trakcie generowania, więc avatar zaczyna mówić,
zanim model skończy pisać.
"""
import asyncio
import base64
import json
import logging
import os
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager

import httpx
import numpy as np
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

from .agent_client import AgentClient, AgentError
from .config import AVATARS, BASE, EMOTIONS, SPOKEN, WEB_DIR
from .speech import TagFilter, Voices, for_speech, split_mood, split_sentences, transcribe

log = logging.getLogger("rb-avatar")

voices = Voices()
stt = ThreadPoolExecutor(1)  # MLX: rozpoznawanie zawsze w tym samym wątku, jedno naraz


def warm_up() -> None:
    """Wczytuje modele mowy przy starcie, żeby pierwsze pytanie nie czekało na nie."""
    t0 = time.time()
    transcribe((np.random.default_rng(0).normal(0, 0.05, 16000) * 32767).astype(np.int16).tobytes())
    voices.synthesize("Gotowe.", AVATARS["erbi"]["voice"])
    log.info("Modele mowy wczytane w %.1f s", time.time() - t0)


@asynccontextmanager
async def lifespan(_: FastAPI):
    asyncio.get_running_loop().run_in_executor(stt, warm_up)
    yield


app = FastAPI(lifespan=lifespan)


@app.middleware("http")
async def no_cache(request, call_next):
    """Przeglądarka zawsze sprawdza, czy plik strony się zmienił — bez tego po zmianach trzeba Cmd+Shift+R."""
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-cache"
    return response


class Conversation:
    """Jedno połączenie: rozmowa z agentem wiedzy, wybrany avatar i bieżąca odpowiedź."""

    def __init__(self, socket: WebSocket):
        self.socket = socket
        self.agent = AgentClient(BASE, conversation=uuid.uuid4().hex)
        self.role: str | None = None
        self.avatar = AVATARS["erbi"]
        self.turn = 0
        self.seq = 0
        self.mood: str | None = None  # ton bieżącej odpowiedzi; zdanie bez znacznika mówione jest tym samym
        self.task: asyncio.Task | None = None
        self.preparing: asyncio.Task | None = None
        self.roles_sent = False

    async def send(self, **msg) -> None:
        await self.socket.send_text(json.dumps(msg, ensure_ascii=False))

    def configure(self, avatar: str | None, role: str | None) -> None:
        self.avatar = AVATARS.get(avatar or "", self.avatar)
        self.role = role or None
        if self.preparing:
            self.preparing.cancel()
        self.preparing = asyncio.create_task(self.prepare())

    @property
    def style(self) -> str:
        return "\n\n".join([SPOKEN, EMOTIONS, self.avatar["persona"]])

    async def prepare(self) -> None:
        """Pobiera role i rozgrzewa model, zanim padnie pytanie. Czeka na agenta, jeśli jeszcze nie działa."""
        while True:
            try:
                if not self.roles_sent:
                    await self.send(type="roles", roles=await self.agent.roles())
                    self.roles_sent = True
                await self.agent.warm(self.role, self.style)
                return
            except httpx.ConnectError:
                await asyncio.sleep(2)
            except Exception:
                log.exception("Nie udało się przygotować agenta")  # pytanie i tak go wczyta, tylko wolniej
                return

    def start(self, coro) -> None:
        """Nowa odpowiedź przerywa poprzednią (użytkownik wszedł w słowo)."""
        self.stop()
        self.turn += 1
        self.seq = 0
        self.mood = None
        self.task = asyncio.create_task(self._guarded(coro))

    def stop(self) -> None:
        if self.task and not self.task.done():
            self.task.cancel()  # zrywa też połączenie z agentem, więc model przestaje generować

    async def close(self) -> None:
        self.stop()
        if self.preparing:
            self.preparing.cancel()
        await self.agent.close()

    async def _guarded(self, coro) -> None:
        try:
            await coro
        except asyncio.CancelledError:
            raise
        except AgentError as e:
            log.warning("%s", e)
            await self.send(type="error", message=str(e))
        except Exception as e:
            log.exception("Błąd odpowiedzi")
            await self.send(type="error", message=str(e))

    async def say(self, sentence: str) -> None:
        mood, sentence = split_mood(sentence)
        mood = self.mood = mood or self.mood
        text = for_speech(sentence)
        if not text:
            return
        wav, visemes = await asyncio.to_thread(
            voices.synthesize, text, self.avatar["voice"], self.avatar.get("speed", 1.0),
            self.avatar.get("pitch", 1.0), mood, self.avatar.get("style"))
        await self.send(type="audio", turn=self.turn, seq=self.seq, text=sentence, visemes=visemes, mood=mood,
                        data=base64.b64encode(wav).decode())
        self.seq += 1

    async def greet(self) -> None:
        greeting = self.avatar["greeting"]
        await self.send(type="start", turn=self.turn)
        await self.send(type="delta", text=split_mood(greeting)[1])
        await self.say(greeting)
        await self.send(type="done", sources=[], timing={})

    async def answer(self, question: str | None = None, audio: bytes | None = None) -> None:
        loop = asyncio.get_running_loop()
        t0 = time.time()
        timing = {}
        if audio is not None:
            await self.send(type="state", state="transcribing")
            question = await loop.run_in_executor(stt, transcribe, audio)
            timing["rozpoznanie"] = round(time.time() - t0, 1)
            await self.send(type="transcript", text=question)
            if not question:
                await self.send(type="state", state="idle")
                return

        await self.send(type="state", state="thinking")
        await self.send(type="start", turn=self.turn)
        buffer = ""
        display = TagFilter()
        sources = []
        async for event in self.agent.ask(question, self.role, self.style):
            if event["type"] == "done":
                sources = event["sources"]
                continue
            delta = event["text"]
            timing.setdefault("pierwsze_slowo", round(time.time() - t0, 1))
            shown = display.feed(delta).replace("**", "")  # model czasem pogrubia nazwy mimo zakazu
            if shown:
                await self.send(type="delta", text=shown)
            sentences, buffer = split_sentences(buffer + delta)
            for sentence in sentences:
                await self.say(sentence)
                timing.setdefault("pierwszy_dzwiek", round(time.time() - t0, 1))
        if buffer.strip():
            await self.say(buffer.strip())
        timing["calosc"] = round(time.time() - t0, 1)
        await self.send(type="done", sources=sources, timing=timing)


@app.websocket("/ws")
async def conversation(socket: WebSocket) -> None:
    await socket.accept()
    conv = Conversation(socket)
    try:
        while True:
            msg = await socket.receive()
            if msg["type"] == "websocket.disconnect":
                break
            if msg.get("bytes"):
                conv.start(conv.answer(audio=msg["bytes"]))
                continue
            data = json.loads(msg["text"])
            match data.get("type"):
                case "config":
                    conv.configure(data.get("avatar"), data.get("role"))
                case "hello":
                    conv.start(conv.greet())
                case "ask":
                    conv.start(conv.answer(question=data["text"]))
                case "stop":
                    conv.stop()
    except WebSocketDisconnect:
        pass
    finally:
        await conv.close()


app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("RB_PORT", "8765")))


if __name__ == "__main__":
    main()
