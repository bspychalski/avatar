"""Połączenie z usługą agenta wiedzy (agent/server.py). Jedyne miejsce, które zna jej API — żeby avatar mówił
odpowiedziami z innego źródła, wystarczy podmienić tę klasę."""
import json
from collections.abc import AsyncIterator

import httpx

from .config import AGENT_URL


class AgentError(Exception):
    """Błąd do pokazania użytkownikowi."""


class AgentClient:
    def __init__(self, base: str, conversation: str):
        self.base = base
        self.conversation = conversation
        # Pierwsze słowo może czekać na wczytanie modelu
        self.http = httpx.AsyncClient(base_url=AGENT_URL, timeout=httpx.Timeout(180, connect=3), trust_env=False)

    async def close(self) -> None:
        await self.http.aclose()

    async def roles(self) -> list[dict]:
        response = await self.http.get("/bases")
        response.raise_for_status()
        return next((b["roles"] for b in response.json() if b["id"] == self.base), [])

    async def warm(self, role: str | None, style: str) -> None:
        response = await self.http.post("/warm", json={"base": self.base, "role": role, "style": style})
        response.raise_for_status()

    async def ask(self, question: str, role: str | None, style: str) -> AsyncIterator[dict]:
        """Zdarzenia odpowiedzi: {"type": "delta", "text"}…, {"type": "done", "sources"}."""
        body = {"base": self.base, "role": role, "style": style, "question": question,
                "conversation": self.conversation}
        try:
            async with self.http.stream("POST", "/ask", json=body) as response:
                if response.is_error:
                    await response.aread()
                    raise AgentError(f"Agent wiedzy odrzucił pytanie: {response.text}")
                async for line in response.aiter_lines():
                    event = json.loads(line)
                    if event["type"] == "error":
                        raise AgentError(event["message"])
                    yield event
        except httpx.ConnectError as e:
            raise AgentError(f"Agent wiedzy nie odpowiada ({AGENT_URL}). "
                             "Uruchom go: uv run python -m agent.server") from e
        except httpx.TransportError as e:
            raise AgentError("Połączenie z agentem wiedzy zostało przerwane") from e
