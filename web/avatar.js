// Avatary rysowane w SVG i animowane w każdej klatce: robot Erbi i postacie ludzkie.
//
// Wspólny „silnik” (klasa Avatar) liczy stan: kształt ust z czasów głosek, nastrój (płynne przejścia między
// emocjami), mruganie, spojrzenie, obrót i przechył głowy, oddech. Wygląd rysuje „rig” — RobotRig albo HumanRig.
// Stany rozmowy: idle, listening, thinking, speaking.

const NS = "http://www.w3.org/2000/svg";
export const INK = "#15171E";
export const ORANGE = "#FF6B35";
export const CREAM = "#F5F4EF";

export const PRESETS = {
  // Roboty: obudowa (góra/dół gradientu), kontury, drobne detale (szwy, śruby, kratki), wizjer, akcent;
  // fx — siła „robotycznego” efektu głosu w przeglądarce (0 — czysty głos)
  erbi: { kind: "robot", name: "Erbi", shell: "#F7F6F1", shellShade: "#DEDAD0", line: INK, detail: INK, visor: "#0D0F14", visorRim: "#2B303D", accent: ORANGE, fx: 0.5 },
  erka: { kind: "robot", name: "Erka", shell: "#4E5461", shellShade: "#2B2F38", line: "#0E1015", detail: "#9AA0AE", visor: "#06070A", visorRim: "#6A7080", accent: ORANGE, fx: 0.4 },
  // Postacie ludzkie: zdjęcie (avatar ze zdjęcia w avatarPhoto.js); rysunek 2D, gdy zdjęcie się nie wczyta
  ola: {
    kind: "human", name: "Ola", photo: "avatars/ola-ilustracja.jpg", skin: "#F3CBAA", shade: "#DDA382", hair: "#3B2A22", hairLight: "#7A5442", hairStyle: "long",
    iris: "#4F7A94", outfit: "#2B2F3A", outfitLight: "#3C4252", shirt: CREAM, lanyard: ORANGE,
    lipUpper: "#B65F5B", lipLower: "#CF7C73", top: "blazer", lashes: true,
  },
  marek: {
    kind: "human", name: "Marek", photo: "avatars/marek-ilustracja.jpg", skin: "#E9B993", shade: "#CC9672", hair: "#2A2320", hairLight: "#55463E", hairStyle: "short",
    iris: "#5A4632", outfit: INK, outfitLight: "#272B36", shirt: "#FFFFFF", lanyard: ORANGE,
    lipUpper: "#A4605A", lipLower: "#BE7A70", top: "suit", beard: true,
  },
  kuba: {
    kind: "human", name: "Kuba", photo: "avatars/kuba-ilustracja.jpg", skin: "#C58C68", shade: "#A56E4F", hair: "#1D1A19", hairLight: "#45403D", hairStyle: "curly",
    iris: "#3A2A1F", outfit: ORANGE, outfitLight: "#FF8B5E", shirt: INK, lanyard: INK,
    lipUpper: "#8A524A", lipLower: "#A5665B", top: "hoodie", glasses: true,
  },
};

// Kształty ust: otwarcie, połowa szerokości, zaokrąglenie, widoczność zębów, zaciśnięcie warg, warga pod zębami
const VISEMES = {
  X: { open: 0, width: 18, round: 0, teeth: 0, press: 0, tuck: 0 },
  M: { open: 0, width: 17, round: 0.15, teeth: 0, press: 1, tuck: 0 },
  F: { open: 2.5, width: 18, round: 0, teeth: 1, press: 0, tuck: 1 },
  A: { open: 13, width: 19, round: 0.1, teeth: 0.6, press: 0, tuck: 0 },
  E: { open: 7.5, width: 22, round: 0, teeth: 0.9, press: 0, tuck: 0 },
  I: { open: 4, width: 23, round: 0, teeth: 1, press: 0, tuck: 0 },
  O: { open: 10, width: 13, round: 1, teeth: 0.2, press: 0, tuck: 0 },
  U: { open: 5, width: 10.5, round: 1, teeth: 0, press: 0, tuck: 0 },
  S: { open: 3.5, width: 14, round: 0.6, teeth: 1, press: 0, tuck: 0 },
  C: { open: 4, width: 18, round: 0, teeth: 0.8, press: 0, tuck: 0 },
};
const MOUTH_KEYS = ["open", "width", "round", "teeth", "press", "tuck"];

// Nastroje: parametry twarzy (uśmiech, uniesienie brwi, „zmartwienie” — wewnętrzne końce brwi w górę, powieki,
// wzruszenie ramion, przechył głowy, lekko otwarte usta) i kolor diod robota
const MOODS = {
  neutral: { smile: 2.5, brow: 0, inner: 0, lid: 0.14, shrug: 0, tilt: 0, jaw: 0, color: "#7FE7FF" },
  happy: { smile: 6, brow: 1.5, inner: 0, lid: 0.22, shrug: 0, tilt: 2, jaw: 0, color: "#8DF5C4" },
  concerned: { smile: 0, brow: 1.5, inner: 3.5, lid: 0.16, shrug: 0.8, tilt: -3, jaw: 0, color: "#8FB0FF" },
  asking: { smile: 2.5, brow: 4, inner: 0.5, lid: 0.06, shrug: 0, tilt: 4, jaw: 0, color: "#7FE7FF" },
  serious: { smile: 1.8, brow: -0.5, inner: -1.5, lid: 0.22, shrug: 0, tilt: 0, jaw: 0, color: "#FFC069" },
  thinking: { smile: 1, brow: 1, inner: 0.8, lid: 0.24, shrug: 0, tilt: -2.5, jaw: 0, color: "#BBA8FF" },
  surprised: { smile: 1.5, brow: 6, inner: 1, lid: 0, shrug: 0, tilt: -1.5, jaw: 3.5, color: "#E2FAFF" },
};
const MOOD_NAMES = Object.keys(MOODS);

// Gdy model nie oznaczył tonu zdania, nastrój zgadujemy z treści
const MOOD_RULES = [
  [/\b(niestety|nie wiem|nie mam|nie mogę|nie da się|nie znalazł|nie znam|brak)/i, "concerned"],
  [/\?\s*$/, "asking"],
  [/\b(uwaga|pamiętaj|ważne|nie wolno|ostrożnie|zablokuje|blokuje)/i, "serious"],
  [/^(cześć|hej|dzień dobry|witaj)|\b(świetnie|jasne|oczywiście|chętnie|gotowe|super)\b/i, "happy"],
  [/\b(o!|ojej|ciekawe|zaskakuj)/i, "surprised"],
];
export const moodFromText = (text) => MOOD_RULES.find(([re]) => re.test(text))?.[1] || "neutral";

const PIVOT = [200, 300]; // szyja — wokół niej przechyla się głowa

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, k) => a + (b - a) * k;
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const f = (n) => n.toFixed(2);
const rgb = (color) => color.match(/\w\w/g).map((h) => parseInt(h, 16));
const hex = (c) => "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));

export const LOGO_PATHS = ["M112 136 C178 136 205 184 262 256", "M112 376 C178 376 205 328 262 256", "M112 256 H262"];

// Znak ReleaseBoss: trzy ścieżki zbiegające się w jedno wydanie (src/resources/logo-icon.svg)
function logoMark(parent, x, y, size) {
  const g = el("g", { transform: `translate(${x} ${y}) scale(${size / 512})` }, parent);
  el("rect", { width: 512, height: 512, rx: 100, fill: CREAM }, g);
  const paths = el("g", { stroke: INK, "stroke-width": 56, "stroke-linecap": "round", "stroke-linejoin": "round", fill: "none" }, g);
  for (const d of LOGO_PATHS) el("path", { d }, paths);
  el("path", { d: "M288 256 H399", stroke: ORANGE, "stroke-width": 56, "stroke-linecap": "round" }, g);
  return g;
}

