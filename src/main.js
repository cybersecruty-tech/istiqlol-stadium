import './style.css';
import * as THREE from 'three';
import QRCode from 'qrcode';
import { World } from './world.js';
import { buildStadium, SEAT_COLORS, decorColor } from './stadium.js';
import { buildCity } from './city.js';
import { Fireworks } from './fireworks.js';
import { getMatches, fmtDate, fmtShort, fmtTime, fmtNum, fmtPrice, priceFor, minPrice, gatesOpen, soldMap } from './data.js';
import { loadTickets, addTicket, boughtSet } from './tickets.js';
import { api, detectServer, decodeTaken, ApiError } from './api.js';
import { ICON } from './icons.js';

const $ = (s) => document.querySelector(s);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const D2R = Math.PI / 180;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
const portrait = () => innerWidth / innerHeight < 1;
const isMouse = (e) => e.pointerType === 'mouse';

const world = new World($('#scene'));
const { camera, controls } = world;
let matches = getMatches();
// server = null → demo mode (no backend, e.g. GitHub Pages); otherwise live sales through Payme/Click
let server = null;
const state = { mode: 'boot', match: null, stand: null, block: null, seat: -1, hover: null, look: null, sold: new Map(), bought: boughtSet(), avail: null };
let stadium = null;
let fireworks = null;

/* ------------------------------------------------------------------ static UI bits */
$('#skip').insertAdjacentHTML('beforeend', ICON.chevron);
$('#back-btn').innerHTML = ICON.back;
$('#view-close').innerHTML = ICON.close;
$('#tickets-btn').insertAdjacentHTML('afterbegin', ICON.ticket);
$('#install-btn').innerHTML = ICON.install;
$('#ios-share-icon').innerHTML = ICON.share;
$('#view-hint').innerHTML = `${ICON.hand} Atrofga qarash uchun suring`;

const SCREENS = ['#intro', '#map-ui', '#book-ui', '#view-ui', '#ticket'];
const showScreen = (id) => SCREENS.forEach((s) => $(s).classList.toggle('hidden', s !== id));
const show = (s, on = true) => $(s).classList.toggle('hidden', !on);

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  t.style.animation = 'none';
  void t.offsetWidth;
  t.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 1800);
}

/* ------------------------------------------------------------------ 3D-anchored labels */
class Labels {
  constructor(root) {
    this.root = root;
    this.items = [];
    this.v = new THREE.Vector3();
  }
  set(items) {
    this.clear();
    for (const it of items) {
      const el = document.createElement(it.onClick ? 'button' : 'div');
      el.className = `lbl ${it.cls || ''}`;
      el.innerHTML = it.html;
      if (it.onClick) {
        el.type = 'button';
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          it.onClick();
        });
      }
      this.root.appendChild(el);
      this.items.push({ el, pos: it.pos, key: it.key });
    }
    this.update();
  }
  highlight(key) {
    for (const it of this.items) it.el.classList.toggle('hot', key != null && it.key === key);
  }
  clear() {
    this.root.innerHTML = '';
    this.items = [];
  }
  update() {
    const w = innerWidth;
    const h = innerHeight;
    for (const it of this.items) {
      this.v.copy(it.pos).project(camera);
      const vis = this.v.z < 1 && Math.abs(this.v.x) < 1.15 && Math.abs(this.v.y) < 1.15;
      it.el.style.display = vis ? '' : 'none';
      if (vis) it.el.style.transform = `translate3d(${((this.v.x + 1) * w) / 2}px, ${((1 - this.v.y) * h) / 2}px, 0) translate(-50%, -50%)`;
    }
  }
}
const labels = new Labels($('#labels'));

