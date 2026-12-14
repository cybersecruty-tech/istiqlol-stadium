// Istiqlol stadium (Farg'ona) – procedural 3D model.
// Origin = centre of the football pitch, x = east, z = south (north = -z), y = up.
// The pitch runs north–south, like the real one (OpenStreetMap way 419477045).
import * as THREE from 'three';

export const SE_N = 2.6; // superellipse exponent: oval bowl with straight-ish sides
export const TRACK_IN = { a: 44, b: 74 };
export const TRACK_OUT = { a: 53, b: 83 };
export const BOWL = { a0: 54, b0: 88, rows: 22, tread: 0.86, rise: 0.45, h0: 2.0 };
export const DEPTH = BOWL.rows * BOWL.tread;
export const TOP_Y = BOWL.h0 + BOWL.rows * BOWL.rise;
export const PARAPET_Y = TOP_Y + 1.1;
export const OUTER_D = DEPTH + 0.35;
export const PLAZA = { a: 94, b: 128 };
export const SEAT_W = 0.5;

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

export const Y = { plaza: 0.2, field: 0.3, track: 0.38, pitch: 0.46 };

export function se(t, a, b, y = 0, out = new THREE.Vector3()) {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return out.set(
    a * Math.sign(c) * Math.pow(Math.abs(c), 2 / SE_N),
    y,
    b * Math.sign(s) * Math.pow(Math.abs(s), 2 / SE_N),
  );
}
export const bowlPoint = (t, d, y = 0, out) => se(t, BOWL.a0 + d, BOWL.b0 + d, y, out);
export const insideSE = (x, z, a, b) => Math.pow(Math.abs(x) / a, SE_N) + Math.pow(Math.abs(z) / b, SE_N) < 1;
export const rowY = (r) => BOWL.h0 + r * BOWL.rise;

export function inwardAt(t, d, out = new THREE.Vector3()) {
  const p = bowlPoint(t, d);
  const q = bowlPoint(t, d - 1);
  return out.subVectors(q, p).setY(0).normalize();
}

// Arc-length table for one ring of the bowl so seats can be spaced evenly.
export class Ring {
  constructor(d, K = 2048) {
    this.d = d;
    this.K = K;
    this.s = new Float32Array(K + 1);
    const p = bowlPoint(0, d);
    const q = new THREE.Vector3();
    for (let i = 1; i <= K; i++) {
      bowlPoint((i / K) * TAU, d, 0, q);
      this.s[i] = this.s[i - 1] + p.distanceTo(q);
      p.copy(q);
    }
    this.length = this.s[K];
  }
  sAt(t) {
    const k = Math.floor(t / TAU);
    const f = ((t - k * TAU) / TAU) * this.K;
    const i = Math.min(this.K - 1, Math.floor(f));
    return this.s[i] + (this.s[i + 1] - this.s[i]) * (f - i) + k * this.length;
  }
  tAt(s) {
    const k = Math.floor(s / this.length);
    const r = s - k * this.length;
    let lo = 0;
    let hi = this.K;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.s[m] <= r) lo = m;
      else hi = m;
    }
    const f = lo + (r - this.s[lo]) / Math.max(1e-6, this.s[lo + 1] - this.s[lo]);
    return (f / this.K) * TAU + k * TAU;
  }
}