function svgRoot(host, label) {
  host.innerHTML = "";
  const svg = el("svg", { viewBox: "0 0 400 440", role: "img", "aria-label": `Avatar: ${label}` }, host);
  return [svg, el("defs", {}, svg)];
}

// ======================================================================================
// Silnik animacji
// ======================================================================================

export class Avatar {
  constructor(host) {
    this.host = host;
    this.state = "idle";
    this.analyser = null;
    this.micLevel = 0;
    this.track = null; // { visemes, start, index }
    this.mood = "neutral";
    this.moodUntil = 0;
    this.weights = Object.fromEntries(MOOD_NAMES.map((m) => [m, m === "neutral" ? 1 : 0]));
    this.v = { rot: 0, yaw: 0, pitch: 0, tx: 0, ty: 0, gx: 0, gy: 0, browL: 0, shrug: 0, ...MOODS.neutral, ...VISEMES.X };
    this.level = 0;
    this.blink = 0;
    this.breath = 0;
    this.dt = 0;
    this.t = 0;
    this.yawTarget = 0;
    this.gazeTarget = [0, 0];
    this.nod = 0;
    this.browPulse = 0;
    this.shrugPulse = 0;
    this.slowLevel = 0;
    this.blinkStart = -1;
    this.nextBlink = performance.now() + 1500;
    this.nextSaccade = 0;
    this.nextGlance = performance.now() + rand(4000, 8000);
    this.glanceUntil = 0;
    this.lastEmphasis = 0;
    this.userTalking = false;
    this.lastLoud = 0;
    this.lastNod = 0;
    this.time = performance.now();
    this.setPreset("erbi");
    setTimeout(() => this.preload(), 300);
    requestAnimationFrame((t) => this.frame(t));
  }

  // Roboty w 3D, postacie z portretu (WebGL). Do czasu wczytania zostaje poprzedni avatar (przygaszony) —
  // rysunek 2D tylko wtedy, gdy wersja docelowa się nie wczyta albo przeglądarka nie ma WebGL
  setPreset(id) {
    const preset = (this.preset = PRESETS[id] || PRESETS.erbi);
    const fallback = () => {
      this.rig?.dispose?.();
      this.rig = preset.kind === "robot" ? new RobotRig(this) : new HumanRig(this);
      this.rig.build();
    };
    const target = preset.kind === "robot" ? ["./avatar3d.js", "Robot3DRig"] : preset.photo ? ["./avatarPhoto.js", "PhotoRig"] : null;
    if (!target || !document.createElement("canvas").getContext("webgl2")) return fallback();
    this.host.classList.add("loading");
    import(target[0])
      .then(async (module) => {
        const rig = new module[target[1]](this);
        await rig.build();
        if (this.preset !== preset) return rig.dispose();
        this.rig?.dispose?.();
        this.rig = rig;
        rig.mount();
      })
      .catch((err) => {
        console.warn(`Avatar ${preset.name} bez WebGL/portretu, zostaje 2D:`, err);
        if (this.preset === preset) fallback();
      })
      .finally(() => {
        if (this.preset === preset) this.host.classList.remove("loading");
      });
  }

  // Wczytanie w tle modułów 3D i portretów (z wykryciem twarzy), żeby zmiana avatara była natychmiastowa
  preload() {
    const photos = Object.values(PRESETS).map((p) => p.photo).filter(Boolean);
    import("./avatar3d.js").catch(() => {});
    import("./avatarPhoto.js").then((m) => m.preloadFaces(photos)).catch(() => {});
  }

  // Postacie ludzkie patrzą na rozmówcę: bez zerkania w bok, ruchy głowy i oczu ledwie widoczne
  get calm() {
    return this.preset.kind === "human";
  }

  setState(state) {
    if (state === this.state) return;
    this.state = state;
    if (state === "thinking") {
      this.gazeTarget = this.calm ? [-0.6, -0.8] : [-4, -4.5];
      this.yawTarget = this.calm ? -0.04 : -0.3;
    }
    if (state === "listening") { this.gazeTarget = [0, 0]; this.yawTarget = 0; }
    if (state !== "speaking") this.track = null;
  }

  attachAnalyser(analyser) {
    this.analyser = analyser;
    this.timeData = new Float32Array(analyser.fftSize);
    this.freqData = new Uint8Array(analyser.frequencyBinCount);
  }

  // Początek zdania: kształty ust w czasie, nastrój (od modelu albo zgadnięty z treści), ruch głowy
  speak(text, visemes, startTime, mood) {
    this.track = visemes?.length ? { visemes, start: startTime, index: 0 } : null;
    this.setMood(mood || moodFromText(text), 2500);
    if (this.mood === "concerned" && /nie wiem|nie mam|nie znam/i.test(text)) this.shrugPulse = 1;
    if (this.mood === "asking" || this.mood === "surprised") this.browPulse = 1;
    this.yawTarget = this.calm ? rand(-0.04, 0.04) : rand(-0.22, 0.22);
    if (Math.random() < (this.calm ? 0.15 : 0.5)) this.blinkStart = performance.now();
    if (Math.random() < (this.calm ? 0.2 : 0.35) || this.mood === "happy") this.nod = this.calm ? 0.6 : 1;
  }

  // Krótka reakcja poza mową, np. zdziwienie, gdy nie udało się rozpoznać pytania
  react(mood, ms = 1800) {
    this.setMood(mood, ms);
    if (mood === "concerned") this.shrugPulse = 1;
    if (mood === "surprised") { this.browPulse = 1; this.blinkStart = performance.now(); }
  }

  setMood(mood, ms) {
    this.mood = MOODS[mood] ? mood : "neutral";
    this.moodUntil = performance.now() + ms;
  }

  // Kolor diod robota: mieszanka kolorów nastrojów według ich bieżących wag
  moodColor() {
    const c = [0, 0, 0];
    for (const m of MOOD_NAMES) rgb(MOODS[m].color).forEach((v, i) => (c[i] += v * this.weights[m]));
    return hex(c);
  }

  // Głośność i „jasność” dźwięku (przewaga wysokich tonów — przy braku wizemów odróżnia i/e od o/u)
  voice() {
    if (!this.analyser || this.state !== "speaking") return [0, 0.4];
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sum = 0;
    for (const s of this.timeData) sum += s * s;
    const level = clamp(Math.sqrt(sum / this.timeData.length) * 5.5, 0, 1);
    this.analyser.getByteFrequencyData(this.freqData);
    const hz = this.analyser.context.sampleRate / this.analyser.fftSize;
    const band = (lo, hi) => {
      let e = 0;
      for (let i = Math.floor(lo / hz); i <= Math.ceil(hi / hz); i++) e += this.freqData[i];
      return e;
    };
    const low = band(200, 1000), high = band(1600, 4200);
    return [level, high / (low + high + 1)];
  }

  mouthTarget(level, bright, jaw) {
    if (this.state !== "speaking") return { ...VISEMES.X, open: jaw, round: jaw > 0 ? 0.8 : 0, width: 18 - jaw };
    if (this.track && this.analyser) {
      // Usta układają się chwilę przed dźwiękiem
      const t = this.analyser.context.currentTime - this.track.start + 0.045;
      const { visemes } = this.track;
      while (this.track.index + 1 < visemes.length && visemes[this.track.index + 1][0] <= t) this.track.index++;
      const shape = t < 0 ? VISEMES.X : VISEMES[visemes[this.track.index][1]] || VISEMES.X;
      return { ...shape, open: shape.open * clamp(0.55 + level * 0.7, 0.55, 1.15) };
    }
    const open = Math.pow(level, 0.8) * 14;
    return { ...VISEMES.C, open, width: clamp(17 + (bright - 0.32) * 24 - open * 0.12, 12, 24), round: bright < 0.25 ? 0.6 : 0 };
  }

