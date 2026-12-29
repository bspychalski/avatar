"""Mowa: rozpoznawanie (Whisper przez MLX) i synteza (Piper), a także podział odpowiedzi na zdania."""
import io
import re
import wave
from functools import cache

import mlx_whisper
import numpy as np
from huggingface_hub import snapshot_download
from huggingface_hub.errors import LocalEntryNotFoundError
from piper_tts import PiperVoice, SynthesisConfig

from .config import VOICES_DIR, WHISPER_MODEL

SAMPLE_RATE = 16000  # przeglądarka wysyła PCM 16-bit mono 16 kHz

# Słownictwo podpowiadane Whisperowi, żeby poprawnie zapisywał nazwy z ReleaseBoss
VOCABULARY = ("ReleaseBoss, Jira, wydanie, fixVersion, Release Manager, środowisko, moduł, aplikacja, "
              "szablon etapów, akceptacja, commit, repozytorium Git, anomalie, wdrożenie, Go-live.")


@cache
def whisper_path() -> str:
    """Lokalna kopia modelu; z sieci tylko za pierwszym razem (bez sprawdzania wersji przy każdym pytaniu)."""
    try:
        return snapshot_download(WHISPER_MODEL, local_files_only=True)
    except LocalEntryNotFoundError:
        return snapshot_download(WHISPER_MODEL)


def transcribe(pcm16: bytes) -> str:
    audio = np.frombuffer(pcm16, dtype=np.int16).astype(np.float32) / 32768
    # Cisza i krótkie kliknięcia: Whisper „słyszy” w nich wtedy np. „Dziękuję za uwagę”
    if len(audio) < SAMPLE_RATE * 0.4 or np.sqrt(np.mean(audio ** 2)) < 0.005:
        return ""
    result = mlx_whisper.transcribe(audio, path_or_hf_repo=whisper_path(), language="pl",
                                    initial_prompt=VOCABULARY, condition_on_previous_text=False)
    return result["text"].strip()


# Głoska (IPA z espeak) → kształt ust: M zamknięte (m, b, p), F zęby na wardze, A/E/I/O/U samogłoski,
# S zaokrąglone z zębami (sz, ż, ś, ź), C pozostałe spółgłoski, X spoczynek (pauza)
VISEMES = {
    **dict.fromkeys("mbp", "M"), **dict.fromkeys("fv", "F"), "a": "A", **dict.fromkeys("ɛe", "E"),
    **dict.fromkeys("iɨj", "I"), **dict.fromkeys("ɔo", "O"), **dict.fromkeys("uw", "U"),
    **dict.fromkeys("ʃʒɕʑ", "S"),
}
ATTACH_NEXT = set("ˈˌ ")  # akcent i granica słowa należą do następnej głoski
ATTACH_PREV = set("ʲ̃ːˑ")  # zmiękczenie i nosowość wydłużają poprzednią


def viseme_track(alignments, sample_rate: int) -> list[list]:
    """[[początek w sekundach, kształt ust], …] dla odtwarzacza w przeglądarce."""
    track, t, carry = [], 0.0, None
    for a in alignments:
        if a.phoneme in ATTACH_NEXT:
            carry = t if carry is None else carry
        elif a.phoneme not in ATTACH_PREV:
            viseme = VISEMES.get(a.phoneme) or ("C" if a.phoneme.isalpha() else "X")
            if not track or track[-1][1] != viseme:
                track.append([round(t if carry is None else carry, 3), viseme])
            carry = None
        t += float(a.num_samples) / sample_rate
    if track and track[-1][1] != "X":
        track.append([round(t, 3), "X"])
    return track


# Intonacja z nastroju zdania: (wysokość, tempo, głośność). Piper nie ma emocji, ale wyższy i szybszy głos
# brzmi radośniej, niższy, wolniejszy i cichszy — z troską
PROSODY = {
    "happy": (1.05, 1.06, 1.0),
    "concerned": (0.97, 0.92, 0.9),
    "asking": (1.03, 1.0, 1.0),
    "serious": (0.97, 0.95, 1.0),
    "thinking": (0.98, 0.92, 0.95),
    "surprised": (1.06, 1.04, 1.0),
}