// t is the superellipse angle: 0 = east, 90 = south, 180 = west, 270 = north.
export const STANDS = [
  { id: 'E', name: 'Sharqiy tribuna', from: -30, to: 30, nb: 5, price: 60000, demand: 0.42, gate: 3 },
  { id: 'SE', name: 'Janubi-sharqiy burchak', from: 30, to: 60, nb: 2, price: 35000, demand: 0.3, gate: 4 },
  { id: 'S', name: 'Janubiy tribuna', from: 60, to: 120, nb: 4, price: 30000, demand: 0.55, gate: 5 },
  { id: 'SW', name: "Janubi-g'arbiy burchak", from: 120, to: 150, nb: 2, price: 35000, demand: 0.3, gate: 6 },
  { id: 'W', name: "G'arbiy markaziy tribuna", from: 150, to: 210, nb: 5, price: 90000, demand: 0.6, gate: 7 },
  { id: 'NW', name: "Shimoli-g'arbiy burchak", from: 210, to: 240, nb: 2, price: 35000, demand: 0.3, gate: 8 },
  { id: 'N', name: 'Shimoliy tribuna', from: 240, to: 300, nb: 4, price: 30000, demand: 0.6, gate: 1 },
  { id: 'NE', name: 'Shimoli-sharqiy burchak', from: 300, to: 330, nb: 2, price: 35000, demand: 0.3, gate: 2 },
];

/* ------------------------------------------------------------------ helpers */

function canvasTex(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function glowTexture() {
  return canvasTex(128, 128, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, w);
  });
}