  frame(now) {
    const dt = Math.min(0.05, (now - this.time) / 1000);
    this.time = now;
    this.dt = dt;
    const t = (this.t = now / 1000);
    const v = this.v;
    const k = (speed) => 1 - Math.exp(-speed * dt); // wygładzanie niezależne od liczby klatek
    const wave = (freq, phase) => Math.sin(t * freq + phase);

    const [level, bright] = this.voice();
    this.level = level;
    const speaking = this.state === "speaking";

    // Nastrój: przy myśleniu „namysł”, po wygaśnięciu — neutralny; wagi przechodzą płynnie
    const target = this.state === "thinking" ? "thinking" : now < this.moodUntil ? this.mood : "neutral";
    for (const m of MOOD_NAMES) this.weights[m] = lerp(this.weights[m], m === target ? 1 : 0, k(4));
    const P = (key) => MOOD_NAMES.reduce((s, m) => s + this.weights[m] * MOODS[m][key], 0);

    // Akcent w mowie (nagły wzrost głośności) → skinienie albo uniesienie brwi
    this.slowLevel = lerp(this.slowLevel, level, k(3));
    if (speaking && level - this.slowLevel > 0.28 && now - this.lastEmphasis > 700) {
      this.lastEmphasis = now;
      if (Math.random() < 0.55) this.nod = 1; else this.browPulse = 0.8;
    }

    // Słuchanie: przytaknięcie w pauzie mówiącego
    if (this.state === "listening") {
      if (this.micLevel > 0.25) { this.userTalking = true; this.lastLoud = now; }
      if (this.userTalking && this.micLevel < 0.08 && now - this.lastLoud > 350 && now - this.lastNod > 1500) {
        this.nod = 0.7;
        this.lastNod = now;
        this.userTalking = false;
      }
    }

    // Zerknięcie w bok co kilka sekund: najpierw oczy, chwilę później głowa
    if (this.state === "idle" && !this.calm && now > this.nextGlance) {
      const side = Math.random() < 0.5 ? -1 : 1;
      this.gazeTarget = [side * 4, rand(-1.5, 1)];
      setTimeout(() => { if (this.state === "idle") this.yawTarget = side * 0.32; }, 160);
      this.glanceUntil = now + rand(900, 1700);
      this.nextGlance = now + rand(5000, 10000);
    }
    if (this.glanceUntil && now > this.glanceUntil) {
      this.glanceUntil = 0;
      this.gazeTarget = [0, 0];
      this.yawTarget = 0;
    }

    this.nod = Math.max(0, this.nod - dt * 2.6);
    this.browPulse = Math.max(0, this.browPulse - dt * 1.8);
    this.shrugPulse = Math.max(0, this.shrugPulse - dt * 1.4);

    // Cele ruchu głowy i twarzy. Postacie ludzkie: ruchy głowy o ponad połowę mniejsze, a powieki nie zmieniają
    // się z nastrojem (częściowo opadająca powieka wyglądała jak ruch oczu) — tylko mruganie
    const m = this.calm ? 0.4 : 1;
    this.breath = wave(1.5, 0) * 1.3;
    let rot = (wave(0.55, 0) * 1.3 + wave(1.25, 2) * 0.5 + P("tilt")) * m;
    let tx = wave(0.37, 1) * 1.5 * m, ty = this.breath * 0.6;
    let yaw = this.yawTarget + wave(0.45, 3) * (this.calm ? 0.01 : 0.05);
    let brow = P("brow"), browL = 0, lid = this.calm ? MOODS.neutral.lid : P("lid");
    if (speaking) {
      rot += wave(1.9, 1) * 2 * (0.4 + this.slowLevel) * m;
      yaw += wave(1.1, 0.5) * (this.calm ? 0.015 : 0.08) * (0.5 + this.slowLevel);
      brow += this.slowLevel * 2;
    } else if (this.state === "listening") {
      rot += 4.5 * m; ty -= 2.5 * m; brow += 1.5 + this.micLevel * 2;
      if (!this.calm) lid = 0.08;
    } else if (this.state === "thinking") {
      tx -= 2; browL = 3;
    }
    brow += this.browPulse * 4;
    const shrug = this.shrugPulse * P("shrug");

    v.rot = lerp(v.rot, rot, k(5));
    v.yaw = lerp(v.yaw, yaw, k(4));
    v.pitch = lerp(v.pitch, this.nod, k(12));
    v.tx = lerp(v.tx, tx, k(4));
    v.ty = lerp(v.ty, ty + shrug * 3, k(8));
    v.brow = lerp(v.brow, brow, k(9));
    v.inner = lerp(v.inner, P("inner"), k(7));
    v.browL = lerp(v.browL, browL, k(6));
    v.lid = lerp(v.lid, lid, k(6));
    v.smile = lerp(v.smile, P("smile") * (speaking ? 0.85 : 1), k(4));
    v.shrug = lerp(v.shrug, shrug, k(10));

    const mouth = this.mouthTarget(level, bright, P("jaw"));
    for (const key of MOUTH_KEYS) v[key] = lerp(v[key], mouth[key], k(mouth[key] > v[key] ? 32 : 22));

    // Ruchy oczu
    if (now > this.nextSaccade) {
      this.nextSaccade = now + rand(600, 2400);
      const g = this.calm ? 0.35 : 1; // drobne ruchy oczu; ludzie patrzą prawie nieruchomo na rozmówcę
      if (this.state !== "thinking" && !this.glanceUntil) this.gazeTarget = [rand(-1.6, 1.6) * g, rand(-1.1, 0.9) * g];
    }
    v.gx = lerp(v.gx, this.gazeTarget[0], k(25));
    v.gy = lerp(v.gy, this.gazeTarget[1], k(25));

    // Mruganie co 2–5,5 s, czasem podwójne (postacie ludzkie: spokojniej, co 3,5–6,5 s, pojedynczo)
    if (now > this.nextBlink) {
      this.blinkStart = now;
      this.nextBlink = now + (this.calm ? rand(3500, 6500) : Math.random() < 0.15 ? 260 : rand(2000, 5500));
    }
    const b = (now - this.blinkStart) / 160;
    this.blink = b >= 0 && b < 1 ? Math.sin(b * Math.PI) : 0;

    this.rig?.render(); // przy starcie strony avatar może się jeszcze wczytywać
    requestAnimationFrame((t2) => this.frame(t2));
  }

  headTransform() {
    const v = this.v;
    return `translate(${f(v.tx)} ${f(v.ty + v.pitch * 2.5)}) rotate(${f(v.rot)} ${PIVOT[0]} ${PIVOT[1]})`;
  }
}

// ======================================================================================
// Robot Erbi: głowa w kształcie ikony aplikacji, wizjer z diodami, szyja z trzech przewodów jak w logo
// ======================================================================================

export const ROBOT_EYES = [[166, 156], [234, 156]];
export const ROBOT_MOUTH_Y = 197;
const ROBOT_BARS = 11;
const CABLE_TOPS = [[174, 246], [200, 250], [226, 246]];
const COLLAR = [200, 328];

