// Click SHOP API: Prepare (action=0) and Complete (action=1). Docs: https://docs.click.uz/
// Click calls POST /api/payments/click/prepare and /complete (form-urlencoded). merchant_trans_id = our order id.
import crypto from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';
import { getOrder, payable, markPaid, AppError } from './store.js';

const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
const safeEq = (a, b) => {
  const x = Buffer.from(String(a).toLowerCase());
  const y = Buffer.from(String(b).toLowerCase());
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const sameAmount = (clickAmount, orderAmount) => Math.abs(Number(clickAmount) - orderAmount) < 0.01;

const ERR = {
  ok: [0, 'Success'],
  sign: [-1, 'SIGN CHECK FAILED!'],
  amount: [-2, 'Incorrect parameter amount'],
  action: [-3, 'Action not found'],
  paid: [-4, 'Already paid'],
  order: [-5, 'Order does not exist'],
  tx: [-6, 'Transaction does not exist'],
  request: [-8, 'Error in request from click'],
  cancelled: [-9, 'Transaction cancelled'],
};

function base(p) {
  return { click_trans_id: p.click_trans_id, merchant_trans_id: p.merchant_trans_id };
}
const out = (p, key, extra = {}) => ({ ...base(p), ...extra, error: ERR[key][0], error_note: ERR[key][1] });

const REQUIRED = ['click_trans_id', 'service_id', 'merchant_trans_id', 'amount', 'action', 'sign_time', 'sign_string'];

export function clickPrepare(req, res) {
  const p = req.body || {};
  if (!config.click.enabled || REQUIRED.some((k) => p[k] === undefined)) return res.json(out(p, 'request'));
  const sign = md5(`${p.click_trans_id}${p.service_id}${config.click.secretKey}${p.merchant_trans_id}${p.amount}${p.action}${p.sign_time}`);
  if (!safeEq(sign, p.sign_string)) return res.json(out(p, 'sign'));
  if (String(p.action) !== '0') return res.json(out(p, 'action'));
  const o = getOrder(p.merchant_trans_id);
  if (!o) return res.json(out(p, 'order'));
  if (o.status === 'paid') return res.json(out(p, 'paid'));
  if (!payable(o)) return res.json(out(p, 'cancelled'));
  if (!sameAmount(p.amount, o.amount)) return res.json(out(p, 'amount'));
  const t = Date.now();
  let tx = db.prepare('SELECT * FROM click_tx WHERE click_trans_id = ?').get(String(p.click_trans_id));
  if (!tx) {
    const r = db.prepare("INSERT INTO click_tx (click_trans_id, order_id, amount, status, created_at, updated_at) VALUES (?, ?, ?, 'prepared', ?, ?)").run(String(p.click_trans_id), o.id, o.amount, t, t);
    tx = { id: Number(r.lastInsertRowid) };
    // keep the seats while the customer confirms in Click
    db.prepare('UPDATE orders SET expires_at = MAX(expires_at, ?) WHERE id = ?').run(t + config.holdMinutes * 60000, o.id);
  }
  return res.json(out(p, 'ok', { merchant_prepare_id: tx.id }));
}

export function clickComplete(req, res) {
  const p = req.body || {};
  if (!config.click.enabled || [...REQUIRED, 'merchant_prepare_id'].some((k) => p[k] === undefined)) return res.json(out(p, 'request'));
  const sign = md5(`${p.click_trans_id}${p.service_id}${config.click.secretKey}${p.merchant_trans_id}${p.merchant_prepare_id}${p.amount}${p.action}${p.sign_time}`);
  if (!safeEq(sign, p.sign_string)) return res.json(out(p, 'sign'));
  if (String(p.action) !== '1') return res.json(out(p, 'action'));
  const o = getOrder(p.merchant_trans_id);
  if (!o) return res.json(out(p, 'order'));
  const tx = db.prepare('SELECT * FROM click_tx WHERE id = ? AND click_trans_id = ?').get(Number(p.merchant_prepare_id), String(p.click_trans_id));
  if (!tx) return res.json(out(p, 'tx'));
  if (tx.status === 'completed') return res.json(out(p, 'paid', { merchant_confirm_id: tx.id }));
  if (tx.status === 'cancelled') return res.json(out(p, 'cancelled'));
  const t = Date.now();
  if (Number(p.error) < 0) {
    db.prepare("UPDATE click_tx SET status = 'cancelled', updated_at = ? WHERE id = ?").run(t, tx.id);
    return res.json(out(p, 'cancelled'));
  }
  if (o.status === 'paid') return res.json(out(p, 'paid'));
  if (!sameAmount(p.amount, o.amount)) return res.json(out(p, 'amount'));
  try {
    db.transaction(() => {
      markPaid(o.id, 'click');
      db.prepare("UPDATE click_tx SET status = 'completed', updated_at = ? WHERE id = ?").run(t, tx.id);
    })();
  } catch (e) {
    if (e instanceof AppError) return res.json(out(p, 'cancelled'));
    throw e;
  }
  return res.json(out(p, 'ok', { merchant_confirm_id: tx.id }));
}

/** Link to the Click payment page for an order. */
export function clickPayUrl(order, returnUrl) {
  if (!config.click.enabled) return null;
  const q = new URLSearchParams({
    service_id: config.click.serviceId,
    merchant_id: config.click.merchantId,
    amount: String(order.amount),
    transaction_param: String(order.id),
    return_url: returnUrl,
  });
  return `https://my.click.uz/services/pay?${q}`;
}
