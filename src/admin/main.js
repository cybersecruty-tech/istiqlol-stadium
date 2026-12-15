import './admin.css';
import LAYOUT from '../data/layout.json';
import { blockSpecs, bowlXZ, DEPTH, STANDS } from '../layout.js';
import { fmtNum, fmtPrice, fmtDate } from '../data.js';

const ROOT = import.meta.env.VITE_API_URL || '';
const TOKEN_KEY = 'istiqlol.admin.token';
const $app = document.getElementById('app');
let token = localStorage.getItem(TOKEN_KEY);
let me = null;

/* ------------------------------------------------------------------ helpers */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STAND = new Map(STANDS.map((s) => [s.id, s]));
const BLOCKS = new Map(LAYOUT.blocks.map((b) => [b.id, { ...b, count: b.rows.reduce((a, n) => a + n, 0) }]));
const isAdmin = () => me?.role === 'admin';
const dt = (ms) => (ms ? fmtDate(new Date(ms)) : '—');
const short = (ms) => (ms ? new Date(ms).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const toLocalInput = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

class ApiError extends Error {}
async function call(method, path, body, { admin = true } = {}) {
  const r = await fetch(`${ROOT}/api${admin ? '/admin' : ''}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    /* empty */
  }
  if (r.status === 401 && path !== '/login') {
    logout();
    throw new ApiError('Qayta kiring');
  }
  if (!r.ok) throw new ApiError(data?.message || `Xato (${r.status})`);
  return data;
}

let toastT;
function toast(msg, bad = false) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div');
  t.className = `toast${bad ? ' bad' : ''}`;
  t.textContent = msg;
  document.body.appendChild(t);
  clearTimeout(toastT);
  toastT = setTimeout(() => t.remove(), 3200);
}

function modal(html, onMount) {
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<div class="box">${html}</div>`;
  m.addEventListener('click', (e) => {
    if (e.target === m || e.target.closest('[data-close]')) m.remove();
  });
  document.body.appendChild(m);
  onMount?.(m.querySelector('.box'), () => m.remove());
  return m;
}

const STATUS = {
  pending: ['To‘lov kutilmoqda', 'warn'],
  paid: ['To‘langan', 'ok'],
  cancelled: ['Bekor qilingan', 'bad'],
  expired: ['Muddati o‘tgan', ''],
};
const PROVIDER = { payme: 'Payme', click: 'Click', kassa: 'Kassa', test: 'Test', admin: 'Admin' };
const statusPill = (s) => `<span class="pill ${STATUS[s]?.[1] || ''}">${STATUS[s]?.[0] || esc(s)}</span>`;
const provPill = (p) => (p ? `<span class="pill info">${PROVIDER[p] || esc(p)}</span>` : '<span class="muted">—</span>');

const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICONS = {
  dashboard: I('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>'),
  matches: I('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'),
  seats: I('<path d="M5 11V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5"/><path d="M3 11h18v5H3zM6 16v4M18 16v4"/>'),
  orders: I('<path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-2a2 2 0 0 0 0-4z"/>'),
  checkin: I('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>'),
  settings: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
};

/* ------------------------------------------------------------------ auth */
function logout() {
  token = null;
  me = null;
  localStorage.removeItem(TOKEN_KEY);
  renderLogin();
}

function renderLogin() {
  $app.innerHTML = `
    <div class="login">
      <form id="lf">
        <img src="./icons/icon-192.png" alt="" />
        <h1>Istiqlol stadioni</h1>
        <p>Boshqaruv paneli</p>
        <label class="f">Login<input name="username" autocomplete="username" required /></label>
        <label class="f">Parol<input name="password" type="password" autocomplete="current-password" required /></label>
        <div class="err" id="lerr"></div>
        <button class="btn primary" style="width:100%;height:44px">Kirish</button>
      </form>
    </div>`;
  document.getElementById('lf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const r = await call('POST', '/login', { username: f.get('username'), password: f.get('password') });
      token = r.token;
      me = r.user;
      localStorage.setItem(TOKEN_KEY, token);
      renderShell();
    } catch (err) {
      document.getElementById('lerr').textContent = err.message;
    }
  });
}

/* ------------------------------------------------------------------ shell & router */
const ROUTES = [
  ['dashboard', 'Bosh sahifa', viewDashboard, false],
  ['matches', 'O‘yinlar', viewMatches, true],
  ['seats', 'Joylar', viewSeats, true],
  ['orders', 'Buyurtmalar', viewOrders, false],
  ['checkin', 'Kirish nazorati', viewCheckin, false],
  ['settings', 'Sozlamalar', viewSettings, true],
];

function parseHash() {
  const [p, q] = location.hash.replace(/^#\/?/, '').split('?');
  return { name: p || 'dashboard', q: new URLSearchParams(q || '') };
}

function renderShell() {
  const routes = ROUTES.filter((r) => isAdmin() || !r[3]);
  $app.innerHTML = `
    <div class="shell">
      <aside class="side">
        <div class="brand"><img src="./icons/icon-192.png" alt="" /><div><b>Istiqlol</b><small>Boshqaruv paneli</small></div></div>
        <nav class="nav">${routes.map(([k, t]) => `<a href="#/${k}" data-r="${k}">${ICONS[k]}<span>${t}</span></a>`).join('')}</nav>
        <div class="who">${esc(me.username)} · ${me.role === 'admin' ? 'administrator' : 'nazoratchi'}<br /><button id="logout">Chiqish</button></div>
      </aside>
      <main id="view"></main>
    </div>`;
  document.getElementById('logout').addEventListener('click', logout);
  route();
}

let current = null;
async function route() {
  if (!me) return;
  const { name, q } = parseHash();
  const r = ROUTES.find((x) => x[0] === name && (isAdmin() || !x[3])) || ROUTES[0];
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === r[0]));
  const view = document.getElementById('view');
  current?.cleanup?.();
  current = {};
  view.innerHTML = '<div class="muted">Yuklanmoqda…</div>';
  try {
    await r[2](view, q, current);
  } catch (e) {
    view.innerHTML = `<div class="card"><b>Xato:</b> ${esc(e.message)}</div>`;
  }
}
window.addEventListener('hashchange', route);