function fillSE(a, b, y, material, T = 256) {
  const pos = [0, y, 0];
  const idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= T; i++) {
    se((i / T) * TAU, a, b, y, p);
    pos.push(p.x, p.y, p.z);
    if (i < T) idx.push(0, i + 2, i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.receiveShadow = true;
  return m;
}

function ringSE(a1, b1, a2, b2, y, material, T = 384) {
  const pos = [];
  const idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= T; i++) {
    const t = (i / T) * TAU;
    se(t, a1, b1, y, p);
    pos.push(p.x, p.y, p.z);
    se(t, a2, b2, y, p);
    pos.push(p.x, p.y, p.z);
    if (i < T) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.receiveShadow = true;
  return m;
}

// Vertical band that follows a bowl ring (facade, LED cornice …)
function bandSE(d, y0, y1, material, T = 512) {
  const pos = [];
  const idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= T; i++) {
    const t = (i / T) * TAU;
    bowlPoint(t, d, y0, p);
    pos.push(p.x, p.y, p.z);
    bowlPoint(t, d, y1, p);
    pos.push(p.x, p.y, p.z);
    if (i < T) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}

/* ------------------------------------------------------------------ parts */

function buildPlaza() {
  const g = new THREE.Group();
  const paving = canvasTex(
    256,
    256,
    (c, w) => {
      c.fillStyle = '#dcd6ca';
      c.fillRect(0, 0, w, w);
      c.strokeStyle = 'rgba(120,110,95,0.18)';
      c.lineWidth = 2;
      for (let i = 0; i <= w; i += 32) {
        c.beginPath();
        c.moveTo(i, 0);
        c.lineTo(i, w);
        c.moveTo(0, i);
        c.lineTo(w, i);
        c.stroke();
      }
    },
    { repeat: true },
  );
  const plazaMat = new THREE.MeshStandardMaterial({ map: paving, roughness: 0.95 });
  const plaza = fillSE(PLAZA.a, PLAZA.b, Y.plaza, plazaMat);
  // world-space UVs for paving tiles (one tile = 2 m)
  const pa = plaza.geometry.attributes.position;
  const uv = new Float32Array(pa.count * 2);
  for (let i = 0; i < pa.count; i++) {
    uv[i * 2] = pa.getX(i) / 16;
    uv[i * 2 + 1] = pa.getZ(i) / 16;
  }
  plaza.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.add(plaza);
  // green lawn strip right around the facade
  const lawn = ringSE(
    BOWL.a0 + OUTER_D + 1.5,
    BOWL.b0 + OUTER_D + 1.5,
    BOWL.a0 + OUTER_D + 7,
    BOWL.b0 + OUTER_D + 7,
    Y.plaza + 0.04,
    new THREE.MeshStandardMaterial({ color: '#6fae5a', roughness: 1 }),
  );
  g.add(lawn);
  return g;
}

function pitchTexture() {
  // 72 x 108 m plane: 68 x 105 pitch + run-off
  const W = 1152;
  const H = 1728;
  const s = W / 72;
  return canvasTex(W, H, (c) => {
    const stripe = 105 / 14;
    for (let i = 0; i < 16; i++) {
      c.fillStyle = i % 2 ? '#3f9a3a' : '#368d33';
      c.fillRect(0, (1.5 + i * stripe) * s - stripe * s, W, stripe * s + 1);
    }
    c.strokeStyle = 'rgba(255,255,255,0.92)';
    c.fillStyle = 'rgba(255,255,255,0.92)';
    c.lineWidth = 0.14 * s;
    const X = (m) => (2 + m) * s;
    const Z = (m) => (1.5 + m) * s;
    c.strokeRect(X(0), Z(0), 68 * s, 105 * s);
    c.beginPath();
    c.moveTo(X(0), Z(52.5));
    c.lineTo(X(68), Z(52.5));
    c.stroke();
    c.beginPath();
    c.arc(X(34), Z(52.5), 9.15 * s, 0, TAU);
    c.stroke();
    const dot = (x, z) => {
      c.beginPath();
      c.arc(X(x), Z(z), 0.25 * s, 0, TAU);
      c.fill();
    };
    dot(34, 52.5);
    for (const end of [0, 1]) {
      const zz = (m) => (end ? 105 - m : m);
      const box = (w, d) => {
        c.beginPath();
        c.moveTo(X(34 - w / 2), Z(zz(0)));
        c.lineTo(X(34 - w / 2), Z(zz(d)));
        c.lineTo(X(34 + w / 2), Z(zz(d)));
        c.lineTo(X(34 + w / 2), Z(zz(0)));
        c.stroke();
      };
      box(40.32, 16.5);
      box(18.32, 5.5);
      dot(34, zz(11));
      const a = Math.acos(5.5 / 9.15);
      c.beginPath();
      if (end) c.arc(X(34), Z(zz(11)), 9.15 * s, -Math.PI / 2 - a, -Math.PI / 2 + a);
      else c.arc(X(34), Z(zz(11)), 9.15 * s, Math.PI / 2 - a, Math.PI / 2 + a);
      c.stroke();
    }
    for (const [x, z, a0] of [
      [0, 0, 0],
      [68, 0, Math.PI / 2],
      [68, 105, Math.PI],
      [0, 105, -Math.PI / 2],
    ]) {
      c.beginPath();
      c.arc(X(x), Z(z), 1 * s, a0, a0 + Math.PI / 2);
      c.stroke();
    }
  });
}

function adTexture() {
  return canvasTex(
    2048,
    64,
    (c, w, h) => {
      c.fillStyle = '#0b6a3a';
      c.fillRect(0, 0, w, h);
      c.font = '900 40px system-ui, "Segoe UI", Arial, sans-serif';
      c.textBaseline = 'middle';
      const words = ['NEFTCHI', "FARG'ONA", 'ISTIQLOL', 'NEFTCHI', 'OLG\'A!'];
      let x = 20;
      words.forEach((wd, i) => {
        c.fillStyle = i % 2 ? '#f5c518' : '#ffffff';
        c.fillText(wd, x, h / 2 + 2);
        x += c.measureText(wd).width + 70;
      });
    },
    { repeat: true },
  );
}

function buildField(hooks) {
  const g = new THREE.Group();
  g.add(fillSE(BOWL.a0 + 0.05, BOWL.b0 + 0.05, Y.field, new THREE.MeshStandardMaterial({ color: '#2f7a33', roughness: 1 })));
  g.add(ringSE(TRACK_IN.a, TRACK_IN.b, TRACK_OUT.a, TRACK_OUT.b, Y.track, new THREE.MeshStandardMaterial({ color: '#b4523a', roughness: 0.95 })));
  // lane lines
  const laneMat = new THREE.LineBasicMaterial({ color: '#f3e9e2', transparent: true, opacity: 0.75 });
  const p = new THREE.Vector3();
  for (let l = 0; l <= 7; l++) {
    const off = (l * (TRACK_OUT.a - TRACK_IN.a)) / 7;
    const pts = [];
    for (let i = 0; i <= 256; i++) pts.push(se((i / 256) * TAU, TRACK_IN.a + off, TRACK_IN.b + off, Y.track + 0.02, p).clone());
    g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), laneMat));
  }
  // pitch
  const tex = pitchTexture();
  const pitchMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0 });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(72, 108), pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = Y.pitch;
  pitch.receiveShadow = true;
  g.add(pitch);
  hooks.push((k) => (pitchMat.emissiveIntensity = k * 0.22));

  // goals
  const goalMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 });
  const netMat = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.25, side: THREE.DoubleSide });
  for (const sgn of [-1, 1]) {
    const goal = new THREE.Group();
    const post = new THREE.BoxGeometry(0.12, 2.44, 0.12);
    for (const x of [-3.66, 3.66]) {
      const m = new THREE.Mesh(post, goalMat);
      m.position.set(x, 1.22, 0);
      goal.add(m);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(7.44, 0.12, 0.12), goalMat);
    bar.position.y = 2.44;
    goal.add(bar);
    const net = new THREE.Mesh(new THREE.BoxGeometry(7.32, 2.4, 2), netMat);
    net.position.set(0, 1.2, sgn * 1.0);
    goal.add(net);
    goal.position.set(0, Y.pitch, sgn * 52.5);
    goal.traverse((o) => (o.castShadow = true));
    g.add(goal);
  }

  // LED advertising boards
  const ad = adTexture();
  const adMat = new THREE.MeshStandardMaterial({ map: ad, emissive: '#ffffff', emissiveMap: ad, emissiveIntensity: 0.25, roughness: 0.6 });
  const boards = [
    [38.5, 0, 100, Math.PI / 2],
    [-38.5, 0, 100, -Math.PI / 2],
    [0, 57, 56, Math.PI],
    [0, -57, 56, 0],
  ];
  for (const [x, z, len, ry] of boards) {
    const geo = new THREE.BoxGeometry(len, 0.95, 0.2);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (len / 40));
    const m = new THREE.Mesh(geo, adMat);
    m.position.set(x, Y.pitch + 0.5, z);
    m.rotation.y = ry;
    m.castShadow = true;
    g.add(m);
  }
  hooks.push((k) => (adMat.emissiveIntensity = 0.25 + k * 1.1));
  return g;
}

