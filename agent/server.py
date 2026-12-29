"""Serwer rozmowy z avatarem: przeglądarka ↔ WebSocket ↔ Whisper → agent → Piper.

    uv run python -m agent.server        # http://127.0.0.1:8765

Odpowiedź jest syntezowana zdanie po zdaniu w trakcie generowania, więc avatar zaczyna mówić,
zanim model skończy pisać.
"""
import asyncio
import base64
import json
import logging
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager

import numpy as np
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

from .chat import ROLES, Agent
from .config import ROOT
from .speech import TagFilter, Voices, for_speech, split_mood, split_sentences, transcribe

log = logging.getLogger("rb-agent")

# Wygląd avatarów jest w web/avatar.js; tu głos, osobowość i powitanie
AVATARS = {
    "erbi": {
        "voice": "mc_speech",
        "speed": 0.94,  # spokojniej — przyjaźniej w odbiorze
        "persona": "Masz na imię Erbi. Jesteś robotem, asystentem ReleaseBoss, i mówisz o sobie w rodzaju męskim. "
                   "Jesteś rzeczowy i życzliwy.",
        "greeting": "[radośnie] Cześć, jestem Erbi, robot ReleaseBoss. W czym mogę pomóc przy wydaniach?",
    },
    "erka": {
        "voice": "gosia",
        "speed": 0.92,
        "pitch": 1.04,
        "style": {"noise_scale": 0.8, "noise_w_scale": 1.0},  # żywsza melodia i rytm płaskiego głosu
        "persona": "Masz na imię Erka. Jesteś robotem, asystentką ReleaseBoss, i mówisz o sobie w rodzaju żeńskim. "
                   "Jesteś rzeczowa i życzliwa.",
        "greeting": "[radośnie] Cześć, tu Erka, asystentka ReleaseBoss. Pytaj o wydania, wdrożenia albo ustawienia.",
    },
    "ola": {
        "voice": "gosia",
        "style": {"noise_scale": 0.8, "noise_w_scale": 1.0},
        "persona": "Masz na imię Ola i mówisz o sobie w rodzaju żeńskim.",
        "greeting": "[radośnie] Cześć, jestem Ola, asystentka ReleaseBoss. O co chcesz zapytać?",
    },
    "marek": {
        "voice": "mc_speech",
        "pitch": 0.88,  # niżej i spokojniej — dojrzały głos (ten sam głos bazowy co Kuba, który jest młodszy)
        "speed": 0.95,
        "persona": "Masz na imię Marek i mówisz o sobie w rodzaju męskim.",
        "greeting": "[radośnie] Dzień dobry, tu Marek, asystent ReleaseBoss. W czym mogę pomóc?",
    },
    "kuba": {
        "voice": "mc_speech",
        "persona": "Masz na imię Kuba i mówisz o sobie w rodzaju męskim.",
        "greeting": "[radośnie] Hej, jestem Kuba. Pytaj śmiało o wydania, wdrożenia albo ustawienia ReleaseBoss.",
    },
}

voices = Voices()
stt = ThreadPoolExecutor(1)  # MLX: rozpoznawanie zawsze w tym samym wątku, jedno naraz


def warm_up() -> None:
    """Wczytuje modele przy starcie, żeby pierwsze pytanie nie czekało na nie."""
    t0 = time.time()
    transcribe((np.random.default_rng(0).normal(0, 0.05, 16000) * 32767).astype(np.int16).tobytes())
    voices.synthesize("Gotowe.", AVATARS["erbi"]["voice"])
    agent = Agent(spoken=True)
    agent.knowledge.search(["wydanie"], 1)  # bge-m3
    agent.configure(None, spoken=True, persona=AVATARS["erbi"]["persona"], emotions=True)
    agent.warm()
    log.info("Modele wczytane w %.1f s", time.time() - t0)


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
    """Jedno połączenie: agent z historią rozmowy, wybrany avatar i bieżąca odpowiedź."""

    def __init__(self, socket: WebSocket):
        self.socket = socket
        self.agent = Agent(spoken=True)
        self.avatar = AVATARS["erbi"]
        self.turn = 0
        self.seq = 0
        self.mood: str | None = None  # ton bieżącej odpowiedzi; zdanie bez znacznika mówione jest tym samym
        self.task: asyncio.Task | None = None
        self.warming: asyncio.Task | None = None
        self.cancel = threading.Event()
        self.configure("erbi", None)

    async def send(self, **msg) -> None:
        await self.socket.send_text(json.dumps(msg, ensure_ascii=False))

    def configure(self, avatar: str | None, role: str | None) -> None:
        self.avatar = AVATARS.get(avatar or "", self.avatar)
        self.agent.configure(role if role in ROLES else None, spoken=True, persona=self.avatar["persona"],
                             emotions=True)

    async def warm(self) -> None:
        try:
            await asyncio.to_thread(self.agent.warm)
        except Exception:
            log.exception("Nie udało się rozgrzać modelu")  # pytanie i tak go wczyta, tylko wolniej

    def start(self, coro) -> None:
        """Nowa odpowiedź przerywa poprzednią (użytkownik wszedł w słowo)."""
        self.stop()
        self.cancel = threading.Event()
        self.turn += 1
        self.seq = 0
        self.mood = None
        self.task = asyncio.create_task(self._guarded(coro))

    def stop(self) -> None:
        self.cancel.set()
        if self.task and not self.task.done():
            self.task.cancel()

    async def _guarded(self, coro) -> None:
        try:
            await coro
        except asyncio.CancelledError:
            raise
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
        queue: asyncio.Queue = asyncio.Queue()
        cancel = self.cancel

        def produce() -> None:
            stream = self.agent.stream(question)
            try:
                for delta in stream:
                    if cancel.is_set():
                        break
                    loop.call_soon_threadsafe(queue.put_nowait, delta)
            except Exception as e:
                loop.call_soon_threadsafe(queue.put_nowait, e)
            finally:
                stream.close()  # zamyka strumień Ollamy, więc model przestaje generować
                loop.call_soon_threadsafe(queue.put_nowait, None)

        loop.run_in_executor(None, produce)
        buffer = ""
        display = TagFilter()
        while (delta := await queue.get()) is not None:
            if isinstance(delta, Exception):
                raise delta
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
        await self.send(type="done", sources=self.agent.sources(), timing=timing)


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
                    conv.warming = asyncio.create_task(conv.warm())
                case "hello":
                    conv.start(conv.greet())
                case "ask":
                    conv.start(conv.answer(question=data["text"]))
                case "stop":
                    conv.stop()
    except WebSocketDisconnect:
        pass
    finally:
        conv.stop()


app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("RB_PORT", "8765")))


if __name__ == "__main__":
    main()
