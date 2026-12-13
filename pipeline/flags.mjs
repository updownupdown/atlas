// Builds src/data/flagsim.json: for each flag, the flags that look most like it.
// Each flag is drawn small, cut into a 6x4 grid, and compared cell by cell,
// so both the colours and their layout count (Chad sits next to Romania).
// Run: node pipeline/flags.mjs
import { Resvg } from '@resvg/resvg-js';
import fs from 'node:fs';
import path from 'node:path';

const dir = 'public/flags';
const W = 48, H = 36, GX = 6, GY = 4;
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
function lab(r, g, b) {
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
const vec = {};
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.svg'))) {
  const svg = fs.readFileSync(path.join(dir, file), 'utf8');
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: W } }).render();
  const px = png.pixels; const w = png.width, h = png.height;
  const cells = [];
  for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.floor((gy * h) / GY); y < Math.floor(((gy + 1) * h) / GY); y++)
      for (let x = Math.floor((gx * w) / GX); x < Math.floor(((gx + 1) * w) / GX); x++) {
        const i = (y * w + x) * 4; r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
      }
    cells.push(lab(r / n, g / n, b / n));
  }
  vec[file.replace('.svg', '')] = cells;
}
const dist = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1], a[i][2] - b[i][2]);
  return s / a.length;
};
// A flag read back to front (Ireland and Côte d'Ivoire) or upside down still looks alike
const flipX = (v) => v.map((_, i) => v[Math.floor(i / GX) * GX + (GX - 1 - (i % GX))]);
const flipY = (v) => v.map((_, i) => v[(GY - 1 - Math.floor(i / GX)) * GX + (i % GX)]);
const near = (a, b) => Math.min(dist(a, b), 1.15 * dist(a, flipX(b)), 1.15 * dist(a, flipY(b)));
const keys = Object.keys(vec);
const out = {};
for (const k of keys) {
  // Flags that are the same picture (France and its territories) can't both be offered
  const same = keys.filter((o) => o !== k && dist(vec[k], vec[o]) < 1.5);
  if (same.length) (out._same ??= {})[k] = same;
  out[k] = keys
    .filter((o) => o !== k && dist(vec[k], vec[o]) >= 1.5).map((o) => [o, near(vec[k], vec[o])]).sort((a, b) => a[1] - b[1]).slice(0, 12).map((x) => x[0]);
}
fs.writeFileSync('src/data/flagsim.json', JSON.stringify(out));
console.log('flags', keys.length, 'ro ->', out.ro.slice(0, 5).join(' '), '| ie ->', out.ie.slice(0, 5).join(' '), '| id ->', out.id.slice(0, 5).join(' '));
