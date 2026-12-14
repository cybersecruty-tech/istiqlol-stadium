// Farg'ona around the stadium, built from OpenStreetMap data (© OpenStreetMap contributors, ODbL).
import * as THREE from 'three';
import data from './data/fergana.json';
import { insideSE, PLAZA, Y } from './stadium.js';

export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CLEAR = { a: PLAZA.a + 3, b: PLAZA.b + 3 };
const inClear = (x, z) => insideSE(x, z, CLEAR.a, CLEAR.b);

const ROAD_STYLE = {
  major: { y: 0.3, day: '#fbfaf6', night: '#3a3f4a', glow: 0.35 },
  minor: { y: 0.26, day: '#f4f1ea', night: '#2c313b', glow: 0.18 },
  foot: { y: 0.2, day: '#e4dccb', night: '#22262e', glow: 0 },
  water: { y: 0.16, day: '#8fc3e3', night: '#1b2c44', glow: 0 },
};
const roadClass = (k) => {
  if (k === 'water') return 'water';
  if (['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(k)) return 'major';
  if (['residential', 'unclassified', 'living_street', 'service', 'pedestrian'].includes(k)) return 'minor';
  return 'foot';
};
const AREA_STYLE = {
  park: '#bcd9a0',
  grass: '#c6e0aa',
  water: '#8fc3e3',
  pitch: '#93c97c',
  track: '#c47c60',
  parking: '#dad7d0',
  plaza: '#e8e2d6',
};

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function windowTextures() {
  const S = 256;
  const N = 8;
  const cs = S / N;
  const rand = rng(77);
  const day = canvasTex(S, S, (c) => {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, S, S);
    c.fillStyle = '#aebccb';
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) c.fillRect(i * cs + cs * 0.27, j * cs + cs * 0.24, cs * 0.46, cs * 0.44);
  });
  const night = canvasTex(S, S, (c) => {
    c.fillStyle = '#000000';
    c.fillRect(0, 0, S, S);
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const r = rand();
        if (r < 0.3) c.fillStyle = rand() < 0.5 ? '#ffcf86' : '#ffe6b8';
        else if (r < 0.42) c.fillStyle = '#8fb3ff';
        else continue;
        c.fillRect(i * cs + cs * 0.27, j * cs + cs * 0.24, cs * 0.46, cs * 0.44);
      }
  });
  return { day, night };
}

