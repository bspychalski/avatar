// Avatary rysowane w SVG i animowane w każdej klatce: roboty Erbi i Erka.
//
// Wspólny „silnik” (klasa Avatar) liczy stan: kształt ust z czasów głosek, nastrój (płynne przejścia między
// emocjami), mruganie, spojrzenie, obrót i przechył głowy, oddech. Wygląd rysuje „rig” —
// Robot3DRig (avatar3d.js) albo RobotRig (2D, bez WebGL).
// Stany rozmowy: idle, listening, thinking, speaking.

const NS = "http://www.w3.org/2000/svg";
export const INK = "#15171E";
export const ORANGE = "#FF6B35";
export const CREAM = "#F5F4EF";

export const PRESETS = {
  // Obudowa (góra/dół gradientu), kontury, drobne detale (szwy, śruby, kratki), wizjer, akcent;
  // fx — siła „robotycznego” efektu głosu w przeglądarce (0 — czysty głos)
  erbi: { name: "Erbi", shell: "#F7F6F1", shellShade: "#DEDAD0", line: INK, detail: INK, visor: "#0D0F14", visorRim: "#2B303D", accent: ORANGE, fx: 0.5 },
  erka: { name: "Erka", shell: "#4E5461", shellShade: "#2B2F38", line: "#0E1015", detail: "#9AA0AE", visor: "#06070A", visorRim: "#6A7080", accent: ORANGE, fx: 0.4 },
};

// Kształty ust: otwarcie, połowa szerokości, zaokrąglenie, zaciśnięcie warg
const VISEMES = {
  X: { open: 0, width: 18, round: 0, press: 0 },
  M: { open: 0, width: 17, round: 0.15, press: 1 },
  F: { open: 2.5, width: 18, round: 0, press: 0 },
  A: { open: 13, width: 19, round: 0.1, press: 0 },
  E: { open: 7.5, width: 22, round: 0, press: 0 },
  I: { open: 4, width: 23, round: 0, press: 0 },
  O: { open: 10, width: 13, round: 1, press: 0 },
  U: { open: 5, width: 10.5, round: 1, press: 0 },
  S: { open: 3.5, width: 14, round: 0.6, press: 0 },
  C: { open: 4, width: 18, round: 0, press: 0 },
};
const MOUTH_KEYS = ["open", "width", "round", "press"];