class Voices:
    def __init__(self):
        self._loaded: dict[str, PiperVoice] = {}

    def synthesize(self, text: str, voice: str, speed: float = 1.0, pitch: float = 1.0, mood: str | None = None,
                   style: dict | None = None) -> tuple[bytes, list[list] | None]:
        """Zdanie → (WAV, kształty ust w czasie). `style` to parametry Pipera, np. noise_scale (zmienność
        melodii) i noise_w_scale (zmienność rytmu). Kształtów ust nie ma dla głosu bez czasów głosek
        (patch: python -m piper_tts.patch_voice_with_alignment <model>.onnx)."""
        if voice not in self._loaded:
            self._loaded[voice] = PiperVoice.load(VOICES_DIR / f"pl_PL-{voice}-medium.onnx")
        model = self._loaded[voice]
        mood_pitch, tempo, volume = PROSODY.get(mood or "", (1.0, 1.0, 1.0))
        pitch *= mood_pitch
        # Wyższy głos bez zmiany tempa: synteza wolniejsza o tyle, o ile szybciej zostanie odtworzona
        rate = round(model.config.sample_rate * pitch)
        config = SynthesisConfig(length_scale=pitch / (speed * tempo), volume=volume, **(style or {}))
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav:
            wav.setnchannels(1)
            wav.setsampwidth(2)
            wav.setframerate(rate)
            alignments = model.synthesize_wav(text, wav, config, set_wav_format=False, include_alignments=True)
        track = viseme_track(alignments, rate) if alignments else None
        return buf.getvalue(), track


# Koniec zdania: kropka, wykrzyknik, pytajnik albo nowa linia — ale nie po skrócie („np.”, „m.in.”)
SENTENCE_END = re.compile(r"[.!?…]+(?=\s)|\n")
ABBREVIATION = re.compile(r"\b(np|m\.in|tzn|tzw|itd|itp|ok|tj|nr|zob|pkt|wg|r|godz|min|maks)\.$", re.I)
MIN_SENTENCE = 20


def split_sentences(buffer: str) -> tuple[list[str], str]:
    """Wycina z bufora gotowe zdania; zwraca (zdania, reszta do uzupełnienia)."""
    sentences, start = [], 0
    for m in SENTENCE_END.finditer(buffer):
        piece = buffer[start:m.end()].strip()
        if m.group() != "\n" and (len(piece) < MIN_SENTENCE or ABBREVIATION.search(piece)):
            continue
        if piece:
            sentences.append(piece)
        start = m.end()
    return sentences, buffer[start:]


# Angielskie nazwy czytane polskim głosem: zapis fonetyczny początku słowa, końcówka odmiany
# zostaje („w Jirze” → „w Dżirze”, „ReleaseBossa” → „Rilisbosa”). Nowe słowo sprawdzisz:
# PiperVoice.load(...).phonemize("Dżira")
PRONUNCIATION = [
    (r"release\s?boss", "Rilisbos"),
    (r"release\s+manager", "Rilis Menedżer"),
    (r"jir", "Dżir"),
    (r"github", "Githab"),
    (r"bitbucket", "Bitbaket"),
    (r"go-live", "Goł lajw"),
    (r"fix\s?version", "fiks werszyn"),
    (r"webhook", "łebhuk"),
    (r"confluence", "Konflułens"),
]
_PRONUNCIATION = [(re.compile(rf"\b{pattern}(\w*)", re.I), spoken) for pattern, spoken in PRONUNCIATION]


# Znacznik tonu zdania od modelu, np. „[z troską]” → nastrój avatara
MOOD_TAG = re.compile(r"\[([^\[\]\n]{1,30})\]\s*")
MOOD_WORDS = {"neutral": "neutral", "radoś": "happy", "trosk": "concerned", "pytaj": "asking",
              "stanow": "serious", "namysł": "thinking", "zdziw": "surprised"}


def split_mood(sentence: str) -> tuple[str | None, str]:
    """(nastrój z pierwszego znacznika albo None, zdanie bez znaczników)."""
    mood = None
    if m := MOOD_TAG.search(sentence):
        label = m.group(1).lower()
        mood = next((v for k, v in MOOD_WORDS.items() if k in label), None)
    return mood, MOOD_TAG.sub("", sentence).strip()


class TagFilter:
    """Usuwa znaczniki tonu ze strumienia tekstu; niedomknięty „[” czeka na resztę."""

    def __init__(self):
        self.pending = ""

    def feed(self, chunk: str) -> str:
        text = MOOD_TAG.sub("", self.pending + chunk)
        start = text.rfind("[")
        if start != -1 and "]" not in text[start:] and len(text) - start < 30:
            self.pending = text[start:]
            return text[:start]
        self.pending = ""
        return text


def for_speech(text: str) -> str:
    """Usuwa znaczniki tonu i Markdown, symbole, których syntezator nie przeczyta sensownie,
    i podmienia angielskie nazwy na zapis fonetyczny."""
    text = MOOD_TAG.sub("", text)
    text = re.sub(r"[*_`#>|]", "", text)
    text = re.sub(r"^\s*[-•]\s+", "", text, flags=re.M)
    text = text.replace("→", " do ").replace("›", ",")
    for pattern, spoken in _PRONUNCIATION:
        text = pattern.sub(lambda m: spoken + m.group(1).lower(), text)  # „JIRA” → „Dżira”
    return re.sub(r"\s+", " ", text).strip()