function buildBowl() {
  const T = 512;
  const P = [];
  const C = [];
  const col = {
    tread: new THREE.Color('#d2d3ce'),
    riser: new THREE.Color('#aeb1ac'),
    front: new THREE.Color('#0e6a3b'),
    facade: new THREE.Color('#f1ece2'),
    cap: new THREE.Color('#e7e2d6'),
  };
  const v = (t, d, y) => bowlPoint(t, d, y, new THREE.Vector3());
  const quad = (a, b, c, d, cl) => {
    for (const p of [a, b, c, a, c, d]) {
      P.push(p.x, p.y, p.z);
      C.push(cl.r, cl.g, cl.b);
    }
  };
  for (let i = 0; i < T; i++) {
    const ta = (i / T) * TAU;
    const tb = ((i + 1) / T) * TAU;
    quad(v(ta, 0, 0), v(tb, 0, 0), v(tb, 0, BOWL.h0), v(ta, 0, BOWL.h0), col.front);
    for (let r = 0; r < BOWL.rows; r++) {
      const y = rowY(r);
      const d0 = r * BOWL.tread;
      const d1 = (r + 1) * BOWL.tread;
      quad(v(ta, d0, y), v(tb, d0, y), v(tb, d1, y), v(ta, d1, y), col.tread);
      const y2 = r < BOWL.rows - 1 ? rowY(r + 1) : PARAPET_Y;
      quad(v(ta, d1, y), v(tb, d1, y), v(tb, d1, y2), v(ta, d1, y2), col.riser);
    }
    quad(v(ta, DEPTH, PARAPET_Y), v(tb, DEPTH, PARAPET_Y), v(tb, OUTER_D, PARAPET_Y), v(ta, OUTER_D, PARAPET_Y), col.cap);
    quad(v(ta, OUTER_D, 0), v(tb, OUTER_D, 0), v(tb, OUTER_D, PARAPET_Y), v(ta, OUTER_D, PARAPET_Y), col.facade);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const inMainBuilding = (p) => p.x < -60 && Math.abs(p.z) < 37;

function buildFacade(hooks) {
  const g = new THREE.Group();
  // colonnade
  const ring = new Ring(OUTER_D + 0.5, 1024);
  const n = Math.floor(ring.length / 6.4);
  const h = PARAPET_Y + 0.4;
  const colGeo = new THREE.BoxGeometry(1.1, h, 0.9);
  colGeo.translate(0, h / 2, 0);
  const list = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = ring.tAt((i / n) * ring.length);
    bowlPoint(t, OUTER_D + 0.5, 0, p);
    if (inMainBuilding(p)) continue;
    const q = bowlPoint(t, OUTER_D - 0.5);
    list.push([p.clone(), Math.atan2(q.x - p.x, q.z - p.z)]);
  }
  const cols = new THREE.InstancedMesh(colGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }), list.length);
  const o = new THREE.Object3D();
  list.forEach(([pos, ry], i) => {
    o.position.copy(pos);
    o.rotation.set(0, ry, 0);
    o.updateMatrix();
    cols.setMatrixAt(i, o.matrix);
  });
  cols.castShadow = true;
  cols.receiveShadow = true;
  g.add(cols);
  // cornice with LED strip (Neftchi green at night)
  const ledMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#19d46e', emissiveIntensity: 0, roughness: 0.5, side: THREE.DoubleSide });
  const cornice = bandSE(OUTER_D + 1.0, PARAPET_Y - 0.5, PARAPET_Y + 0.5, ledMat);
  g.add(cornice);
  const baseMat = new THREE.MeshStandardMaterial({ color: '#e9e3d6', emissive: '#f5c518', emissiveIntensity: 0, roughness: 0.6, side: THREE.DoubleSide });
  g.add(bandSE(OUTER_D + 1.0, 3.2, 3.6, baseMat));
  hooks.push((k) => {
    ledMat.emissiveIntensity = k * 2.4;
    baseMat.emissiveIntensity = k * 1.4;
  });
  return g;
}

