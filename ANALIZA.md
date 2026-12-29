# Asystent ReleaseBoss z avatarem — analiza i stan prac

Stan na 28.12.2026. Prototyp w `/Users/bsp/dev/avatar`; jak uruchomić — `README.md`.

## 1. Cel

Lokalny asystent dla użytkowników ReleaseBoss (aplikacja dla Jira Cloud): zna system na podstawie instrukcji,
odpowiada własnymi słowami (nie czyta dokumentacji), rozmawia głosem i ma animowanego avatara. Wszystko działa
na komputerze użytkownika, bez chmury. Docelowo: wielojęzyczność.

## 2. Sprzęt i jego konsekwencje

Apple M4, 24 GB RAM.

- Model językowy w klasie 7–14B (kwantyzacja Q4, ok. 5–9 GB); większe nie zmieszczą się obok rozpoznawania
  i syntezy mowy.
- Neuronowe generowanie wideo twarzy (SadTalker, MuseTalk, LivePortrait) wymaga GPU NVIDIA — odpada; avatary są
  renderowane w przeglądarce (SVG, three.js/WebGL).
- Wczytywanie kontekstu przez model: ok. 190 tokenów/s — to główne źródło opóźnień (sekcja 5).

## 3. Architektura

```
mikrofon ─► Whisper (MLX) ─► serwer (FastAPI, WebSocket)
                              │ 1. wyszukanie sekcji instrukcji (wektory bge-m3 + słowa kluczowe BM25)
                              │ 2. Qwen3 8B (Ollama) pisze odpowiedź ze znacznikami tonu zdań
                              │ 3. Piper syntezuje zdanie po zdaniu + czasy głosek (kształty ust)
                              ▼
                przeglądarka: avatar (robot 3D albo postać z portretu), napisy, zapis rozmowy
```

| Warstwa | Wybór | Uwagi |
|---|---|---|
| Model językowy | Qwen3 8B przez Ollamę | tryb bez „myślenia”; Bielik nie był jeszcze porównywany |
| Wektory | bge-m3 | wielojęzyczny |
| Mowa → tekst | Whisper large-v3-turbo (mlx-whisper) | podpowiedź słownictwa ReleaseBoss; pobierany raz, potem offline |
| Tekst → mowa | Piper, polskie głosy | ok. 0,1–0,5 s na zdanie |
| Avatary | three.js 0.187 (roboty 3D), MediaPipe Face Landmarker (postacie z portretu) | wszystko dołączone lokalnie w `web/vendor/` |

## 4. Wiedza z instrukcji

### Źródła

Instrukcja użytkownika w repo ReleaseBoss (`docs/`, po polsku):

| Folder | Pliki | Słowa |
|---|---|---|
| `szybki-start` | 21 | ok. 22 tys. |
| `instrukcja-pluginu` | 26 | ok. 104 tys. |
| `instrukcja-ustawien` | 38 | ok. 206 tys. |

Dokumentacja techniczna (EN) i analizy wewnętrzne są pominięte — opisują budowę systemu, nie jego użycie.
Razem ok. 330 tys. słów ≈ 700–800 tys. tokenów — za dużo, by model trzymał całość w kontekście (realnie ok. 30 tys.).

### Dlaczego wyszukiwanie + faza nauki, a nie dotrenowanie modelu

Dotrenowanie (fine-tuning) dobrze uczy stylu, słabo faktów: model myli szczegóły, każda zmiana instrukcji to
ponowne trenowanie, nie da się wskazać źródła. Wybrane podejście:

1. **Podział na sekcje** według nagłówków (z rolą odbiorcy z nagłówka YAML; bez ścieżek do kodu, komentarzy
   „do nagrania” i obrazków — opisy zrzutów zostają jako tekst).
2. **Faza nauki (lokalnie)**: dla każdej sekcji model pisze 3–5 pytań, jakie zadałby użytkownik, krótką odpowiedź
   i pojęcia. Przyrostowa (uczy tylko zmienionych sekcji). Notatki służą wyłącznie wyszukiwaniu — odpowiedź model
   pisze zawsze na podstawie oryginalnego tekstu sekcji.
3. **Wyszukiwanie hybrydowe**: wektory (pytania z nauki są poprzedzone nazwą rozdziału, żeby ogólne „co zrobić,
   gdy nie wychodzi?” nie pasowało do wszystkiego) + BM25 na słowach (rdzeń 6 liter na polską odmianę), łączone RRF.

### Stan nauki

