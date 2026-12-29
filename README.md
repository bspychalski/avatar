# Agent wiedzy i avatar (lokalnie)

Dwie niezależne usługi, obie działają na tym komputerze:

| Usługa | Co robi | Adres |
|---|---|---|
| `agent/` — agent wiedzy | uczy się tekstów (np. dokumentacji) i odpowiada na pytania własnymi słowami; nie wie nic o głosie | http://127.0.0.1:8770 |
| `avatar/` — avatar | wygląd, głos, rozpoznawanie mowy, strona z rozmową; pytania przekazuje agentowi przez HTTP | http://127.0.0.1:8765 |

Teksty, o których rozmawia agent, opisują bazy wiedzy w `bazy/`. Pierwsza to `releaseboss` (instrukcja z `../repo/docs`).

## Uruchomienie

```bash
brew install ollama uv
brew services start ollama
ollama pull qwen3:8b && ollama pull bge-m3
uv sync

uv run python -m agent.server     # pierwszy terminal
uv run python -m avatar.server    # drugi terminal, potem otwórz http://127.0.0.1:8765
```

Kolejność startu nie ma znaczenia. Usługi mają osobne zależności; samą jedną zainstalujesz i uruchomisz tak:
`uv run --only-group agent python -m agent.server`.

## Agent wiedzy

| Krok | Polecenie | Wynik w `data/bazy/<id>/` |
|---|---|---|
| 1. Wczytanie tekstów | `uv run python -m agent.ingest` | `sections.jsonl` — sekcje rozdziałów |
| 2. Faza nauki | `uv run python -m agent.learn` | `notes.jsonl` — pytania użytkowników, odpowiedź, pojęcia dla każdej sekcji |
| 3. Indeks | `uv run python -m agent.index` | `index.npy` + `index.jsonl` — wektory bge-m3 |
| 4. Rozmowa w terminalu | `uv run python -m agent.chat [--rola admin] [--debug]` | |
| Trafność wyszukiwania | `uv run python -m agent.evaluate` | na pytaniach z `bazy/<id>/pytania_testowe.json` |

Każde polecenie przyjmuje `--baza <id>` (domyślnie `releaseboss` albo `RB_BAZA`). Faza nauki jest przyrostowa: po
zmianie tekstów uruchom kroki 1–3 ponownie — model uczy się tylko zmienionych sekcji. Można ją przerwać (Ctrl+C)
i wznowić. Działająca usługa sama wczyta nowy indeks.

Baza `releaseboss` obejmuje szybki start i słowniczek. Pełna instrukcja (ok. 2400 sekcji, kilka godzin nauki na M4):

```bash
export RB_DOC_FOLDERS=szybki-start,instrukcja-pluginu,instrukcja-ustawien
```

### Nowa baza wiedzy

Utwórz `bazy/<id>/baza.yaml` i wykonaj kroki 1–3 z `--baza <id>`. Teksty to pliki Markdown. Wymagane są trzy pola:

```yaml
nazwa: Mój system
wstep: Jesteś asystentem systemu Mój system. Rozmawiasz jak doświadczony konsultant.
zrodla:
  katalog: ../moj-system/docs   # względem katalogu projektu
  foldery: [.]                  # podfoldery; „.” to cały katalog
```

Opcjonalne: `zrodla.pliki` (pojedyncze pliki), `prowadzenie` (jak wskazywać drogę komuś, kto nie widzi dokumentacji),
`kontekst` (plik dołączany do każdej rozmowy, np. mapa ekranów `bazy/releaseboss/mapa_aplikacji.md` — aktualizuj ją po
zmianach w menu aplikacji), `role` (kim może być pytający) i `nauka` (opis tekstów dla fazy nauki). Wzór:
`bazy/releaseboss/baza.yaml`.

### API

| Zapytanie | Co robi |
|---|---|
| `GET /bases` | bazy wiedzy i ich role |
| `POST /ask` | `question`, opcjonalnie `base`, `role`, `style`, `conversation` → strumień wierszy JSON: `delta`…, `done` ze źródłami |
| `POST /warm` | wczytuje model z danym `base`, `role`, `style`, żeby pierwsze pytanie nie czekało |

`conversation` to dowolne id — agent pamięta wtedy poprzednie pytania. `style` to dodatkowe wskazówki dla modelu
(avatar przesyła w nim osobowość i zasady tonu). Zerwanie połączenia przerywa generowanie. Pełny opis: `/docs`.

```bash
curl -N http://127.0.0.1:8770/ask -H 'Content-Type: application/json' -d '{"question": "Jak dodać moduł?"}'
```

## Avatar

Mowa → tekst: Whisper large-v3-turbo (MLX, pobierany raz z HuggingFace). Tekst → mowa: Piper z polskimi głosami
w `data/voices/` (gosia — Erka, mc_speech — Erbi). Głosy pobierzesz i przygotujesz tak:

```bash
uv run python -m piper_tts.download_voices --download-dir data/voices pl_PL-gosia-medium pl_PL-darkman-medium pl_PL-mc_speech-medium
# czasy głosek, z których avatar układa usta (bez tego usta idą tylko za głośnością)
for v in gosia darkman mc_speech; do uv run --with onnx python -m piper_tts.patch_voice_with_alignment data/voices/pl_PL-$v-medium.onnx; done
```

| Plik | Co tam jest |
|---|---|
| `avatar/server.py` | WebSocket, rozmowa: odpowiedź zdanie po zdaniu z tonem (`[radośnie]`, `[z troską]`…) |
| `avatar/konfiguracja.yaml` | postacie (głos, osobowość, powitanie), styl odpowiedzi i zasady tonu, słownik wymowy angielskich nazw |
| `avatar/agent_client.py` | połączenie z agentem wiedzy — do podmiany, gdy avatar ma mówić odpowiedziami z innego źródła |
| `avatar/speech.py` | Whisper, Piper, kształty ust z głosek |
| `avatar/web/avatar.js` | avatary (`PRESETS`: roboty Erbi i Erka), kształty ust (`VISEMES`), nastroje (`MOODS`: mimika i kolor diod robota, `MOOD_RULES`: nastrój z treści, gdy model go nie oznaczył) |
| `avatar/web/avatar3d.js` | roboty w 3D (three.js): bryły, materiały, światło, „ekran” wizjera; bez WebGL zostaje wersja 2D z `avatar.js` |
| `avatar/web/vendor/three/` | three.js 0.187.0 (MIT) z dwoma dodatkami — lokalnie, bez internetu |
| `avatar/web/app.js` | mikrofon, kolejka zdań do odtworzenia, interfejs |

## Zmienne środowiskowe

| Usługa | Zmienne |
|---|---|
| agent | `RB_AGENT_PORT`, `RB_BAZA`, `RB_DOCS_DIR`, `RB_DOC_FOLDERS`, `RB_CHAT_MODEL`, `RB_LEARN_MODEL`, `RB_EMBED_MODEL`, `RB_LEARN_WORKERS`, `RB_KEEP_ALIVE` (jak długo modele zostają w pamięci, domyślnie `2h`), `RB_NUM_CTX` |
| avatar | `RB_PORT`, `RB_AGENT_URL` (adres agenta), `RB_BAZA` (o której bazie rozmawia), `RB_WHISPER_MODEL` |
