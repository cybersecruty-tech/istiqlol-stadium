import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { config } from './config.js';
import { LAYOUT } from './layout.js';
import { hashPassword } from './auth.js';

export const db = new Database(config.dbFile);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS stands (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, gate INTEGER NOT NULL,
  price INTEGER NOT NULL, open INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  comp TEXT NOT NULL, home_abbr TEXT NOT NULL, home_name TEXT NOT NULL,
  away_abbr TEXT NOT NULL, away_name TEXT NOT NULL,
  kickoff INTEGER NOT NULL, price_mult REAL NOT NULL DEFAULT 1,
  on_sale INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS match_prices (
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  stand_id TEXT NOT NULL, price INTEGER NOT NULL,
  PRIMARY KEY (match_id, stand_id)
);

-- seats closed by the administration; match_id = 0 means "for every match"
CREATE TABLE IF NOT EXISTS seat_blocks (
  match_id INTEGER NOT NULL, block INTEGER NOT NULL, row INTEGER NOT NULL, num INTEGER NOT NULL,
  reason TEXT, created_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, block, row, num)
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL,
  match_id INTEGER NOT NULL REFERENCES matches(id),
  status TEXT NOT NULL,              -- pending | paid | cancelled | expired
  amount INTEGER NOT NULL,           -- so'm
  provider TEXT,                     -- payme | click | test | admin
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  paid_at INTEGER, cancelled_at INTEGER, cancel_reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_orders_status ON orders(status, expires_at);

CREATE TABLE IF NOT EXISTS order_seats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  match_id INTEGER NOT NULL, block INTEGER NOT NULL, row INTEGER NOT NULL, num INTEGER NOT NULL,
  stand_id TEXT NOT NULL, price INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
-- one seat can be held/sold by only one live order: double booking is impossible at the database level
CREATE UNIQUE INDEX IF NOT EXISTS ux_seat_active ON order_seats(match_id, block, row, num) WHERE active = 1;
CREATE INDEX IF NOT EXISTS ix_order_seats_order ON order_seats(order_id);

CREATE TABLE IF NOT EXISTS tickets (
  code TEXT PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  match_id INTEGER NOT NULL, block INTEGER NOT NULL, row INTEGER NOT NULL, num INTEGER NOT NULL,
  stand_id TEXT NOT NULL, gate INTEGER NOT NULL, price INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'valid',   -- valid | used | cancelled
  used_at INTEGER, used_by TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_tickets_order ON tickets(order_id);

CREATE TABLE IF NOT EXISTS payme_tx (
  id TEXT PRIMARY KEY, order_id INTEGER NOT NULL, amount INTEGER NOT NULL,  -- amount in tiyin
  state INTEGER NOT NULL, time INTEGER NOT NULL, create_time INTEGER NOT NULL,
  perform_time INTEGER NOT NULL DEFAULT 0, cancel_time INTEGER NOT NULL DEFAULT 0, reason INTEGER
);
CREATE INDEX IF NOT EXISTS ix_payme_order ON payme_tx(order_id);

CREATE TABLE IF NOT EXISTS click_tx (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  click_trans_id TEXT NOT NULL UNIQUE, order_id INTEGER NOT NULL, amount INTEGER NOT NULL,
  status TEXT NOT NULL,              -- prepared | completed | cancelled
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL, role TEXT NOT NULL, created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, admin TEXT, action TEXT NOT NULL, detail TEXT
);
`);

export const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value;
export const setSetting = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));

export function audit(admin, action, detail) {
  db.prepare('INSERT INTO audit (at, admin, action, detail) VALUES (?, ?, ?, ?)').run(Date.now(), admin || null, action, detail ? JSON.stringify(detail) : null);
}

/* ---------------- first-run seed ---------------- */
const insStand = db.prepare('INSERT OR IGNORE INTO stands (id, name, gate, price, open) VALUES (?, ?, ?, ?, 1)');
for (const s of LAYOUT.stands) insStand.run(s.id, s.name, s.gate, s.price);

if (!config.sessionSecret) {
  let s = getSetting('session_secret');
  if (!s) {
    s = crypto.randomBytes(32).toString('hex');
    setSetting('session_secret', s);
  }
  config.sessionSecret = s;
}

if (!db.prepare('SELECT 1 FROM admins LIMIT 1').get()) {
  if (!config.admin.password) {
    console.warn('[admin] ADMIN_PASSWORD .env faylida yo‘q — admin foydalanuvchi yaratilmadi.');
  } else {
    db.prepare('INSERT INTO admins (username, pass_hash, role, created_at) VALUES (?, ?, ?, ?)').run(config.admin.user, hashPassword(config.admin.password), 'admin', Date.now());
    console.log(`[admin] "${config.admin.user}" foydalanuvchisi yaratildi (parol .env faylida).`);
  }
}

if (config.seedDemo && !db.prepare('SELECT 1 FROM matches LIMIT 1').get()) {
  const day = 24 * 3600 * 1000;
  const at = (days, hour) => {
    const d = new Date(Date.now() + days * day);
    d.setHours(hour, 0, 0, 0);
    return d.getTime();
  };
  const ins = db.prepare(
    'INSERT INTO matches (comp, home_abbr, home_name, away_abbr, away_name, kickoff, price_mult, on_sale, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)',
  );
  const now = Date.now();
  ins.run('Superliga', 'NEF', 'Neftchi', 'PAK', 'Paxtakor', at(6, 18), 1.2, now);
  ins.run("O'zbekiston kubogi", 'NEF', 'Neftchi', 'NAS', 'Nasaf', at(13, 17), 1, now);
  ins.run('Superliga', 'NEF', 'Neftchi', 'NAV', 'Navbahor', at(20, 19), 1, now);
  console.log('[seed] 3 ta namuna o‘yin qo‘shildi (admin paneldan o‘zgartiring).');
}