// Stan „ekranu” robota, wspólny dla wersji 2D i 3D (współrzędne wizjera z projektu 2D):
// oczy, pasek ust, logo przy myśleniu, jasność anteny, uszu i światła na piersi
export function robotScreen(a) {
  const v = a.v, w = a.weights, t = a.t;
  const speaking = a.state === "speaking", thinking = w.thinking;

  // Oczy: kształt z nastroju, mruganie, spojrzenie; przy myśleniu przygasają
  const width = 26 + w.surprised * 6 - w.concerned * 2;
  const height = 34 * (1 - 0.3 * w.serious - 0.15 * w.concerned - 0.35 * thinking + 0.22 * w.surprised)
    * (a.state === "listening" ? 1.08 : 1) * (1 - a.blink * 0.88);
  const slant = w.concerned * 6 - w.serious * 3.5 + thinking * 2;
  const eyes = ROBOT_EYES.map(([cx, cy], i) => {
    const ex = cx + v.gx * 1.8, ey = cy + v.gy * 1.6;
    const h = height * (i === 0 ? 1 + w.asking * 0.15 : 1 - w.asking * 0.12);
    return { shape: robotEyePath(ex, ey, width, h, w.happy), lid: robotLidPath(ex, ey, width, h, slant, i === 0 ? -1 : 1) };
  });

  // „Usta”: pasek diod — przy mowie wysokość z kształtu głoski, przy słuchaniu z mikrofonu,
  // w spoczynku linia wygięta uśmiechem albo troską
  const mid = (ROBOT_BARS - 1) / 2;
  const curve = (v.smile - 2) * 0.55;
  const bars = Array.from({ length: ROBOT_BARS }, (_, i) => {
    const d = Math.abs(i - mid);
    let h = 3;
    if (speaking) {
      const half = 1.5 + ((v.width - 9) / 14) * 3.5;
      const inside = clamp(half + 0.5 - d, 0, 1);
      const profile = v.round > 0.5 ? Math.max(0, 1 - (d / half) ** 2) : Math.max(0, 1 - (0.35 * d) / half);
      h = 3 + v.open * 1.7 * profile * inside * (0.85 + 0.15 * Math.sin(t * 23 + i * 1.7)) * (1 - v.press);
    } else if (a.state === "listening") {
      h = 3 + a.micLevel * 18 * (0.5 + 0.5 * Math.sin(t * 17 + i * 2.1)) * Math.max(0, 1 - d / 7);
    }
    h += w.surprised * Math.max(0, 6 - d * 2.5);
    return { x: 200 + (i - mid) * 7.4, y: ROBOT_MOUTH_Y - curve * (d / mid) ** 2 * 6, h };
  });

  // Znak ReleaseBoss rysuje się w kółko, gdy robot myśli: ile każdej ścieżki logo jest narysowane (0–1)
  const cycle = (t * 0.8) % 1.4;
  const fade = cycle > 1.15 ? clamp((1.4 - cycle) / 0.25, 0, 1) : 1;
  const logo = [0, 1, 2, 3].map((i) => clamp((cycle - (i < 3 ? i * 0.12 : 0.45)) / 0.4, 0, 1) * fade);

  return {
    color: a.moodColor(), eyes, eyeOpacity: 1 - thinking, bars, barOpacity: 1 - thinking * 0.7,
    cheeks: w.happy * 0.85, thinking, logo,
    antenna: thinking > 0.5 ? (Math.sin(t * 9) > 0 ? 1 : 0.25) : speaking ? 0.55 + a.level * 0.45 : 0.7 + Math.sin(t * 2) * 0.15,
    ears: a.state === "listening" ? 0.6 + a.micLevel * 0.4 : 0.55,
    chest: speaking ? 0.45 + a.level * 0.55 : 0.55 + Math.sin(t * 2) * 0.2,
  };
}

// Uszy kręcą się szybciej przy słuchaniu i myśleniu (stopnie na sekundę)
export const robotEarSpeed = (a) => ({ listening: 260, thinking: 180, speaking: 70 })[a.state] || 25;

// Oko z diod: zaokrąglony prostokąt; „radość” wygina dolną krawędź w górę (oczy jak ∩)
function robotEyePath(cx, cy, w, h, happy) {
  const x0 = cx - w / 2, x1 = cx + w / 2;
  const r = Math.min(w, h) * 0.42;
  const top = cy - h / 2, bottom = cy + h / 2;
  const topCtrl = top - happy * h * 0.35;
  const botCtrl = bottom + r * 0.8 - happy * h * 1.45;
  return `M${f(x0)} ${f(top + r)} Q${f(x0)} ${f(top)} ${f(x0 + r)} ${f(top)} Q${f(cx)} ${f(topCtrl)} ${f(x1 - r)} ${f(top)} ` +
         `Q${f(x1)} ${f(top)} ${f(x1)} ${f(top + r)} L${f(x1)} ${f(bottom - r)} Q${f(cx)} ${f(botCtrl)} ${f(x0)} ${f(bottom - r)} Z`;
}

// Skośna „powieka” ścinająca górę oka: dodatni skos — ścięte zewnętrzne kąciki (troska),
// ujemny — wewnętrzne (stanowczość); dir: -1 lewe oko (wewnętrzny kącik po prawej), 1 prawe
function robotLidPath(cx, cy, w, h, slant, dir) {
  const top = cy - h / 2 - 2, outerX = cx + dir * (w / 2 + 6), innerX = cx - dir * (w / 2 + 6);
  const cutOuter = Math.max(0, slant) * 2.2, cutInner = Math.max(0, -slant) * 2.2;
  return `M${f(outerX)} ${f(top + cutOuter)} L${f(innerX)} ${f(top + cutInner)} L${f(innerX)} ${f(cy + h)} L${f(outerX)} ${f(cy + h)} Z`;
}

class RobotRig {
  constructor(avatar) {
    this.a = avatar;
    this.earAngle = 0;
  }

