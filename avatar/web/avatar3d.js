// Robot w 3D (three.js): głowa w kształcie ikony ReleaseBoss z błyszczącym wizjerem, „ekran” z diodami,
// szyja z trzech przewodów jak w logo, korpus z płytką z logo. Stan animacji liczy Avatar (avatar.js),
// ten moduł tylko rysuje. Jednostka sceny = 100 punktów projektu 2D, początek w punkcie (200, 300).
import * as THREE from "three";
import { RoomEnvironment } from "./vendor/three/addons/RoomEnvironment.js";
import { RoundedBoxGeometry } from "./vendor/three/addons/RoundedBoxGeometry.js";
import { CREAM, INK, LOGO_PATHS, ORANGE, ROBOT_MOUTH_Y, robotEarSpeed, robotScreen } from "./avatar.js";

const SCREEN = { x: 124, y: 108, w: 152, h: 118, r: 34, px: 3 }; // wizjer w punktach 2D; pikseli na punkt
const HEAD = { w: 1.92, h: 1.72, d: 1.4, y: 0.86 };              // środek głowy nad przegubem szyi
const NECK_Y = 0.48;                                              // przegub szyi (dół głowy)
const CABLE_X = [-0.26, 0, 0.26];
const COLLAR_Y = -0.27;
const THINK_COLOR = "#BBA8FF";
const DEG = Math.PI / 180;

function canvas(width, height) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function texture(c) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Znak ReleaseBoss na płytkę na piersi; accentOnly — sama pomarańczowa kreska na czarnym (mapa świecenia)
function logoTexture(accentOnly) {
  const c = canvas(512, 512);
  const g = c.getContext("2d");
  g.lineCap = g.lineJoin = "round";
  g.lineWidth = 56;
  if (accentOnly) {
    g.fillStyle = "#000000";
    g.fillRect(0, 0, 512, 512);
  } else {
    g.fillStyle = CREAM;
    g.beginPath();
    g.roundRect(0, 0, 512, 512, 100);
    g.fill();
    g.strokeStyle = INK;
    for (const d of LOGO_PATHS) g.stroke(new Path2D(d));
  }
  g.strokeStyle = accentOnly ? "#FFFFFF" : ORANGE;
  g.stroke(new Path2D("M288 256 H399"));
  return texture(c);
}

// Miękka poświata wokół diod (anteny, uszu, światła na piersi)
function glowSprite(scale) {
  const c = canvas(64, 64);
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.3, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(c), transparent: true, depthWrite: false, toneMapped: false }));
  sprite.scale.setScalar(scale);
  return sprite;
}

export class Robot3DRig {
  constructor(avatar) {
    this.a = avatar;
    this.earAngle = 0;
    this.size = [0, 0];
  }

  build() {
    const a = this.a, p = a.preset;
    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.setAttribute("role", "img");
    renderer.domElement.setAttribute("aria-label", `Avatar: ${p.name}`);

    const scene = (this.scene = new THREE.Scene());
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();
    this.camera = new THREE.PerspectiveCamera(28, 400 / 440, 0.1, 50);
    this.camera.position.set(0, 0.8, 8.8);
    this.camera.lookAt(0, 0.8, 0);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-3, 4, 6);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(4, 1, 4);
    const rim = new THREE.DirectionalLight(0xffffff, 1.4);
    rim.position.set(2.5, 3, -5);
    scene.add(key, fill, rim, new THREE.AmbientLight(0xffffff, 0.25));

    const shell = new THREE.MeshPhysicalMaterial({ color: p.shell, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 });
    const dark = new THREE.MeshStandardMaterial({ color: p.line, roughness: 0.5, metalness: 0.35 });
    const accent = new THREE.MeshStandardMaterial({ color: p.accent, roughness: 0.4 });
    const detail = new THREE.MeshStandardMaterial({ color: p.detail, roughness: 0.6 });
    // Ciemny kontur jak w logo: ta sama bryła, trochę większa, rysowana od środka
    const outline = new THREE.MeshBasicMaterial({ color: p.line, side: THREE.BackSide });
    const withOutline = (geometry, material, scale) => {
      const group = new THREE.Group();
      const line = new THREE.Mesh(geometry, outline);
      line.scale.copy(scale);
      group.add(new THREE.Mesh(geometry, material), line);
      return group;
    };
    this.lit = []; // świecące elementy w kolorze nastroju