function signTexture() {
  return canvasTex(2048, 128, (c, w, h) => {
    c.fillStyle = '#f5c518';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#16140c';
    c.font = '900 84px system-ui, "Segoe UI", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('ISTIQLOL  STADIONI', w / 2, h / 2 + 4);
  });
}

function glassTexture() {
  return canvasTex(
    256,
    256,
    (c, w) => {
      c.fillStyle = '#2f6aa6';
      c.fillRect(0, 0, w, w);
      const gr = c.createLinearGradient(0, 0, w, w);
      gr.addColorStop(0, 'rgba(255,255,255,0.25)');
      gr.addColorStop(0.5, 'rgba(255,255,255,0)');
      gr.addColorStop(1, 'rgba(255,255,255,0.12)');
      c.fillStyle = gr;
      c.fillRect(0, 0, w, w);
      c.fillStyle = '#d9dde2';
      for (let i = 0; i < w; i += 64) c.fillRect(i, 0, 5, w);
      for (let j = 0; j < w; j += 64) c.fillRect(0, j, w, 5);
    },
    { repeat: true },
  );
}

const roofMats = [];
function buildMainStand(hooks) {
  // West main stand: glass building, yellow columns and the roof with the yellow sign.
  const g = new THREE.Group();
  const x0 = -88;
  const x1 = -72.6;
  const zH = 34;
  const H = 16;
  const white = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, H, zH * 2), white);
  body.position.set((x0 + x1) / 2, H / 2, 0);
  body.castShadow = body.receiveShadow = true;
  g.add(body);

  const gt = glassTexture();
  gt.repeat.set(68 / 4, 11 / 4);
  const glassMat = new THREE.MeshStandardMaterial({ map: gt, roughness: 0.15, metalness: 0.4, emissive: '#7fc0ff', emissiveIntensity: 0 });
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(zH * 2 - 2, 11), glassMat);
  glass.rotation.y = -Math.PI / 2;
  glass.position.set(x0 - 0.05, 6.5, 0);
  g.add(glass);
  hooks.push((k) => (glassMat.emissiveIntensity = k * 0.55));

  const yellow = new THREE.MeshStandardMaterial({ color: '#f2c21b', roughness: 0.55 });
  const colGeo = new THREE.BoxGeometry(1.2, 14.5, 1.2);
  for (let z = -30; z <= 30; z += 7.5) {
    const c = new THREE.Mesh(colGeo, yellow);
    c.position.set(x0 - 3.2, 7.25, z);
    c.castShadow = true;
    g.add(c);
  }
  // entrance canopy slab over the columns
  const slab = new THREE.Mesh(new THREE.BoxGeometry(5, 0.6, zH * 2 - 2), white);
  slab.position.set(x0 - 2.2, 14.6, 0);
  slab.castShadow = true;
  g.add(slab);
  // steps
  const steps = new THREE.Mesh(new THREE.BoxGeometry(6, 0.5, 30), new THREE.MeshStandardMaterial({ color: '#c9c4b8' }));
  steps.position.set(x0 - 3, 0.45, 0);
  g.add(steps);

  // Roof over the stand: thin slab, slightly tilted toward the pitch
  const roofW = 92;
  const rx0 = -86;
  const rx1 = -55;
  const roofMat = new THREE.MeshStandardMaterial({ color: '#e9ecef', roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide, transparent: true });
  roofMats.push(roofMat);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(rx1 - rx0, 0.5, roofW), roofMat);
  roof.position.set((rx0 + rx1) / 2, 20.2, 0);
  roof.rotation.z = -0.05;
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);
  // roof supports
  const steel = new THREE.MeshStandardMaterial({ color: '#cfd4d8', roughness: 0.5, metalness: 0.4 });
  for (let z = -40; z <= 40; z += 16) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.7, 6, 0.7), steel);
    s.position.set(-80, 18.5, z);
    g.add(s);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(32, 0.6, 0.5), steel);
    beam.position.set(-70.5, 20.8, z);
    beam.rotation.z = -0.05;
    g.add(beam);
  }
  // yellow sign on the outer roof edge + fascia on pitch side
  const signTex = signTexture();
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissive: '#ffffff', emissiveMap: signTex, emissiveIntensity: 0.05, roughness: 0.5 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(roofW, 3.2), signMat);
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(rx0 - 0.3, 20.8, 0);
  g.add(sign);
  const backing = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.2, roofW), yellow);
  backing.position.set(rx0, 20.8, 0);
  g.add(backing);
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.6, roofW), yellow);
  fascia.position.set(rx1 + 0.2, 19.0, 0);
  g.add(fascia);
  hooks.push((k) => (signMat.emissiveIntensity = 0.05 + k * 0.7));
  return g;
}