  build() {
    const p = this.a.preset;
    const [svg, defs] = svgRoot(this.a.host, p.name);

    const glow = el("filter", { id: "glow", x: "-60%", y: "-60%", width: "220%", height: "220%" }, defs);
    el("feGaussianBlur", { stdDeviation: 3.2, result: "blur" }, glow);
    const merge = el("feMerge", {}, glow);
    el("feMergeNode", { in: "blur" }, merge);
    el("feMergeNode", { in: "SourceGraphic" }, merge);
    const shellGrad = el("linearGradient", { id: "shell-grad", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: "0", "stop-color": p.shell }, shellGrad);
    el("stop", { offset: "1", "stop-color": p.shellShade }, shellGrad);
    const visorGrad = el("linearGradient", { id: "visor-grad", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: "0", "stop-color": "#232835" }, visorGrad);
    el("stop", { offset: "1", "stop-color": p.visor }, visorGrad);
    const scan = el("pattern", { id: "scan", width: 4, height: 3, patternUnits: "userSpaceOnUse" }, defs);
    el("rect", { width: 4, height: 1, fill: "#FFFFFF", opacity: 0.06 }, scan);
    const visorClip = el("clipPath", { id: "visor-clip" }, defs);
    el("rect", { x: 124, y: 108, width: 152, height: 118, rx: 34 }, visorClip);

    el("circle", { cx: 200, cy: 230, r: 178, fill: CREAM }, svg);

    // Tułów: przewody szyi, ramiona, korpus z płytką z logo
    this.body = el("g", {}, svg);
    this.cables = CABLE_TOPS.map(() => el("path", { fill: "none", stroke: p.line, "stroke-width": 9, "stroke-linecap": "round" }, this.body));
    this.cableShine = CABLE_TOPS.map(() => el("path", { fill: "none", stroke: "#4A5060", "stroke-width": 2.5, "stroke-linecap": "round", transform: "translate(-2 0)" }, this.body));
    for (const [x, dir] of [[84, -1], [316, 1]]) {
      el("path", { d: `M${x + dir * 6} 412 L${x + dir * 14} 440`, stroke: p.line, "stroke-width": 18, "stroke-linecap": "round" }, this.body);
      el("circle", { cx: x, cy: 386, r: 25, fill: p.line }, this.body);
      el("circle", { cx: x, cy: 386, r: 13, fill: "none", stroke: p.accent, "stroke-width": 4 }, this.body);
    }
    el("path", { d: "M62 440 C64 382 104 340 156 333 L244 333 C296 340 336 382 338 440 Z", fill: "url(#shell-grad)", stroke: p.line, "stroke-width": 5, "stroke-linejoin": "round" }, this.body);
    for (const x of [112, 270]) {
      for (const y of [392, 403, 414]) el("path", { d: `M${x} ${y} h18`, stroke: p.detail, "stroke-width": 3, "stroke-linecap": "round", opacity: 0.35 }, this.body);
    }
    // Płytka z logo ReleaseBoss; pomarańczowa kreska z logo świeci w rytm mowy
    el("rect", { x: 160, y: 352, width: 80, height: 80, rx: 17, fill: p.line }, this.body);
    logoMark(this.body, 163, 355, 74);
    const s = 74 / 512;
    this.chestLight = el("path", { d: `M${f(163 + 288 * s)} ${f(355 + 256 * s)} H${f(163 + 399 * s)}`, stroke: p.accent, "stroke-width": f(56 * s), "stroke-linecap": "round", filter: "url(#glow)" }, this.body);
    el("ellipse", { cx: COLLAR[0], cy: COLLAR[1] + 3, rx: 42, ry: 11, fill: p.line }, this.body);
    el("ellipse", { cx: COLLAR[0], cy: COLLAR[1] + 1, rx: 30, ry: 4, fill: "#3A3F4C" }, this.body);

    // Głowa
    this.head = el("g", {}, svg);
    this.ears = el("g", {}, this.head);
    this.earRings = [];
    this.earDots = [];
    for (const x of [97, 303]) {
      el("circle", { cx: x, cy: 166, r: 22, fill: p.line }, this.ears);
      this.earRings.push(el("circle", { cx: x, cy: 166, r: 13, fill: "none", stroke: p.accent, "stroke-width": 3.5, "stroke-dasharray": "5 3.2" }, this.ears));
      this.earDots.push(el("circle", { cx: x, cy: 166, r: 4.5, filter: "url(#glow)" }, this.ears));
    }
    this.antenna = el("g", {}, this.head);
    el("path", { d: "M200 82 L200 48", stroke: p.line, "stroke-width": 4, "stroke-linecap": "round" }, this.antenna);
    el("rect", { x: 188, y: 76, width: 24, height: 9, rx: 4, fill: p.line }, this.antenna);
    this.antennaTip = el("circle", { cx: 200, cy: 44, r: 7.5, filter: "url(#glow)" }, this.antenna);

    el("rect", { x: 104, y: 80, width: 192, height: 172, rx: 48, fill: "url(#shell-grad)", stroke: p.line, "stroke-width": 5 }, this.head);
    el("path", { d: "M128 98 Q200 86 272 98", fill: "none", stroke: p.detail, "stroke-width": 2.5, opacity: 0.3 }, this.head);
    for (const x of [122, 278]) el("circle", { cx: x, cy: 236, r: 3, fill: p.detail, opacity: 0.45 }, this.head);

    // Wizjer z „ekranem”
    this.visor = el("g", {}, this.head);
    el("rect", { x: 124, y: 108, width: 152, height: 118, rx: 34, fill: "url(#visor-grad)", stroke: p.visorRim, "stroke-width": 3 }, this.visor);
    const screenClip = el("g", { "clip-path": "url(#visor-clip)" }, this.visor);
    this.screen = el("g", {}, screenClip);
    this.cheeks = [148, 252].map((x) => el("rect", { x: x - 8, y: ROBOT_MOUTH_Y - 14, width: 16, height: 6, rx: 3, fill: "#FF8FB1", filter: "url(#glow)" }, this.screen));
    this.eyes = ROBOT_EYES.map((_, i) => {
      const lid = el("clipPath", { id: `robot-lid-${i}` }, defs);
      const group = el("g", { filter: "url(#glow)" }, this.screen);
      return { lid: el("path", {}, lid), shape: el("path", { "clip-path": `url(#robot-lid-${i})` }, group), group };
    });
    this.bars = Array.from({ length: ROBOT_BARS }, () => el("rect", { width: 4.2, rx: 2, filter: "url(#glow)" }, this.screen));
    // „Myślenie”: znak ReleaseBoss rysuje się w wizjerze
    const scale = 0.19;
    this.thinkLogo = el("g", { transform: `translate(${f(200 - 256 * scale)} ${f(166 - 256 * scale)}) scale(${scale})`, fill: "none", "stroke-width": 44, "stroke-linecap": "round", filter: "url(#glow)" }, this.screen);
    this.thinkPaths = [...LOGO_PATHS, "M288 256 H399"].map((d, i) => el("path", { d, pathLength: 100, "stroke-dasharray": "100 100", stroke: i === 3 ? ORANGE : MOODS.thinking.color }, this.thinkLogo));
    el("rect", { x: 124, y: 108, width: 152, height: 118, fill: "url(#scan)" }, screenClip);
    el("path", { d: "M140 124 Q152 114 178 113", fill: "none", stroke: "#FFFFFF", "stroke-width": 6, "stroke-linecap": "round", opacity: 0.1 }, this.visor);
  }

  render() {
    const a = this.a, v = a.v, t = a.t;
    const speaking = a.state === "speaking";

    // Unoszenie się i ruch głowy; przy obrocie „ekran” przesuwa się bardziej niż obudowa
    this.body.setAttribute("transform", `translate(0 ${f(a.breath * 0.8 - v.shrug * 5)})`);
    this.head.setAttribute("transform", a.headTransform());
    this.ears.setAttribute("transform", `translate(${f(-v.yaw * 6)} 0)`);
    this.visor.setAttribute("transform", `translate(${f(v.yaw * 4)} ${f(v.pitch * 2)})`);
    this.screen.setAttribute("transform", `translate(${f(v.yaw * 6)} ${f(v.pitch * 1.5)})`);
    const sway = Math.sin(t * 2.3) * (speaking ? 3 : 1.2) - v.rot * 0.6;
    this.antenna.setAttribute("transform", `translate(${f(v.yaw * 3)} 0) rotate(${f(sway)} 200 82)`);

    // Przewody szyi: od głowy (z jej ruchem) do kołnierza
    const rad = (v.rot * Math.PI) / 180;
    const collarY = COLLAR[1] - a.breath * 0.8 + v.shrug * 5;
    CABLE_TOPS.forEach(([x, y], i) => {
      const dx = x - PIVOT[0], dy = y - PIVOT[1];
      const hx = PIVOT[0] + dx * Math.cos(rad) - dy * Math.sin(rad) + v.tx + v.yaw * 2;
      const hy = PIVOT[1] + dx * Math.sin(rad) + dy * Math.cos(rad) + v.ty + v.pitch * 2.5;
      const d = `M${f(hx)} ${f(hy)} C${f(hx)} ${f(hy + 38)} ${f(COLLAR[0] + (x - 200) * 0.25)} ${f(collarY - 26)} ` +
                `${f(COLLAR[0] + (x - 200) * 0.12)} ${f(collarY)}`;
      this.cables[i].setAttribute("d", d);
      this.cableShine[i].setAttribute("d", d);
    });

    const s = robotScreen(a);
    ROBOT_EYES.forEach((_, i) => {
      const eye = this.eyes[i];
      eye.shape.setAttribute("d", s.eyes[i].shape);
      eye.lid.setAttribute("d", s.eyes[i].lid);
      eye.shape.setAttribute("fill", s.color);
      eye.group.setAttribute("opacity", f(s.eyeOpacity));
    });
    this.cheeks.forEach((c) => c.setAttribute("opacity", f(s.cheeks)));
    s.bars.forEach(({ x, y, h }, i) => {
      const bar = this.bars[i];
      bar.setAttribute("x", f(x - 2.1));
      bar.setAttribute("y", f(y - h / 2));
      bar.setAttribute("height", f(h));
      bar.setAttribute("fill", s.color);
      bar.setAttribute("opacity", f(s.barOpacity));
    });
    this.thinkLogo.setAttribute("opacity", f(s.thinking));
    this.thinkPaths.forEach((path, i) => path.setAttribute("stroke-dashoffset", f(100 - s.logo[i] * 100)));

    // Uszy kręcą się szybciej przy słuchaniu i myśleniu; antena i uszy świecą kolorem nastroju
    this.earAngle = (this.earAngle + robotEarSpeed(a) * a.dt) % 360;
    this.earRings.forEach((ring, i) => ring.setAttribute("transform", `rotate(${f(i ? -this.earAngle : this.earAngle)} ${i ? 303 : 97} 166)`));
    this.antennaTip.setAttribute("fill", s.color);
    this.antennaTip.setAttribute("opacity", f(s.antenna));
    for (const dot of this.earDots) {
      dot.setAttribute("fill", s.color);
      dot.setAttribute("opacity", f(s.ears));
    }
    this.chestLight.setAttribute("opacity", f(s.chest));
  }
}

