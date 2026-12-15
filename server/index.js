import express from 'express';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { config } from './config.js';
import './db.js';
import { api } from './api.js';
import { admin } from './admin.js';
import { paymeHandler } from './payme.js';
import { clickPrepare, clickComplete } from './click.js';
import { sweepExpired, AppError } from './store.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN' });
  next();
});

// Payment provider callbacks (server-to-server, no CORS)
app.post('/api/payments/payme', express.json({ limit: '64kb' }), paymeHandler);
const clickBody = [express.urlencoded({ extended: false, limit: '16kb' }), express.json({ limit: '16kb' })];
app.post('/api/payments/click/prepare', ...clickBody, clickPrepare);
app.post('/api/payments/click/complete', ...clickBody, clickComplete);

// CORS for the app when it is served from another origin (e.g. GitHub Pages)
const allowed = new Set(config.corsOrigins.map((o) => new URL(o).origin));
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowed.has(origin)) {
    res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

app.use('/api', express.json({ limit: '256kb' }));
app.use('/api/admin', admin);
app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'not_found', message: 'Topilmadi' }));

// Built app (npm run build) — one server can host the app, the admin panel and the API.
const dist = path.join(config.root, 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false, maxAge: '1h', setHeaders: (res, p) => /sw\.js|\.html$/.test(p) && res.set('Cache-Control', 'no-cache') }));
  app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(dist, 'admin.html')));
  app.get('/', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// errors → JSON
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof AppError) return res.status(err.status).json({ error: err.code, message: err.message });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_json', message: 'Noto‘g‘ri so‘rov' });
  console.error(err);
  res.status(500).json({ error: 'server_error', message: 'Server xatosi' });
});

setInterval(() => {
  const n = sweepExpired();
  if (n) console.log(`[sweep] ${n} ta muddati o‘tgan buyurtma bekor qilindi`);
}, 60 * 1000).unref();
sweepExpired();

app.listen(config.port, () => {
  console.log(`Istiqlol server: http://127.0.0.1:${config.port}`);
  console.log(`  Payme: ${config.payme.enabled ? (config.payme.test ? 'yoqilgan (test)' : 'yoqilgan') : 'sozlanmagan'} · Click: ${config.click.enabled ? 'yoqilgan' : 'sozlanmagan'} · Test to‘lov: ${config.testPayments ? 'ha' : 'yo‘q'}`);
});