function buildFloodlights(hooks) {
  const g = new THREE.Group();
  const mastMat = new THREE.MeshStandardMaterial({ color: '#b9c0c6', roughness: 0.5, metalness: 0.5 });
  const lampMat = new THREE.MeshStandardMaterial({ color: '#eeeeee', emissive: '#fff4d6', emissiveIntensity: 0.1 });
  const glow = new THREE.SpriteMaterial({ map: glowTexture(), color: '#fff1c9', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0, fog: false });
  const spots = [];
  const H = 44;
  for (const deg of [45, 135, 225, 315]) {
    const base = bowlPoint(deg * DEG, OUTER_D + 10, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.9, H, 10), mastMat);
    mast.position.set(base.x, H / 2, base.z);
    mast.castShadow = true;
    g.add(mast);
    const head = new THREE.Group();
    head.position.set(base.x, H + 2, base.z);
    head.lookAt(base.x * 0.1, -30, base.z * 0.1);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(10, 5.4, 0.6), mastMat);
    head.add(frame);
    const lamps = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 4.8), lampMat);
    lamps.position.z = 0.31;
    head.add(lamps);
    g.add(head);
    const sp = new THREE.Sprite(glow);
    sp.scale.set(38, 38, 1);
    sp.position.set(base.x * 0.985, H + 2, base.z * 0.985);
    g.add(sp);
    const spot = new THREE.SpotLight('#fff3dd', 0, 0, 0.62, 0.7, 0);
    spot.position.set(base.x, H + 2, base.z);
    spot.target.position.set(base.x * 0.2, 0, base.z * 0.2);
    g.add(spot, spot.target);
    spots.push(spot);
  }
  hooks.push((k) => {
    lampMat.emissiveIntensity = 0.1 + k * 5;
    glow.opacity = k * 0.9;
    for (const s of spots) s.intensity = k * 2.2;
  });
  return g;
}

