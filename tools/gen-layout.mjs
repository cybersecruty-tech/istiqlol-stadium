// Regenerates src/data/layout.json (seats per row per block) — used by both the app and the server.
import { writeFileSync } from 'node:fs';
import { computeLayout } from '../src/layout.js';

const layout = computeLayout();
const total = layout.blocks.reduce((s, b) => s + b.rows.reduce((a, n) => a + n, 0), 0);
writeFileSync(new URL('../src/data/layout.json', import.meta.url), JSON.stringify({ ...layout, total }));
console.log(`layout.json: ${layout.blocks.length} blocks, ${total} seats`);
