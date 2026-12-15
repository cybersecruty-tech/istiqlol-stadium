// Seat layout of Istiqlol stadium — pure math, shared by the 3D app (browser) and the server (Node).
// Origin = centre of the pitch, x = east, z = south. t = superellipse angle: 0 east, 90 south, 180 west, 270 north.

export const SE_N = 2.6;
export const BOWL = { a0: 54, b0: 88, rows: 22, tread: 0.86, rise: 0.45, h0: 2.0 };
export const DEPTH = BOWL.rows * BOWL.tread;
export const SEAT_W = 0.5;
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const STANDS = [
  { id: 'E', name: 'Sharqiy tribuna', from: -30, to: 30, nb: 5, price: 60000, demand: 0.42, gate: 3 },
  { id: 'SE', name: 'Janubi-sharqiy burchak', from: 30, to: 60, nb: 2, price: 35000, demand: 0.3, gate: 4 },
  { id: 'S', name: 'Janubiy tribuna', from: 60, to: 120, nb: 4, price: 30000, demand: 0.55, gate: 5 },
  { id: 'SW', name: "Janubi-g'arbiy burchak", from: 120, to: 150, nb: 2, price: 35000, demand: 0.3, gate: 6 },
  { id: 'W', name: "G'arbiy markaziy tribuna", from: 150, to: 210, nb: 5, price: 90000, demand: 0.6, gate: 7 },
  { id: 'NW', name: "Shimoli-g'arbiy burchak", from: 210, to: 240, nb: 2, price: 35000, demand: 0.3, gate: 8 },
  { id: 'N', name: 'Shimoliy tribuna', from: 240, to: 300, nb: 4, price: 30000, demand: 0.6, gate: 1 },
  { id: 'NE', name: 'Shimoli-sharqiy burchak', from: 300, to: 330, nb: 2, price: 35000, demand: 0.3, gate: 2 },
];

export function seXZ(t, a, b) {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [a * Math.sign(c) * Math.pow(Math.abs(c), 2 / SE_N), b * Math.sign(s) * Math.pow(Math.abs(s), 2 / SE_N)];
}
export const bowlXZ = (t, d) => seXZ(t, BOWL.a0 + d, BOWL.b0 + d);

/** Arc-length table for one ring of the bowl, so seats can be spaced evenly. */
export class Ring {
  constructor(d, K = 2048) {
    this.d = d;
    this.K = K;
    this.s = new Float64Array(K + 1);
    let [px, pz] = bowlXZ(0, d);
    for (let i = 1; i <= K; i++) {
      const [qx, qz] = bowlXZ((i / K) * TAU, d);
      this.s[i] = this.s[i - 1] + Math.hypot(qx - px, qz - pz);
      px = qx;
      pz = qz;
    }
    this.length = this.s[K];
  }
  sAt(t) {
    const k = Math.floor(t / TAU);
    const f = ((t - k * TAU) / TAU) * this.K;
    const i = Math.min(this.K - 1, Math.floor(f));
    return this.s[i] + (this.s[i + 1] - this.s[i]) * (f - i) + k * this.length;
  }
  tAt(s) {
    const k = Math.floor(s / this.length);
    const r = s - k * this.length;
    let lo = 0;
    let hi = this.K;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.s[m] <= r) lo = m;
      else hi = m;
    }
    const f = lo + (r - this.s[lo]) / Math.max(1e-9, this.s[lo + 1] - this.s[lo]);
    return (f / this.K) * TAU + k * TAU;
  }
}

export const rowRingD = (r) => (r + 0.55) * BOWL.tread;

/** Blocks in order: id 101… with their angle range and aisle gaps (metres) at each end. */
export function blockSpecs() {
  const out = [];
  let id = 101;
  STANDS.forEach((st, si) => {
    const t0 = st.from * DEG;
    const dt = ((st.to - st.from) * DEG) / st.nb;
    for (let j = 0; j < st.nb; j++) {
      out.push({ id: id++, standIndex: si, standId: st.id, t0: t0 + j * dt, t1: t0 + (j + 1) * dt, g0: j === 0 ? 1.6 : 0.6, g1: j === st.nb - 1 ? 1.6 : 0.6 });
    }
  });
  return out;
}

/** Seats per row for every block. The generated src/data/layout.json is the single source of truth. */
export function computeLayout() {
  const rings = [];
  for (let r = 0; r < BOWL.rows; r++) rings.push(new Ring(rowRingD(r)));
  const blocks = blockSpecs().map((b) => ({
    id: b.id,
    stand: b.standId,
    rows: rings.map((ring) => {
      const s0 = ring.sAt(b.t0) + b.g0;
      const s1 = ring.sAt(b.t1) - b.g1;
      return Math.floor((s1 - s0) / SEAT_W) + 1;
    }),
  }));
  return {
    stands: STANDS.map(({ id, name, gate, price }) => ({ id, name, gate, price })),
    blocks,
  };
}