- Szybki start + słowniczek: 145 sekcji (148 z krótkimi) — nauczone w całości.
- Tempo: ok. 22 s/sekcję przy 1 zapytaniu naraz, ok. 14 s/sekcję przy 3 równoległych.
- Pełna instrukcja: ok. 2400 sekcji ≈ 9–10 h (na noc) — **jeszcze nie uruchomiona**.

### Trafność wyszukiwania (26 pytań testowych, `agent/pytania_testowe.json`)

| Wyszukiwanie | Trafienie na 1. miejscu | W pierwszych 4 (tyle dostaje model) | MRR |
|---|---|---|---|
| tylko wektory | 54% | 88% | 0,69 |
| tylko słowa (BM25) | 54% | 88% | 0,70 |
| **oba (używane)** | **62%** | **96%** | **0,77** |

Pomiar: `uv run python -m agent.evaluate --details`.

### Jakość odpowiedzi — wnioski

- Gdy wyszukiwanie chybi, model 8B dopowiada (zmyślał np. „krok 7 kreatora”). Wyszukiwanie hybrydowe naprawiło
  wszystkie zaobserwowane przypadki tego typu.
- Pytający nie ma instrukcji: odpowiedzi nie mogą odwoływać się do numerów kroków ani rozdziałów. Rozwiązanie:
  zasada w instrukcji systemowej + **mapa aplikacji** (`agent/mapa_aplikacji.md`: wejście, nagłówek, menu Ustawień,
  zakładki wydania) — agent prowadzi nazwami z ekranu. Mapę trzeba aktualizować po zmianach w menu aplikacji.
- Przykłady po poprawkach: „przejście na produkcję zatwierdza QA” → szablon etapów, kolumna „Role zatwierdzające”;
  „przycisk Zapisz szary” → brak szablonu etapów — zgodnie z instrukcją.

## 5. Czas odpowiedzi

| Etap | Czas |
|---|---|
| Rozpoznanie mowy | < 1 s |
| Wyszukiwanie | ok. 0,05–1,6 s |
| Pierwsze słowo modelu | 5–9 s (instrukcja systemowa w pamięci podręcznej); 16–28 s „na zimno” |
| Synteza zdania | 0,1–0,5 s |

Przyczyna: wczytanie ok. 3 tys. tokenów (instrukcja + 4 sekcje) przy ok. 190 tokenów/s. Przy 3 równoległych
stanowiskach Ollamy każde osobno wczytuje instrukcję systemową — dla rozmowy lepsze jest 1 stanowisko, dla nauki 3.
Możliwe dalsze kroki: przełączanie liczby stanowisk, mniejszy model do rozmowy (Qwen3 4B), MLX zamiast Ollamy.

## 6. Głos

- **Polskie głosy Pipera**: tylko trzy — gosia (żeński), darkman, mc_speech. Ocena użytkownika: mc_speech brzmi
  najnaturalniej; gosia i darkman płasko.
- **Wymowa angielskich nazw**: słownik zapisu fonetycznego z odmianą (ReleaseBoss → „Rilisbos”, Jira → „Dżira”,
  Release Manager, GitHub, Go-live, fixVersion…) — `PRONUNCIATION` w `agent/speech.py`.
- **Intonacja z nastroju**: wysokość/tempo/głośność per nastrój (radość +5% wysokości, troska −3% i wolniej);
  wyższy głos bez zmiany tempa przez wolniejszą syntezę i szybsze odtwarzanie. Zmierzone: gosia ok. 214 Hz
  neutralnie, 226 Hz radośnie, 234 Hz przy zdziwieniu.
- **Efekt robota**: łagodny chorus + rozjaśnienie wysokich tonów (wcześniejsza modulacja i echo „brzęczały”).
- **Chatterbox Multilingual** (przetestowany): po polsku brzmi dobrze, ale różnica niewielka, a generowanie
  2–2,8 s na 1 s mowy (pierwsze słowo ok. 15 s, przerwy między zdaniami) — **odrzucony**, usunięty.

| Postać | Głos | Ustawienia |
|---|---|---|
| Erbi (robot) | mc_speech | tempo 94%, efekt robota 0,5 |
| Erka (robot) | gosia | tempo 92%, wysokość 104%, efekt 0,4 |
| Ola | gosia | żywsza melodia (noise 0,8) |
| Marek | mc_speech | wysokość 88%, tempo 95% (dojrzały głos; warianty do porównania: `/glosy/`) |
| Kuba | mc_speech | bez zmian |

