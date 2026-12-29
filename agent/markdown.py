"""Wczytanie rozdziału instrukcji ReleaseBoss i podział na sekcje."""
import hashlib
import re
from pathlib import Path

import yaml

FRONTMATTER = re.compile(r"\A---\n(.*?)\n---\n", re.S)
COMMENT = re.compile(r"<!--.*?-->", re.S)
IMAGE = re.compile(r"!\[([^\]]*)\]\([^)]*\)")
LINK = re.compile(r"\[([^\]]*)\]\([^)\s]+\)")
HEADING = re.compile(r"^(#{1,6})\s+(.+?)\s*#*$")

MAX_WORDS = 600    # dłuższe sekcje dzielimy na mniejsze kawałki
TABLE_WORDS = 250  # duże tabele (np. słowniczek) dzielimy na grupy wierszy z nagłówkiem


def words(text: str) -> int:
    return len(text.split())


def clean(text: str) -> str:
    """Usuwa komentarze, zamienia zrzuty na ich opis, a odnośniki na sam tekst."""
    text = COMMENT.sub("", text)
    text = IMAGE.sub(lambda m: f"(Zrzut ekranu: {m.group(1)})" if m.group(1) else "", text)
    text = LINK.sub(lambda m: "" if m.group(1) == "→" else m.group(1), text)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def split_at(text: str, level: int) -> list[tuple[str | None, str]]:
    """Dzieli tekst na nagłówkach poziomu `level`; zwraca [(nagłówek albo None, treść)]."""
    parts, heading, buf, fence = [], None, [], False
    for line in text.splitlines():
        if line.startswith("```"):
            fence = not fence
        m = None if fence else HEADING.match(line)
        if m and len(m.group(1)) <= level:
            parts.append((heading, "\n".join(buf)))
            heading = m.group(2) if len(m.group(1)) == level else None
            buf = []
        else:
            buf.append(line)
    parts.append((heading, "\n".join(buf)))
    return [(h, t.strip()) for h, t in parts if t.strip()]


def blocks(text: str) -> list[tuple[str, bool]]:
    """Akapity, listy i tabele; (treść, czy_osobny_kawałek). Duże tabele idą w grupach wierszy."""
    out = []
    for block in re.split(r"\n\s*\n", text):
        block = block.strip()
        if block.startswith("|") and words(block) > TABLE_WORDS:
            lines = block.splitlines()
            header, group = lines[:2], []
            for row in lines[2:]:
                if group and words("\n".join(group + [row])) > TABLE_WORDS:
                    out.append(("\n".join(header + group), True))
                    group = []
                group.append(row)
            if group:
                out.append(("\n".join(header + group), True))
        elif block:
            out.append((block, False))
    return out


def chunk(text: str) -> list[str]:
    if words(text) <= MAX_WORDS:
        return [text]
    parts, cur = [], []
    for block, standalone in blocks(text):
        if cur and (standalone or words("\n\n".join(cur + [block])) > MAX_WORDS):
            parts.append("\n\n".join(cur))
            cur = []
        if standalone:
            parts.append(block)
        else:
            cur.append(block)
    if cur:
        parts.append("\n\n".join(cur))
    return parts


def doc_sections(path: Path, docs_dir: Path) -> list[dict]:
    raw = path.read_text(encoding="utf-8")
    meta = {}
    if m := FRONTMATTER.match(raw):
        meta = yaml.safe_load(m.group(1)) or {}
        raw = raw[m.end():]
    rel = path.relative_to(docs_dir).as_posix()
    title = meta.get("tytul") or path.stem
    out = []
    for heading, text in split_at(clean(raw), 2):
        subs = split_at(text, 3) if words(text) > MAX_WORDS else [(None, text)]
        for sub, subtext in subs:
            trail = [title] + [h for h in (heading, sub) if h]
            for piece in chunk(subtext):
                out.append({
                    "id": f"{meta.get('id', path.stem)}#{len(out)}",
                    "doc": rel,
                    "title": title,
                    "path": " › ".join(trail),
                    "role": [str(r) for r in meta.get("role") or []],
                    "text": piece,
                    "words": words(piece),
                    "hash": hashlib.sha1(f"{' › '.join(trail)}\n{piece}".encode()).hexdigest(),
                })
    return out