// ======================================================================================
// Postacie ludzkie
// ======================================================================================

const EYES = [[170, 200], [230, 200]];
const MOUTH = [200, 256];

const HAIR = {
  short: {
    front: "M128 202 C116 146 146 100 200 98 C256 96 286 142 272 204 L266 200 C265 172 256 154 240 146 " +
           "C226 158 192 158 170 148 C152 156 139 172 134 202 Z",
    shine: "M170 118 C188 108 210 106 230 112",
  },
  long: {
    back: "M122 208 C110 132 156 90 204 92 C256 94 294 136 280 214 C282 262 290 306 306 352 " +
          "L96 352 C112 306 120 262 122 208 Z",
    front: "M128 196 C124 134 164 100 206 100 C250 100 278 136 274 196 C266 166 248 144 222 134 " +
           "C206 154 172 164 142 168 C136 176 131 186 128 196 Z",
    locks: ["M127 184 C114 246 120 306 140 352 L156 352 C142 306 133 256 132 204 Z",
            "M273 184 C286 246 280 306 260 352 L244 352 C258 306 267 256 268 204 Z"],
    shine: "M168 128 C184 116 206 112 226 116",
  },
  curly: {
    front: "M128 196 C122 140 154 104 200 102 C246 100 280 140 272 196 C262 168 244 152 200 150 " +
           "C160 150 140 166 128 196 Z",
    curls: true,
  },
};

class HumanRig {
  constructor(avatar) {
    this.a = avatar;
  }

  build() {
    const p = this.a.preset;
    const shadeDark = mix(p.shade, "#000000", 0.2);
    const [svg, defs] = svgRoot(this.a.host, p.name);

    const faceGrad = el("radialGradient", { id: "face-grad", cx: "0.5", cy: "0.42", r: "0.62" }, defs);
    el("stop", { offset: "0.72", "stop-color": p.skin }, faceGrad);
    el("stop", { offset: "1", "stop-color": mix(p.skin, p.shade, 0.75) }, faceGrad);
    const clothGrad = el("linearGradient", { id: "cloth-grad", x1: "0", y1: "0", x2: "0", y2: "1" }, defs);
    el("stop", { offset: "0", "stop-color": p.outfitLight }, clothGrad);
    el("stop", { offset: "0.6", "stop-color": p.outfit }, clothGrad);
    const neckGrad = el("linearGradient", { id: "neck-grad", x1: "0", y1: "0", x2: "0", y2: "1" }, defs);
    el("stop", { offset: "0", "stop-color": shadeDark }, neckGrad);
    el("stop", { offset: "0.45", "stop-color": p.shade }, neckGrad);

    el("circle", { cx: 200, cy: 230, r: 178, fill: CREAM }, svg);

    // Tylne włosy: za tułowiem, ale ruszają się z głową
    this.headBack = el("g", {}, svg);
    if (HAIR[p.hairStyle].back) el("path", { d: HAIR[p.hairStyle].back, fill: p.hair }, this.headBack);

    // Tułów (oddycha, wzrusza ramionami)
    this.body = el("g", {}, svg);
    el("path", { d: "M176 258 L176 332 Q200 348 224 332 L224 258 Z", fill: "url(#neck-grad)" }, this.body);
    this.buildOutfit(p);
    el("path", { d: "M184 336 L252 378 M216 334 L266 376", stroke: p.lanyard, "stroke-width": 4, "stroke-linecap": "round" }, this.body);
    this.badge = el("g", {}, this.body);
    el("rect", { width: 50, height: 62, rx: 7, fill: "#FFFFFF", stroke: "rgba(0,0,0,.14)" }, this.badge);
    el("rect", { x: 21, y: -4, width: 8, height: 7, rx: 2, fill: "#9A9890" }, this.badge);
    logoMark(this.badge, 8, 8, 34);
    const label = el("text", { x: 25, y: 54, "text-anchor": "middle", "font-size": 6.6, "font-weight": 700, fill: INK, "font-family": "Verdana, sans-serif" }, this.badge);
    label.textContent = "ReleaseBoss";

    // Głowa: warstwy przesuwane przy obrocie w różnym stopniu
    this.head = el("g", {}, svg);
    this.ears = el("g", {}, this.head);
    if (p.hairStyle !== "long") {
      for (const x of [129, 271]) {
        el("ellipse", { cx: x, cy: 212, rx: 11, ry: 19, fill: p.shade }, this.ears);
        el("ellipse", { cx: x, cy: 213, rx: 5, ry: 10, fill: shadeDark, opacity: 0.35 }, this.ears);
      }
    }
    el("path", { d: "M176 266 Q200 314 224 266 L224 294 Q200 312 176 294 Z", fill: shadeDark, opacity: 0.45 }, this.head);
    this.face = el("path", { d: "M200 108 C252 108 274 150 274 200 C274 258 242 294 200 294 C158 294 126 258 126 200 C126 150 148 108 200 108 Z", fill: "url(#face-grad)" }, this.head);
    this.beard = el("g", {}, this.head);
    if (p.beard) {
      el("path", { d: "M134 222 C138 274 168 300 200 300 C232 300 262 274 266 222 C258 256 240 272 222 274 C214 266 186 266 178 274 C160 272 142 256 134 222 Z", fill: p.hair, opacity: 0.2 }, this.beard);
      el("path", { d: "M180 246 Q200 238 220 246 Q200 243 180 246 Z", fill: p.hair, opacity: 0.25 }, this.beard);
    }

    this.features = el("g", {}, this.head);
    this.cheeks = [152, 248].map((cx) => el("ellipse", { cx, cy: 236, rx: 15, ry: 8, fill: "#E8826F", opacity: 0.15 }, this.features));

    this.nose = el("g", {}, this.features);
    el("path", { d: "M197 204 C195 216 192 225 190 231", fill: "none", stroke: p.shade, "stroke-width": 2.2, "stroke-linecap": "round", opacity: 0.8 }, this.nose);
    el("path", { d: "M189 233 Q193 240 200 239 Q207 240 211 233", fill: "none", stroke: p.shade, "stroke-width": 2.4, "stroke-linecap": "round" }, this.nose);
    for (const cx of [194.5, 205.5]) el("ellipse", { cx, cy: 236.5, rx: 2.3, ry: 1.3, fill: shadeDark, opacity: 0.45 }, this.nose);
    el("ellipse", { cx: 201, cy: 226, rx: 2, ry: 5, fill: "#FFFFFF", opacity: 0.16 }, this.nose);

    this.buildMouth(p, defs);
    this.eyes = EYES.map(([cx, cy], i) => this.buildEye(p, defs, cx, cy, i));
    this.brows = EYES.map(() => el("path", { fill: "none", stroke: p.hair, "stroke-width": 5.5, "stroke-linecap": "round" }, this.features));

    if (p.glasses) {
      const gl = el("g", { fill: "rgba(255,255,255,.08)", stroke: INK, "stroke-width": 3 }, this.features);
      el("rect", { x: 148, y: 186, width: 44, height: 29, rx: 10 }, gl);
      el("rect", { x: 208, y: 186, width: 44, height: 29, rx: 10 }, gl);
      el("path", { d: "M192 197 Q200 191 208 197 M148 196 L130 192 M252 196 L270 192", fill: "none" }, gl);
      el("path", { d: "M156 208 L166 190 M216 208 L226 190", stroke: "#FFFFFF", "stroke-width": 2, opacity: 0.35 }, gl);
    }

    this.hairFront = el("g", {}, this.head);
    const hair = HAIR[p.hairStyle];
    for (const d of hair.locks || []) el("path", { d, fill: p.hair }, this.hairFront);
    el("path", { d: hair.front, fill: p.hair }, this.hairFront);
    if (hair.curls) {
      for (let a = 0; a <= 16; a++) {
        const t = Math.PI * (1.05 + (a / 16) * 0.9);
        const r = 76 + (a % 2) * 4;
        const cx = 200 + Math.cos(t) * r, cy = 196 + Math.sin(t) * (r + 14);
        el("circle", { cx, cy, r: 15 + (a % 3) * 2, fill: p.hair }, this.hairFront);
        if (a % 2) el("path", { d: `M${f(cx - 6)} ${f(cy - 4)} q6 -6 12 0`, fill: "none", stroke: p.hairLight, "stroke-width": 2, opacity: 0.6 }, this.hairFront);
      }
    }
    if (hair.shine) el("path", { d: hair.shine, fill: "none", stroke: p.hairLight, "stroke-width": 2.5, "stroke-linecap": "round", opacity: 0.45 }, this.hairFront);
  }