/* ------------------------------------------------------------------ dashboard */
function occupancyBar(s) {
  const pct = (n) => `${((n / s.capacity) * 100).toFixed(2)}%`;
  return `
    <div class="bar"><i style="width:${pct(s.sold)};background:var(--blue)"></i><i style="width:${pct(s.held)};background:var(--amber)"></i><i style="width:${pct(s.blocked)};background:#9aa3ab"></i></div>
    <div class="legend">
      <span><i class="dot" style="background:var(--blue)"></i>Sotilgan ${fmtNum(s.sold)}</span>
      <span><i class="dot" style="background:var(--amber)"></i>To‘lovda ${fmtNum(s.held)}</span>
      <span><i class="dot" style="background:#9aa3ab"></i>Yopiq ${fmtNum(s.blocked)}</span>
      <span><i class="dot" style="background:#bfe8d0"></i>Bo‘sh ${fmtNum(s.free)}</span>
      <span><i class="dot" style="background:var(--violet)"></i>Kirgan ${fmtNum(s.used)}</span>
    </div>`;
}

async function viewDashboard(el) {
  const d = await call('GET', '/overview');
  const totalSold = d.matches.reduce((a, m) => a + m.stats.sold, 0);
  const totalRev = d.matches.reduce((a, m) => a + m.stats.revenue, 0);
  const upcoming = d.matches.filter((m) => new Date(m.kickoff) > Date.now());
  const pay = d.payments;
  el.innerHTML = `
    <div class="top"><div><h1>Bosh sahifa</h1><div class="sub">Stadion sig‘imi: ${fmtNum(d.capacity)} o‘rin</div></div></div>
    <div class="grid kpis">
      <div class="card kpi"><small>Bugungi tushum</small><b>${fmtPrice(d.today.revenue)}</b><div class="note">${d.today.orders} ta buyurtma</div></div>
      <div class="card kpi"><small>Jami sotilgan chiptalar</small><b>${fmtNum(totalSold)}</b><div class="note">${d.byProvider.map((p) => `${PROVIDER[p.provider] || p.provider}: ${p.n}`).join(' · ') || '—'}</div></div>
      <div class="card kpi"><small>Jami tushum</small><b>${fmtPrice(totalRev)}</b></div>
      <div class="card kpi"><small>To‘lov tizimlari</small>
        <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap">
          <span class="pill ${pay.payme.enabled ? 'ok' : 'bad'}">Payme ${pay.payme.enabled ? (pay.payme.test ? '· test' : '✓') : '· ulanmagan'}</span>
          <span class="pill ${pay.click.enabled ? 'ok' : 'bad'}">Click ${pay.click.enabled ? '✓' : '· ulanmagan'}</span>
          ${pay.test ? '<span class="pill warn">Test to‘lov yoqilgan</span>' : ''}
        </div></div>
    </div>
    <h2 style="font-size:17px;margin:6px 0 10px">Yaqindagi o‘yinlar</h2>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
      ${
        upcoming
          .map(
            (m) => `
        <div class="card mcard">
          <div class="head">
            <div><h3>${esc(m.home.name)} – ${esc(m.away.name)}</h3><div class="muted small">${esc(m.comp)} · ${dt(new Date(m.kickoff).getTime())}</div></div>
            ${m.onSale ? '<span class="pill ok">Sotuvda</span>' : '<span class="pill">Sotuv yopiq</span>'}
          </div>
          ${occupancyBar(m.stats)}
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:8px;flex-wrap:wrap">
            <b>${fmtPrice(m.stats.revenue)}</b>
            <span style="display:flex;gap:6px">
              ${isAdmin() ? `<a class="btn sm" href="#/seats?m=${m.id}">Joylar</a>` : ''}
              <a class="btn sm" href="#/orders?m=${m.id}">Buyurtmalar</a>
            </span>
          </div>
        </div>`,
          )
          .join('') || '<div class="card muted">Rejadagi o‘yin yo‘q.</div>'
      }
    </div>`;
}