const tip = { el: $('#tooltip'), pos: null, v: new THREE.Vector3() };
function showTooltip(pos, name, sub, price) {
  tip.pos = pos;
  tip.el.querySelector('.tt-name').textContent = name;
  tip.el.querySelector('.tt-sub').textContent = sub;
  tip.el.querySelector('.tt-price').textContent = price;
  tip.el.classList.remove('hidden');
  tip.el.style.animation = 'none';
  void tip.el.offsetWidth;
  tip.el.style.animation = 'pop .35s both';
  updateTooltip();
}
function hideTooltip() {
  tip.pos = null;
  tip.el.classList.add('hidden');
}
function updateTooltip() {
  if (!tip.pos) return;
  tip.v.copy(tip.pos).project(camera);
  const w = innerWidth;
  const h = innerHeight;
  const x = THREE.MathUtils.clamp(((tip.v.x + 1) * w) / 2, 100, w - 100);
  const y = THREE.MathUtils.clamp(((1 - tip.v.y) * h) / 2, 150, h - 40);
  tip.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, calc(-100% - 10px))`;
}

/* ------------------------------------------------------------------ camera views */
function sph(target, r, elev, az) {
  return V(target.x + r * Math.cos(elev) * Math.sin(az), target.y + r * Math.sin(elev), target.z + r * Math.cos(elev) * Math.cos(az));
}
function mapView() {
  if (portrait()) {
    const t = V(-15, 0, 110);
    return { pos: sph(t, 640, 52 * D2R, -16 * D2R), target: t };
  }
  const t = V(45, 0, -10);
  return { pos: sph(t, 520, 48 * D2R, 74 * D2R), target: t };
}
function overviewView() {
  const { v, h } = world.tanHalf();
  const el = 56 * D2R;
  if (portrait()) {
    const d = Math.max(92 / h, (125 * Math.sin(el) + 16) / v) * 1.02;
    const t = V(0, 0, 30);
    return { pos: sph(t, d, el, 0), target: t };
  }
  const d = Math.max(130 / h, (95 * Math.sin(el) + 16) / v) * 1.02;
  const t = V(26, 0, 0);
  return { pos: sph(t, d, el, 90 * D2R), target: t };
}
function frameOn(anchor, inward, halfW, elev, minD, maxD) {
  const { h } = world.tanHalf();
  const d = THREE.MathUtils.clamp(halfW / h, minD, maxD);
  const target = anchor.clone().addScaledVector(inward, 1.5);
  return { pos: sph(target, d, elev, Math.atan2(inward.x, inward.z)), target };
}
function setControls(kind) {
  const c = controls;
  c.target.copy(world.target);
  c.enableRotate = true;
  c.enableZoom = true;
  c.enablePan = kind === 'map';
  c.screenSpacePanning = false;
  if (kind === 'map') Object.assign(c, { minDistance: 160, maxDistance: 1150, minPolarAngle: 0.1, maxPolarAngle: 1.2 });
  else if (kind === 'stand') Object.assign(c, { minDistance: 110, maxDistance: 760, minPolarAngle: 0.08, maxPolarAngle: 1.3 });
  else Object.assign(c, { minDistance: 10, maxDistance: 280, minPolarAngle: 0.08, maxPolarAngle: 1.42 });
  c.enabled = true;
}

/* ------------------------------------------------------------------ prices / availability */
const standPrice = (s) => priceFor(s, state.match);
function soldOf(block) {
  if (!state.sold.has(block.id)) {
    if (server) {
      const a = state.avail;
      const taken = a?.blocks[block.id] ? decodeTaken(a.blocks[block.id], block.count) : new Uint8Array(block.count);
      if (a?.closedStands.includes(block.stand.id)) taken.fill(1);
      state.sold.set(block.id, taken);
    } else state.sold.set(block.id, soldMap(state.match, block, state.bought));
  }
  return state.sold.get(block.id);
}
const freeIn = (block) => soldOf(block).reduce((n, s) => n + (s ? 0 : 1), 0);
const freeInStand = (stand) => stand.blocks.reduce((n, b) => n + freeIn(b), 0);

/* ------------------------------------------------------------------ overlays & seat paint */
const OV = { base: ['#22c55e', 0.28], hover: ['#f5c518', 0.5], dim: ['#ffffff', 0.08] };
function tint(mesh, kind) {
  const [c, o] = OV[kind];
  mesh.material.color.set(c);
  mesh.material.opacity = o;
}
function hideOverlays() {
  for (const s of stadium.stands) s.overlay.visible = false;
  for (const b of stadium.blocks) b.overlay.visible = false;
}
const _c = new THREE.Color();
function paintBlock(block, selected = -1, hover = -1) {
  const sold = soldOf(block);
  for (let i = 0; i < block.count; i++) {
    let c = sold[i] ? SEAT_COLORS.sold : SEAT_COLORS.free;
    if (i === hover && !sold[i]) c = SEAT_COLORS.hover;
    if (i === selected) c = SEAT_COLORS.selected;
    block.mesh.setColorAt(i, c);
  }
  block.mesh.instanceColor.needsUpdate = true;
}
function restoreDecor(block) {
  if (!block) return;
  for (let i = 0; i < block.count; i++) block.mesh.setColorAt(i, _c.copy(decorColor(block, i)));
  block.mesh.instanceColor.needsUpdate = true;
}

/* ------------------------------------------------------------------ steps panel */
const STEP_TEXT = {
  1: ['1/4-qadam · Tribunani tanlang', 'Narxni ko‘rish uchun tribunaga bosing'],
  2: ['2/4-qadam · Blokni tanlang', 'O‘rindiqlarni ko‘rish uchun blokka bosing'],
  3: ['3/4-qadam · Joyingizni tanlang', 'Bo‘sh o‘rindiqqa bosing'],
};
function setStep(n) {
  [...$('#stepper').children].forEach((el, i) => {
    el.classList.toggle('done', i < n - 1);
    el.classList.toggle('on', i === n - 1);
  });
  $('#step-title').textContent = STEP_TEXT[n][0];
  $('#step-hint').textContent = STEP_TEXT[n][1];
  show('#legend', n === 3);
}
function renderNightBtn() {
  $('#night-btn').innerHTML = world.isNight ? ICON.sun : ICON.moon;
}

/* ------------------------------------------------------------------ flow: intro */
const intro = { t: 0, done: false };
function introCamera(t) {
  const a = 2.35 + t * 0.15;
  const r = 270 - Math.min(t, 9) * 11;
  const h = 125 - Math.min(t, 9) * 7.5;
  camera.position.set(Math.cos(a) * r, h, Math.sin(a) * r);
  world.look(V(0, 10, 0));
}
world.frameHooks.push((dt) => {
  if (state.mode !== 'intro') return;
  intro.t += dt;
  introCamera(intro.t);
  $('#intro-bar').style.width = `${Math.min(100, 45 + intro.t * 15)}%`;
  if (intro.t > 3.6) $('#intro-status').textContent = 'Tayyor! Xush kelibsiz';
  if (intro.t > 8.5) goMap();
});

async function boot() {
  world.setNight(true, true);
  introCamera(0);
  $('#intro-bar').style.width = '12%';
  await nextFrame();
  await nextFrame();
  stadium = buildStadium();
  world.scene.add(stadium.group);
  world.nightHooks.push(...stadium.hooks);
  $('#intro-bar').style.width = '30%';
  await nextFrame();
  const city = buildCity();
  world.scene.add(city.group);
  world.nightHooks.push(...city.hooks);
  fireworks = new Fireworks(world.scene);
  world.frameHooks.push((dt) => fireworks.update(dt));
  world.applyNight();
  $('#map-sub').textContent = `Farg'ona · ${fmtNum(Math.round(stadium.capacity / 100) * 100)} o'rin · Neftchi FK`;
  $('#intro-bar').style.width = '45%';
  server = await detectServer();
  if (server) {
    try {
      matches = (await api.get('/matches')).map((m) => ({ ...m, date: new Date(m.kickoff), mult: 1, demand: 1 }));
    } catch {
      matches = [];
    }
    document.body.classList.toggle('live', server.payments.payme || server.payments.click);
  }
  renderMatches();
  renderTicketCount();
  const ret = new URLSearchParams(location.search);
  if (server && ret.get('order') && ret.get('t')) {
    history.replaceState(null, '', location.pathname);
    state.mode = 'intro';
    goMap();
    resumeOrder(ret.get('order'), ret.get('t'));
    return;
  }
  fireworks.active = true;
  state.mode = 'intro';
  if (skipRequested) goMap();
}

let skipRequested = false;
$('#skip').addEventListener('click', () => (state.mode === 'intro' ? goMap() : (skipRequested = true)));

/* ------------------------------------------------------------------ flow: map */
function renderMatches() {
  if (!matches.length) {
    $('#match-cards').innerHTML = '<div class="card"><b>Hozircha sotuvdagi o‘yin yo‘q</b><div class="muted" style="margin-top:6px">Yangi o‘yinlar e’lon qilinishi bilan shu yerda chiqadi.</div></div>';
    return;
  }
  $('#match-cards').innerHTML = matches
    .map(
      (m) => `
    <article class="card" data-id="${m.id}">
      <div class="card-comp"><i class="dot"></i>${m.comp}</div>
      <div class="teams">
        <span class="crest home">${m.home.abbr}</span>
        <div class="teams-names">${m.home.name} – ${m.away.name}<small>${fmtDate(m.date)}</small></div>
        <span class="crest">${m.away.abbr}</span>
      </div>
      <div class="card-foot">
        <div class="from">dan <b>${fmtPrice(minPrice(stadium.stands, m))}</b></div>
        <button class="btn primary sm" type="button" data-pick="${m.id}">Joy tanlash</button>
      </div>
    </article>`,
    )
    .join('');
}
$('#match-cards').addEventListener('click', (e) => {
  const card = e.target.closest('[data-id]');
  if (!card) return;
  const m = matches.find((x) => x.id === Number(card.dataset.id));
  if (m) selectMatch(m);
});

async function goMap() {
  if (!stadium || state.mode === 'map') return;
  const fromIntro = state.mode === 'intro';
  restoreDecor(state.block);
  Object.assign(state, { mode: 'map', stand: null, block: null, seat: -1 });
  world.paused = false;
  fireworks.active = false;
  hideOverlays();
  labels.clear();
  hideTooltip();
  if (fromIntro) {
    $('#intro').classList.add('fade');
    await sleep(350);
    if (state.mode !== 'map') return; // e.g. a ticket opened meanwhile (return from Payme/Click)
  }
  showScreen('#map-ui');
  world.setNight(false);
  const v = mapView();
  const ok = await world.flyTo(v.pos, v.target, { dur: fromIntro ? 2.8 : 1.9, lift: fromIntro ? 60 : 0 });
  if (ok && state.mode === 'map') setControls('map');
}

// keep panning inside the map data
world.frameHooks.push(() => {
  if (state.mode !== 'map' || !controls.enabled) return;
  const t = controls.target;
  const lim = 620;
  const dx = THREE.MathUtils.clamp(t.x, -lim, lim) - t.x;
  const dz = THREE.MathUtils.clamp(t.z, -lim, lim) - t.z;
  if (dx || dz) {
    t.x += dx;
    t.z += dz;
    camera.position.x += dx;
    camera.position.z += dz;
  }
});

async function loadAvailability() {
  if (!server || !state.match) return;
  try {
    state.avail = await api.get(`/matches/${state.match.id}/availability`);
    state.sold = new Map();
  } catch {
    toast('Bo‘sh joylarni yuklab bo‘lmadi');
  }
}

async function selectMatch(m) {
  state.match = m;
  state.sold = new Map();
  state.bought = boughtSet();
  state.avail = null;
  $('#match-pill').innerHTML = `${m.home.abbr} – ${m.away.abbr} <small>${fmtShort(m.date)}</small>`;
  await loadAvailability();
  goStand();
}

/* ------------------------------------------------------------------ flow: step 1 – stand */
async function goStand() {
  restoreDecor(state.block);
  Object.assign(state, { mode: 'stand', stand: null, block: null, seat: -1, hover: null });
  showScreen('#book-ui');
  renderNightBtn();
  setStep(1);
  hideTooltip();
  hideOverlays();
  for (const s of stadium.stands) {
    s.overlay.visible = true;
    tint(s.overlay, 'base');
  }
  labels.set(
    stadium.stands.map((s) => ({
      key: s.id,
      pos: s.anchor.clone().add(V(0, 7, 0)),
      cls: 'price',
      html: `<small>dan</small>${fmtNum(standPrice(s))}`,
      onClick: () => goBlock(s),
    })),
  );
  const v = overviewView();
  const ok = await world.flyTo(v.pos, v.target, { dur: 1.9 });
  if (ok && state.mode === 'stand') setControls('stand');
}

/* ------------------------------------------------------------------ flow: step 2 – block */
async function goBlock(stand) {
  restoreDecor(state.block);
  Object.assign(state, { mode: 'block', stand, block: null, seat: -1, hover: null });
  showScreen('#book-ui');
  setStep(2);
  hideOverlays();
  stand.blocks.forEach((b) => {
    b.overlay.visible = true;
    tint(b.overlay, 'base');
  });
  showTooltip(stand.top, stand.name, `${fmtNum(freeInStand(stand))} bo‘sh joy`, `dan ${fmtPrice(standPrice(stand))}`);
  labels.set(
    stand.blocks.map((b) => ({
      key: b.id,
      pos: b.anchor.clone().add(V(0, 2, 0)),
      cls: 'blk',
      html: `<b>${b.id}</b><small>${freeIn(b)} bo‘sh</small>`,
      onClick: () => goSeat(b),
    })),
  );
  const v = frameOn(stand.anchor, stand.inward, stand.halfWidth + 6, 36 * D2R, 60, 190);
  const ok = await world.flyTo(v.pos, v.target, { dur: 1.7 });
  if (ok && state.mode === 'block') setControls('close');
}

/* ------------------------------------------------------------------ flow: step 3 – seat */
async function goSeat(block, keepSeat = false) {
  if (state.block && state.block !== block) restoreDecor(state.block);
  const sel = keepSeat ? state.seat : -1;
  Object.assign(state, { mode: 'seat', block, stand: block.stand, seat: sel, hover: null });
  showScreen('#book-ui');
  setStep(3);
  hideOverlays();
  paintBlock(block, sel);
  showTooltip(block.top, `Blok ${block.id}`, `${freeIn(block)} bo‘sh joy`, fmtPrice(standPrice(block.stand)));
  if (server)
    loadAvailability().then(() => {
      if (state.block !== block || state.mode !== 'seat') return;
      paintBlock(block, state.seat);
      showTooltip(block.top, `Blok ${block.id}`, `${freeIn(block)} bo‘sh joy`, fmtPrice(standPrice(block.stand)));
    });
  labels.set(block.rowAnchors.map((r) => ({ pos: r.pos, cls: 'row', html: `${r.row}-qator` })));
  const v = frameOn(block.anchor, block.inward, block.halfWidth + 2, 33 * D2R, 18, 48);
  const ok = await world.flyTo(v.pos, v.target, { dur: keepSeat ? 1.5 : 1.6 });
  if (ok && state.mode === 'seat') setControls('close');
}

const _p = new THREE.Vector3();
function nearestSeat(block, x, y, maxPx = 24) {
  let best = -1;
  let bd = maxPx * maxPx;
  const w = innerWidth;
  const h = innerHeight;
  for (let i = 0; i < block.count; i++) {
    _p.set(block.pos[i * 3], block.pos[i * 3 + 1] + 0.55, block.pos[i * 3 + 2]).project(camera);
    if (_p.z > 1) continue;
    const dx = ((_p.x + 1) * w) / 2 - x;
    const dy = ((1 - _p.y) * h) / 2 - y;
    const d = dx * dx + dy * dy;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ flow: view from seat */
async function goView(i) {
  const b = state.block;
  Object.assign(state, { mode: 'view', seat: i, hover: null });
  paintBlock(b, i);
  hideTooltip();
  labels.clear();
  showScreen('#view-ui');
  const p = V(b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]);
  const inward = V(Math.sin(b.rot[i]), 0, Math.cos(b.rot[i]));
  const eye = p.clone().addScaledVector(UP, 1.2).addScaledVector(inward, 0.12);
  const base = V(0, 0, 0).sub(eye).normalize();
  state.look = { eye, base, yaw: 0, pitch: 0 };
  $('#seat-pill').textContent = `Blok ${b.id} · ${b.rows[i]}-qator · ${b.nums[i]}-o‘rin`;
  $('#buy-btn').innerHTML = `${ICON.ticket}<span class="buy-txt">Sotib olish<small>${fmtPrice(standPrice(b.stand))}</small></span>`;
  const hint = $('#view-hint');
  hint.style.animation = 'none';
  void hint.offsetWidth;
  hint.style.animation = '';
  await world.flyTo(eye, eye.clone().addScaledVector(base, 40), { dur: 1.8 });
}
function applyLook() {
  const L = state.look;
  const dir = L.base.clone().applyAxisAngle(UP, L.yaw);
  const right = new THREE.Vector3().crossVectors(dir, UP).normalize();
  dir.applyAxisAngle(right, L.pitch);
  world.look(L.eye.clone().addScaledVector(dir, 40));
}

$('#view-close').addEventListener('click', () => goSeat(state.block, true));
$('#another-btn').addEventListener('click', () => goSeat(state.block, false));

/* ------------------------------------------------------------------ back / night */
$('#back-btn').addEventListener('click', () => {
  if (state.mode === 'seat') goBlock(state.stand);
  else if (state.mode === 'block') goStand();
  else goMap();
});
$('#night-btn').addEventListener('click', () => {
  world.setNight(!world.isNight);
  renderNightBtn();
});

/* ------------------------------------------------------------------ pointer input */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function rayHit(x, y, objects) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.intersectObjects(objects, false)[0] || null;
}
const press = { x: 0, y: 0, t: 0, id: -1, lx: 0, ly: 0 };
const canvas = world.renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  Object.assign(press, { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, t: performance.now(), id: e.pointerId });
});
canvas.addEventListener('pointermove', (e) => {
  if (state.mode === 'view' && e.buttons && state.look && !world.tween) {
    const L = state.look;
    L.yaw = THREE.MathUtils.clamp(L.yaw + (e.clientX - press.lx) * 0.005, -1.4, 1.4);
    L.pitch = THREE.MathUtils.clamp(L.pitch + (e.clientY - press.ly) * 0.004, -0.5, 0.45);
    press.lx = e.clientX;
    press.ly = e.clientY;
    applyLook();
    return;
  }
  if (!isMouse(e) || e.buttons) return;
  hover(e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerId !== press.id) return;
  const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
  if (moved < 8 && performance.now() - press.t < 600) tap(e.clientX, e.clientY);
});

function hover(x, y) {
  let key = null;
  if (state.mode === 'stand') {
    const hit = rayHit(x, y, stadium.stands.map((s) => s.overlay));
    for (const s of stadium.stands) tint(s.overlay, hit && hit.object === s.overlay ? 'hover' : 'base');
    key = hit ? hit.object.userData.stand.id : null;
  } else if (state.mode === 'block') {
    const objs = state.stand.blocks.map((b) => b.overlay);
    const hit = rayHit(x, y, objs);
    for (const o of objs) tint(o, hit && hit.object === o ? 'hover' : 'base');
    key = hit ? hit.object.userData.block.id : null;
  } else if (state.mode === 'seat') {
    const i = nearestSeat(state.block, x, y, 16);
    if (i !== state.hover) {
      state.hover = i;
      paintBlock(state.block, state.seat, i);
    }
    canvas.style.cursor = i >= 0 ? 'pointer' : '';
    return;
  }
  labels.highlight(key);
  canvas.style.cursor = key ? 'pointer' : '';
}

function tap(x, y) {
  if (state.mode === 'stand') {
    const hit = rayHit(x, y, stadium.stands.map((s) => s.overlay));
    if (hit) goBlock(hit.object.userData.stand);
  } else if (state.mode === 'block') {
    const hit = rayHit(x, y, state.stand.blocks.map((b) => b.overlay));
    if (hit) goSeat(hit.object.userData.block);
  } else if (state.mode === 'seat') {
    const b = state.block;
    const i = nearestSeat(b, x, y, 26);
    if (i < 0) return;
    if (soldOf(b)[i]) {
      toast('Bu joy allaqachon sotilgan');
      return;
    }
    state.seat = i;
    paintBlock(b, i);
    setTimeout(() => state.mode === 'seat' && state.seat === i && goView(i), 220);
  }
}

/* ------------------------------------------------------------------ purchase (demo) */
let snapshot = null;
function captureView() {
  world.renderer.render(world.scene, camera);
  const src = world.renderer.domElement;
  const c = document.createElement('canvas');
  const w = 720;
  const h = Math.round(w * 0.42);
  c.width = w;
  c.height = h;
  const sh = (src.width * h) / w;
  c.getContext('2d').drawImage(src, 0, Math.max(0, (src.height - sh) / 2), src.width, Math.min(sh, src.height), 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.75);
}

function currentOrder() {
  const b = state.block;
  const i = state.seat;
  const m = state.match;
  return { m, b, i, stand: b.stand, price: standPrice(b.stand), row: b.rows[i], seat: b.nums[i] };
}

const PENDING_KEY = 'istiqlol.pending';
const savePending = (p) => {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch {
    /* storage full */
  }
};
const loadPending = () => {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY));
  } catch {
    return null;
  }
};

function orderSummary(o) {
  $('#order').innerHTML = `
    <div class="ln"><span>O‘yin</span><b>${o.m.home.name} – ${o.m.away.name}</b></div>
    <div class="ln"><span>Sana</span><b>${fmtDate(o.m.date)}</b></div>
    <div class="ln"><span>Joy</span><b>${o.stand.name}<br>Blok ${o.b.id} · ${o.row}-qator · ${o.seat}-o‘rin</b></div>
    <div class="ln"><span>Xizmat haqi</span><b>0 so‘m</b></div>
    <div class="ln total"><span>Jami</span><b>${fmtPrice(o.price)}</b></div>`;
}

$('#buy-btn').addEventListener('click', () => {
  snapshot = captureView();
  const o = currentOrder();
  orderSummary(o);
  const btn = $('#pay-confirm');
  const methods = $('#pay-methods');
  const note = $('.demo-note');
  if (server) {
    const p = server.payments;
    btn.classList.add('hidden');
    methods.innerHTML =
      (p.payme ? `<button class="btn pay-payme wide" type="button" data-pay="payme">Payme orqali to‘lash</button>` : '') +
      (p.click ? `<button class="btn pay-click wide" type="button" data-pay="click">Click orqali to‘lash</button>` : '') +
      (p.test ? `<button class="btn primary wide" type="button" data-pay="test">Test to‘lov (sinov rejimi)</button>` : '') +
      (!p.payme && !p.click && !p.test ? '<div class="demo-note">Onlayn to‘lov hali ulanmagan. Chiptani stadion kassasidan oling.</div>' : '');
    methods.querySelectorAll('[data-pay]').forEach((el) => (el.disabled = false));
    note.textContent = p.test ? 'Sinov rejimi: test to‘lovda pul yechilmaydi.' : `Joy ${server.holdMinutes} daqiqaga siz uchun band qilinadi.`;
    note.classList.remove('hidden');
  } else {
    methods.innerHTML = '';
    btn.classList.remove('hidden');
    btn.disabled = false;
    btn.innerHTML = `To‘lash · ${fmtPrice(o.price)}`;
    note.textContent = 'Namuna rejimi: haqiqiy pul yechilmaydi.';
    note.classList.remove('hidden');
  }
  $('#pay-cancel').textContent = 'Bekor qilish';
  show('#pay');
});
$('#pay-cancel').addEventListener('click', () => show('#pay', false));
$('#pay').addEventListener('click', (e) => e.target.id === 'pay' && show('#pay', false));

$('#pay-methods').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pay]');
  if (b) startPayment(b.dataset.pay, b);
});

async function startPayment(method, btnEl) {
  const o = currentOrder();
  $('#pay-methods')
    .querySelectorAll('[data-pay]')
    .forEach((x) => (x.disabled = true));
  btnEl.innerHTML = '<i class="spinner"></i> Joy band qilinmoqda…';
  let res;
  try {
    res = await api.post('/orders', { matchId: o.m.id, seats: [{ block: o.b.id, row: o.row, num: o.seat }], returnUrl: location.origin + location.pathname });
  } catch (err) {
    show('#pay', false);
    toast(err.message);
    if (err instanceof ApiError && err.status === 409) {
      await loadAvailability();
      goSeat(o.b);
    }
    return;
  }
  const { order, token, pay } = res;
  savePending({ id: order.id, t: token, img: snapshot });
  if (method === 'test') {
    btnEl.innerHTML = '<i class="spinner"></i> To‘lov amalga oshirilmoqda…';
    try {
      finishPaid(await api.post(`/orders/${order.id}/test-pay?t=${encodeURIComponent(token)}`), snapshot);
    } catch (err) {
      show('#pay', false);
      toast(err.message);
    }
    return;
  }
  btnEl.innerHTML = `<i class="spinner"></i> ${method === 'payme' ? 'Payme' : 'Click'} ochilmoqda…`;
  location.href = pay[method];
}

function ticketFromServer(order, t, img) {
  return {
    code: t.code,
    live: true,
    matchId: order.match.id,
    comp: order.match.comp,
    home: order.match.home,
    away: order.match.away,
    date: order.match.kickoff,
    stand: t.standName,
    gate: t.gate,
    block: t.block,
    row: t.row,
    seat: t.num,
    price: t.price,
    img,
    createdAt: Date.now(),
  };
}

async function finishPaid(order, img) {
  show('#pay', false);
  localStorage.removeItem(PENDING_KEY);
  const known = new Set(loadTickets().map((t) => t.code));
  const list = order.tickets.filter((t) => !known.has(t.code)).map((t) => addTicket(ticketFromServer(order, t, img)));
  renderTicketCount();
  state.sold = new Map();
  if (state.match?.id === order.match.id) loadAvailability();
  const first = list[0] || loadTickets().find((t) => t.code === order.tickets[0]?.code);
  if (first) showTicket(first, true);
}

function payStatus(text, busy, retry) {
  $('#order').innerHTML = `<div class="ln" style="justify-content:center;gap:10px;padding:18px 14px">${busy ? '<i class="spinner dark"></i>' : ''}<b style="text-align:center">${text}</b></div>`;
  $('#pay-confirm').classList.add('hidden');
  $('.demo-note').classList.add('hidden');
  $('#pay-methods').innerHTML = retry ? '<button class="btn primary wide" type="button" id="pay-retry">Qayta tekshirish</button>' : '';
  $('#pay-retry')?.addEventListener('click', retry);
  $('#pay-cancel').textContent = busy ? 'Yopish' : 'Yopish';
  show('#pay');
}

async function resumeOrder(id, t) {
  const pending = loadPending();
  const img = pending && String(pending.id) === String(id) ? pending.img : null;
  payStatus('To‘lov tekshirilmoqda…', true);
  for (let k = 0; k < 45; k++) {
    let o = null;
    try {
      o = await api.get(`/orders/${encodeURIComponent(id)}?t=${encodeURIComponent(t)}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return payStatus('Buyurtma topilmadi.');
    }
    if (!$('#pay').classList.contains('hidden') || k === 0) {
      if (o?.status === 'paid') return finishPaid(o, img);
      if (o && (o.status === 'cancelled' || o.status === 'expired')) {
        localStorage.removeItem(PENDING_KEY);
        return payStatus('To‘lov amalga oshmadi — buyurtma bekor qilindi, joy bo‘shatildi.');
      }
    } else return;
    await sleep(2000);
  }
  payStatus('To‘lov hali tasdiqlanmadi. Biroz kutib, qayta tekshiring.', false, () => resumeOrder(id, t));
}