Licencje poszczególnych głosów Pipera trzeba sprawdzić (karty modeli) przed użyciem komercyjnym.

## 7. Emocje

- Model oznacza ton zdań znacznikami (`[radośnie]`, `[z troską]`, `[stanowczo]`, `[pytająco]`, `[z namysłem]`,
  `[ze zdziwieniem]`, `[neutralnie]`), tylko przy zmianie tonu; serwer wycina je z tekstu i mowy, ton przechodzi
  na kolejne zdania. Bez znacznika — nastrój zgadywany z treści.
- Pierwsza wersja dawała „huśtawkę” emocji; pomogło opisanie, kiedy którego tonu używać, i neutralny jako domyślny.
- Nastrój steruje mimiką (płynne przejścia), kolorem diod robota i intonacją głosu.

## 8. Avatary — przebieg i wnioski

| Etap | Ocena użytkownika | Wniosek |
|---|---|---|
| Postacie 2D (SVG) | „nie do końca się podobają” | płaskie |
| Robot Erbi 2D, potem 3D (three.js), wariant grafitowy Erka | **najlepiej oceniany** | kształt z ikony ReleaseBoss, wizjer z diodami, szyja z trzech przewodów jak w logo, logo na piersi, rysujące się logo przy „myśleniu” |
| Postacie ze zdjęć (siatka MediaPipe) | „jak z horroru” | fotorealizm wzmacnia każdą deformację; oczy „pływały” (przesuwanie punktów wg głębi), zęby jak białe paski |
| Postacie rysowane na podstawie zdjęć | Kuba OK, Ola i Marek do poprawy → nowe portrety | ilustracja maskuje ruch siatki |

Zasady wypracowane dla postaci ludzkich:

- **Patrzą na rozmówcę**: od startu prosto, bez zerkania w bok; ruchy głowy ledwie widoczne (przechył ≤ ±0,8°).
- **Oczy się nie deformują**; mruganie to dorysowana powieka (kolor skóry z okolicy oka, cień przy fałdzie, linia
  rzęs), pojedyncze, co 3,5–6,5 s; powieki nie zmieniają się z nastrojem.
- **Usta**: otwarcie o połowę mniejsze niż w 2D, wnętrze ciepłe i ciemne, zęby ledwie zaznaczone pośrodku.
- **Portret**: na wprost, usta zamknięte, oczy otwarte (nie zmrużone uśmiechem), przyjazny, nowoczesny wygląd;
  jeden styl dla wszystkich. Najlepszy przepis: realistyczne zdjęcie (SDXL) → ilustracja (obraz na obraz, siła 0,78).
  Generowanie wprost z opisu stylu gubiło płeć i dodawało przypadkowe elementy.
- Portrety to wygenerowane twarze nieistniejących osób (brak kwestii zgody na wizerunek).

Wydajność: 61 kl./s; zmiana avatara 90–300 ms (moduły i portrety wczytywane z wyprzedzeniem, bez migania
zastępczego rysunku 2D).

## 9. Zasoby i licencje

| Zasób | Licencja / źródło |
|---|---|
| three.js 0.187.0 | MIT |
| MediaPipe Tasks Vision 1.3.0 + model punktów twarzy | Apache 2.0 |
| Stable Diffusion XL base 1.0 (portrety) | CreativeML OpenRAIL++-M |
| Whisper large-v3-turbo (MLX) | MIT |
| Qwen3 8B | Apache 2.0 |
| Głosy Pipera | do sprawdzenia per głos |

## 10. Otwarte kwestie i następne kroki

1. Akceptacja nowych portretów Oli i Marka oraz wybór głosu Marka (`/glosy/`, warianty A–D).
2. Nauka pełnej instrukcji (ok. 9–10 h) i pytania testowe obejmujące pełną instrukcję.
3. Porównanie Qwen3 8B z Bielikiem na pytaniach testowych.
4. Czas odpowiedzi: liczba stanowisk Ollamy (1 do rozmowy, 3 do nauki), ewentualnie mniejszy model.
5. Wielojęzyczność: Whisper i Qwen3 obsługują wiele języków; potrzebne głosy TTS per język i instrukcja per język.
6. Dodawanie postaci ze zdjęcia z poziomu aplikacji.
7. Porządki: nic nie jest jeszcze w gicie; model SDXL zajmuje 13 GB (do usunięcia po akceptacji postaci);
   `OLLAMA_NUM_PARALLEL=3` ustawione przez `launchctl setenv` znika po restarcie Maca.