function polygonArea(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i];
    const [x2, z2] = p[(i + 1) % p.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function flatPolys(polys, y) {
  const pos = [];
  for (const p of polys) {
    const contour = p.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const t of tris) for (const i of t) pos.push(p[i][0], y, p[i][1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function ribbons(lines, y) {
  const pos = [];
  const push = (x, z) => pos.push(x, y, z);
  for (const { p, w } of lines) {
    const hw = w / 2;
    for (let i = 0; i < p.length - 1; i++) {
      const [x1, z1] = p[i];
      const [x2, z2] = p[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * hw;
      const nz = (dx / len) * hw;
      push(x1 + nx, z1 + nz);
      push(x2 + nx, z2 + nz);
      push(x2 - nx, z2 - nz);
      push(x1 + nx, z1 + nz);
      push(x2 - nx, z2 - nz);
      push(x1 - nx, z1 - nz);
    }
    // round joints so corners have no gaps
    for (const [x, z] of p) {
      const seg = 8;
      for (let s = 0; s < seg; s++) {
        const a0 = (s / seg) * Math.PI * 2;
        const a1 = ((s + 1) / seg) * Math.PI * 2;
        push(x, z);
        push(x + Math.cos(a1) * hw, z + Math.sin(a1) * hw);
        push(x + Math.cos(a0) * hw, z + Math.sin(a0) * hw);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const nor = new Float32Array(pos.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

// split a polyline into pieces that stay outside the stadium plaza
function clipLine(p) {
  const out = [];
  let cur = [];
  for (const pt of p) {
    if (inClear(pt[0], pt[1])) {
      if (cur.length > 1) out.push(cur);
      cur = [];
    } else cur.push(pt);
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

export function buildCity() {
  const group = new THREE.Group();
  const hooks = [];
  const rand = rng(2024);

  // ground
  const groundMat = new THREE.MeshStandardMaterial({ color: '#e8e2d2', roughness: 1 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // land-use areas
  const byKind = {};
  for (const a of data.areas) {
    if (!AREA_STYLE[a.k]) continue;
    const cx = a.p.reduce((s, q) => s + q[0], 0) / a.p.length;
    const cz = a.p.reduce((s, q) => s + q[1], 0) / a.p.length;
    if (inClear(cx, cz)) continue;
    (byKind[a.k] ||= []).push(a.p);
  }
  for (const [k, polys] of Object.entries(byKind)) {
    const m = new THREE.Mesh(flatPolys(polys, 0.12), new THREE.MeshStandardMaterial({ color: AREA_STYLE[k], roughness: 1, side: THREE.DoubleSide }));
    m.receiveShadow = true;
    group.add(m);
  }

  // roads
  const roadLines = { major: [], minor: [], foot: [], water: [] };
  for (const r of data.roads) for (const piece of clipLine(r.p)) roadLines[roadClass(r.k)].push({ p: piece, w: r.w, k: r.k });
  for (const [cls, lines] of Object.entries(roadLines)) {
    if (!lines.length) continue;
    const st = ROAD_STYLE[cls];
    const mat = new THREE.MeshStandardMaterial({ color: st.day, roughness: 0.95, side: THREE.DoubleSide, emissive: '#ffb259', emissiveIntensity: 0 });
    const day = new THREE.Color(st.day);
    const night = new THREE.Color(st.night);
    hooks.push((k) => {
      mat.color.copy(day).lerp(night, k);
      mat.emissiveIntensity = k * st.glow * 0.25;
    });
    const m = new THREE.Mesh(ribbons(lines, st.y), mat);
    m.receiveShadow = true;
    group.add(m);
  }
  // paths from the plaza to the street so the stadium does not float
  const walk = [];
  for (const [x1, z1, x2, z2] of [
    [-PLAZA.a + 6, 0, -PLAZA.a - 40, 0],
    [PLAZA.a - 6, 0, PLAZA.a + 40, 0],
    [0, -PLAZA.b + 6, 0, -PLAZA.b - 40],
    [0, PLAZA.b - 6, 0, PLAZA.b + 40],
  ])
    walk.push({ p: [[x1, z1], [x2, z2]], w: 9 });
  group.add(new THREE.Mesh(ribbons(walk, Y.plaza - 0.01), new THREE.MeshStandardMaterial({ color: '#dcd6ca', roughness: 1, side: THREE.DoubleSide })));

  // buildings
  const PAL_WALL = ['#f6f2ea', '#efe7da', '#e9ecef', '#f3e5d4', '#e3e9e1', '#faf7f1', '#efe2cf', '#e6e2ea'].map((c) => new THREE.Color(c));
  const PAL_ROOF = ['#cdc8be', '#b8bdc3', '#c9b8a4', '#d6d2c8', '#a9b2b8', '#c7a58a'].map((c) => new THREE.Color(c));
  const wallP = [];
  const wallUV = [];
  const wallC = [];
  const roofP = [];
  const roofC = [];
  const boxes = new Map();
  const CELL = 25;
  const addBox = (minx, minz, maxx, maxz) => {
    for (let cx = Math.floor(minx / CELL); cx <= Math.floor(maxx / CELL); cx++)
      for (let cz = Math.floor(minz / CELL); cz <= Math.floor(maxz / CELL); cz++) {
        const key = cx * 10000 + cz;
        if (!boxes.has(key)) boxes.set(key, []);
        boxes.get(key).push([minx, minz, maxx, maxz]);
      }
  };
  const blocked = (x, z, m = 1.5) => {
    const list = boxes.get(Math.floor(x / CELL) * 10000 + Math.floor(z / CELL));
    if (!list) return false;
    return list.some(([a, b, c, d]) => x > a - m && x < c + m && z > b - m && z < d + m);
  };

  for (const b of data.buildings) {
    let p = b.p;
    if (p.length < 3) continue;
    if (p.some(([x, z]) => inClear(x, z))) continue;
    const area = Math.abs(polygonArea(p));
    if (area < 8) continue;
    let per = 0;
    for (let i = 0; i < p.length; i++) {
      const [x1, z1] = p[i];
      const [x2, z2] = p[(i + 1) % p.length];
      per += Math.hypot(x2 - x1, z2 - z1);
    }
    let h = b.h;
    const r = rand();
    if (!h) {
      if (area < 120) h = 3.6 + r * 2.8;
      else if (area < 420) h = 4.5 + r * 4.5;
      else if ((per * per) / area > 28) h = r < 0.15 ? 27 : 15.5;
      else h = 8 + r * 6;
    }
    if (polygonArea(p) < 0) p = [...p].reverse();
    const wc = PAL_WALL[Math.floor(rand() * PAL_WALL.length)];
    const rc = PAL_ROOF[Math.floor(rand() * PAL_ROOF.length)];
    let acc = rand() * 24;
    let minx = Infinity;
    let minz = Infinity;
    let maxx = -Infinity;
    let maxz = -Infinity;
    for (let i = 0; i < p.length; i++) {
      const [x1, z1] = p[i];
      const [x2, z2] = p[(i + 1) % p.length];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const u0 = acc / 24;
      const u1 = (acc + len) / 24;
      const v1 = h / 25.6;
      acc += len;
      wallP.push(x1, 0, z1, x2, 0, z2, x2, h, z2, x1, 0, z1, x2, h, z2, x1, h, z1);
      wallUV.push(u0, 0, u1, 0, u1, v1, u0, 0, u1, v1, u0, v1);
      for (let k = 0; k < 6; k++) wallC.push(wc.r, wc.g, wc.b);
      minx = Math.min(minx, x1);
      maxx = Math.max(maxx, x1);
      minz = Math.min(minz, z1);
      maxz = Math.max(maxz, z1);
    }
    addBox(minx, minz, maxx, maxz);
    const contour = p.map(([x, z]) => new THREE.Vector2(x, z));
    for (const t of THREE.ShapeUtils.triangulateShape(contour, [])) {
      for (const i of t) {
        roofP.push(p[i][0], h, p[i][1]);
        roofC.push(rc.r, rc.g, rc.b);
      }
    }
  }
  const win = windowTextures();
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallP, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUV, 2));
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wallC, 3));
  wallGeo.computeVertexNormals();
  const wallMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: win.day,
    emissive: '#ffffff',
    emissiveMap: win.night,
    emissiveIntensity: 0,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  hooks.push((k) => (wallMat.emissiveIntensity = k * 1.3));
  const walls = new THREE.Mesh(wallGeo, wallMat);
  walls.castShadow = walls.receiveShadow = true;
  group.add(walls);
  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofP, 3));
  roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(roofC, 3));
  roofGeo.computeVertexNormals();
  const roofs = new THREE.Mesh(roofGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  roofs.castShadow = roofs.receiveShadow = true;
  group.add(roofs);

  // trees: around the plaza, along streets and in parks
  const trees = [];
  const tryTree = (x, z) => {
    if (trees.length >= 4200) return;
    if (inClear(x, z) || blocked(x, z)) return;
    trees.push([x, z, 0.8 + rand() * 0.6]);
  };
  for (let i = 0; i < 120; i++) {
    const t = (i / 120) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const k = 2 / 2.6;
    const x = (PLAZA.a + 6) * Math.sign(c) * Math.pow(Math.abs(c), k);
    const z = (PLAZA.b + 6) * Math.sign(s) * Math.pow(Math.abs(s), k);
    if (Math.abs(x) < 8 || Math.abs(z) < 8) continue; // keep the walkways open
    if (!blocked(x, z)) trees.push([x, z, 1 + rand() * 0.4]);
  }
  for (const cls of ['major', 'minor']) {
    for (const { p, w } of roadLines[cls]) {
      if (w < 7) continue;
      for (let i = 0; i < p.length - 1; i++) {
        const [x1, z1] = p[i];
        const [x2, z2] = p[i + 1];
        const len = Math.hypot(x2 - x1, z2 - z1);
        const nx = -(z2 - z1) / len;
        const nz = (x2 - x1) / len;
        const off = w / 2 + 2.6;
        for (let s = 6; s < len - 4; s += 11) {
          const x = x1 + ((x2 - x1) * s) / len;
          const z = z1 + ((z2 - z1) * s) / len;
          tryTree(x + nx * off, z + nz * off);
          tryTree(x - nx * off, z - nz * off);
        }
      }
    }
  }
  for (const a of data.areas) {
    if (a.k !== 'park' && a.k !== 'grass') continue;
    const xs = a.p.map((q) => q[0]);
    const zs = a.p.map((q) => q[1]);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const n = Math.min(400, Math.abs(polygonArea(a.p)) / 70);
    for (let i = 0; i < n; i++) {
      const x = x0 + rand() * (x1 - x0);
      const z = z0 + rand() * (z1 - z0);
      if (pointInPoly(x, z, a.p)) tryTree(x, z);
    }
  }
  const crownGeo = new THREE.IcosahedronGeometry(1, 0);
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.32, 1, 5);
  trunkGeo.translate(0, 0.5, 0);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, flatShading: true }), trees.length);
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#7a5a3e', roughness: 1 }), trees.length);
  const GREENS = ['#5f9a49', '#4e8b41', '#6aa652', '#79b05c', '#447f3a', '#8bb866'].map((c) => new THREE.Color(c));
  const o = new THREE.Object3D();
  trees.forEach(([x, z, s], i) => {
    const th = 2.4 * s;
    o.position.set(x, 0, z);
    o.rotation.set(0, rand() * 6.28, 0);
    o.scale.set(1, th, 1);
    o.updateMatrix();
    trunks.setMatrixAt(i, o.matrix);
    const r = 2.4 * s;
    o.position.set(x, th + r * 0.7, z);
    o.scale.set(r, r * 1.15, r);
    o.updateMatrix();
    crowns.setMatrixAt(i, o.matrix);
    crowns.setColorAt(i, GREENS[Math.floor(rand() * GREENS.length)]);
  });
  crowns.castShadow = trunks.castShadow = true;
  group.add(crowns, trunks);

  const gDay = new THREE.Color('#e8e2d2');
  const gNight = new THREE.Color('#1a2130');
  hooks.push((k) => groundMat.color.copy(gDay).lerp(gNight, k * 0.6));
  return { group, hooks, treeCount: trees.length };
}