  buildOutfit(p) {
    const shoulders = "M26 440 C30 380 78 350 152 336 Q200 326 248 336 C322 350 370 380 374 440 Z";
    if (p.top === "hoodie") {
      el("path", { d: shoulders, fill: "url(#cloth-grad)" }, this.body);
      el("path", { d: "M140 344 C150 314 250 314 260 344 C246 332 154 332 140 344 Z", fill: mix(p.outfit, "#000000", 0.18) }, this.body);
      el("path", { d: "M176 336 Q200 330 224 336 L210 372 Q200 378 190 372 Z", fill: p.shirt }, this.body);
      el("path", { d: "M186 346 L182 394 M214 346 L218 394", stroke: CREAM, "stroke-width": 3, "stroke-linecap": "round" }, this.body);
      return;
    }
    el("path", { d: "M146 338 Q200 326 254 338 L246 440 L154 440 Z", fill: p.shirt }, this.body);
    el("path", { d: "M26 440 C30 380 78 350 152 336 L190 440 Z", fill: "url(#cloth-grad)" }, this.body);
    el("path", { d: "M374 440 C370 380 322 350 248 336 L210 440 Z", fill: "url(#cloth-grad)" }, this.body);
    el("path", { d: "M152 336 L186 404 L170 364 L138 348 Z", fill: p.outfitLight }, this.body);
    el("path", { d: "M248 336 L214 404 L230 364 L262 348 Z", fill: p.outfitLight }, this.body);
    if (p.top === "suit") {
      el("path", { d: "M170 332 L196 370 L182 333 Z", fill: p.shirt, stroke: "rgba(0,0,0,.12)" }, this.body);
      el("path", { d: "M230 332 L204 370 L218 333 Z", fill: p.shirt, stroke: "rgba(0,0,0,.12)" }, this.body);
      el("path", { d: "M193 360 L207 360 L210 368 L205 426 L200 434 L195 426 L190 368 Z", fill: "#2E3A55" }, this.body);
      el("path", { d: "M193 360 L207 360 L204 370 L196 370 Z", fill: "#3B4A6B" }, this.body);
    } else {
      el("path", { d: "M168 334 Q200 362 232 334", fill: "none", stroke: mix(p.shirt, "#000000", 0.12), "stroke-width": 2 }, this.body);
    }
  }

  buildEye(p, defs, cx, cy, i) {
    const almond = `M${cx - 13} ${cy + 0.5} C${cx - 9} ${cy - 8} ${cx + 8} ${cy - 9} ${cx + 13} ${cy - 1} ` +
                   `C${cx + 9} ${cy + 6.5} ${cx - 8} ${cy + 7.5} ${cx - 13} ${cy + 0.5} Z`;
    const clip = el("clipPath", { id: `eye-${i}` }, defs);
    el("path", { d: almond }, clip);
    const g = el("g", {}, this.features);
    el("path", { d: `M${cx - 12} ${cy - 11} Q${cx} ${cy - 17} ${cx + 12} ${cy - 11}`, fill: "none", stroke: p.shade, "stroke-width": 1.5, opacity: 0.7 }, g);
    el("path", { d: almond, fill: "#FBFAF7" }, g);
    const inner = el("g", { "clip-path": `url(#eye-${i})` }, g);
    const iris = el("g", {}, inner);
    el("circle", { cx, cy, r: 6.6, fill: p.iris, stroke: "rgba(0,0,0,.35)", "stroke-width": 1 }, iris);
    el("circle", { cx, cy, r: 3.1, fill: "#0E0F12" }, iris);
    el("circle", { cx: cx + 2.2, cy: cy - 2.3, r: 1.7, fill: "#FFFFFF" }, iris);
    el("circle", { cx: cx - 2, cy: cy + 2, r: 0.8, fill: "#FFFFFF", opacity: 0.7 }, iris);
    const lid = el("path", { fill: p.skin }, inner);
    const lash = el("path", { fill: "none", stroke: "#24191A", "stroke-width": p.lashes ? 3 : 2.4, "stroke-linecap": "round" }, g);
    el("path", { d: `M${cx - 10} ${cy + 6.5} Q${cx} ${cy + 9.5} ${cx + 10} ${cy + 5.5}`, fill: "none", stroke: p.shade, "stroke-width": 1.2, opacity: 0.6 }, g);
    return { cx, cy, iris, lid, lash, outer: i === 0 ? -1 : 1 };
  }

  buildMouth(p, defs) {
    const clip = el("clipPath", { id: "mouth-clip" }, defs);
    this.mouthClip = el("path", {}, clip);
    this.mouthOpening = el("path", { fill: "#4A1D24" }, this.features);
    const inner = el("g", { "clip-path": "url(#mouth-clip)" }, this.features);
    this.teethUpper = el("rect", { fill: "#FFFFFF" }, inner);
    this.teethLower = el("rect", { fill: "#F1EEE8" }, inner);
    this.tongue = el("ellipse", { fill: "#C4545E" }, inner);
    this.lipUpper = el("path", { fill: p.lipUpper }, this.features);
    this.lipLower = el("path", { fill: p.lipLower }, this.features);
    this.lipShine = el("ellipse", { fill: "#FFFFFF", opacity: 0.18 }, this.features);
    this.lipSeam = el("path", { fill: "none", stroke: mix(p.lipUpper, "#000000", 0.35), "stroke-width": 1.3, "stroke-linecap": "round" }, this.features);
  }