/* ------------------------------------------------------------------ seats */

function makeSeatGeo() {
  const pan = new THREE.BoxGeometry(0.44, 0.07, 0.4);
  pan.translate(0, 0.44, 0.05);
  const back = new THREE.BoxGeometry(0.44, 0.44, 0.06);
  back.translate(0, 0.68, -0.17);
  const pos = [];
  const nor = [];
  for (const gg of [pan, back]) {
    const ng = gg.toNonIndexed();
    pos.push(...ng.attributes.position.array);
    nor.push(...ng.attributes.normal.array);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

export const SEAT_COLORS = {
  green: new THREE.Color('#0d7a42'),
  white: new THREE.Color('#eef2ef'),
  free: new THREE.Color('#22c55e'),
  sold: new THREE.Color('#8b939b'),
  selected: new THREE.Color('#f5c518'),
  hover: new THREE.Color('#9ef0b8'),
};

export function decorColor(block, i) {
  const r = block.rows[i];
  const n = block.nums[i];
  const last = block.rowLen[r - 1];
  if (r === 11 || r === 12 || n === 1 || n === last) return SEAT_COLORS.white;
  return SEAT_COLORS.green;
}

function makeOverlay(t0, t1, inset, midRing, color) {
  const s0 = midRing.sAt(t0) + inset;
  const s1 = midRing.sAt(t1) - inset;
  const ta = midRing.tAt(s0);
  const tb = midRing.tAt(s1);
  const nu = Math.max(8, Math.ceil(Math.abs(tb - ta) / (0.5 * DEG)));
  const nv = 4;
  const pos = [];
  const idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= nu; i++) {
    const t = ta + ((tb - ta) * i) / nu;
    for (let j = 0; j <= nv; j++) {
      const d = 0.15 + ((DEPTH - 0.3) * j) / nv;
      const y = BOWL.h0 + (d / BOWL.tread) * BOWL.rise + 1.0;
      bowlPoint(t, d, y, p);
      pos.push(p.x, p.y, p.z);
    }
  }
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j;
      const b = a + nv + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
  const m = new THREE.Mesh(g, mat);
  m.visible = false;
  m.renderOrder = 5;
  return m;
}

function buildBlock(id, stand, t0, t1, g0, g1, rings, geo, mat, midRing) {
  const pos = [];
  const rot = [];
  const rows = [];
  const nums = [];
  const rowLen = [];
  const rowAnchors = [];
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let r = 0; r < BOWL.rows; r++) {
    const ring = rings[r];
    const s0 = ring.sAt(t0) + g0;
    const s1 = ring.sAt(t1) - g1;
    const n = Math.floor((s1 - s0) / SEAT_W) + 1;
    rowLen.push(n);
    const off = s0 + (s1 - s0 - (n - 1) * SEAT_W) / 2;
    for (let i = 0; i < n; i++) {
      const t = ring.tAt(off + i * SEAT_W);
      bowlPoint(t, ring.d, rowY(r), p);
      bowlPoint(t, ring.d - 1, rowY(r), q);
      pos.push(p.x, p.y, p.z);
      rot.push(Math.atan2(q.x - p.x, q.z - p.z));
      rows.push(r + 1);
      nums.push(i + 1);
    }
    if (r % 3 === 0 || r === BOWL.rows - 1) {
      rowAnchors.push({ row: r + 1, pos: bowlPoint(ring.tAt(off - 1.1), ring.d, rowY(r) + 0.7) });
    }
  }
  const count = rot.length;
  const block = {
    id,
    stand,
    t0,
    t1,
    count,
    pos: new Float32Array(pos),
    rot: new Float32Array(rot),
    rows: new Uint8Array(rows),
    nums: new Uint16Array(nums),
    rowLen,
    rowAnchors,
  };
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const o = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    o.position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    o.rotation.set(0, rot[i], 0);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, decorColor(block, i));
  }
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  block.mesh = mesh;
  const tm = (t0 + t1) / 2;
  block.anchor = bowlPoint(tm, DEPTH / 2, rowY(BOWL.rows / 2));
  block.inward = inwardAt(tm, DEPTH / 2);
  block.top = bowlPoint(tm, DEPTH, PARAPET_Y + 2.5);
  block.halfWidth = (midRing.sAt(t1) - midRing.sAt(t0)) / 2;
  block.overlay = makeOverlay(t0, t1, 0.5, midRing, '#22c55e');
  block.overlay.userData.block = block;
  return block;
}