$('#pay-confirm').addEventListener('click', async () => {
  const btn = $('#pay-confirm');
  btn.disabled = true;
  btn.innerHTML = '<i class="spinner"></i> To‘lov amalga oshirilmoqda…';
  await sleep(1300);
  const o = currentOrder();
  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
  const t = addTicket({
    code: `IST-${o.m.home.abbr}${o.m.away.abbr}-${o.b.id}-${o.row}-${o.seat}-${rnd}`,
    matchId: o.m.id,
    comp: o.m.comp,
    home: o.m.home,
    away: o.m.away,
    date: o.m.date.toISOString(),
    stand: o.stand.name,
    gate: o.stand.gate,
    block: o.b.id,
    row: o.row,
    seat: o.seat,
    price: o.price,
    img: snapshot,
    createdAt: Date.now(),
  });
  state.bought = boughtSet();
  state.sold.delete(o.b.id);
  show('#pay', false);
  renderTicketCount();
  showTicket(t, true);
});

/* ------------------------------------------------------------------ ticket screen */
async function showTicket(t, fresh = false) {
  const d = new Date(t.date);
  const qr = await QRCode.toDataURL(t.code, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0b1f17', light: '#ffffff' } });
  $('#tk-wrap').innerHTML = `
    <div class="tk-head">
      <span class="tk-ok">${ICON.check}</span>
      <div><h2>${fresh ? 'Siz o‘yindasiz!' : 'Chiptangiz'}</h2><p>${fmtPrice(t.price)} to‘landi · o‘yindan zavqlaning</p></div>
    </div>
    <div class="tk-card">
      <div class="tk-photo" style="${t.img ? `background-image:url(${t.img})` : ''}"><span>Joyingizdan ko‘rinish</span></div>
      <div class="tk-body">
        <div class="tk-teams"><span class="crest home">${t.home.abbr}</span><span class="crest">${t.away.abbr}</span></div>
        <h3>${t.home.name} – ${t.away.name}</h3>
        <div class="tk-date">${fmtDate(d)}</div>
        <div class="tk-place">Istiqlol stadioni, Farg‘ona · ${t.stand}</div>
        <div class="tk-grid">
          <div><small>Darvoza</small><b>${t.gate}</b></div>
          <div><small>Blok</small><b>${t.block}</b></div>
          <div><small>Qator</small><b>${t.row}</b></div>
          <div><small>O‘rin</small><b>${t.seat}</b></div>
        </div>
      </div>
      <div class="tk-cut"></div>
      <div class="tk-qr">
        <img src="${qr}" alt="QR kod" />
        <code>${t.code}</code>
        <p>Bu kodni ${t.gate}-darvozada ko‘rsating</p>
        ${t.live ? '' : '<div class="tk-demo">Norasmiy namuna chipta — haqiqiy kirish uchun yaroqsiz</div>'}
      </div>
    </div>
    <div class="tk-info">${ICON.clock}<span>Darvozalar ${fmtTime(gatesOpen(d))} da ochiladi. Xavfsizlik tekshiruvi uchun vaqt qoldiring.</span></div>
    <div class="tk-actions">
      <button class="btn ghost" id="tk-list" type="button">Chiptalarim</button>
      <button class="btn light" id="tk-home" type="button">Bosh sahifa</button>
    </div>`;
  showScreen('#ticket');
  hideTooltip();
  labels.clear();
  state.mode = 'ticket';
  $('#ticket').scrollTop = 0;
  world.paused = true;
  $('#tk-home').addEventListener('click', () => {
    world.paused = false;
    goMap();
  });
  $('#tk-list').addEventListener('click', openTickets);
}

function renderTicketCount() {
  const n = loadTickets().length;
  const b = $('#tickets-count');
  b.textContent = n;
  b.classList.toggle('hidden', n === 0);
}
function openTickets() {
  const list = loadTickets();
  $('#tickets-list').innerHTML = list.length
    ? list
        .map(
          (t, i) => `
      <button class="tk-list-item" type="button" data-i="${i}">
        <span class="thumb" style="${t.img ? `background-image:url(${t.img})` : ''}"></span>
        <span class="ti"><b>${t.home.name} – ${t.away.name}</b><small>${fmtDate(new Date(t.date))}</small><small>Blok ${t.block} · ${t.row}-qator · ${t.seat}-o‘rin</small></span>
        ${ICON.chevron}
      </button>`,
        )
        .join('')
    : '<div class="empty">Hali chipta yo‘q. O‘yinni tanlab, joy band qiling.</div>';
  show('#tickets-sheet');
}
$('#tickets-btn').addEventListener('click', openTickets);
$('#tickets-close').addEventListener('click', () => show('#tickets-sheet', false));
$('#tickets-sheet').addEventListener('click', (e) => {
  if (e.target.id === 'tickets-sheet') return show('#tickets-sheet', false);
  const it = e.target.closest('[data-i]');
  if (!it) return;
  show('#tickets-sheet', false);
  showTicket(loadTickets()[Number(it.dataset.i)]);
});

/* ------------------------------------------------------------------ per-frame UI */
let roofO = 1;
world.frameHooks.push((dt) => {
  if (stadium) {
    const want = ['stand', 'block', 'seat'].includes(state.mode) ? 0.22 : 1;
    if (Math.abs(roofO - want) > 0.001) {
      roofO += (want - roofO) * Math.min(1, dt * 4);
      if (Math.abs(roofO - want) < 0.01) roofO = want;
      stadium.setRoofOpacity(roofO);
    }
  }
  world.fovTarget = state.mode === 'view' ? (portrait() ? 70 : 55) : 42;
  labels.update();
  updateTooltip();
});

window.addEventListener('resize', () => {
  if (state.mode === 'view' && state.look) applyLook();
});

/* ------------------------------------------------------------------ PWA */
let installEvt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvt = e;
  show('#install-btn');
});
if (isIOS && !isStandalone()) show('#install-btn');
$('#install-btn').addEventListener('click', async () => {
  if (installEvt) {
    installEvt.prompt();
    await installEvt.userChoice;
    installEvt = null;
    show('#install-btn', false);
  } else if (isIOS) show('#ios-help');
});
$('#ios-help-close').addEventListener('click', () => show('#ios-help', false));
window.addEventListener('appinstalled', () => show('#install-btn', false));

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

// handy for debugging in the console
window.__app = { world, state, get stadium() { return stadium; } };

boot();