  render() {
    const a = this.a, v = a.v;
    this.body.setAttribute("transform", `translate(0 ${f(a.breath - v.shrug * 6)})`);
    this.badge.setAttribute("transform", `translate(236 ${f(372 + a.breath * 0.4)}) rotate(${f(-6 + v.rot * 0.4)} 25 0)`);
    const head = a.headTransform();
    this.head.setAttribute("transform", head);
    this.headBack.setAttribute("transform", `${head} translate(${f(-v.yaw * 3)} 0)`);
    // Obrót na boki: im bliżej przodu twarzy, tym większe przesunięcie
    this.ears.setAttribute("transform", `translate(${f(-v.yaw * 5)} 0)`);
    this.face.setAttribute("transform", `translate(${f(v.yaw * 1.5)} 0)`);
    this.beard.setAttribute("transform", `translate(${f(v.yaw * 3)} ${f(v.pitch * 1.5)})`);
    this.features.setAttribute("transform", `translate(${f(v.yaw * 8)} ${f(v.pitch * 4)})`);
    this.nose.setAttribute("transform", `translate(${f(v.yaw * 3)} 0)`);
    this.hairFront.setAttribute("transform", `translate(${f(v.yaw * 3)} ${f(v.pitch * 0.8)})`);

    for (const eye of this.eyes) {
      const { cx, cy } = eye;
      // Powieka: 0 — oko otwarte, 1 — zamknięte
      const amount = clamp(Math.max(v.lid, a.blink) + Math.max(0, v.smile - 4) * 0.03, 0, 1);
      const edge = lerp(cy - 9, cy + 7, amount);
      const corner = lerp(cy - 1, cy + 3, amount);
      const ctrl = 2 * edge - corner;
      eye.lid.setAttribute("d", `M${cx - 16} ${cy - 18} L${cx + 16} ${cy - 18} L${cx + 16} ${f(corner)} Q${cx} ${f(ctrl)} ${cx - 16} ${f(corner)} Z`);
      const o = eye.outer * 14;
      const flick = a.preset.lashes ? ` M${f(cx + o)} ${f(corner - 0.5)} l${eye.outer * 3.5} -3` : "";
      eye.lash.setAttribute("d", `M${cx - 14} ${f(corner + 0.5)} Q${cx} ${f(ctrl)} ${cx + 14} ${f(corner - 0.5)}${flick}`);
      eye.iris.setAttribute("transform", `translate(${f(v.gx)} ${f(v.gy + amount * 2)})`);
    }

    // Brwi: zewnętrzny koniec, szczyt, wewnętrzny koniec; „inner” unosi wewnętrzne końce (zmartwienie)
    EYES.forEach(([cx], i) => {
      const dir = i === 0 ? -1 : 1;
      const raise = v.brow + (i === 0 ? v.browL : 0);
      const outer = [cx + dir * 20, 177 - raise * 0.8 + v.inner * 0.3];
      const peak = [cx + dir * 3, 167 - raise - v.inner * 0.4];
      const inner = [cx - dir * 17, 173 - raise - v.inner];
      this.brows[i].setAttribute("d", `M${f(outer[0])} ${f(outer[1])} Q${f(peak[0])} ${f(peak[1])} ${f(inner[0])} ${f(inner[1])}`);
    });

    this.cheeks.forEach((c) => {
      c.setAttribute("cy", f(236 - v.smile * 0.5));
      c.setAttribute("opacity", f(0.12 + v.smile * 0.012));
    });
    this.renderMouth(v);
  }

  renderMouth(m) {
    const [cx, cy] = MOUTH;
    const w = m.width + Math.max(0, m.smile) * 0.6, x0 = cx - w, x1 = cx + w; // uśmiech poszerza usta
    const yc = cy - m.smile * 0.9; // kąciki
    const k = 0.5 - 0.3 * m.round; // okrągłe usta: punkty kontrolne bliżej kącików
    const up = m.open * (0.32 + 0.1 * m.round);
    const down = Math.max(0, m.open * (0.68 - 0.1 * m.round) + m.smile * 0.5 - m.tuck * 1.5);
    // Szczyt krzywej Béziera to 3/4 odległości punktu kontrolnego
    const uy = yc - up / 0.75, ly = yc + down / 0.75;
    const opening = `M${f(x0)} ${f(yc)} C${f(x0 + w * k)} ${f(uy)} ${f(x1 - w * k)} ${f(uy)} ${f(x1)} ${f(yc)} ` +
                    `C${f(x1 - w * k)} ${f(ly)} ${f(x0 + w * k)} ${f(ly)} ${f(x0)} ${f(yc)} Z`;
    this.mouthOpening.setAttribute("d", opening);
    this.mouthClip.setAttribute("d", opening);
    this.lipSeam.setAttribute("d", `M${f(x0)} ${f(yc)} C${f(x0 + w * k)} ${f(uy)} ${f(x1 - w * k)} ${f(uy)} ${f(x1)} ${f(yc)}`);

    // Górna warga z łukiem Kupidyna
    const upperT = 4.2 * (1 - 0.35 * m.press) + 1.5 * m.round;
    const top = yc - up - upperT;
    this.lipUpper.setAttribute("d",
      `M${f(x0 - 1.5)} ${f(yc + 0.5)} C${f(x0 + w * 0.3)} ${f(top + 2)} ${f(cx - w * 0.35)} ${f(top - 0.5)} ${f(cx - 3)} ${f(top)} ` +
      `Q${cx} ${f(top + 1.6)} ${f(cx + 3)} ${f(top)} C${f(cx + w * 0.35)} ${f(top - 0.5)} ${f(x1 - w * 0.3)} ${f(top + 2)} ${f(x1 + 1.5)} ${f(yc + 0.5)} ` +
      `C${f(x1 - w * k)} ${f(uy)} ${f(x0 + w * k)} ${f(uy)} ${f(x0 - 1.5)} ${f(yc + 0.5)} Z`);

    // Dolna warga (przy „f/w” podciągnięta pod zęby)
    const lowerT = 5.5 * (1 - 0.3 * m.press) + 2 * m.round - 1.5 * m.tuck;
    const bottom = yc + (down + lowerT) / 0.75;
    this.lipLower.setAttribute("d",
      `M${f(x0 - 1)} ${f(yc)} C${f(x0 + w * k)} ${f(ly)} ${f(x1 - w * k)} ${f(ly)} ${f(x1 + 1)} ${f(yc)} ` +
      `C${f(x1 - w * 0.25)} ${f(bottom)} ${f(x0 + w * 0.25)} ${f(bottom)} ${f(x0 - 1)} ${f(yc)} Z`);
    this.lipShine.setAttribute("cx", cx);
    this.lipShine.setAttribute("cy", f(yc + down + lowerT * 0.45));
    this.lipShine.setAttribute("rx", f(w * 0.35));
    this.lipShine.setAttribute("ry", f(Math.max(0.5, lowerT * 0.18)));

    const visible = clamp((m.open - 1) / 3, 0, 1);
    this.teethUpper.setAttribute("x", f(x0));
    this.teethUpper.setAttribute("y", f(yc - up - 1));
    this.teethUpper.setAttribute("width", f(w * 2));
    this.teethUpper.setAttribute("height", f(2.5 + m.open * 0.3));
    this.teethUpper.setAttribute("opacity", f(m.teeth * visible));
    this.teethLower.setAttribute("x", f(x0));
    this.teethLower.setAttribute("y", f(yc + down - 1.5 - m.open * 0.12));
    this.teethLower.setAttribute("width", f(w * 2));
    this.teethLower.setAttribute("height", f(2 + m.open * 0.15));
    this.teethLower.setAttribute("opacity", f(m.teeth * 0.6 * clamp((m.open - 3) / 4, 0, 1)));
    this.tongue.setAttribute("cx", cx);
    this.tongue.setAttribute("cy", f(yc + down));
    this.tongue.setAttribute("rx", f(w * 0.55));
    this.tongue.setAttribute("ry", f(Math.max(0, m.open - 4) * 0.35));
  }
}
