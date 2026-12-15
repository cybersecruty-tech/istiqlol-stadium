// Admin API: login, matches, prices, stands, seats, orders, gate check-in, users.
import { Router } from 'express';
import { db, audit } from './db.js';
import { config } from './config.js';
import { hashPassword, verifyPassword, signToken, verifyToken } from './auth.js';
import { BLOCK_BY_ID, LAYOUT, seatIndex, TOTAL_SEATS } from './layout.js';
import { AppError, getMatch, getStands, standPrices, publicMatch, matchStats, createOrder, markPaid, cancelOrder, getOrder, publicOrder, checkIn } from './store.js';

export const admin = Router();
const SESSION_MS = 12 * 3600 * 1000;

/* ---------------- auth ---------------- */
const attempts = new Map(); // ip -> { n, until }
admin.post('/login', (req, res) => {
  const ip = req.ip;
  const a = attempts.get(ip);
  if (a && a.until > Date.now()) throw new AppError(429, 'too_many', 'Juda ko‘p urinish. 5 daqiqadan keyin qayta urining.');
  const { username, password } = req.body || {};
  const u = db.prepare('SELECT * FROM admins WHERE username = ?').get(String(username || ''));
  if (!u || !verifyPassword(String(password || ''), u.pass_hash)) {
    const n = (a?.n || 0) + 1;
    attempts.set(ip, { n, until: n >= 5 ? Date.now() + 5 * 60000 : 0 });
    throw new AppError(401, 'bad_login', 'Login yoki parol noto‘g‘ri');
  }
  attempts.delete(ip);
  audit(u.username, 'login');
  const token = signToken({ u: u.username, r: u.role, exp: Date.now() + SESSION_MS }, config.sessionSecret);
  res.json({ token, user: { username: u.username, role: u.role } });
});

function auth(...roles) {
  return (req, res, next) => {
    const h = String(req.headers.authorization || '');
    const p = verifyToken(h.startsWith('Bearer ') ? h.slice(7) : '', config.sessionSecret);
    if (!p) throw new AppError(401, 'unauthorized', 'Qayta kiring');
    if (!db.prepare('SELECT 1 FROM admins WHERE username = ? AND role = ?').get(p.u, p.r)) throw new AppError(401, 'unauthorized', 'Qayta kiring');
    if (roles.length && !roles.includes(p.r)) throw new AppError(403, 'forbidden', 'Bu amal uchun ruxsat yo‘q');
    req.user = { username: p.u, role: p.r };
    next();
  };
}
const ADMIN = auth('admin');
const STAFF = auth('admin', 'staff');

admin.get('/me', STAFF, (req, res) => res.json(req.user));

/* ---------------- overview ---------------- */
admin.get('/overview', STAFF, (req, res) => {
  const matches = db.prepare('SELECT * FROM matches ORDER BY kickoff').all();
  const t0 = new Date();
  t0.setHours(0, 0, 0, 0);
  const today = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM orders WHERE status = 'paid' AND paid_at >= ?").get(t0.getTime());
  const byProvider = db.prepare("SELECT provider, COUNT(*) n, COALESCE(SUM(amount),0) s FROM orders WHERE status = 'paid' GROUP BY provider").all();
  res.json({
    capacity: TOTAL_SEATS,
    today: { orders: today.n, revenue: today.s },
    byProvider,
    payments: { payme: { enabled: config.payme.enabled, test: config.payme.test, fiscal: Boolean(config.payme.ikpu) }, click: { enabled: config.click.enabled }, test: config.testPayments },
    matches: matches.map((m) => ({ ...publicMatch(m), stats: matchStats(m.id) })),
  });
});

/* ---------------- matches ---------------- */
function matchInput(b) {
  const need = ['comp', 'homeAbbr', 'homeName', 'awayAbbr', 'awayName', 'kickoff'];
  for (const k of need) if (!String(b?.[k] ?? '').trim()) throw new AppError(400, 'bad_input', `"${k}" to‘ldirilmagan`);
  const kickoff = new Date(b.kickoff).getTime();
  if (!Number.isFinite(kickoff)) throw new AppError(400, 'bad_input', 'Sana noto‘g‘ri');
  const mult = Number(b.priceMult ?? 1);
  if (!(mult > 0 && mult <= 10)) throw new AppError(400, 'bad_input', 'Narx koeffitsiyenti 0–10 oralig‘ida bo‘lsin');
  return [String(b.comp).trim(), String(b.homeAbbr).trim().toUpperCase().slice(0, 4), String(b.homeName).trim(), String(b.awayAbbr).trim().toUpperCase().slice(0, 4), String(b.awayName).trim(), kickoff, mult, b.onSale === false ? 0 : 1];
}

