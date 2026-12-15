// Talks to the Istiqlol server. If no server answers (e.g. the GitHub Pages copy), the app stays in demo mode.
const ROOT = import.meta.env.VITE_API_URL || '';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function req(method, path, body) {
  const r = await fetch(`${ROOT}/api${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  let data = null;
  try {
    data = await r.json();
  } catch {
    /* not JSON */
  }
  if (!r.ok) throw new ApiError(r.status, data?.error, data?.message || `Server xatosi (${r.status})`);
  return data;
}

export const api = {
  get: (p) => req('GET', p),
  post: (p, b) => req('POST', p, b || {}),
};

/** Returns the server config, or null when there is no server (demo mode). */
export async function detectServer() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch(`${ROOT}/api/config`, { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return null;
    const cfg = await r.json();
    return cfg?.live ? cfg : null;
  } catch {
    return null;
  }
}

/** Decode the server's per-block "taken" bitmaps into one byte per seat. */
export function decodeTaken(b64, count) {
  const bin = atob(b64);
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i++) out[i] = (bin.charCodeAt(i >> 3) >> (i & 7)) & 1;
  return out;
}
