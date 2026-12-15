// Demo fixtures. Dates are generated relative to today so the list never goes stale.
export const DAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];
export const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

export const HOME = { abbr: 'NEF', name: 'Neftchi' };

const FIXTURES = [
  { id: 1, comp: 'Superliga', away: { abbr: 'PAK', name: 'Paxtakor' }, inDays: 6, hour: 18, mult: 1.2, demand: 1.15 },
  { id: 2, comp: "O'zbekiston kubogi", away: { abbr: 'NAS', name: 'Nasaf' }, inDays: 13, hour: 17, mult: 1, demand: 0.95 },
  { id: 3, comp: 'Superliga', away: { abbr: 'NAV', name: 'Navbahor' }, inDays: 20, hour: 19, mult: 1, demand: 1.05 },
  { id: 4, comp: "O'rtoqlik o'yini", away: { abbr: 'AGM', name: 'AGMK' }, inDays: 27, hour: 16, mult: 0.8, demand: 0.7 },
];

export function getMatches(now = new Date()) {
  return FIXTURES.map((f) => {
    const d = new Date(now);
    d.setDate(d.getDate() + f.inDays);
    d.setHours(f.hour, 0, 0, 0);
    return { ...f, home: HOME, date: d };
  });
}

const pad = (n) => String(n).padStart(2, '0');
export const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const fmtDate = (d) => `${DAYS[d.getDay()]}, ${d.getDate()}-${MONTHS[d.getMonth()]}, ${fmtTime(d)}`;
export const fmtShort = (d) => `${d.getDate()}-${MONTHS[d.getMonth()].slice(0, 3)}, ${fmtTime(d)}`;
export const fmtNum = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
export const fmtPrice = (n) => `${fmtNum(n)} so'm`;

export const priceFor = (stand, match) => match.prices?.[stand.id] ?? Math.round((stand.price * match.mult) / 5000) * 5000;
export const minPrice = (stands, match) => Math.min(...stands.map((s) => priceFor(s, match)));
export const gatesOpen = (d) => new Date(d.getTime() - 2 * 3600 * 1000);

function hash01(a, b, c, d) {
  let h = 2166136261 ^ a;
  h = Math.imul(h ^ b, 16777619);
  h = Math.imul(h ^ c, 16777619);
  h = Math.imul(h ^ d, 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Deterministic "already sold" pattern for a block in a match (plus seats bought in this app). */
export function soldMap(match, block, bought) {
  const out = new Uint8Array(block.count);
  const base = block.stand.demand * match.demand * 0.72;
  for (let i = 0; i < block.count; i++) {
    const row = block.rows[i];
    const num = block.nums[i];
    if (bought.has(`${match.id}:${block.id}:${row}:${num}`)) {
      out[i] = 1;
      continue;
    }
    const wave = 0.2 * Math.sin(num * 0.23 + block.id * 1.7) + 0.14 * Math.sin(row * 0.55 + block.id) - (row > 17 ? 0.12 : 0);
    out[i] = hash01(match.id * 7919, block.id, row, num) < base + wave ? 1 : 0;
  }
  return out;
}