// Nastroje: uśmiech, wzruszenie ramion, przechył głowy, lekko otwarte usta i kolor diod
const MOODS = {
  neutral: { smile: 2.5, shrug: 0, tilt: 0, jaw: 0, color: "#7FE7FF" },
  happy: { smile: 6, shrug: 0, tilt: 2, jaw: 0, color: "#8DF5C4" },
  concerned: { smile: 0, shrug: 0.8, tilt: -3, jaw: 0, color: "#8FB0FF" },
  asking: { smile: 2.5, shrug: 0, tilt: 4, jaw: 0, color: "#7FE7FF" },
  serious: { smile: 1.8, shrug: 0, tilt: 0, jaw: 0, color: "#FFC069" },
  thinking: { smile: 1, shrug: 0, tilt: -2.5, jaw: 0, color: "#BBA8FF" },
  surprised: { smile: 1.5, shrug: 0, tilt: -1.5, jaw: 3.5, color: "#E2FAFF" },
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

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, k) => a + (b - a) * k;
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const f = (n) => n.toFixed(2);
const rgb = (color) => color.match(/\w\w/g).map((h) => parseInt(h, 16));
const hex = (c) => "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");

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
    this.v = { rot: 0, yaw: 0, pitch: 0, tx: 0, ty: 0, gx: 0, gy: 0, shrug: 0, ...MOODS.neutral, ...VISEMES.X };
    this.level = 0;
    this.blink = 0;
    this.breath = 0;
    this.dt = 0;
    this.t = 0;
    this.yawTarget = 0;
    this.gazeTarget = [0, 0];
    this.nod = 0;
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
    requestAnimationFrame((t) => this.frame(t));
  }

  // Robot w 3D (WebGL). Do czasu wczytania zostaje poprzedni avatar (przygaszony) —
  // rysunek 2D tylko wtedy, gdy wersja docelowa się nie wczyta albo przeglądarka nie ma WebGL
  setPreset(id) {
    const preset = (this.preset = PRESETS[id] || PRESETS.erbi);
    const fallback = () => {
      this.rig?.dispose?.();
      this.rig = new RobotRig(this);
      this.rig.build();
    };
    if (!document.createElement("canvas").getContext("webgl2")) return fallback();
    this.host.classList.add("loading");
    import("./avatar3d.js")
      .then(({ Robot3DRig }) => {
        const rig = new Robot3DRig(this);
        rig.build();
        if (this.preset !== preset) return rig.dispose();
        this.rig?.dispose?.();
        this.rig = rig;
        rig.mount();
      })
      .catch((err) => {
        console.warn(`Avatar ${preset.name} bez WebGL, zostaje 2D:`, err);
        if (this.preset === preset) fallback();
      })
      .finally(() => {
        if (this.preset === preset) this.host.classList.remove("loading");
      });
  }

  setState(state) {
    if (state === this.state) return;
    this.state = state;
    if (state === "thinking") {
      this.gazeTarget = [-4, -4.5];
      this.yawTarget = -0.3;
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
    this.yawTarget = rand(-0.22, 0.22);
    if (Math.random() < 0.5) this.blinkStart = performance.now();
    if (Math.random() < 0.35 || this.mood === "happy") this.nod = 1;
  }

  // Krótka reakcja poza mową, np. zdziwienie, gdy nie udało się rozpoznać pytania
  react(mood, ms = 1800) {
    this.setMood(mood, ms);
    if (mood === "concerned") this.shrugPulse = 1;
    if (mood === "surprised") this.blinkStart = performance.now();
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

    // Akcent w mowie (nagły wzrost głośności) → czasem skinienie
    this.slowLevel = lerp(this.slowLevel, level, k(3));
    if (speaking && level - this.slowLevel > 0.28 && now - this.lastEmphasis > 700) {
      this.lastEmphasis = now;
      if (Math.random() < 0.55) this.nod = 1;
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
    if (this.state === "idle" && now > this.nextGlance) {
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
    this.shrugPulse = Math.max(0, this.shrugPulse - dt * 1.4);

    // Cele ruchu głowy i twarzy
    this.breath = wave(1.5, 0) * 1.3;
    let rot = wave(0.55, 0) * 1.3 + wave(1.25, 2) * 0.5 + P("tilt");
    let tx = wave(0.37, 1) * 1.5, ty = this.breath * 0.6;
    let yaw = this.yawTarget + wave(0.45, 3) * 0.05;
    if (speaking) {
      rot += wave(1.9, 1) * 2 * (0.4 + this.slowLevel);
      yaw += wave(1.1, 0.5) * 0.08 * (0.5 + this.slowLevel);
    } else if (this.state === "listening") {
      rot += 4.5; ty -= 2.5;
    } else if (this.state === "thinking") {
      tx -= 2;
    }
    const shrug = this.shrugPulse * P("shrug");

    v.rot = lerp(v.rot, rot, k(5));
    v.yaw = lerp(v.yaw, yaw, k(4));
    v.pitch = lerp(v.pitch, this.nod, k(12));
    v.tx = lerp(v.tx, tx, k(4));
    v.ty = lerp(v.ty, ty + shrug * 3, k(8));
    v.smile = lerp(v.smile, P("smile") * (speaking ? 0.85 : 1), k(4));
    v.shrug = lerp(v.shrug, shrug, k(10));

    const mouth = this.mouthTarget(level, bright, P("jaw"));
    for (const key of MOUTH_KEYS) v[key] = lerp(v[key], mouth[key], k(mouth[key] > v[key] ? 32 : 22));

    // Ruchy oczu
    if (now > this.nextSaccade) {
      this.nextSaccade = now + rand(600, 2400);
      if (this.state !== "thinking" && !this.glanceUntil) this.gazeTarget = [rand(-1.6, 1.6), rand(-1.1, 0.9)];
    }
    v.gx = lerp(v.gx, this.gazeTarget[0], k(25));
    v.gy = lerp(v.gy, this.gazeTarget[1], k(25));

    // Mruganie co 2–5,5 s, czasem podwójne
    if (now > this.nextBlink) {
      this.blinkStart = now;
      this.nextBlink = now + (Math.random() < 0.15 ? 260 : rand(2000, 5500));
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