    // ---------- Tułów ----------
    this.body = new THREE.Group();
    scene.add(this.body);
    // Profil korpusu od dołu do góry (tak LatheGeometry kieruje ściany na zewnątrz)
    const profile = [[1.43, -1.6], [1.4, -0.98], [1.3, -0.7], [1.05, -0.46], [0.7, -0.33], [0.36, -0.26]];
    const torso = withOutline(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 72), shell,
                              new THREE.Vector3(1.02, 1, 1.03));
    torso.scale.z = 0.7;
    this.body.add(torso);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.5, 0.14, 48), dark);
    collar.position.y = COLLAR_Y;
    collar.scale.z = 0.8;
    this.body.add(collar);
    for (const side of [-1, 1]) {
      const joint = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.3, 40), dark);
      joint.rotation.z = Math.PI / 2;
      joint.position.set(side * 1.36, -0.88, 0);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 1, 24), dark);
      arm.position.set(side * 1.5, -1.42, 0);
      arm.rotation.z = side * 0.18;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 12, 40), accent);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(side * 1.52, -0.88, 0);
      this.body.add(arm, joint, ring);
      // Kratki wentylacyjne na zaokrąglonym boku korpusu
      for (const y of [-0.92, -1.03, -1.14]) {
        const vent = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.035, 0.03, 2, 0.012), detail);
        vent.position.set(side * 0.8, y, 0.82);
        vent.rotation.y = side * 0.45;
        this.body.add(vent);
      }
    }
    // Płytka z logo ReleaseBoss; pomarańczowa kreska świeci w rytm mowy
    const plate = new THREE.Mesh(new RoundedBoxGeometry(0.84, 0.84, 0.08, 4, 0.16), dark);
    plate.position.set(0, -0.92, 0.95);
    this.chest = new THREE.MeshStandardMaterial({
      map: logoTexture(false), roughness: 0.45, emissive: ORANGE, emissiveMap: logoTexture(true), emissiveIntensity: 1,
    });
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 0.74), this.chest);
    face.position.set(0, -0.92, 0.992);
    this.chestGlow = glowSprite(0.42);
    this.chestGlow.material.color.set(ORANGE);
    this.chestGlow.position.set(0.126, -0.92, 1.02);
    this.body.add(plate, face, this.chestGlow);

    // Szyja: trzy przewody jak trzy ścieżki z logo, przebudowywane w każdej klatce za ruchem głowy
    this.cables = CABLE_X.map(() => {
      const cable = new THREE.Mesh(new THREE.BufferGeometry(), dark);
      scene.add(cable);
      return cable;
    });

    // ---------- Głowa ----------
    this.neck = new THREE.Group();
    this.neck.position.y = NECK_Y;
    this.neck.rotation.order = "YXZ";
    scene.add(this.neck);
    this.head = new THREE.Group();
    this.neck.add(this.head);
    const headShape = withOutline(new RoundedBoxGeometry(HEAD.w, HEAD.h, HEAD.d, 6, 0.46), shell, new THREE.Vector3(1.025, 1.025, 1.025));
    headShape.position.y = HEAD.y;
    this.head.add(headShape);
    for (const side of [-1, 1]) {
      const bolt = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), detail);
      bolt.position.set(side * 0.78, 0.16, HEAD.d / 2 - 0.01);
      this.head.add(bolt);
    }

    // Uszy: dyski z obracającym się pierścieniem „zębów” i świecącym środkiem, lekko zwrócone do przodu
    this.earRings = [];
    for (const side of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(side * 0.98, HEAD.y, 0.05);
      ear.rotation.y = -side * 0.55;
      this.head.add(ear);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.16, 40), dark);
      disc.rotation.z = Math.PI / 2;
      disc.position.x = side * 0.06;
      const ring = new THREE.Group();
      ring.position.x = side * 0.15;
      for (let i = 0; i < 8; i++) {
        const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.04), accent);
        const angle = (i / 8) * Math.PI * 2;
        tooth.position.set(0, Math.cos(angle) * 0.13, Math.sin(angle) * 0.13);
        tooth.rotation.x = -angle;
        ring.add(tooth);
      }
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), new THREE.MeshBasicMaterial({ toneMapped: false }));
      dot.position.x = side * 0.15;
      const glow = glowSprite(0.32);
      glow.position.copy(dot.position);
      ear.add(disc, ring, dot, glow);
      this.earRings.push(ring);
      this.lit.push({ dot, glow, kind: "ears" });
    }

    // Antena
    this.antenna = new THREE.Group();
    this.antenna.position.y = HEAD.y + HEAD.h / 2;
    const base = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.09, 0.24, 2, 0.04), dark);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 12), dark);
    stick.position.y = 0.2;
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 16), new THREE.MeshBasicMaterial({ toneMapped: false }));
    tip.position.y = 0.4;
    const tipGlow = glowSprite(0.5);
    tipGlow.position.y = 0.4;
    this.antenna.add(base, stick, tip, tipGlow);
    this.head.add(this.antenna);
    this.lit.push({ dot: tip, glow: tipGlow, kind: "antenna" });

    // Wizjer: błyszczące ciemne szkło, na nim przezroczysty „ekran” z diodami
    const visorGeo = new RoundedBoxGeometry(1.52, 1.18, 0.12, 5, 0.3);
    const visor = new THREE.Mesh(visorGeo, new THREE.MeshPhysicalMaterial({
      color: p.visor, roughness: 0.12, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05,
    }));
    const visorRim = new THREE.Mesh(visorGeo, new THREE.MeshBasicMaterial({ color: p.visorRim, side: THREE.BackSide }));
    visorRim.scale.set(1.025, 1.03, 1.2);
    const visorZ = HEAD.d / 2 - 0.03;
    visor.position.set(0, 0.85, visorZ);
    visorRim.position.copy(visor.position);
    this.screenCanvas = canvas(SCREEN.w * SCREEN.px, SCREEN.h * SCREEN.px);
    this.screenCtx = this.screenCanvas.getContext("2d");
    this.screenTex = texture(this.screenCanvas);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 1.18), new THREE.MeshBasicMaterial({
      map: this.screenTex, transparent: true, depthWrite: false, toneMapped: false,
    }));
    screen.position.set(0, 0.85, visorZ + 0.062);
    this.head.add(visorRim, visor, screen);

    // Ścieżki logo do animacji „myślenia” i ich długości (do rysowania kreską)
    this.logoPaths = [...LOGO_PATHS, "M288 256 H399"].map((d) => {
      const svgPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      svgPath.setAttribute("d", d);
      return { path: new Path2D(d), length: svgPath.getTotalLength() };
    });
  }

  mount() {
    const host = this.a.host;
    host.innerHTML = "";
    host.classList.add("three");
    host.appendChild(this.renderer.domElement);
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.a.host;
    if (!w || !h || (w === this.size[0] && h === this.size[1])) return;
    this.size = [w, h];
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // „Ekran” wizjera rysowany jak w wersji 2D, w tych samych współrzędnych
  drawScreen(s) {
    const g = this.screenCtx, { x, y, w, h, r, px } = SCREEN;
    g.setTransform(px, 0, 0, px, -x * px, -y * px);
    g.clearRect(x, y, w, h);
    g.save();
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.clip();
    g.fillStyle = "rgba(255,255,255,0.045)";
    for (let row = y; row < y + h; row += 3) g.fillRect(x, row, w, 1);
    g.shadowBlur = 14;
    if (s.cheeks > 0.01) {
      g.globalAlpha = s.cheeks;
      g.fillStyle = g.shadowColor = "#FF8FB1";
      for (const cx of [148, 252]) {
        g.beginPath();
        g.roundRect(cx - 8, ROBOT_MOUTH_Y - 14, 16, 6, 3);
        g.fill();
      }
    }
    g.fillStyle = g.shadowColor = s.color;
    g.globalAlpha = s.eyeOpacity;
    for (const eye of s.eyes) {
      g.save();
      g.clip(new Path2D(eye.lid));
      g.fill(new Path2D(eye.shape));
      g.restore();
    }
    g.globalAlpha = s.barOpacity;
    for (const bar of s.bars) {
      g.beginPath();
      g.roundRect(bar.x - 2.1, bar.y - bar.h / 2, 4.2, bar.h, 2);
      g.fill();
    }
    if (s.thinking > 0.02) {
      g.globalAlpha = s.thinking;
      const scale = 0.19;
      g.translate(200 - 256 * scale, 166 - 256 * scale);
      g.scale(scale, scale);
      g.lineWidth = 44;
      g.lineCap = "round";
      this.logoPaths.forEach(({ path, length }, i) => {
        g.strokeStyle = g.shadowColor = i === 3 ? ORANGE : THINK_COLOR;
        g.setLineDash([length * s.logo[i], length * 2]);
        g.stroke(path);
      });
    }
    g.restore();
    this.screenTex.needsUpdate = true;
  }

  render() {
    const a = this.a, v = a.v, t = a.t;
    this.resize();
    const s = robotScreen(a);

    // Oddech i wzruszenie ramion; głowa obraca się naprawdę: w bok, przechyla i kiwa
    const bodyY = -(a.breath * 0.8 - v.shrug * 5) / 100;
    this.body.position.y = bodyY;
    this.neck.position.set(v.tx / 100, NECK_Y - (v.ty + v.pitch * 2.5) / 100, 0);
    this.neck.rotation.set(v.pitch * 0.14, v.yaw * 0.75, -v.rot * DEG);
    const sway = Math.sin(t * 2.3) * (a.state === "speaking" ? 3 : 1.2) - v.rot * 0.6;
    this.antenna.rotation.z = -sway * DEG;

    // Przewody od dołu głowy (z jej ruchem) do kołnierza
    this.scene.updateMatrixWorld();
    CABLE_X.forEach((x, i) => {
      const start = this.head.localToWorld(new THREE.Vector3(x, 0.02, 0));
      const end = new THREE.Vector3(x * 0.12, COLLAR_Y + 0.05 + bodyY, 0);
      const curve = new THREE.CubicBezierCurve3(start, start.clone().add(new THREE.Vector3(0, -0.36, 0)),
                                                end.clone().add(new THREE.Vector3(x * 0.13, 0.26, 0)), end);
      this.cables[i].geometry.dispose();
      this.cables[i].geometry = new THREE.TubeGeometry(curve, 16, 0.045, 8);
    });

    this.earAngle = (this.earAngle + robotEarSpeed(a) * a.dt) % 360;
    this.earRings.forEach((ring, i) => (ring.rotation.x = (i ? -this.earAngle : this.earAngle) * DEG));
    for (const { dot, glow, kind } of this.lit) {
      const level = kind === "antenna" ? s.antenna : s.ears;
      dot.material.color.set(s.color);
      glow.material.color.set(s.color);
      glow.material.opacity = level * 0.8;
    }
    this.chest.emissiveIntensity = s.chest * 1.6;
    this.chestGlow.material.opacity = s.chest * 0.7;

    this.drawScreen(s);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.scene.traverse((obj) => {
      obj.geometry?.dispose();
      for (const m of [].concat(obj.material || [])) {
        m.map?.dispose();
        m.emissiveMap?.dispose();
        m.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // przeglądarka ma limit kontekstów WebGL — przy zmianie avatara zwalniamy
    this.a.host.classList.remove("three");
  }
}