/* ------------------------------------------------------------------ matches */
async function viewMatches(el) {
  const list = await call('GET', '/matches');
  el.innerHTML = `
    <div class="top"><div><h1>O‘yinlar</h1><div class="sub">Sana, raqib, narx koeffitsiyenti va sotuv holati</div></div>
      <button class="btn primary" id="add">+ Yangi o‘yin</button></div>
    <div class="card tbl-wrap"><table>
      <thead><tr><th>Sana</th><th>O‘yin</th><th>Turnir</th><th class="num">Koef.</th><th>Sotuv</th><th class="num">Sotilgan</th><th class="num">Tushum</th><th></th></tr></thead>
      <tbody>${list
        .map(
          (m) => `<tr>
          <td>${short(new Date(m.kickoff).getTime())}</td>
          <td><b>${esc(m.home.abbr)} – ${esc(m.away.abbr)}</b><div class="muted small">${esc(m.home.name)} – ${esc(m.away.name)}</div></td>
          <td>${esc(m.comp)}</td><td class="num">×${m.priceMult}</td>
          <td>${m.onSale ? '<span class="pill ok">Ochiq</span>' : '<span class="pill">Yopiq</span>'}</td>
          <td class="num">${fmtNum(m.stats.sold)}</td><td class="num">${fmtPrice(m.stats.revenue)}</td>
          <td style="white-space:nowrap"><button class="btn sm" data-edit="${m.id}">Tahrirlash</button> <button class="btn sm" data-prices="${m.id}">Narxlar</button> <button class="btn sm danger" data-del="${m.id}">O‘chirish</button></td>
        </tr>`,
        )
        .join('')}</tbody></table></div>`;
  const byId = new Map(list.map((m) => [m.id, m]));
  el.querySelector('#add').onclick = () => matchForm(null);
  el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => matchForm(byId.get(Number(b.dataset.edit)))));
  el.querySelectorAll('[data-prices]').forEach((b) => (b.onclick = () => pricesForm(byId.get(Number(b.dataset.prices)))));
  el.querySelectorAll('[data-del]').forEach(
    (b) =>
      (b.onclick = async () => {
        const m = byId.get(Number(b.dataset.del));
        if (!confirm(`${m.home.name} – ${m.away.name} o‘yini o‘chirilsinmi?`)) return;
        try {
          await call('DELETE', `/matches/${m.id}`);
          toast('O‘chirildi');
          route();
        } catch (e) {
          toast(e.message, true);
        }
      }),
  );
}

function matchForm(m) {
  const v = m || { comp: 'Superliga', home: { abbr: 'NEF', name: 'Neftchi' }, away: { abbr: '', name: '' }, kickoff: new Date(Date.now() + 7 * 864e5).setHours(18, 0, 0, 0), priceMult: 1, onSale: true };
  modal(
    `<h2>${m ? 'O‘yinni tahrirlash' : 'Yangi o‘yin'}</h2>
    <form id="mf">
      <label class="f">Turnir<input name="comp" value="${esc(v.comp)}" required /></label>
      <div class="row2"><label class="f">Uy jamoasi (qisqa)<input name="homeAbbr" maxlength="4" value="${esc(v.home.abbr)}" required /></label><label class="f">Uy jamoasi<input name="homeName" value="${esc(v.home.name)}" required /></label></div>
      <div class="row2"><label class="f">Mehmon (qisqa)<input name="awayAbbr" maxlength="4" value="${esc(v.away.abbr)}" required /></label><label class="f">Mehmon jamoa<input name="awayName" value="${esc(v.away.name)}" required /></label></div>
      <div class="row2"><label class="f">Boshlanish vaqti<input name="kickoff" type="datetime-local" value="${toLocalInput(new Date(v.kickoff).getTime())}" required /></label>
      <label class="f">Narx koeffitsiyenti<input name="priceMult" type="number" step="0.05" min="0.1" max="10" value="${v.priceMult}" required /></label></div>
      <label class="f" style="display:flex;align-items:center;gap:10px"><span class="switch"><input type="checkbox" name="onSale" ${v.onSale ? 'checked' : ''} /><i></i></span> Chipta sotuvi ochiq</label>
      <div class="err" id="merr"></div>
      <div class="actions"><button type="button" class="btn" data-close>Bekor</button><button class="btn primary">Saqlash</button></div>
    </form>`,
    (box, close) => {
      box.querySelector('#mf').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const body = Object.fromEntries(f);
        body.onSale = f.get('onSale') === 'on';
        body.kickoff = new Date(body.kickoff).toISOString();
        try {
          await call(m ? 'PUT' : 'POST', m ? `/matches/${m.id}` : '/matches', body);
          close();
          toast('Saqlandi');
          route();
        } catch (err) {
          box.querySelector('#merr').textContent = err.message;
        }
      });
    },
  );
}

async function pricesForm(m) {
  const p = await call('GET', `/matches/${m.id}/prices`);
  modal(
    `<h2>Narxlar · ${esc(m.home.abbr)} – ${esc(m.away.abbr)}</h2>
    <p class="muted small" style="margin-top:-6px">Bo‘sh qoldirilsa: tribunaning asosiy narxi × ${m.priceMult} (5 000 ga yaxlitlanadi).</p>
    <form id="pf">${STANDS.map(
      (s) => `<label class="f">${esc(s.name)}<input name="${s.id}" type="number" min="0" step="1000" placeholder="${p.effective[s.id]} (avto)" value="${p.overrides[s.id] ?? ''}" /></label>`,
    ).join('')}
      <div class="err" id="perr"></div>
      <div class="actions"><button type="button" class="btn" data-close>Bekor</button><button class="btn primary">Saqlash</button></div>
    </form>`,
    (box, close) => {
      box.querySelector('#pf').addEventListener('submit', async (e) => {
        e.preventDefault();
        const prices = Object.fromEntries([...new FormData(e.target)].map(([k, v]) => [k, v === '' ? null : Number(v)]));
        try {
          await call('PUT', `/matches/${m.id}/prices`, { prices });
          close();
          toast('Narxlar saqlandi');
        } catch (err) {
          box.querySelector('#perr').textContent = err.message;
        }
      });
    },
  );
}

