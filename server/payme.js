// Payme Merchant API (JSON-RPC 2.0). Docs: https://developer.help.paycom.uz/
// Payme calls POST /api/payments/payme with Basic auth "Paycom:<KEY>". Account field: order_id. Amounts are in tiyin.
import crypto from 'node:crypto';
import { db } from './db.js';
import { config } from './config.js';
import { getOrder, payable, markPaid, cancelOrder, AppError } from './store.js';

const TIMEOUT = 12 * 3600 * 1000; // Payme transaction lifetime

const MSG = {
  auth: ['Ruxsat yo‘q', 'Недостаточно привилегий для выполнения метода', 'Insufficient privileges'],
  method: ['Metod topilmadi', 'Метод не найден', 'Method not found'],
  amount: ['Noto‘g‘ri summa', 'Неверная сумма', 'Incorrect amount'],
  orderNotFound: ['Buyurtma topilmadi', 'Заказ не найден', 'Order not found'],
  orderUnavailable: ['Buyurtmani to‘lab bo‘lmaydi (bekor qilingan yoki muddati o‘tgan)', 'Заказ недоступен для оплаты', 'Order is not available for payment'],
  orderBusy: ['Buyurtma boshqa tranzaksiyada to‘lanmoqda', 'Заказ уже оплачивается другой транзакцией', 'Order is being paid by another transaction'],
  txNotFound: ['Tranzaksiya topilmadi', 'Транзакция не найдена', 'Transaction not found'],
  cantPerform: ['Bu amalni bajarib bo‘lmaydi', 'Невозможно выполнить операцию', 'Unable to perform operation'],
  cantCancel: ['Chipta ishlatilgan, bekor qilib bo‘lmaydi', 'Билет использован, отмена невозможна', 'Ticket already used, cannot cancel'],
  system: ['Tizim xatosi', 'Системная ошибка', 'System error'],
};
const E = (code, key, data) => ({ error: { code, message: { uz: MSG[key][0], ru: MSG[key][1], en: MSG[key][2] }, data } });

const getTx = (id) => db.prepare('SELECT rowid AS rid, * FROM payme_tx WHERE id = ?').get(String(id));
const txOut = (tx) => ({ transaction: String(tx.rid) });

