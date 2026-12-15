// Business logic: prices, availability, orders, payment confirmation, tickets.
import crypto from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';
import { BLOCK_BY_ID, STAND_BY_ID, seatIndex, TOTAL_SEATS } from './layout.js';

export class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const now = () => Date.now();

/* ---------------- matches & prices ---------------- */
export const getStands = () => db.prepare('SELECT id, name, gate, price, open FROM stands').all();

export function getMatch(id) {
  return db.prepare('SELECT * FROM matches WHERE id = ?').get(Number(id));
}

/** Price of a stand for a match: explicit override, else base price × match multiplier (rounded to 5 000). */
export function standPrices(match) {
  const over = new Map(db.prepare('SELECT stand_id, price FROM match_prices WHERE match_id = ?').all(match.id).map((r) => [r.stand_id, r.price]));
  const out = {};
  for (const s of getStands()) out[s.id] = over.get(s.id) ?? Math.round((s.price * match.price_mult) / 5000) * 5000;
  return out;
}

export function publicMatch(m) {
  return {
    id: m.id,
    comp: m.comp,
    home: { abbr: m.home_abbr, name: m.home_name },
    away: { abbr: m.away_abbr, name: m.away_name },
    kickoff: new Date(m.kickoff).toISOString(),
    onSale: Boolean(m.on_sale),
    prices: standPrices(m),
  };
}

export function listPublicMatches() {
  return db
    .prepare('SELECT * FROM matches WHERE on_sale = 1 AND kickoff > ? ORDER BY kickoff')
    .all(now())
    .map(publicMatch);
}

/* ---------------- availability ---------------- */
function emptyBitmaps() {
  const m = new Map();
  for (const b of BLOCK_BY_ID.values()) m.set(b.id, new Uint8Array(Math.ceil(b.count / 8)));
  return m;
}
const setBit = (bm, i) => (bm[i >> 3] |= 1 << (i & 7));

/** Seats that cannot be bought: sold or held by a live order, or closed by the administration. */
export function availability(matchId) {
  const taken = emptyBitmaps();
  const mark = (r) => {
    const i = seatIndex(r.block, r.row, r.num);
    if (i >= 0) setBit(taken.get(r.block), i);
  };
  db.prepare('SELECT block, row, num FROM order_seats WHERE match_id = ? AND active = 1').all(matchId).forEach(mark);
  db.prepare('SELECT block, row, num FROM seat_blocks WHERE match_id IN (0, ?)').all(matchId).forEach(mark);
  const closed = getStands()
    .filter((s) => !s.open)
    .map((s) => s.id);
  const blocks = {};
  for (const [id, bm] of taken) blocks[id] = Buffer.from(bm).toString('base64');
  return { matchId, closedStands: closed, blocks };
}

/* ---------------- orders ---------------- */
function liveMatchOrThrow(matchId) {
  const m = getMatch(matchId);
  if (!m) throw new AppError(404, 'match_not_found', 'O‘yin topilmadi');
  if (!m.on_sale) throw new AppError(409, 'not_on_sale', 'Bu o‘yinga chipta sotuvi yopiq');
  if (m.kickoff <= now()) throw new AppError(409, 'match_started', 'O‘yin boshlangan');
  return m;
}

const insOrder = db.prepare('INSERT INTO orders (token, match_id, status, amount, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)');
const insOrderSeat = db.prepare('INSERT INTO order_seats (order_id, match_id, block, row, num, stand_id, price) VALUES (?, ?, ?, ?, ?, ?, ?)');
const isBlocked = db.prepare('SELECT 1 FROM seat_blocks WHERE match_id IN (0, ?) AND block = ? AND row = ? AND num = ?');

