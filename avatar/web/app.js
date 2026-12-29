// Rozmowa z avatarem: mikrofon → serwer (Whisper → agent wiedzy → Piper) → kolejka zdań do odtworzenia.
import { Avatar, PRESETS } from "./avatar.js";

const $ = (s) => document.querySelector(s);
const avatar = new Avatar($("#avatar"));
window.avatar = avatar; // podgląd i strojenie z konsoli przeglądarki

const STATUS = {
  offline: "Brak połączenia", idle: "Gotowy", listening: "Słucham…", transcribing: "Rozpoznaję…",
  thinking: "Myślę…", speaking: "Mówię…",
};

let ws = null;
let audio = null; // { ctx, analyser, input, dry, wet, tone }
let started = false;
let config = { avatar: "erbi", role: "" };

// Bieżąca odpowiedź: numer tury i zdania do odtworzenia w kolejności
let turn = -1;
let pending = new Map();
let nextSeq = 0;
let playing = null;
let answerDone = true;
let bubble = null;

// ---------- Stan i rozmowa ----------

function setStatus(state) {
  const el = $("#status");
  el.dataset.state = state;
  el.textContent = STATUS[state];
  avatar.setState(state === "transcribing" ? "thinking" : state);
}

function addMessage(kind, text) {
  const div = document.createElement("div");
  div.className = `msg ${kind}`;
  div.textContent = text;
  $("#log").appendChild(div);
  div.scrollIntoView({ block: "end", behavior: "smooth" });
  return div;
}

function addMeta(div, text) {
  const meta = document.createElement("span");
  meta.className = "meta";
  meta.textContent = text;
  div.appendChild(meta);
}

// ---------- Połączenie z serwerem ----------

function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onopen = () => {
    send({ type: "config", ...config });
    setStatus("idle");
  };
  ws.onclose = () => {
    setStatus("offline");
    setTimeout(connect, 2000);
  };
  ws.onmessage = (e) => handle(JSON.parse(e.data));
}

function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(typeof msg === "string" || msg instanceof ArrayBuffer ? msg : JSON.stringify(msg));
}

function handle(msg) {
  switch (msg.type) {
    case "state":
      if (!playing) setStatus(msg.state);
      break;
    case "roles":
      setRoles(msg.roles);
      break;
    case "transcript":
      if (msg.text) {
        addMessage("user", msg.text);
      } else {
        addMessage("note", "Nie udało się rozpoznać pytania — spróbuj jeszcze raz.");
        avatar.react("surprised");
      }
      break;
    case "start":
      resetPlayback(msg.turn);
      answerDone = false;
      bubble = addMessage("agent", "");
      break;
    case "delta":
      if (bubble) {
        bubble.firstChild ? (bubble.firstChild.textContent += msg.text) : bubble.append(msg.text.trimStart());
        bubble.scrollIntoView({ block: "end" });
      }
      break;
    case "audio":
      if (msg.turn === turn) enqueue(msg);
      break;
    case "done": {
      answerDone = true;
      const parts = [];
      if (msg.sources?.length) parts.push(`Źródła: ${msg.sources.join(" · ")}`);
      if (msg.timing?.pierwszy_dzwiek) parts.push(`głos po ${msg.timing.pierwszy_dzwiek} s`);
      if (bubble && parts.length) addMeta(bubble, parts.join(" — "));
      if (!playing && !pending.size) setStatus("idle");
      break;
    }
    case "error":
      addMessage("error", `Błąd: ${msg.message}`);
      setStatus("idle");
      avatar.react("concerned");
      break;
  }
}

// Role pytającego zależą od bazy wiedzy, więc podaje je agent
function setRoles(roles) {
  const select = $("#role");
  select.replaceChildren(new Option("—", ""), ...roles.map((r) => new Option(r.name, r.id)));
  select.value = config.role;
  $("#role-picker").hidden = !roles.length;
}

// ---------- Odtwarzanie odpowiedzi ----------

function ensureAudio() {
  if (!audio) {
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.5;
    analyser.connect(ctx.destination);
    avatar.attachAnalyser(analyser);
    // Głos robota: delikatny chorus (dwie kopie z lekko „pływającym” opóźnieniem) i rozjaśnienie wysokich
    // tonów — syntetyczny połysk bez metalicznego brzęczenia
    const input = ctx.createGain();
    const dry = ctx.createGain();
    const wet = ctx.createGain();
    const tone = ctx.createBiquadFilter();
    tone.type = "highshelf";
    tone.frequency.value = 3500;
    input.connect(dry).connect(tone);
    for (const [delay, rate] of [[0.012, 0.6], [0.019, 0.9]]) {
      const copy = ctx.createDelay();
      copy.delayTime.value = delay;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const depth = ctx.createGain();
      depth.gain.value = 0.002;
      lfo.connect(depth).connect(copy.delayTime);
      lfo.start();
      input.connect(copy).connect(wet);
    }
    wet.connect(tone).connect(analyser);
    audio = { ctx, analyser, input, dry, wet, tone };
    applyVoiceEffect();
  }
  audio.ctx.resume();
  return audio;
}

// Siła efektu z ustawień avatara (0 — czysty głos)
function applyVoiceEffect() {
  if (!audio) return;
  const fx = PRESETS[config.avatar]?.fx || 0;
  audio.dry.gain.value = 1 - fx * 0.25;
  audio.wet.gain.value = fx * 0.45;
  audio.tone.gain.value = fx * 4;
}

