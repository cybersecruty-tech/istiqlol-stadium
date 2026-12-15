// Public API used by the 3D app.
import { Router } from 'express';
import crypto from 'node:crypto';
import { config } from './config.js';
import { TOTAL_SEATS } from './layout.js';
import { listPublicMatches, getMatch, availability, createOrder, getOrder, publicOrder, markPaid, cancelOrder, AppError } from './store.js';
import { paymeCheckoutUrl } from './payme.js';
import { clickPayUrl } from './click.js';

export const api = Router();

api.get('/config', (req, res) => {
  res.json({
    live: true,
    capacity: TOTAL_SEATS,
    holdMinutes: config.holdMinutes,
    payments: { payme: config.payme.enabled, click: config.click.enabled, test: config.testPayments },
  });
});

api.get('/matches', (req, res) => res.json(listPublicMatches()));

api.get('/matches/:id/availability', (req, res) => {
  if (!getMatch(req.params.id)) throw new AppError(404, 'match_not_found', 'O‘yin topilmadi');
  res.set('Cache-Control', 'no-store');
  res.json(availability(Number(req.params.id)));
});

function allowedReturnBase(url) {
  try {
    const u = new URL(url);
    const ok = [config.publicUrl, ...config.corsOrigins].some((o) => new URL(o).origin === u.origin);
    return ok ? `${u.origin}${u.pathname}` : null;
  } catch {
    return null;
  }
}

api.post('/orders', (req, res) => {
  const { matchId, seats, returnUrl } = req.body || {};
  const o = createOrder(Number(matchId), seats);
  const base = (returnUrl && allowedReturnBase(returnUrl)) || `${config.publicUrl}/`;
  const back = `${base}?order=${o.id}&t=${o.token}`;
  res.status(201).json({
    order: publicOrder(o),
    token: o.token,
    pay: { payme: paymeCheckoutUrl(o, back), click: clickPayUrl(o, back), test: config.testPayments },
  });
});

function orderByToken(req) {
  const o = getOrder(req.params.id);
  const t = String(req.query.t || req.body?.t || '');
  if (!o || t.length !== o.token.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(o.token))) {
    throw new AppError(404, 'order_not_found', 'Buyurtma topilmadi');
  }
  return o;
}

api.get('/orders/:id', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(publicOrder(orderByToken(req)));
});

// Customer gives up before paying: free the seats right away.
api.post('/orders/:id/cancel', (req, res) => {
  const o = orderByToken(req);
  if (o.status !== 'pending') throw new AppError(409, 'order_closed', 'Buyurtmani bekor qilib bo‘lmaydi');
  res.json(publicOrder(cancelOrder(o.id, 'customer')));
});

// Only with TEST_PAYMENTS=1: pretend the order was paid (for trying the flow without Payme/Click).
api.post('/orders/:id/test-pay', (req, res) => {
  if (!config.testPayments) throw new AppError(403, 'test_disabled', 'Test to‘lov o‘chirilgan');
  const o = orderByToken(req);
  res.json(publicOrder(markPaid(o.id, 'test')));
});