admin.get('/matches', STAFF, (req, res) => {
  res.json(db.prepare('SELECT * FROM matches ORDER BY kickoff').all().map((m) => ({ ...publicMatch(m), priceMult: m.price_mult, stats: matchStats(m.id) })));
});

admin.post('/matches', ADMIN, (req, res) => {
  const v = matchInput(req.body);
  const r = db.prepare('INSERT INTO matches (comp, home_abbr, home_name, away_abbr, away_name, kickoff, price_mult, on_sale, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...v, Date.now());
  audit(req.user.username, 'match.create', { id: r.lastInsertRowid });
  res.status(201).json(publicMatch(getMatch(r.lastInsertRowid)));
});

admin.put('/matches/:id', ADMIN, (req, res) => {
  const m = getMatch(req.params.id);
  if (!m) throw new AppError(404, 'match_not_found', 'O‘yin topilmadi');
  const v = matchInput(req.body);
  db.prepare('UPDATE matches SET comp=?, home_abbr=?, home_name=?, away_abbr=?, away_name=?, kickoff=?, price_mult=?, on_sale=? WHERE id=?').run(...v, m.id);
  audit(req.user.username, 'match.update', { id: m.id });
  res.json(publicMatch(getMatch(m.id)));
});

admin.delete('/matches/:id', ADMIN, (req, res) => {
  const m = getMatch(req.params.id);
  if (!m) throw new AppError(404, 'match_not_found', 'O‘yin topilmadi');
  if (db.prepare('SELECT 1 FROM orders WHERE match_id = ?').get(m.id)) throw new AppError(409, 'has_orders', 'Bu o‘yinga buyurtmalar bor — o‘chirish o‘rniga sotuvni yoping');
  db.prepare('DELETE FROM seat_blocks WHERE match_id = ?').run(m.id);
  db.prepare('DELETE FROM matches WHERE id = ?').run(m.id);
  audit(req.user.username, 'match.delete', { id: m.id });
  res.json({ ok: true });
});

admin.put('/matches/:id/prices', ADMIN, (req, res) => {
  const m = getMatch(req.params.id);
  if (!m) throw new AppError(404, 'match_not_found', 'O‘yin topilmadi');
  const prices = req.body?.prices || {};
  db.transaction(() => {
    for (const s of getStands()) {
      const v = prices[s.id];
      if (v === null || v === '' || v === undefined) db.prepare('DELETE FROM match_prices WHERE match_id = ? AND stand_id = ?').run(m.id, s.id);
      else {
        const p = Math.round(Number(v));
        if (!(p >= 0)) throw new AppError(400, 'bad_input', 'Narx noto‘g‘ri');
        db.prepare('INSERT INTO match_prices (match_id, stand_id, price) VALUES (?, ?, ?) ON CONFLICT(match_id, stand_id) DO UPDATE SET price = excluded.price').run(m.id, s.id, p);
      }
    }
  })();
  audit(req.user.username, 'match.prices', { id: m.id, prices });
  res.json(standPrices(m));
});

admin.get('/matches/:id/prices', STAFF, (req, res) => {
  const m = getMatch(req.params.id);
  if (!m) throw new AppError(404, 'match_not_found', 'O‘yin topilmadi');
  const over = Object.fromEntries(db.prepare('SELECT stand_id, price FROM match_prices WHERE match_id = ?').all(m.id).map((r) => [r.stand_id, r.price]));
  res.json({ effective: standPrices(m), overrides: over });
});

/* ---------------- stands ---------------- */
admin.get('/stands', STAFF, (req, res) => {
  const blocks = LAYOUT.blocks.map((b) => ({ id: b.id, stand: b.stand, rows: b.rows }));
  res.json({ stands: getStands(), blocks });
});

admin.put('/stands/:id', ADMIN, (req, res) => {
  const s = getStands().find((x) => x.id === req.params.id);
  if (!s) throw new AppError(404, 'not_found', 'Tribuna topilmadi');
  const price = req.body?.price === undefined ? s.price : Math.round(Number(req.body.price));
  const open = req.body?.open === undefined ? s.open : req.body.open ? 1 : 0;
  if (!(price >= 0)) throw new AppError(400, 'bad_input', 'Narx noto‘g‘ri');
  db.prepare('UPDATE stands SET price = ?, open = ? WHERE id = ?').run(price, open, s.id);
  audit(req.user.username, 'stand.update', { id: s.id, price, open });
  res.json(getStands().find((x) => x.id === s.id));
});

/* ---------------- seats ---------------- */
admin.get('/matches/:id/blocks/:block/seats', STAFF, (req, res) => {
  const m = getMatch(req.params.id);
  const b = BLOCK_BY_ID.get(Number(req.params.block));
  if (!m || !b) throw new AppError(404, 'not_found', 'Topilmadi');
  const status = new Array(b.count).fill(null);
  const put = (r, v) => {
    const i = seatIndex(b.id, r.row, r.num);
    if (i >= 0) status[i] = v;
  };
  db.prepare('SELECT row, num, match_id, reason FROM seat_blocks WHERE block = ? AND match_id IN (0, ?)').all(b.id, m.id).forEach((r) => put(r, { s: 'blocked', all: r.match_id === 0, reason: r.reason }));
  db.prepare('SELECT os.row, os.num, o.id oid, o.status ostatus, o.provider FROM order_seats os JOIN orders o ON o.id = os.order_id WHERE os.match_id = ? AND os.block = ? AND os.active = 1')
    .all(m.id, b.id)
    .forEach((r) => put(r, { s: r.ostatus === 'paid' ? 'sold' : 'held', order: r.oid, provider: r.provider }));
  db.prepare("SELECT row, num, code, status FROM tickets WHERE match_id = ? AND block = ? AND status != 'cancelled'")
    .all(m.id, b.id)
    .forEach((r) => {
      const i = seatIndex(b.id, r.row, r.num);
      if (i >= 0 && status[i]) Object.assign(status[i], { code: r.code, s: r.status === 'used' ? 'used' : status[i].s });
    });
  res.json({ block: b.id, stand: b.stand, rows: b.rows, seats: status });
});

function seatList(seats) {
  if (!Array.isArray(seats) || !seats.length || seats.length > 2000) throw new AppError(400, 'bad_input', 'Joylar ro‘yxati noto‘g‘ri');
  return seats.map((s) => ({ block: Number(s.block), row: Number(s.row), num: Number(s.num) })).filter((s) => seatIndex(s.block, s.row, s.num) >= 0);
}

admin.post('/seats/block', ADMIN, (req, res) => {
  const matchId = Number(req.body?.matchId || 0);
  if (matchId && !getMatch(matchId)) throw new AppError(404, 'match_not_found', 'O‘yin topilmadi');
  const seats = seatList(req.body?.seats);
  const reason = String(req.body?.reason || '').slice(0, 80) || null;
  // a seat that is already sold/held (for this match, or for any upcoming match when closing "for all") is skipped
  const busyMatch = db.prepare('SELECT 1 FROM order_seats WHERE match_id = ? AND block = ? AND row = ? AND num = ? AND active = 1');
  const busyAny = db.prepare('SELECT 1 FROM order_seats os JOIN matches m ON m.id = os.match_id WHERE os.block = ? AND os.row = ? AND os.num = ? AND os.active = 1 AND m.kickoff > ?');
  const isBusy = (s) => (matchId ? busyMatch.get(matchId, s.block, s.row, s.num) : busyAny.get(s.block, s.row, s.num, Date.now()));
  let done = 0;
  let skipped = 0;
  db.transaction(() => {
    for (const s of seats) {
      if (isBusy(s)) {
        skipped++;
        continue;
      }
      done += db.prepare('INSERT OR IGNORE INTO seat_blocks (match_id, block, row, num, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(matchId, s.block, s.row, s.num, reason, Date.now()).changes;
    }
  })();
  audit(req.user.username, 'seats.block', { matchId, count: done, reason });
  res.json({ blocked: done, skipped });
});

admin.post('/seats/unblock', ADMIN, (req, res) => {
  const matchId = Number(req.body?.matchId || 0);
  const seats = seatList(req.body?.seats);
  let done = 0;
  db.transaction(() => {
    for (const s of seats) done += db.prepare('DELETE FROM seat_blocks WHERE match_id = ? AND block = ? AND row = ? AND num = ?').run(matchId, s.block, s.row, s.num).changes;
  })();
  audit(req.user.username, 'seats.unblock', { matchId, count: done });
  res.json({ unblocked: done });
});

/* ---------------- orders ---------------- */
admin.get('/orders', STAFF, (req, res) => {
  const where = [];
  const args = [];
  if (req.query.status) {
    where.push('o.status = ?');
    args.push(String(req.query.status));
  }
  if (req.query.matchId) {
    where.push('o.match_id = ?');
    args.push(Number(req.query.matchId));
  }
  const q = String(req.query.q || '').trim();
  if (q) {
    where.push('(CAST(o.id AS TEXT) = ? OR o.id IN (SELECT order_id FROM tickets WHERE code LIKE ?))');
    args.push(q, `%${q.toUpperCase()}%`);
  }
  const limit = Math.min(500, Number(req.query.limit) || 100);
  const rows = db
    .prepare(
      `SELECT o.*, m.home_abbr, m.away_abbr, m.kickoff,
        (SELECT GROUP_CONCAT(block || '/' || row || '/' || num, ', ') FROM order_seats WHERE order_id = o.id) seats
       FROM orders o JOIN matches m ON m.id = o.match_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY o.id DESC LIMIT ${limit}`,
    )
    .all(...args);
  res.json(
    rows.map((o) => ({
      id: o.id,
      status: o.status,
      amount: o.amount,
      provider: o.provider,
      createdAt: o.created_at,
      paidAt: o.paid_at,
      cancelReason: o.cancel_reason,
      match: `${o.home_abbr} – ${o.away_abbr}`,
      kickoff: o.kickoff,
      seats: o.seats,
    })),
  );
});

admin.get('/orders/:id', STAFF, (req, res) => {
  const o = getOrder(req.params.id);
  if (!o) throw new AppError(404, 'order_not_found', 'Buyurtma topilmadi');
  res.json({
    ...publicOrder(o),
    createdAt: o.created_at,
    paidAt: o.paid_at,
    cancelReason: o.cancel_reason,
    payme: db.prepare('SELECT * FROM payme_tx WHERE order_id = ?').all(o.id),
    click: db.prepare('SELECT * FROM click_tx WHERE order_id = ?').all(o.id),
  });
});

admin.post('/orders/:id/cancel', ADMIN, (req, res) => {
  const o = getOrder(req.params.id);
  if (!o) throw new AppError(404, 'order_not_found', 'Buyurtma topilmadi');
  if (db.prepare("SELECT 1 FROM tickets WHERE order_id = ? AND status = 'used'").get(o.id)) throw new AppError(409, 'used', 'Chipta ishlatilgan — bekor qilib bo‘lmaydi');
  const r = cancelOrder(o.id, `admin:${req.user.username}${req.body?.reason ? ' — ' + String(req.body.reason).slice(0, 80) : ''}`);
  audit(req.user.username, 'order.cancel', { id: o.id, wasPaid: o.status === 'paid', provider: o.provider });
  res.json({ ...publicOrder(r), refundNote: o.status === 'paid' && ['payme', 'click'].includes(o.provider) ? `Pulni ${o.provider === 'payme' ? 'Payme Business' : 'Click Merchant'} kabinetidan qaytaring.` : null });
});

// Box-office sale (cash/terminal at the stadium): reserve and mark paid at once.
admin.post('/orders/kassa', ADMIN, (req, res) => {
  const o = createOrder(Number(req.body?.matchId), req.body?.seats);
  const paid = markPaid(o.id, 'kassa');
  audit(req.user.username, 'order.kassa', { id: o.id, amount: o.amount });
  res.status(201).json(publicOrder(paid));
});

/* ---------------- gate ---------------- */
admin.post('/checkin', STAFF, (req, res) => {
  const r = checkIn(req.body?.code, req.user.username);
  if (r.ok) audit(req.user.username, 'checkin', { code: r.ticket.code });
  res.json(r);
});

/* ---------------- users ---------------- */
admin.get('/users', ADMIN, (req, res) => res.json(db.prepare('SELECT id, username, role, created_at createdAt FROM admins ORDER BY id').all()));

admin.post('/users', ADMIN, (req, res) => {
  const { username, password, role } = req.body || {};
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(String(username || ''))) throw new AppError(400, 'bad_input', 'Login 3–32 belgi (harf, raqam, _ . -)');
  if (String(password || '').length < 8) throw new AppError(400, 'bad_input', 'Parol kamida 8 belgi');
  if (!['admin', 'staff'].includes(role)) throw new AppError(400, 'bad_input', 'Rol: admin yoki staff');
  try {
    db.prepare('INSERT INTO admins (username, pass_hash, role, created_at) VALUES (?, ?, ?, ?)').run(username, hashPassword(password), role, Date.now());
  } catch {
    throw new AppError(409, 'exists', 'Bunday login bor');
  }
  audit(req.user.username, 'user.create', { username, role });
  res.status(201).json({ ok: true });
});

admin.delete('/users/:id', ADMIN, (req, res) => {
  const u = db.prepare('SELECT * FROM admins WHERE id = ?').get(Number(req.params.id));
  if (!u) throw new AppError(404, 'not_found', 'Topilmadi');
  if (u.username === req.user.username) throw new AppError(409, 'self', 'O‘zingizni o‘chira olmaysiz');
  db.prepare('DELETE FROM admins WHERE id = ?').run(u.id);
  audit(req.user.username, 'user.delete', { username: u.username });
  res.json({ ok: true });
});

admin.get('/audit', ADMIN, (req, res) => {
  res.json(db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 200').all());
});