/* ------------------------------------------------------------------ main */

export function buildStadium() {
  const group = new THREE.Group();
  const hooks = [];
  group.add(buildPlaza());
  group.add(buildField(hooks));
  group.add(buildBowl());
  group.add(buildFacade(hooks));
  group.add(buildMainStand(hooks));
  group.add(buildFloodlights(hooks));

  const rings = [];
  for (let r = 0; r < BOWL.rows; r++) rings.push(new Ring((r + 0.55) * BOWL.tread));
  const midRing = new Ring(DEPTH / 2);
  const seatGeo = makeSeatGeo();
  const seatMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 });

  const stands = [];
  const blocks = [];
  let no = 101;
  STANDS.forEach((def, si) => {
    const t0 = def.from * DEG;
    const t1 = def.to * DEG;
    const dt = (t1 - t0) / def.nb;
    const tm = (t0 + t1) / 2;
    const stand = { ...def, index: si, t0, t1, blocks: [] };
    stand.anchor = bowlPoint(tm, DEPTH / 2, rowY(BOWL.rows / 2));
    stand.inward = inwardAt(tm, DEPTH / 2);
    stand.top = bowlPoint(tm, DEPTH, PARAPET_Y + 6);
    stand.halfWidth = (midRing.sAt(t1) - midRing.sAt(t0)) / 2;
    stand.overlay = makeOverlay(t0, t1, 1.4, midRing, '#22c55e');
    stand.overlay.userData.stand = stand;
    group.add(stand.overlay);
    for (let j = 0; j < def.nb; j++) {
      const bt0 = t0 + j * dt;
      const block = buildBlock(no++, stand, bt0, bt0 + dt, j === 0 ? 1.6 : 0.6, j === def.nb - 1 ? 1.6 : 0.6, rings, seatGeo, seatMat, midRing);
      group.add(block.mesh, block.overlay);
      stand.blocks.push(block);
      blocks.push(block);
    }
    stands.push(stand);
  });
  const capacity = blocks.reduce((s, b) => s + b.count, 0);
  const setRoofOpacity = (o) => roofMats.forEach((m) => {
    m.opacity = o;
    m.depthWrite = o > 0.99;
  });
  return { group, hooks, stands, blocks, capacity, setRoofOpacity };
}

export { UP };
