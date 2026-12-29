# Agent ReleaseBoss (lokalny)

Agent, który uczy się systemu ReleaseBoss z instrukcji (`../repo/docs`) i odpowiada na pytania własnymi
słowami. Wszystko działa lokalnie: modele przez [Ollama](https://ollama.com), dane w `data/`.

## Wymagania

```bash
brew install ollama uv
brew services start ollama
ollama pull qwen3:8b && ollama pull bge-m3
uv sync
```

## Przebieg

| Krok | Polecenie | Wynik |
|---|---|---|
| 1. Wczytanie instrukcji | `uv run python -m agent.ingest` | `data/sections.jsonl` — sekcje rozdziałów |
| 2. Faza nauki | `uv run python -m agent.learn` | `data/notes.jsonl` — pytania użytkowników, odpowiedź, pojęcia dla każdej sekcji |
| 3. Indeks | `uv run python -m agent.index` | `data/index.npy` + `index.jsonl` — wektory bge-m3 |
| 4. Rozmowa | `uv run python -m agent.chat [--rola admin\|rm\|zespol] [--debug]` | odpowiedzi w terminalu |

Faza nauki jest przyrostowa: po zmianie instrukcji uruchom kroki 1–3 ponownie — model uczy się tylko
zmienionych sekcji. Można ją przerwać (Ctrl+C) i wznowić.

Domyślnie agent uczy się tylko szybkiego startu i słowniczka. Pełna instrukcja (ok. 2400 sekcji, kilka godzin
nauki na M4):

```bash
export RB_DOC_FOLDERS=szybki-start,instrukcja-pluginu,instrukcja-ustawien
```

Inne zmienne: `RB_DOCS_DIR`, `RB_CHAT_MODEL`, `RB_LEARN_MODEL`, `RB_EMBED_MODEL`, `RB_KEEP_ALIVE` (jak długo
modele zostają w pamięci, domyślnie `2h`), `RB_NUM_CTX` (zob. `agent/config.py`).

## Rozmowa z avatarem (przeglądarka)

```bash
uv run python -m agent.server     # http://127.0.0.1:8765
```

Mowa → tekst: Whisper large-v3-turbo (MLX, pobierany raz z HuggingFace). Tekst → mowa: Piper z polskimi głosami
w `data/voices/` (gosia — Ola, darkman — Marek, mc_speech — Kuba). Głosy pobierzesz i przygotujesz tak:

```bash
uv run python -m piper_tts.download_voices --download-dir data/voices pl_PL-gosia-medium pl_PL-darkman-medium pl_PL-mc_speech-medium
# czasy głosek, z których avatar układa usta (bez tego usta idą tylko za głośnością)
for v in gosia darkman mc_speech; do uv run --with onnx python -m piper_tts.patch_voice_with_alignment data/voices/pl_PL-$v-medium.onnx; done
```

| Plik | Co tam jest |
|---|---|
| `agent/server.py` | WebSocket, avatary (głos, osobowość, powitanie), odpowiedź zdanie po zdaniu z tonem (`[radośnie]`, `[z troską]`…) |
| `agent/chat.py` | instrukcje dla modelu, w tym `EMOTIONS` — kiedy jakiego tonu używać |
| `agent/speech.py` | Whisper, Piper, kształty ust z głosek, słownik wymowy angielskich nazw (`PRONUNCIATION`) |
| `agent/mapa_aplikacji.md` | mapa ekranów ReleaseBoss dla agenta — zaktualizuj po zmianach w menu aplikacji |
| `web/avatar.js` | avatary (`PRESETS`: robot Erbi i postacie), kształty ust (`VISEMES`), nastroje (`MOODS`: mimika i kolor diod robota, `MOOD_RULES`: nastrój z treści, gdy model go nie oznaczył) |
| `web/avatar3d.js` | roboty w 3D (three.js): bryły, materiały, światło, „ekran” wizjera; bez WebGL zostaje wersja 2D z `avatar.js` |
| `web/avatarPhoto.js` | postacie ze zdjęcia: siatka twarzy MediaPipe obleczona zdjęciem, poruszana przez ten sam silnik (usta, powieki, brwi, głowa) |
| `web/avatars/` | obrazy postaci (`PRESETS[...].photo`): `*-ilustracja.jpg` — rysowane portrety (używane), `*.jpg` — zdjęcia, z których powstały. Wszystko wygenerowane lokalnie (Stable Diffusion XL), twarze nieistniejących osób. Najlepiej działa portret na wprost z zamkniętymi ustami |
| `web/vendor/three/` | three.js 0.187.0 (MIT) z dwoma dodatkami — lokalnie, bez internetu |
| `web/vendor/mediapipe/` | MediaPipe Tasks Vision 1.3.0 (Apache 2.0) z modelem punktów twarzy |
| `web/app.js` | mikrofon, kolejka zdań do odtworzenia, interfejs |
