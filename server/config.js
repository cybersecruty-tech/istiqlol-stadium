import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));

// Minimal .env loader (Node 20 has no --env-file-if-exists).
const envFile = path.join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const e = process.env;
const dataDir = path.join(root, 'server', 'data');
mkdirSync(dataDir, { recursive: true });

export const config = {
  root,
  port: Number(e.PORT || 8787),
  // Address where people open the app; used for the "return to app" link after Payme/Click.
  publicUrl: (e.PUBLIC_URL || 'http://127.0.0.1:5173').replace(/\/$/, ''),
  // Extra origins allowed to call the public API (e.g. the GitHub Pages copy).
  corsOrigins: (e.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  dbFile: e.DB_FILE || path.join(dataDir, 'istiqlol.db'),
  sessionSecret: e.SESSION_SECRET || '',
  admin: { user: e.ADMIN_USER || 'admin', password: e.ADMIN_PASSWORD || '' },
  holdMinutes: Number(e.HOLD_MINUTES || 15),
  maxSeatsPerOrder: 6,
  // TEST_PAYMENTS=1 adds a "test payment" button that marks orders paid without Payme/Click. Never in production.
  testPayments: e.TEST_PAYMENTS === '1',
  seedDemo: e.SEED_DEMO !== '0',
  payme: {
    merchantId: e.PAYME_MERCHANT_ID || '',
    key: e.PAYME_KEY || '',
    test: e.PAYME_TEST === '1',
    // Fiscal receipt data (required by Payme for real sales): IKPU/MXIK code, package code, VAT %.
    ikpu: e.PAYME_IKPU || '',
    packageCode: e.PAYME_PACKAGE_CODE || '',
    vatPercent: Number(e.PAYME_VAT_PERCENT || 0),
  },
  click: {
    serviceId: e.CLICK_SERVICE_ID || '',
    merchantId: e.CLICK_MERCHANT_ID || '',
    secretKey: e.CLICK_SECRET_KEY || '',
  },
};
config.payme.enabled = Boolean(config.payme.merchantId && config.payme.key);
config.click.enabled = Boolean(config.click.serviceId && config.click.merchantId && config.click.secretKey);