function base64ToBuffer(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function enqueue(msg) {
  const buffer = await ensureAudio().ctx.decodeAudioData(base64ToBuffer(msg.data));
  if (msg.turn !== turn) return;
  pending.set(msg.seq, { buffer, text: msg.text, visemes: msg.visemes, mood: msg.mood });
  playNext();
}

function playNext() {
  if (playing || !pending.has(nextSeq)) {
    if (!playing && answerDone && !pending.size) {
      setStatus("idle");
      $("#subtitle").textContent = "";
    }
    return;
  }
  const { buffer, text, visemes, mood } = pending.get(nextSeq);
  pending.delete(nextSeq);
  const source = audio.ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.input);
  source.onended = () => {
    if (playing !== source) return;
    playing = null;
    nextSeq++;
    playNext();
  };
  playing = source;
  // Start w znanej chwili, żeby kształty ust trafiały w głoski
  const at = audio.ctx.currentTime + 0.03;
  source.start(at);
  setStatus("speaking");
  avatar.speak(text, visemes, at, mood);
  $("#subtitle").textContent = text;
}

function resetPlayback(newTurn) {
  turn = newTurn;
  pending = new Map();
  nextSeq = 0;
  if (playing) {
    const source = playing;
    playing = null;
    source.stop();
  }
  $("#subtitle").textContent = "";
}

// Przerwanie odpowiedzi: zatrzymaj głos i powiedz serwerowi, żeby przestał generować
function interrupt() {
  if (playing || pending.size || !answerDone) {
    send({ type: "stop" });
    resetPlayback(-1);
    answerDone = true;
  }
}

// ---------- Mikrofon ----------

const RECORDER = `
class Recorder extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("recorder", Recorder);`;

let mic = null; // { stream, node, source, chunks, levelTimer }
let recorderLoaded = false;

async function startRecording() {
  if (mic || !started) return;
  interrupt();
  const { ctx } = ensureAudio();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (!recorderLoaded) {
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([RECORDER], { type: "text/javascript" })));
      recorderLoaded = true;
    }
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "recorder");
    const silent = ctx.createGain();
    silent.gain.value = 0;
    source.connect(node).connect(silent).connect(ctx.destination);
    const chunks = [];
    let level = 0;
    node.port.onmessage = (e) => {
      chunks.push(e.data);
      let sum = 0;
      for (const s of e.data) sum += s * s;
      level = Math.max(level * 0.9, Math.min(1, Math.sqrt(sum / e.data.length) * 8));
    };
    const levelTimer = setInterval(() => {
      $("#mic-ring").style.transform = `scale(${1 + level * 0.6})`;
      avatar.micLevel = level;
    }, 50);
    mic = { stream, node, source, chunks, levelTimer };
    $("#mic").classList.add("recording");
    setStatus("listening");
  } catch (err) {
    addMessage("error", `Brak dostępu do mikrofonu: ${err.message}`);
  }
}

function stopRecording() {
  if (!mic) return;
  const { stream, node, source, chunks, levelTimer } = mic;
  mic = null;
  clearInterval(levelTimer);
  source.disconnect();
  node.disconnect();
  stream.getTracks().forEach((t) => t.stop());
  $("#mic").classList.remove("recording");
  $("#mic-ring").style.transform = "scale(1)";
  avatar.micLevel = 0;
  setStatus("transcribing");
  send(toPcm16(chunks, audio.ctx.sampleRate));
}

// Float32 w częstotliwości karty dźwiękowej → PCM 16-bit, 16 kHz (tego oczekuje Whisper)
function toPcm16(chunks, inRate) {
  const length = chunks.reduce((n, c) => n + c.length, 0);
  const data = new Float32Array(length);
  let offset = 0;
  for (const c of chunks) { data.set(c, offset); offset += c.length; }
  const ratio = inRate / 16000;
  const out = new Int16Array(Math.floor(length / ratio));
  for (let i = 0; i < out.length; i++) {
    const from = Math.floor(i * ratio), to = Math.min(length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = from; j < to; j++) sum += data[j];
    out[i] = Math.max(-1, Math.min(1, sum / Math.max(1, to - from))) * 0x7fff;
  }
  return out.buffer;
}

// ---------- Interakcje ----------

$("#start").addEventListener("click", () => {
  ensureAudio();
  started = true;
  $("#overlay").hidden = true;
  send({ type: "hello" });
});

$("#mic").addEventListener("click", () => (mic ? stopRecording() : startRecording()));

// Przytrzymaj spację, żeby mówić (poza polem tekstowym)
document.addEventListener("keydown", (e) => {
  if (e.code === "Space" && !e.repeat && e.target.tagName !== "INPUT" && e.target.tagName !== "SELECT") {
    e.preventDefault();
    startRecording();
  }
});
document.addEventListener("keyup", (e) => {
  if (e.code === "Space" && e.target.tagName !== "INPUT" && mic) {
    e.preventDefault();
    stopRecording();
  }
});

$("#ask").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#question").value.trim();
  if (!text || !started) return;
  interrupt();
  ensureAudio();
  addMessage("user", text);
  $("#question").value = "";
  setStatus("thinking");
  send({ type: "ask", text });
});

for (const button of document.querySelectorAll("[data-avatar]")) {
  button.addEventListener("click", () => {
    if (config.avatar === button.dataset.avatar) return;
    document.querySelectorAll("[data-avatar]").forEach((b) => b.setAttribute("aria-checked", b === button));
    config.avatar = button.dataset.avatar;
    avatar.setPreset(config.avatar);
    applyVoiceEffect();
    send({ type: "config", ...config });
    if (started) { interrupt(); send({ type: "hello" }); }
  });
}

$("#role").addEventListener("change", (e) => {
  config.role = e.target.value;
  send({ type: "config", ...config });
});

connect();