/* ------------------------------------------------------------------ seats */
const SPECS = blockSpecs();
function blockPath(sp, inset = 0.4) {
  const pts = [];
  const N = 14;
  const a = sp.t0 + (inset * Math.PI) / 180;
  const b = sp.t1 - (inset * Math.PI) / 180;
  for (let i = 0; i <= N; i++) pts.push(bowlXZ(a + ((b - a) * i) / N, 0));
  for (let i = N; i >= 0; i--) pts.push(bowlXZ(a + ((b - a) * i) / N, DEPTH));
  return 'M' + pts.map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`).join('L') + 'Z';
}
function popCount(b64) {
  const s = atob(b64);
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    let x = s.charCodeAt(i);
    while (x) {
      n += x & 1;
      x >>= 1;
    }
  }
  return n;
}

async function viewSeats(el, q, ctx) {
  const matches = await call('GET', '/matches');
  const state = { matchId: Number(q.get('m') ?? matches.find((m) => new Date(m.kickoff) > Date.now())?.id ?? 0), block: Number(q.get('b') || 120), pick: new Set(), data: null };
  el.innerHTML = `
    <div class="top"><div><h1>Joylarni boshqarish</h1><div class="sub">Blokni tanlang, o‘rindiqlarni belgilang va yoping / oching yoki kassadan soting</div></div></div>
    <div class="seat-top">
      <select class="inp" id="msel">
        ${matches.map((m) => `<option value="${m.id}">${esc(m.home.abbr)} – ${esc(m.away.abbr)} · ${short(new Date(m.kickoff).getTime())}</option>`).join('')}
        <option value="0">★ Barcha o‘yinlar uchun (doimiy yopish)</option>
      </select>
      <div class="legend">
        <span><i class="dot" style="background:#bfe8d0"></i>Bo‘sh</span><span><i class="dot" style="background:var(--amber)"></i>To‘lovda</span>
        <span><i class="dot" style="background:var(--blue)"></i>Sotilgan</span><span><i class="dot" style="background:var(--violet)"></i>Kirgan</span>
        <span><i class="dot" style="background:#9aa3ab"></i>Yopiq</span><span><i class="dot" style="background:#5d6670"></i>Doimiy yopiq</span>
      </div>
    </div>
    <div class="seat-layout">
      <div class="card minimap"><div id="mm"></div><div class="muted small" style="margin-top:6px">Rang: qanchalik to‘q bo‘lsa, shuncha band.</div></div>
      <div class="card"><div id="bh"></div><div class="seatgrid" id="grid"></div><div id="selbar"></div></div>
    </div>`;
  const msel = el.querySelector('#msel');
  msel.value = String(state.matchId);

  async function drawMinimap() {
    let fill = new Map();
    if (state.matchId) {
      const av = await call('GET', `/matches/${state.matchId}/availability`, null, { admin: false });
      for (const [id, b64] of Object.entries(av.blocks)) fill.set(Number(id), popCount(b64) / BLOCKS.get(Number(id)).count);
    }
    const color = (f) => (f === undefined ? '#d9e4de' : `hsl(${150 - f * 70}, ${45 + f * 30}%, ${82 - f * 40}%)`);
    el.querySelector('#mm').innerHTML = `
      <svg viewBox="-84 -118 168 236">
        <rect x="-34" y="-52.5" width="68" height="105" rx="2" fill="#3f9a3a"/><rect x="-34" y="-52.5" width="68" height="105" rx="2" fill="none" stroke="#fff" stroke-width="0.8"/>
        <line x1="-34" y1="0" x2="34" y2="0" stroke="#fff" stroke-width="0.8"/><circle r="9" fill="none" stroke="#fff" stroke-width="0.8"/>
        <text x="0" y="-60" text-anchor="middle" style="font-size:8px;fill:#66756d">SHIMOL</text>
        ${SPECS.map((sp) => {
          const [x, z] = bowlXZ((sp.t0 + sp.t1) / 2, DEPTH / 2);
          return `<path class="blk ${sp.id === state.block ? 'sel' : ''}" data-b="${sp.id}" d="${blockPath(sp)}" fill="${color(fill.get(sp.id))}"><title>Blok ${sp.id} · ${esc(STAND.get(sp.standId).name)}</title></path><text x="${x.toFixed(1)}" y="${(z + 3.5).toFixed(1)}" text-anchor="middle">${sp.id}</text>`;
        }).join('')}
      </svg>`;
    el.querySelectorAll('#mm path.blk').forEach((p) => (p.onclick = () => selectBlock(Number(p.dataset.b))));
  }

  async function loadBlock() {
    state.pick.clear();
    const b = BLOCKS.get(state.block);
    const stand = STAND.get(b.stand);
    const mid = state.matchId || matches[0]?.id;
    state.data = mid ? await call('GET', `/matches/${mid}/blocks/${b.id}/seats`) : { rows: b.rows, seats: [] };
    if (!state.matchId) state.data.seats = state.data.seats.map((s) => (s?.s === 'blocked' && s.all ? s : null)); // "all matches" view shows only permanent closures
    drawGrid();
    const c = { free: 0, held: 0, sold: 0, used: 0, blocked: 0 };
    for (let i = 0; i < b.count; i++) c[state.data.seats[i]?.s || 'free']++;
    el.querySelector('#bh').innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:baseline">
      <h2 style="margin:0">Blok ${b.id} <span class="muted" style="font-weight:500">· ${esc(stand.name)} · ${stand.gate}-darvoza</span></h2>
      <div class="small muted">Bo‘sh ${c.free} · To‘lovda ${c.held} · Sotilgan ${c.sold} · Kirgan ${c.used} · Yopiq ${c.blocked} · Jami ${b.count}</div></div>
      <div style="display:flex;gap:6px;margin:10px 0 4px"><button class="btn sm" id="pickfree">Barcha bo‘shlarni tanlash</button><button class="btn sm" id="pickblocked">Barcha yopiqlarni tanlash</button><button class="btn sm" id="pickclear">Tozalash</button></div>`;
    el.querySelector('#pickfree').onclick = () => pickWhere((s) => !s);
    el.querySelector('#pickblocked').onclick = () => pickWhere((s) => s?.s === 'blocked');
    el.querySelector('#pickclear').onclick = () => {
      state.pick.clear();
      drawGrid();
    };
  }

  function pickWhere(fn) {
    state.pick.clear();
    state.data.seats.forEach((s, i) => fn(s) && state.pick.add(i));
    if (!state.data.seats.length) for (let i = 0; i < BLOCKS.get(state.block).count; i++) state.pick.add(i);
    drawGrid();
  }

  function seatAt(i) {
    const b = BLOCKS.get(state.block);
    let r = 0;
    let k = i;
    while (k >= b.rows[r]) k -= b.rows[r++];
    return { block: b.id, row: r + 1, num: k + 1 };
  }

  function drawGrid() {
    const b = BLOCKS.get(state.block);
    let html = '';
    let start = b.count;
    for (let r = b.rows.length; r >= 1; r--) {
      start -= b.rows[r - 1];
      let cells = '';
      for (let n = 1; n <= b.rows[r - 1]; n++) {
        const i = start + n - 1;
        const s = state.data.seats[i];
        const cls = s ? `${s.s}${s.all ? ' all' : ''}` : 'free';
        const tip = `${r}-qator, ${n}-o‘rin${s ? ' · ' + ({ held: 'To‘lov kutilmoqda', sold: 'Sotilgan', used: 'Stadionga kirgan', blocked: s.all ? 'Doimiy yopiq' : 'Yopiq' }[s.s] || '') : ' · Bo‘sh'}${s?.reason ? ' (' + s.reason + ')' : ''}${s?.provider ? ' · ' + (PROVIDER[s.provider] || s.provider) : ''}${s?.code ? ' · ' + s.code : ''}${s?.order ? ' · #' + s.order : ''}`;
        cells += `<button class="st ${cls}${state.pick.has(i) ? ' pick' : ''}" data-i="${i}" title="${esc(tip)}"></button>`;
      }
      html += `<div class="srow"><button class="rl" data-row="${r}" title="Butun qatorni tanlash">${r}-qator</button>${cells}</div>`;
    }
    html += '<div class="pitchline">MAYDON TOMONI</div>';
    const grid = el.querySelector('#grid');
    grid.innerHTML = html;
    grid.querySelectorAll('.st').forEach(
      (c) =>
        (c.onclick = () => {
          const i = Number(c.dataset.i);
          const s = state.data.seats[i];
          if (s?.order && (s.s === 'sold' || s.s === 'held' || s.s === 'used')) return openOrder(s.order, () => loadBlock().then(drawMinimap));
          state.pick.has(i) ? state.pick.delete(i) : state.pick.add(i);
          c.classList.toggle('pick');
          drawSelbar();
        }),
    );
    grid.querySelectorAll('.rl').forEach(
      (c) =>
        (c.onclick = () => {
          const r = Number(c.dataset.row);
          const b2 = BLOCKS.get(state.block);
          const s0 = b2.rows.slice(0, r - 1).reduce((a, n) => a + n, 0);
          const idx = [...Array(b2.rows[r - 1]).keys()].map((k) => s0 + k).filter((i) => !['sold', 'held', 'used'].includes(state.data.seats[i]?.s));
          const all = idx.every((i) => state.pick.has(i));
          idx.forEach((i) => (all ? state.pick.delete(i) : state.pick.add(i)));
          drawGrid();
        }),
    );
    drawSelbar();
  }

  function drawSelbar() {
    const bar = el.querySelector('#selbar');
    if (!state.pick.size) return (bar.innerHTML = '');
    bar.innerHTML = `<div class="selbar"><b>${state.pick.size} ta joy</b>
      <input id="reason" placeholder="Sabab (VIP, ta’mir…)" />
      <button class="btn sm" id="doblock">Yopish</button>
      <button class="btn sm" id="dounblock">Ochish</button>
      ${state.matchId ? '<button class="btn sm primary" id="dokassa">Kassadan sotish</button>' : ''}
      <button class="btn sm" id="docancel">Bekor</button></div>`;
    const seats = () => [...state.pick].map(seatAt);
    bar.querySelector('#docancel').onclick = () => {
      state.pick.clear();
      drawGrid();
    };
    bar.querySelector('#doblock').onclick = async () => {
      try {
        const r = await call('POST', '/seats/block', { matchId: state.matchId, seats: seats(), reason: bar.querySelector('#reason').value });
        toast(`${r.blocked} ta joy yopildi${r.skipped ? `, ${r.skipped} tasi sotilgan/band — o‘tkazib yuborildi` : ''}`);
        await loadBlock();
        drawMinimap();
      } catch (e) {
        toast(e.message, true);
      }
    };
    bar.querySelector('#dounblock').onclick = async () => {
      try {
        const r = await call('POST', '/seats/unblock', { matchId: state.matchId, seats: seats() });
        toast(`${r.unblocked} ta joy ochildi`);
        await loadBlock();
        drawMinimap();
      } catch (e) {
        toast(e.message, true);
      }
    };
    bar.querySelector('#dokassa')?.addEventListener('click', async () => {
      const list = seats();
      if (list.length > 6) return toast('Kassada bir buyurtmada ko‘pi bilan 6 ta joy', true);
      if (!confirm(`${list.length} ta joy kassadan (naqd/terminal) sotilsinmi?`)) return;
      try {
        const o = await call('POST', '/orders/kassa', { matchId: state.matchId, seats: list });
        toast(`Sotildi: #${o.id}, ${fmtPrice(o.amount)}`);
        await loadBlock();
        drawMinimap();
        openOrder(o.id);
      } catch (e) {
        toast(e.message, true);
      }
    });
  }

  async function selectBlock(id) {
    state.block = id;
    history.replaceState(null, '', `#/seats?m=${state.matchId}&b=${id}`);
    el.querySelectorAll('#mm path.blk').forEach((p) => p.classList.toggle('sel', Number(p.dataset.b) === id));
    await loadBlock();
  }
  msel.onchange = async () => {
    state.matchId = Number(msel.value);
    history.replaceState(null, '', `#/seats?m=${state.matchId}&b=${state.block}`);
    await drawMinimap();
    await loadBlock();
  };
  await drawMinimap();
  await loadBlock();
}

