// Avatar ze zdjęcia. MediaPipe znajduje na zdjęciu 478 punktów twarzy (z głębią); siatka twarzy ma topologię
// MediaPipe (wargi i powieki rozdzielone), wokół niej pas łączący twarz z nieruchomym tłem (całe zdjęcie). Silnik z avatar.js porusza punktami: usta według głosek, powieki,
// brwi, lekki obrót i przechył głowy (punkty bliżej obiektywu, np. nos, przesuwają się bardziej — złudzenie
// 3D). Pod otworem między wargami jest dorysowane wnętrze ust z zębami. Duże obroty rozciągają obraz,
// więc ruchy głowy są celowo stonowane.
import * as THREE from "three";
import { FaceLandmarker, FilesetResolver } from "./vendor/mediapipe/vision_bundle.mjs";
import { clamp } from "./avatar.js";

// Numery punktów siatki twarzy MediaPipe (oczy i brwi: najpierw lewe na zdjęciu, czyli prawe osoby)
const LIPS = {
  outerUpper: [185, 40, 39, 37, 0, 267, 269, 270, 409],
  outerLower: [146, 91, 181, 84, 17, 314, 405, 321, 375],
  innerUpper: [191, 80, 81, 82, 13, 312, 311, 310, 415],
  innerLower: [95, 88, 178, 87, 14, 317, 402, 318, 324],
};
const CORNERS = [[61, -1], [78, -1], [291, 1], [308, 1]]; // kąciki ust (zewnętrzne i wewnętrzne), strona
// Wszystkie punkty siatki w górnej i dolnej wardze (rzędy od krawędzi zewnętrznej do wewnętrznej) — warga rusza
// się w całości; trójkąty łączące górną wargę z dolną są usuwane (tam otwierają się usta)
const UPPER_LIP = [185, 40, 39, 37, 0, 267, 269, 270, 409, 184, 74, 73, 72, 11, 302, 303, 304, 408, 183, 42, 41, 38,
                   12, 268, 271, 272, 407, 191, 80, 81, 82, 13, 312, 311, 310, 415, 62, 76, 292, 306];
const LOWER_LIP = [146, 91, 181, 84, 17, 314, 405, 321, 375, 77, 90, 180, 85, 16, 315, 404, 320, 307, 96, 89, 179,
                   86, 15, 316, 403, 319, 325, 95, 88, 178, 87, 14, 317, 402, 318, 324];
// Policzki przy kącikach ust i bruzdach nosowo-wargowych — unoszą się przy uśmiechu
const CHEEKS = [[205, -1], [206, -1], [207, -1], [216, -1], [212, -1], [186, -1], [92, -1], [165, -1],
                [425, 1], [426, 1], [427, 1], [436, 1], [432, 1], [410, 1], [322, 1], [391, 1]];
const MOUTH_HOLE = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
// Oczy: górna i dolna krawędź (od zewnętrznego kącika do wewnętrznego), kąciki, punkt dolnej krawędzi brwi
const EYES = [
  { upper: [246, 161, 160, 159, 158, 157, 173], lower: [7, 163, 144, 145, 153, 154, 155], corners: [33, 133], brow: 52 },
  { upper: [466, 388, 387, 386, 385, 384, 398], lower: [249, 390, 373, 374, 380, 381, 382], corners: [263, 362], brow: 282 },
];
const BROWS = [
  { points: [70, 63, 105, 66, 107, 46, 53, 52, 65, 55], inner: [107, 55, 66, 65] },
  { points: [300, 293, 334, 296, 336, 276, 283, 282, 295, 285], inner: [336, 285, 296, 295] },
];
const FOREHEAD = [10, 338, 297, 332, 109, 67, 103, 151, 108, 69, 104, 337, 299, 333, 9];
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148,
              176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const FACE_W_2D = 148; // szerokość twarzy postaci 2D — w tych jednostkach silnik podaje ruchy ust i brwi
const MOOD_NEUTRAL_SMILE = 2.5; // uśmiech nastroju neutralnego; zdjęcie ma już neutralną minę, liczy się różnica
const VIEW = { faceShare: 0.38, aspect: 400 / 440 }; // twarz zajmuje ~38% szerokości kadru