/** Reserve seats for HOLD_MINUTES and return the new order. Throws 409 if any seat is taken. */
export const createOrder = db.transaction((matchId, seats) => {
  const m = liveMatchOrThrow(matchId);
  if (!Array.isArray(seats) || seats.length < 1) throw new AppError(400, 'no_seats', 'Joy tanlanmagan');
  if (seats.length > config.maxSeatsPerOrder) throw new AppError(400, 'too_many', `Bir buyurtmada ko‘pi bilan ${config.maxSeatsPerOrder} ta joy`);
  const prices = standPrices(m);
  const stands = new Map(getStands().map((s) => [s.id, s]));
  const rows = [];
  const seen = new Set();
  for (const s of seats) {
    const block = Number(s.block);
    const row = Number(s.row);
    const num = Number(s.num);
    if (seatIndex(block, row, num) < 0) throw new AppError(400, 'bad_seat', 'Bunday joy yo‘q');
    const key = `${block}:${row}:${num}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const standId = BLOCK_BY_ID.get(block).stand;
    if (!stands.get(standId)?.open) throw new AppError(409, 'stand_closed', 'Bu tribuna yopiq');
    if (isBlocked.get(m.id, block, row, num)) throw new AppError(409, 'seat_taken', 'Bu joy band');
    rows.push({ block, row, num, standId, price: prices[standId] });
  }
  const amount = rows.reduce((a, r) => a + r.price, 0);
  const token = crypto.randomBytes(12).toString('base64url');
  const t = now();
  const { lastInsertRowid: id } = insOrder.run(token, m.id, 'pending', amount, t, t + config.holdMinutes * 60000);
  try {
    for (const r of rows) insOrderSeat.run(id, m.id, r.block, r.row, r.num, r.standId, r.price);
  } catch (e) {
    if (String(e.code).startsWith('SQLITE_CONSTRAINT')) throw new AppError(409, 'seat_taken', 'Bu joyni hozirgina boshqa odam band qildi');
    throw e;
  }
  return getOrder(id);
});

export const getOrder = (id) => db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(id));
export const orderSeats = (id) => db.prepare('SELECT block, row, num, stand_id, price FROM order_seats WHERE order_id = ? ORDER BY id').all(id);
export const orderTickets = (id) => db.prepare('SELECT * FROM tickets WHERE order_id = ? ORDER BY block, row, num').all(id);

/** An order can still be paid if it is pending and either not expired or already in a payment provider's hands. */
export function payable(order) {
  if (!order || order.status !== 'pending') return false;
  if (order.expires_at > now()) return true;
  return hasOpenPayment(order.id);
}

export function hasOpenPayment(orderId) {
  return Boolean(
    db.prepare('SELECT 1 FROM payme_tx WHERE order_id = ? AND state = 1').get(orderId) ||
      db.prepare("SELECT 1 FROM click_tx WHERE order_id = ? AND status = 'prepared'").get(orderId),
  );
}

function ticketCode(m, s) {
  const rnd = crypto.randomBytes(5).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, 'X');
  return `IST-${m.id}-${s.block}-${s.row}-${s.num}-${rnd}`;
}

/** Mark an order paid and issue tickets (idempotent). */
export const markPaid = db.transaction((orderId, provider) => {
  const o = getOrder(orderId);
  if (!o) throw new AppError(404, 'order_not_found', 'Buyurtma topilmadi');
  if (o.status === 'paid') return o;
  if (o.status !== 'pending') throw new AppError(409, 'order_closed', 'Buyurtma yopilgan');
  const m = getMatch(o.match_id);
  const t = now();
  db.prepare("UPDATE orders SET status = 'paid', provider = ?, paid_at = ? WHERE id = ?").run(provider, t, o.id);
  const ins = db.prepare('INSERT INTO tickets (code, order_id, match_id, block, row, num, stand_id, gate, price, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const s of orderSeats(o.id)) {
    const gate = STAND_BY_ID.get(s.stand_id)?.gate ?? 1;
    ins.run(ticketCode(m, s), o.id, o.match_id, s.block, s.row, s.num, s.stand_id, gate, s.price, 'valid', t);
  }
  return getOrder(o.id);
});

/** Cancel an order: frees its seats and voids its tickets (money is returned by Payme/Click, not here). */
export const cancelOrder = db.transaction((orderId, reason, status = 'cancelled') => {
  const o = getOrder(orderId);
  if (!o) throw new AppError(404, 'order_not_found', 'Buyurtma topilmadi');
  if (o.status === 'cancelled' || o.status === 'expired') return o;
  db.prepare('UPDATE orders SET status = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ?').run(status, now(), reason || null, o.id);
  db.prepare('UPDATE order_seats SET active = 0 WHERE order_id = ?').run(o.id);
  db.prepare("UPDATE tickets SET status = 'cancelled' WHERE order_id = ?").run(o.id);
  return getOrder(o.id);
});

/** Release seats of unpaid orders whose hold ran out (unless a payment is in progress). */
export function sweepExpired() {
  const stale = db.prepare("SELECT id FROM orders WHERE status = 'pending' AND expires_at < ?").all(now());
  let n = 0;
  for (const { id } of stale) {
    if (hasOpenPayment(id)) continue;
    cancelOrder(id, 'hold_expired', 'expired');
    n++;
  }
  return n;
}

export function publicOrder(o) {
  const m = getMatch(o.match_id);
  const stands = new Map(getStands().map((s) => [s.id, s]));
  return {
    id: o.id,
    status: o.status,
    amount: o.amount,
    provider: o.provider,
    expiresAt: o.expires_at,
    match: publicMatch(m),
    seats: orderSeats(o.id).map((s) => ({ block: s.block, row: s.row, num: s.num, stand: s.stand_id, standName: stands.get(s.stand_id)?.name, price: s.price })),
    tickets:
      o.status === 'paid'
        ? orderTickets(o.id).map((t) => ({ code: t.code, block: t.block, row: t.row, num: t.num, stand: t.stand_id, standName: stands.get(t.stand_id)?.name, gate: t.gate, price: t.price, status: t.status }))
        : [],
  };
}

/* ---------------- check-in at the gate ---------------- */
export const checkIn = db.transaction((code, by) => {
  const t = db.prepare('SELECT * FROM tickets WHERE code = ?').get(String(code || '').trim().toUpperCase());
  if (!t) return { ok: false, result: 'not_found' };
  const m = getMatch(t.match_id);
  const info = { code: t.code, match: `${m.home_name} – ${m.away_name}`, kickoff: m.kickoff, block: t.block, row: t.row, num: t.num, gate: t.gate, stand: STAND_BY_ID.get(t.stand_id)?.name };
  if (t.status === 'cancelled') return { ok: false, result: 'cancelled', ticket: info };
  if (t.status === 'used') return { ok: false, result: 'already_used', usedAt: t.used_at, ticket: info };
  db.prepare("UPDATE tickets SET status = 'used', used_at = ?, used_by = ? WHERE code = ?").run(now(), by, t.code);
  return { ok: true, result: 'valid', ticket: info };
});

/* ---------------- stats for the dashboard ---------------- */
export function matchStats(matchId) {
  const sold = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(os.price),0) rev FROM order_seats os JOIN orders o ON o.id = os.order_id WHERE os.match_id = ? AND os.active = 1 AND o.status = 'paid'").get(matchId);
  const held = db.prepare("SELECT COUNT(*) n FROM order_seats os JOIN orders o ON o.id = os.order_id WHERE os.match_id = ? AND os.active = 1 AND o.status = 'pending'").get(matchId).n;
  const blocked = db.prepare('SELECT COUNT(*) n FROM seat_blocks WHERE match_id IN (0, ?)').get(matchId).n;
  const used = db.prepare("SELECT COUNT(*) n FROM tickets WHERE match_id = ? AND status = 'used'").get(matchId).n;
  return { capacity: TOTAL_SEATS, sold: sold.n, revenue: sold.rev, held, blocked, used, free: TOTAL_SEATS - sold.n - held - blocked };
}