/* ------------------------------------------------------------------ orders */
async function openOrder(id, onChange) {
  const o = await call('GET', `/orders/${id}`);
  const m = o.match;
  modal(
    `<h2>Buyurtma #${o.id} ${statusPill(o.status)}</h2>
    <div class="kv">
      <span>O‘yin</span><b>${esc(m.home.name)} – ${esc(m.away.name)}</b>
      <span>Sana</span><div>${dt(new Date(m.kickoff).getTime())}</div>
      <span>Summa</span><b>${fmtPrice(o.amount)}</b>
      <span>To‘lov</span><div>${provPill(o.provider)}</div>
      <span>Yaratilgan</span><div>${short(o.createdAt)}</div>
      <span>To‘langan</span><div>${short(o.paidAt)}</div>
      ${o.cancelReason ? `<span>Bekor sababi</span><div>${esc(o.cancelReason)}</div>` : ''}
    </div>
    <h3 style="font-size:15px;margin:12px 0 6px">Joylar va chiptalar</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Joy</th><th>Tribuna</th><th class="num">Narx</th><th>Chipta</th></tr></thead><tbody>
      ${o.seats
        .map((s) => {
          const t = o.tickets.find((x) => x.block === s.block && x.row === s.row && x.num === s.num);
          return `<tr><td>Blok ${s.block} · ${s.row}-qator · ${s.num}-o‘rin</td><td>${esc(s.standName)}</td><td class="num">${fmtPrice(s.price)}</td><td>${t ? `<code class="c">${esc(t.code)}</code> <span class="pill ${t.status === 'valid' ? 'ok' : t.status === 'used' ? 'info' : 'bad'}">${{ valid: 'Amalda', used: 'Kirgan', cancelled: 'Bekor' }[t.status]}</span>` : '—'}</td></tr>`;
        })
        .join('')}
    </tbody></table></div>
    ${o.payme.length ? `<p class="small muted">Payme: ${o.payme.map((t) => `${esc(t.id)} (holat ${t.state})`).join(', ')}</p>` : ''}
    ${o.click.length ? `<p class="small muted">Click: ${o.click.map((t) => `${esc(t.click_trans_id)} (${t.status})`).join(', ')}</p>` : ''}
    <div class="actions">
      ${isAdmin() && (o.status === 'paid' || o.status === 'pending') ? '<button class="btn danger" id="ocancel">Buyurtmani bekor qilish</button>' : ''}
      <button class="btn" data-close>Yopish</button>
    </div>`,
    (box, close) => {
      box.querySelector('#ocancel')?.addEventListener('click', async () => {
        const reason = prompt('Bekor qilish sababi (joylar bo‘shatiladi, chiptalar bekor bo‘ladi):', '');
        if (reason === null) return;
        try {
          const r = await call('POST', `/orders/${o.id}/cancel`, { reason });
          close();
          if (r.refundNote) alert(`Buyurtma bekor qilindi.\n\nMuhim: ${r.refundNote}`);
          else toast('Buyurtma bekor qilindi');
          onChange ? onChange() : route();
        } catch (e) {
          toast(e.message, true);
        }
      });
    },
  );
}

