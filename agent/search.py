"""Wyszukiwanie sekcji instrukcji: po znaczeniu (wektory bge-m3) i po słowach (BM25), wyniki łączone (RRF).

Wektory dobrze łapią pytania zadane innymi słowami niż w instrukcji, słowa — konkretne nazwy i pojęcia
(„zatwierdzić”, „produkcja”, „fixVersion”), których wektory czasem nie odróżniają od ogólnych wstępów.
"""
import math
import re
from collections import Counter

import numpy as np
import ollama

from .config import INDEX_FILE, INDEX_META_FILE, NOTES_FILE, SECTIONS_FILE, read_jsonl
from .index import embed

STOPWORDS = set("""
a aby ale albo bez by być czy co dla do gdy gdzie i ich jak jaki jaka jakie jest jeśli jeżeli już każdy kiedy
która które który lub ma mam mi mnie mogę może można mój na nad nie niż o od oraz po pod przez przy się są ta tak
tam te ten to tu tylko w we więc z za że żeby chcę muszę trzeba coś jako jego jej
""".split())
STEM = 6          # pierwsze litery słowa jako prosty rdzeń: „wydania”, „wydaniem”, „wydanie” → „wydani”
RRF_K = 60        # stała łączenia rankingów (reciprocal rank fusion)


def terms(text: str) -> list[str]:
    return [w[:STEM] for w in re.findall(r"\w+", text.lower()) if len(w) > 2 and w not in STOPWORDS]


class BM25:
    def __init__(self, docs: list[list[str]], k1: float = 1.5, b: float = 0.75):
        self.tf = [Counter(d) for d in docs]
        self.length = [len(d) for d in docs]
        self.avg = sum(self.length) / max(1, len(docs))
        df = Counter(t for tf in self.tf for t in tf)
        n = len(docs)
        self.idf = {t: math.log(1 + (n - c + 0.5) / (c + 0.5)) for t, c in df.items()}
        self.k1, self.b = k1, b

    def scores(self, query: list[str]) -> np.ndarray:
        out = np.zeros(len(self.tf))
        for t in set(query):
            idf = self.idf.get(t)
            if idf is None:
                continue
            for i, tf in enumerate(self.tf):
                if f := tf.get(t):
                    norm = self.k1 * (1 - self.b + self.b * self.length[i] / self.avg)
                    out[i] += idf * f * (self.k1 + 1) / (f + norm)
        return out


class Knowledge:
    def __init__(self, client: ollama.Client):
        self.client = client
        sections = read_jsonl(SECTIONS_FILE)
        self.sections = {s["id"]: s for s in sections}
        self.order = [s["id"] for s in sections]
        self.vectors = np.load(INDEX_FILE)
        self.owners = [m["id"] for m in read_jsonl(INDEX_META_FILE)]
        # Do wyszukiwania po słowach: treść sekcji, a z fazy nauki także pytania użytkowników i pojęcia
        notes = {n["hash"]: n for n in read_jsonl(NOTES_FILE)}
        docs = []
        for s in sections:
            note = notes.get(s["hash"], {})
            docs.append(terms(" ".join([s["path"], s["text"], *note.get("pytania", []), *note.get("pojecia", [])])))
        self.bm25 = BM25(docs)

    def search(self, queries: list[str], k: int, mode: str = "hybrid") -> list[tuple[dict, float]]:
        """Najlepsze `k` sekcji. mode: hybrid (oba rankingi), dense (tylko wektory), lexical (tylko słowa)."""
        dense: dict[str, float] = {}
        if mode != "lexical":
            # Wynik sekcji po znaczeniu to najwyższe podobieństwo jej wektorów do zapytań
            scores = (self.vectors @ embed(self.client, queries).T).max(axis=1)
            for owner, score in zip(self.owners, scores):
                dense[owner] = max(dense.get(owner, -1.0), float(score))
        lexical: dict[str, float] = {}
        if mode != "dense":
            scores = self.bm25.scores([t for q in queries for t in terms(q)])
            lexical = {sid: float(s) for sid, s in zip(self.order, scores) if s > 0}

        if mode == "hybrid":
            fused: dict[str, float] = {}
            for ranking in (dense, lexical):
                for rank, sid in enumerate(sorted(ranking, key=ranking.get, reverse=True), 1):
                    fused[sid] = fused.get(sid, 0.0) + 1 / (RRF_K + rank)
            final = fused
        else:
            final = dense or lexical
        top = sorted(final.items(), key=lambda x: -x[1])[:k]
        return [(self.sections[sid], score) for sid, score in top]