function safeEq(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function checkOrder(params) {
  const orderId = params?.account?.order_id;
  const o = getOrder(orderId);
  if (!o) return { err: E(-31050, 'orderNotFound', 'order_id') };
  if (o.status !== 'pending' || !payable(o)) return { err: E(-31051, 'orderUnavailable', 'order_id') };
  if (Number(params.amount) !== o.amount * 100) return { err: E(-31001, 'amount') };
  return { order: o };
}

function receiptDetail(order) {
  if (!config.payme.ikpu) return undefined;
  const seats = db.prepare('SELECT block, row, num, price FROM order_seats WHERE order_id = ?').all(order.id);
  return {
    receipt_type: 0,
    items: seats.map((s) => ({
      title: `Chipta: blok ${s.block}, ${s.row}-qator, ${s.num}-o‘rin`,
      price: s.price * 100,
      count: 1,
      code: config.payme.ikpu,
      package_code: config.payme.packageCode,
      vat_percent: config.payme.vatPercent,
    })),
  };
}

const methods = {
  CheckPerformTransaction(p) {
    const { err, order } = checkOrder(p);
    if (err) return err;
    const detail = receiptDetail(order);
    return { result: detail ? { allow: true, detail } : { allow: true } };
  },

  CreateTransaction(p) {
    const t = Date.now();
    const tx = getTx(p.id);
    if (tx) {
      if (tx.state !== 1) return E(-31008, 'cantPerform');
      if (t - tx.create_time > TIMEOUT) {
        db.prepare('UPDATE payme_tx SET state = -1, reason = 4, cancel_time = ? WHERE id = ?').run(t, tx.id);
        return E(-31008, 'cantPerform');
      }
      return { result: { create_time: tx.create_time, ...txOut(tx), state: 1 } };
    }
    const { err, order } = checkOrder(p);
    if (err) return err;
    if (db.prepare('SELECT 1 FROM payme_tx WHERE order_id = ? AND state = 1').get(order.id)) return E(-31052, 'orderBusy', 'order_id');
    if (t - Number(p.time) > TIMEOUT) return E(-31008, 'cantPerform');
    db.prepare('INSERT INTO payme_tx (id, order_id, amount, state, time, create_time) VALUES (?, ?, ?, 1, ?, ?)').run(String(p.id), order.id, Number(p.amount), Number(p.time), t);
    const created = getTx(p.id);
    return { result: { create_time: created.create_time, ...txOut(created), state: 1 } };
  },

  PerformTransaction(p) {
    const tx = getTx(p.id);
    if (!tx) return E(-31003, 'txNotFound');
    if (tx.state === 2) return { result: { ...txOut(tx), perform_time: tx.perform_time, state: 2 } };
    if (tx.state !== 1) return E(-31008, 'cantPerform');
    const t = Date.now();
    if (t - tx.create_time > TIMEOUT) {
      db.prepare('UPDATE payme_tx SET state = -1, reason = 4, cancel_time = ? WHERE id = ?').run(t, tx.id);
      return E(-31008, 'cantPerform');
    }
    try {
      db.transaction(() => {
        markPaid(tx.order_id, 'payme');
        db.prepare('UPDATE payme_tx SET state = 2, perform_time = ? WHERE id = ?').run(t, tx.id);
      })();
    } catch (e) {
      if (e instanceof AppError) return E(-31008, 'cantPerform');
      throw e;
    }
    return { result: { ...txOut(tx), perform_time: t, state: 2 } };
  },

  CancelTransaction(p) {
    const tx = getTx(p.id);
    if (!tx) return E(-31003, 'txNotFound');
    const t = Date.now();
    const reason = Number(p.reason) || null;
    if (tx.state === 1) {
      db.prepare('UPDATE payme_tx SET state = -1, reason = ?, cancel_time = ? WHERE id = ?').run(reason, t, tx.id);
      const o = getOrder(tx.order_id);
      if (o?.status === 'pending' && o.expires_at < t) cancelOrder(o.id, 'payme_cancelled', 'expired');
      return { result: { ...txOut(tx), cancel_time: t, state: -1 } };
    }
    if (tx.state === 2) {
      if (db.prepare("SELECT 1 FROM tickets WHERE order_id = ? AND status = 'used'").get(tx.order_id)) return E(-31007, 'cantCancel');
      db.transaction(() => {
        db.prepare('UPDATE payme_tx SET state = -2, reason = ?, cancel_time = ? WHERE id = ?').run(reason, t, tx.id);
        cancelOrder(tx.order_id, 'payme_refund');
      })();
      return { result: { ...txOut(tx), cancel_time: t, state: -2 } };
    }
    return { result: { ...txOut(tx), cancel_time: tx.cancel_time, state: tx.state } };
  },

  CheckTransaction(p) {
    const tx = getTx(p.id);
    if (!tx) return E(-31003, 'txNotFound');
    return {
      result: { create_time: tx.create_time, perform_time: tx.perform_time, cancel_time: tx.cancel_time, ...txOut(tx), state: tx.state, reason: tx.reason ?? null },
    };
  },

  GetStatement(p) {
    const rows = db.prepare('SELECT rowid AS rid, * FROM payme_tx WHERE create_time BETWEEN ? AND ? ORDER BY create_time').all(Number(p.from), Number(p.to));
    return {
      result: {
        transactions: rows.map((tx) => ({
          id: tx.id,
          time: tx.time,
          amount: tx.amount,
          account: { order_id: String(tx.order_id) },
          create_time: tx.create_time,
          perform_time: tx.perform_time,
          cancel_time: tx.cancel_time,
          transaction: String(tx.rid),
          state: tx.state,
          reason: tx.reason ?? null,
        })),
      },
    };
  },
};

export function paymeHandler(req, res) {
  const body = req.body || {};
  const reply = (obj) => res.status(200).json({ jsonrpc: '2.0', id: body.id ?? null, ...obj });
  const [scheme, cred] = String(req.headers.authorization || '').split(' ');
  const decoded = scheme === 'Basic' ? Buffer.from(cred || '', 'base64').toString('utf8') : '';
  const sep = decoded.indexOf(':');
  const login = decoded.slice(0, sep);
  const key = decoded.slice(sep + 1);
  if (!config.payme.enabled || sep < 0 || login !== 'Paycom' || !safeEq(key, config.payme.key)) return reply(E(-32504, 'auth'));
  const fn = methods[body.method];
  if (!fn) return reply(E(-32601, 'method', body.method));
  try {
    return reply(fn(body.params || {}));
  } catch (e) {
    console.error('[payme]', e);
    return reply(E(-32400, 'system'));
  }
}

/** Link to the Payme checkout page for an order. */
export function paymeCheckoutUrl(order, returnUrl) {
  if (!config.payme.enabled) return null;
  const params = [`m=${config.payme.merchantId}`, `ac.order_id=${order.id}`, `a=${order.amount * 100}`, `c=${returnUrl}`, 'l=uz'].join(';');
  const base = config.payme.test ? 'https://test.paycom.uz/' : 'https://checkout.paycom.uz/';
  return base + Buffer.from(params).toString('base64');
}