async function viewOrders(el, q) {
  const matches = await call('GET', '/matches');
  const f = { status: q.get('s') || '', matchId: q.get('m') || '', q: q.get('q') || '' };
  el.innerHTML = `
    <div class="top"><div><h1>Buyurtmalar</h1><div class="sub">Payme, Click va kassa orqali sotuvlar</div></div></div>
    <div class="seat-top">
      <select class="inp" id="fs"><option value="">Barcha holatlar</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
      <select class="inp" id="fm"><option value="">Barcha o‘yinlar</option>${matches.map((m) => `<option value="${m.id}">${esc(m.home.abbr)} – ${esc(m.away.abbr)} · ${short(new Date(m.kickoff).getTime())}</option>`).join('')}</select>
      <input class="inp" id="fq" placeholder="Buyurtma № yoki chipta kodi" style="min-width:220px" />
    </div>
    <div class="card tbl-wrap" id="otbl"></div>`;
  const fs = el.querySelector('#fs');
  const fm = el.querySelector('#fm');
  const fq = el.querySelector('#fq');
  fs.value = f.status;
  fm.value = f.matchId;
  fq.value = f.q;
  async function load() {
    const qs = new URLSearchParams({ status: fs.value, matchId: fm.value, q: fq.value.trim(), limit: 200 });
    const rows = await call('GET', `/orders?${qs}`);
    el.querySelector('#otbl').innerHTML = rows.length
      ? `<table><thead><tr><th>№</th><th>O‘yin</th><th>Joylar (blok/qator/o‘rin)</th><th class="num">Summa</th><th>To‘lov</th><th>Holat</th><th>Vaqt</th></tr></thead><tbody>
        ${rows.map((o) => `<tr class="click" data-o="${o.id}"><td><b>#${o.id}</b></td><td>${esc(o.match)}</td><td class="small">${esc(o.seats)}</td><td class="num">${fmtPrice(o.amount)}</td><td>${provPill(o.provider)}</td><td>${statusPill(o.status)}</td><td class="small">${short(o.paidAt || o.createdAt)}</td></tr>`).join('')}
        </tbody></table>`
      : '<div class="muted">Buyurtma topilmadi.</div>';
    el.querySelectorAll('[data-o]').forEach((tr) => (tr.onclick = () => openOrder(Number(tr.dataset.o), load)));
  }
  fs.onchange = fm.onchange = load;
  let deb;
  fq.oninput = () => {
    clearTimeout(deb);
    deb = setTimeout(load, 300);
  };
  await load();
}

/* ------------------------------------------------------------------ check-in */
async function viewCheckin(el, q, ctx) {
  el.innerHTML = `
    <div class="top"><div><h1>Kirish nazorati</h1><div class="sub">Chipta QR kodini skanerlang yoki kodni kiriting</div></div></div>
    <div class="checkin">
      <form class="big" id="cf"><input id="code" placeholder="IST-…" autocomplete="off" autofocus /><button class="btn primary">Tekshirish</button></form>
      ${'BarcodeDetector' in window ? '<button class="btn" id="scan" style="margin-top:10px">📷 Kamera bilan skanerlash</button>' : '<p class="muted small">Bu brauzerda kamera orqali skanerlash yo‘q — kodni qo‘lda kiriting yoki QR-skaner qurilmasidan foydalaning (u kodni kiritib Enter bosadi).</p>'}
      <video class="scan hidden" id="vid" playsinline muted></video>
      <div id="res"></div>
      <h3 style="font-size:15px;margin:22px 0 8px">Oxirgi tekshiruvlar</h3><div id="log" class="small"></div>
    </div>`;
  const log = [];
  const input = el.querySelector('#code');
  async function check(code) {
    if (!code) return;
    try {
      const r = await call('POST', '/checkin', { code });
      const t = r.ticket;
      const title = { valid: '✓ Kirishga ruxsat', already_used: '⚠ Chipta allaqachon ishlatilgan', not_found: '✕ Chipta topilmadi', cancelled: '✕ Chipta bekor qilingan' }[r.result];
      el.querySelector('#res').innerHTML = `<div class="result ${r.result}"><h3>${title}</h3>${t ? `<div>${esc(t.match)} · ${dt(t.kickoff)}</div><div style="font-size:18px;margin-top:6px"><b>${t.gate}-darvoza · Blok ${t.block} · ${t.row}-qator · ${t.num}-o‘rin</b></div><div class="small" style="opacity:.85">${esc(t.stand)} · ${esc(t.code)}${r.usedAt ? ` · kirgan: ${short(r.usedAt)}` : ''}</div>` : `<div>${esc(code)}</div>`}</div>`;
      log.unshift(`${new Date().toLocaleTimeString('uz-UZ')} — ${esc(code)} — ${title}`);
      el.querySelector('#log').innerHTML = log.slice(0, 15).map((l) => `<div>${l}</div>`).join('');
      if (navigator.vibrate) navigator.vibrate(r.ok ? 80 : [80, 60, 80]);
    } catch (e) {
      toast(e.message, true);
    }
    input.value = '';
    input.focus();
  }
  el.querySelector('#cf').addEventListener('submit', (e) => {
    e.preventDefault();
    check(input.value.trim());
  });
  const scanBtn = el.querySelector('#scan');
  if (scanBtn) {
    let stream = null;
    let raf = 0;
    let last = '';
    const vid = el.querySelector('#vid');
    const stop = () => {
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      vid.classList.add('hidden');
      scanBtn.textContent = '📷 Kamera bilan skanerlash';
    };
    ctx.cleanup = stop;
    scanBtn.onclick = async () => {
      if (stream) return stop();
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      } catch {
        return toast('Kameraga ruxsat berilmadi', true);
      }
      vid.srcObject = stream;
      vid.classList.remove('hidden');
      await vid.play();
      scanBtn.textContent = '■ Skanerlashni to‘xtatish';
      const det = new window.BarcodeDetector({ formats: ['qr_code'] });
      const loop = async () => {
        if (!stream) return;
        try {
          const codes = await det.detect(vid);
          const v = codes[0]?.rawValue;
          if (v && v !== last) {
            last = v;
            await check(v);
            setTimeout(() => (last = ''), 2500);
          }
        } catch {
          /* frame not ready */
        }
        raf = requestAnimationFrame(loop);
      };
      loop();
    };
  }
}

/* ------------------------------------------------------------------ settings */
async function viewSettings(el) {
  const [{ stands }, ov, users, auditRows] = await Promise.all([call('GET', '/stands'), call('GET', '/overview'), call('GET', '/users'), call('GET', '/audit')]);
  const origin = ROOT || location.origin;
  const pay = ov.payments;
  el.innerHTML = `
    <div class="top"><div><h1>Sozlamalar</h1><div class="sub">Tribunalar, to‘lov tizimlari, foydalanuvchilar</div></div></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(420px,1fr))">
      <div class="card"><h2>Tribunalar</h2>
        <p class="muted small" style="margin-top:-6px">Asosiy narx (har o‘yinda koeffitsiyentga ko‘paytiriladi). Yopiq tribunaga chipta sotilmaydi.</p>
        <table><thead><tr><th>Tribuna</th><th>Darvoza</th><th>Asosiy narx</th><th>Ochiq</th></tr></thead><tbody>
          ${stands.map((s) => `<tr><td>${esc(s.name)}</td><td>${s.gate}</td><td><input class="inp" style="width:120px" type="number" step="1000" min="0" data-price="${s.id}" value="${s.price}" /></td><td><label class="switch"><input type="checkbox" data-open="${s.id}" ${s.open ? 'checked' : ''} /><i></i></label></td></tr>`).join('')}
        </tbody></table>
        <div style="text-align:right;margin-top:10px"><button class="btn primary" id="savestands">Saqlash</button></div>
      </div>

      <div class="card"><h2>To‘lov tizimlari</h2>
        <p><b>Payme</b> ${pay.payme.enabled ? `<span class="pill ok">ulangan${pay.payme.test ? ' · test' : ''}</span>` : '<span class="pill bad">ulanmagan</span>'} ${pay.payme.enabled && !pay.payme.fiscal ? '<span class="pill warn">IKPU kiritilmagan</span>' : ''}</p>
        <div class="small muted">Payme Business kabinetiga kiriting:</div>
        <div class="small">Endpoint: <code class="c">${esc(origin)}/api/payments/payme</code><br />Hisob maydoni (account): <code class="c">order_id</code></div>
        <p style="margin-top:16px"><b>Click</b> ${pay.click.enabled ? '<span class="pill ok">ulangan</span>' : '<span class="pill bad">ulanmagan</span>'}</p>
        <div class="small muted">Click Merchant kabinetiga kiriting:</div>
        <div class="small">Prepare: <code class="c">${esc(origin)}/api/payments/click/prepare</code><br />Complete: <code class="c">${esc(origin)}/api/payments/click/complete</code></div>
        <p class="small muted" style="margin-top:14px">Kalitlar serverdagi <code class="c">.env</code> faylida saqlanadi (PAYME_MERCHANT_ID, PAYME_KEY, CLICK_SERVICE_ID, CLICK_MERCHANT_ID, CLICK_SECRET_KEY). Ularni bu sahifaga kiritmang.</p>
        ${pay.test ? '<p class="pill warn">TEST_PAYMENTS=1 — haqiqiy sotuvdan oldin o‘chiring!</p>' : ''}
      </div>

      <div class="card"><h2>Foydalanuvchilar</h2>
        <table><thead><tr><th>Login</th><th>Rol</th><th></th></tr></thead><tbody>
          ${users.map((u) => `<tr><td>${esc(u.username)}</td><td>${u.role === 'admin' ? 'Administrator' : 'Nazoratchi (faqat kirish)'}</td><td class="num">${u.username === me.username ? '<span class="muted small">siz</span>' : `<button class="btn sm danger" data-deluser="${u.id}">O‘chirish</button>`}</td></tr>`).join('')}
        </tbody></table>
        <form id="uf" style="margin-top:12px">
          <div class="row2"><label class="f">Login<input name="username" required /></label><label class="f">Parol (kamida 8)<input name="password" type="password" minlength="8" required autocomplete="new-password" /></label></div>
          <label class="f">Rol<select name="role"><option value="staff">Nazoratchi — faqat darvozada tekshiradi</option><option value="admin">Administrator — hamma narsa</option></select></label>
          <div class="err" id="uerr"></div>
          <button class="btn primary">+ Qo‘shish</button>
        </form>
      </div>

      <div class="card"><h2>Amallar jurnali</h2>
        <div style="max-height:360px;overflow:auto" class="small">${auditRows.map((a) => `<div style="padding:5px 0;border-bottom:1px solid var(--line)"><b>${esc(a.admin || '—')}</b> · ${esc(a.action)} <span class="muted">· ${short(a.at)}</span>${a.detail ? `<div class="muted">${esc(a.detail).slice(0, 140)}</div>` : ''}</div>`).join('') || '<span class="muted">Bo‘sh</span>'}</div>
      </div>
    </div>`;

  el.querySelector('#savestands').onclick = async () => {
    try {
      for (const s of stands) {
        const price = Number(el.querySelector(`[data-price="${s.id}"]`).value);
        const open = el.querySelector(`[data-open="${s.id}"]`).checked;
        if (price !== s.price || open !== Boolean(s.open)) await call('PUT', `/stands/${s.id}`, { price, open });
      }
      toast('Tribunalar saqlandi');
      route();
    } catch (e) {
      toast(e.message, true);
    }
  };
  el.querySelector('#uf').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await call('POST', '/users', Object.fromEntries(new FormData(e.target)));
      toast('Foydalanuvchi qo‘shildi');
      route();
    } catch (err) {
      el.querySelector('#uerr').textContent = err.message;
    }
  });
  el.querySelectorAll('[data-deluser]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm('Foydalanuvchi o‘chirilsinmi?')) return;
        try {
          await call('DELETE', `/users/${b.dataset.deluser}`);
          route();
        } catch (e) {
          toast(e.message, true);
        }
      }),
  );
}

/* ------------------------------------------------------------------ boot */
(async () => {
  if (!token) return renderLogin();
  try {
    me = await call('GET', '/me');
    renderShell();
  } catch {
    logout();
  }
})();