let landmarkerPromise = null;
function landmarker() {
  landmarkerPromise ??= FilesetResolver.forVisionTasks(new URL("./vendor/mediapipe/wasm", import.meta.url).href)
    .then((files) => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: new URL("./vendor/mediapipe/face_landmarker.task", import.meta.url).href, delegate: "CPU" },
      runningMode: "IMAGE",
      numFaces: 1,
    }));
  return landmarkerPromise;
}

// Portret i punkty twarzy — wczytywane raz i zapamiętywane (zmiana avatara nie czeka na wykrywanie twarzy)
const faces = new Map();
function loadFace(url) {
  if (!faces.has(url)) {
    faces.set(url, (async () => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const lm = (await landmarker()).detect(image).faceLandmarks?.[0];
      if (!lm) throw new Error(`Nie znaleziono twarzy na portrecie ${url}`);
      return { image, lm };
    })());
    faces.get(url).catch(() => faces.delete(url)); // przy błędzie następna próba wczyta od nowa
  }
  return faces.get(url);
}

export async function preloadFaces(urls) {
  for (const url of urls) await loadFace(url).catch(() => {});
}

// Wnętrze ust: ciepła ciemność, miękko zaznaczone górne zęby pośrodku (w cieniu górnej wargi), język u dołu,
// cień przy kącikach — bez ostrych, jasnych pasków
function mouthTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  const dark = g.createLinearGradient(0, 0, 0, 128);
  dark.addColorStop(0, "#4a1c22");
  dark.addColorStop(1, "#2a0d11");
  g.fillStyle = dark;
  g.fillRect(0, 0, 128, 128);
  const tongue = g.createRadialGradient(64, 150, 10, 64, 150, 70);
  tongue.addColorStop(0, "rgba(160, 70, 78, 0.9)");
  tongue.addColorStop(1, "rgba(160, 70, 78, 0)");
  g.fillStyle = tongue;
  g.fillRect(0, 0, 128, 128);
  const teeth = g.createLinearGradient(0, 0, 0, 34);
  teeth.addColorStop(0, "rgba(214, 204, 190, 0.75)");
  teeth.addColorStop(1, "rgba(170, 155, 140, 0)");
  g.fillStyle = teeth;
  g.beginPath();
  g.ellipse(64, 4, 34, 26, 0, 0, Math.PI * 2);
  g.fill();
  const lipShadow = g.createLinearGradient(0, 0, 0, 14);
  lipShadow.addColorStop(0, "rgba(40, 12, 15, 0.7)");
  lipShadow.addColorStop(1, "rgba(40, 12, 15, 0)");
  g.fillStyle = lipShadow;
  g.fillRect(0, 0, 128, 14);
  const sides = g.createLinearGradient(0, 0, 128, 0);
  sides.addColorStop(0, "rgba(30, 9, 12, 0.95)");
  sides.addColorStop(0.3, "rgba(30, 9, 12, 0)");
  sides.addColorStop(0.7, "rgba(30, 9, 12, 0)");
  sides.addColorStop(1, "rgba(30, 9, 12, 0.95)");
  g.fillStyle = sides;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PhotoRig {
  constructor(avatar) {
    this.a = avatar;
    this.size = [0, 0];
  }

  // Przygotowanie (portret z punktami twarzy z pamięci, siatka); kontener podmienia dopiero mount()
  async build() {
    const p = this.a.preset;
    const { image, lm } = await loadFace(p.photo);
    const W = image.naturalWidth, H = image.naturalHeight;

    // Punkty: twarz i nieruchomy pierścień wokół owalu twarzy (włosy, szyja przechodzą w tło)
    const face = lm.map((q) => [q.x * W, q.y * H]);
    const ovalX = OVAL.map((i) => face[i][0]), ovalY = OVAL.map((i) => face[i][1]);
    const cx = ovalX.reduce((s, x) => s + x, 0) / OVAL.length;
    const cy = ovalY.reduce((s, y) => s + y, 0) / OVAL.length;
    const faceW = Math.abs(face[454][0] - face[234][0]);
    const faceH = Math.abs(face[152][1] - face[10][1]);
    const ring = OVAL.map((i) => [clamp(cx + (face[i][0] - cx) * 1.9, 0, W), clamp(cy + (face[i][1] - cy) * 1.7, 0, H)]);
    this.base = [...face, ...ring];
    this.faceCount = face.length;
    this.u = faceW / FACE_W_2D;
    this.pivot = [cx, face[152][1] + faceH * 0.35];

    // Wagi szczęki: cała dolna warga i skóra pod nią opadają razem (słabiej ku kącikom — otwór ma kształt
    // soczewki); między kącikami a dolną krawędzią wargi waga rośnie od 0 do 1; na boki twarzy maleje
    const mouthX = (face[61][0] + face[291][0]) / 2, cornerY = (face[61][1] + face[291][1]) / 2;
    const lipBottomY = face[17][1], halfMouth = Math.abs(face[291][0] - face[61][0]) / 2;
    this.mouthX = mouthX;
    const taper = (x) => 1 - 0.55 * clamp(Math.abs(x - mouthX) / halfMouth, 0, 1) ** 3;
    const lateral = (x) => clamp(1 - (Math.abs(x - mouthX) / (faceW * 0.55)) ** 2, 0, 1);
    const lower = new Set(LOWER_LIP), upper = new Set(UPPER_LIP);
    this.jaw = face.map(([x, y], i) => lower.has(i) ? taper(x)
      : upper.has(i) || y <= cornerY ? 0
      : clamp((y - cornerY) / (lipBottomY - cornerY), 0, 1) * lateral(x) * (Math.abs(x - mouthX) < halfMouth ? taper(x) : 1));
    for (const [i] of CORNERS) this.jaw[i] = 0.4;
    // Górna warga unosi się lekko przy otwieraniu ust
    this.upperLip = face.map((_, i) => (upper.has(i) ? 1 : 0));
    this.lipPoints = [...new Set([...Object.values(LIPS).flat(), ...CORNERS.map(([i]) => i)])];

    // Trójkąty twarzy z krawędzi siatki MediaPipe; bez tych, które łączą górną wargę z dolną (tam są usta)
    const neighbours = face.map(() => new Set());
    for (const { start, end } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
      neighbours[start].add(end);
      neighbours[end].add(start);
    }
    const seen = new Set(), index = [];
    for (const { start: a, end: b } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
      for (const c of neighbours[a]) {
        const tri = [a, b, c].sort((x, y) => x - y);
        const key = tri.join();
        if (!neighbours[b].has(c) || seen.has(key)) continue;
        seen.add(key);
        if (!(tri.some((i) => upper.has(i)) && tri.some((i) => lower.has(i)))) index.push(...tri);
      }
    }
    // Pas między owalem twarzy a nieruchomym pierścieniem
    OVAL.forEach((o, k) => {
      const o2 = OVAL[(k + 1) % OVAL.length], r = face.length + k, r2 = face.length + ((k + 1) % OVAL.length);
      index.push(o, o2, r, o2, r2, r);
    });

    // Scena: zdjęcie jako siatka, pod nią wnętrze ust; kamera ortograficzna w pikselach zdjęcia
    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("role", "img");
    renderer.domElement.setAttribute("aria-label", `Avatar: ${p.name}`);
    this.scene = new THREE.Scene();
    const photo = new THREE.Texture(image);
    photo.colorSpace = THREE.SRGBColorSpace;
    photo.needsUpdate = true;
    // Tło: całe zdjęcie bez zmian; poruszona siatka twarzy leży na nim
    const background = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: photo }));
    background.position.set(W / 2, -H / 2, -2);
    this.scene.add(background);
    const n = this.base.length;
    this.positions = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    this.base.forEach(([x, y], i) => uv.set([x / W, 1 - y / H], i * 2));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: photo, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; // punkty zmieniają się co klatkę

    const holeCount = MOUTH_HOLE.length;
    this.holePositions = new Float32Array((holeCount + 1) * 3);
    this.holeUv = new Float32Array((holeCount + 1) * 2);
    const holeGeometry = new THREE.BufferGeometry();
    holeGeometry.setAttribute("position", new THREE.BufferAttribute(this.holePositions, 3).setUsage(THREE.DynamicDrawUsage));
    holeGeometry.setAttribute("uv", new THREE.BufferAttribute(this.holeUv, 2).setUsage(THREE.DynamicDrawUsage));
    holeGeometry.setIndex(Array.from({ length: holeCount }, (_, i) => [0, i + 1, ((i + 1) % holeCount) + 1]).flat());
    this.mouth = new THREE.Mesh(holeGeometry, new THREE.MeshBasicMaterial({ map: mouthTexture(), side: THREE.DoubleSide }));
    this.mouth.frustumCulled = false;
    this.mouth.position.z = -1;
    this.scene.add(this.mouth, this.mesh);

    // Powieki: pasek trójkątów od górnej krawędzi oka do bieżącej krawędzi powieki, w kolorze skóry powieki
    // (średnia z pikseli między okiem a brwią), z ciemniejszą linią rzęs
    const pixels = document.createElement("canvas");
    pixels.width = W;
    pixels.height = H;
    const pg = pixels.getContext("2d", { willReadFrequently: true });
    pg.drawImage(image, 0, 0);
    const sample = (x, y) => {
      const d = pg.getImageData(Math.round(x) - 3, Math.round(y) - 3, 7, 7).data;
      const c = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) c[k] += d[i + k] / (d.length / 4);
      return new THREE.Color(`rgb(${c.map(Math.round).join(",")})`);
    };
    const strip = (count) => {
      const index = [];
      for (let j = 0; j < count - 1; j++) index.push(2 * j, 2 * j + 1, 2 * j + 2, 2 * j + 1, 2 * j + 3, 2 * j + 2);
      return index;
    };
    this.lids = EYES.map((eye) => {
      const n = eye.upper.length + 2;
      const [lx, ly] = face[eye.upper[3]], [bx, by] = face[eye.brow];
      const skin = new Float32Array(n * 6), lash = new Float32Array(n * 6);
      const make = (array, material) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(array, 3).setUsage(THREE.DynamicDrawUsage));
        g.setIndex(strip(n));
        const m = new THREE.Mesh(g, material);
        m.frustumCulled = false;
        m.visible = false;
        this.scene.add(m);
        return m;
      };
      // Kolor powieki: średnia skóry między okiem a brwią i przy zewnętrznym kąciku (policzki na ilustracjach
      // bywają rozświetlone); ciemniej przy fałdzie (u góry), jaśniej przy krawędzi
      const [ox, oy] = face[eye.corners[0]], [ix] = face[eye.corners[1]];
      const tone = sample(lx + (bx - lx) * 0.45, ly + (by - ly) * 0.45)
        .lerp(sample(lx + (bx - lx) * 0.65, ly + (by - ly) * 0.65), 0.5)
        .lerp(sample(ox + (ox - ix) * 0.25, oy), 1 / 3);
      const shade = tone.clone().multiplyScalar(0.8), light = tone.clone().multiplyScalar(0.96);
      const colors = new Float32Array(n * 6);
      for (let j = 0; j < n; j++) colors.set([shade.r, shade.g, shade.b, light.r, light.g, light.b], j * 6);
      const mesh = make(skin, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      mesh.geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      mesh.position.z = 0.5;
      const lashMesh = make(lash, new THREE.MeshBasicMaterial({ color: "#2b1d1a", transparent: true, side: THREE.DoubleSide }));
      lashMesh.position.z = 0.6;
      return { skin, lash, mesh, lashMesh };
    });

    // Kadr: twarz zajmuje ~38% szerokości, nieco powyżej środka; nie wychodzi poza zdjęcie
    let viewW = Math.min(faceW / VIEW.faceShare, W, H * VIEW.aspect);
    const viewH = viewW / VIEW.aspect;
    const x0 = clamp(cx - viewW / 2, 0, W - viewW), y0 = clamp(cy - viewH * 0.42, 0, H - viewH);
    this.camera = new THREE.OrthographicCamera(x0, x0 + viewW, -y0, -(y0 + viewH), 0.1, 100);
    this.camera.position.z = 10;
  }

  mount() {
    const host = this.a.host;
    host.innerHTML = "";
    host.classList.add("photo");
    host.appendChild(this.renderer.domElement);
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.a.host;
    if (!w || !h || (w === this.size[0] && h === this.size[1])) return;
    this.size = [w, h];
    this.renderer.setSize(w, h);
  }

  // Punkty twarzy w bieżącej klatce. Oczy się nie deformują (mruganie to dorysowana powieka),
  // a głowa porusza się jako sztywna całość — przesuwanie punktów zależnie od głębi wyglądało upiornie
  deform() {
    const v = this.a.v, u = this.u;
    const P = this.base.map(([x, y]) => [x, y]);
    const smile = v.smile - MOOD_NEUTRAL_SMILE;

    // Usta: opadająca szczęka, lekko unoszona górna warga, szerokość i kąciki (uśmiech)
    for (let i = 0; i < this.faceCount; i++) {
      P[i][1] += v.open * u * (0.5 * this.jaw[i] - 0.08 * this.upperLip[i]);
    }
    for (const i of [...LIPS.innerLower, ...LIPS.outerLower]) P[i][1] -= v.tuck * u * 0.8;
    const widthScale = ((v.width + Math.max(0, smile) * 0.6) / 18 - 1) * 0.45;
    for (const i of this.lipPoints) P[i][0] += (this.base[i][0] - this.mouthX) * widthScale;
    for (const [i, side] of CORNERS) {
      P[i][0] += side * smile * u * 0.5;
      P[i][1] -= smile * u * 1.1;
    }
    for (const [i, side] of CHEEKS) {
      P[i][0] += side * smile * u * 0.2;
      P[i][1] -= smile * u * 0.45;
    }

    // Brwi
    BROWS.forEach((brow, side) => {
      const raise = v.brow + (side === 0 ? v.browL : 0);
      for (const i of brow.points) P[i][1] -= raise * u * 0.55;
      for (const i of brow.inner) P[i][1] -= v.inner * u * 0.6;
    });
    for (const i of FOREHEAD) P[i][1] -= v.brow * u * 0.2;

    // Głowa: przechył wokół szyi, kiwnięcie, przesunięcie (obrót na boki — tylko lekkie przesunięcie)
    const [px, py] = this.pivot;
    const rot = (v.rot * Math.PI) / 180;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const shiftX = (v.tx * 0.6 + v.yaw * 2) * u, shiftY = (v.ty * 0.6 + v.pitch * 2.5) * u;
    for (let i = 0; i < this.faceCount; i++) {
      const dx = P[i][0] - px, dy = P[i][1] - py;
      P[i][0] = px + dx * cos - dy * sin + shiftX;
      P[i][1] = py + dx * sin + dy * cos + shiftY;
    }
    return P;
  }

  render() {
    this.resize();
    const P = this.deform();
    P.forEach(([x, y], i) => this.positions.set([x, -y, 0], i * 3));
    this.mesh.geometry.attributes.position.needsUpdate = true;

    // Wnętrze ust: wachlarz trójkątów z punktów wewnętrznej krawędzi warg; zęby mają stałą wysokość w pikselach
    const hole = MOUTH_HOLE.map((i) => P[i]);
    const xs = hole.map(([x]) => x), top = Math.min(...hole.map(([, y]) => y));
    const left = Math.min(...xs), width = Math.max(1, Math.max(...xs) - left), depth = 14 * this.u;
    const center = [xs.reduce((s, x) => s + x, 0) / xs.length, hole.reduce((s, [, y]) => s + y, 0) / hole.length];
    [center, ...hole].forEach(([x, y], i) => {
      this.holePositions.set([x, -y, 0], i * 3);
      this.holeUv.set([(x - left) / width, 1 - clamp((y - top) / depth, 0, 1)], i * 2);
    });
    this.mouth.geometry.attributes.position.needsUpdate = true;
    this.mouth.geometry.attributes.uv.needsUpdate = true;

    // Powieka zsuwa się od górnej krawędzi oka ku dolnej; przy otwartym oku jej nie ma
    const v = this.a.v;
    const amount = clamp((Math.max(v.lid, this.a.blink) - 0.14) / 0.86, 0, 1); // tylko mruganie
    EYES.forEach((eye, k) => {
      const lid = this.lids[k];
      const top = [eye.corners[0], ...eye.upper, eye.corners[1]].map((i) => P[i]);
      const bottom = [eye.corners[0], ...eye.lower, eye.corners[1]].map((i) => P[i]);
      top.forEach(([x, y], j) => {
        const edgeY = y + (bottom[j][1] - y) * amount;
        lid.skin.set([x, -(y - this.u * 2.6 * Math.min(1, amount * 4)), 0, x, -edgeY, 0], j * 6);
        lid.lash.set([x, -(edgeY - this.u * 0.5), 0, x, -(edgeY + this.u * 0.9), 0], j * 6);
      });
      lid.mesh.geometry.attributes.position.needsUpdate = true;
      lid.lashMesh.geometry.attributes.position.needsUpdate = true;
      lid.mesh.visible = lid.lashMesh.visible = amount > 0.02;
      lid.lashMesh.material.opacity = clamp(amount * 3, 0, 0.85);
    });

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.scene?.traverse((obj) => {
      obj.geometry?.dispose();
      obj.material?.map?.dispose();
      obj.material?.dispose();
    });
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.a.host.classList.remove("photo");
  }
}
