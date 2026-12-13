// Close-up terrain. The world picture is about 10 km a pixel, which looks soft
// once the map is zoomed in. For a close view this fetches elevation tiles for
// just the area on screen (Terrarium tiles, public domain data, served from
// AWS), joins them into one elevation picture, and hands it to the terrain
// shader, which adds the fine relief on top of the world picture.

export const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
const MISSING = -30000;
const MAX_TILES = 30;
const MIN_Z = 5;
const MAX_Z = 11;

export interface DetailArea {
  z: number;
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  /** the tiles the screen itself needs, inside the margin */
  need?: { x0: number; y0: number; nx: number; ny: number };
}

/** Elevation for one area, two values a texel: the detail, and a blurred copy at the world picture's scale. */
export interface DetailData extends DetailArea {
  w: number;
  h: number;
  rg: Float32Array;
  /** world picture texels per detail texel, as a power of two */
  coarse: number;
}

const tiles = new Map<string, Float32Array | 'loading' | 'failed'>();
const order: string[] = [];
const listeners = new Set<() => void>();
let want: DetailArea | null = null;
let have: DetailData | null = null;
let version = 0;

export function detailVersion() {
  return version;
}
export function currentDetail() {
  return have;
}
export function onDetail(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

const keyOf = (z: number, x: number, y: number) => `${z}/${x}/${y}`;
const same = (a: DetailArea | null, b: DetailArea | null) => !!a && !!b && a.z === b.z && a.x0 === b.x0 && a.y0 === b.y0 && a.nx === b.nx && a.ny === b.ny;

function tileY(lat: number, n: number) {
  const l = Math.max(-85.05, Math.min(85.05, lat)) * (Math.PI / 180);
  return ((1 - Math.log(Math.tan(l) + 1 / Math.cos(l)) / Math.PI) / 2) * n;
}

/**
 * Works out which tiles a view needs. lons and lats are sample points across
 * the screen; pxPerKm is screen pixels per km at the centre.
 */
export function areaFor(center: [number, number], pts: [number, number][], pxPerKm: number): DetailArea | null {
  if (!pts.length) return null;
  const cos = Math.max(0.2, Math.cos((center[1] * Math.PI) / 180));
  // one tile texel to about one screen pixel
  let z = Math.ceil(Math.log2((pxPerKm * 40075 * cos) / 256));
  if (z < MIN_Z) return null;
  z = Math.min(z, MAX_Z);
  // longitudes unwrapped around the centre, so an area across 180° stays whole
  let lo0 = Infinity, lo1 = -Infinity, la0 = Infinity, la1 = -Infinity;
  for (const [lo, la] of pts) {
    let d = lo - center[0];
    d = ((d + 540) % 360) - 180;
    const L = center[0] + d;
    lo0 = Math.min(lo0, L);
    lo1 = Math.max(lo1, L);
    la0 = Math.min(la0, la);
    la1 = Math.max(la1, la);
  }
  for (; z >= MIN_Z; z--) {
    const n = 1 << z;
    const x0 = Math.floor(((lo0 + 180) / 360) * n), x1 = Math.floor(((lo1 + 180) / 360) * n);
    const y0 = Math.max(0, Math.floor(tileY(la1, n))), y1 = Math.min(n - 1, Math.floor(tileY(la0, n)));
    const nx = x1 - x0 + 1, ny = y1 - y0 + 1;
    // a tile of margin all round, so a pan stays inside the sharp area
    const py0 = Math.max(0, y0 - 1), py1 = Math.min(n - 1, y1 + 1);
    const pnx = Math.min(n, nx + 2), pny = py1 - py0 + 1;
    if (pnx * pny <= MAX_TILES && pnx <= 12 && pny <= 12) return { z, x0: nx + 2 <= n ? x0 - 1 : x0, y0: py0, nx: pnx, ny: pny, need: { x0, y0, nx, ny } };
    if (nx * ny <= MAX_TILES && nx <= 12 && ny <= 12 && nx <= n) return { z, x0, y0, nx, ny };
  }
  return null;
}

function loadTile(z: number, x: number, y: number): Promise<void> {
  const n = 1 << z;
  const k = keyOf(z, x, y);
  if (tiles.has(k)) return Promise.resolve();
  tiles.set(k, 'loading');
  const xx = ((x % n) + n) % n;
  return new Promise((done) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, 256, 256).data;
        const e = new Float32Array(256 * 256);
        for (let i = 0; i < e.length; i++) e[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
        tiles.set(k, e);
        order.push(k);
        // keep memory in check: about 120 tiles at most
        while (order.length > 120) tiles.delete(order.shift()!);
      } catch {
        tiles.set(k, 'failed');
      }
      done();
    };
    img.onerror = () => {
      tiles.set(k, 'failed');
      done();
    };
    img.src = `${TILE_URL}${z}/${xx}/${y}.png`;
  });
}

/** Box blur along rows (step 1) or columns (step w), radius r, in place via a scratch line. */
function blur(a: Float32Array, w: number, h: number, r: number, horizontal: boolean) {
  const len = horizontal ? w : h, lines = horizontal ? h : w;
  const tmp = new Float32Array(len);
  for (let L = 0; L < lines; L++) {
    const at = (i: number) => (horizontal ? L * w + i : i * w + L) * 2 + 1;
    let sum = 0;
    const get = (i: number) => a[at(Math.max(0, Math.min(len - 1, i)))];
    for (let i = -r; i <= r; i++) sum += get(i);
    for (let i = 0; i < len; i++) {
      tmp[i] = sum / (2 * r + 1);
      sum += get(i + r + 1) - get(i - r);
    }
    for (let i = 0; i < len; i++) a[at(i)] = tmp[i];
  }
}

function build(a: DetailArea): DetailData {
  const w = a.nx * 256, h = a.ny * 256;
  const rg = new Float32Array(w * h * 2);
  const n = 1 << a.z;
  for (let ty = 0; ty < a.ny; ty++)
    for (let tx = 0; tx < a.nx; tx++) {
      const t = tiles.get(keyOf(a.z, (((a.x0 + tx) % n) + n) % n, a.y0 + ty));
      const e = t instanceof Float32Array ? t : null;
      for (let y = 0; y < 256; y++) {
        const row = (ty * 256 + y) * w + tx * 256;
        for (let x = 0; x < 256; x++) {
          const v = e ? e[y * 256 + x] : MISSING;
          rg[(row + x) * 2] = v;
          // land below sea level reads as 0 for the blurred copy, like the world picture
          rg[(row + x) * 2 + 1] = v === MISSING ? 0 : Math.max(v, 0);
        }
      }
    }
  // blurred copy at about the world picture's scale (4096 texels round the world)
  const coarse = Math.max(0, a.z + 8 - 12);
  const r = Math.max(1, Math.round((1 << coarse) / 2));
  for (let pass = 0; pass < 2; pass++) {
    blur(rg, w, h, r, true);
    blur(rg, w, h, r, false);
  }
  return { ...a, w, h, rg, coarse: 1 << coarse };
}

let timer = 0;
/** Whether area a holds every tile of area b (same zoom; x wraps round the world). */
function covers(a: DetailArea, b: DetailArea) {
  const n = 1 << a.z;
  const dx = (((b.x0 - a.x0) % n) + n) % n;
  return b.y0 >= a.y0 && b.y0 + b.ny <= a.y0 + a.ny && dx + b.nx <= a.nx;
}
/** Asks for detail for this area. The shader gets it once every tile has come back. */
export function wantDetail(a: DetailArea | null) {
  if (!a) {
    want = null;
    return;
  }
  if (same(a, want) || same(a, have)) {
    want = a;
    return;
  }
  // The sharp area already on screen still covers this view at the same
  // detail: keep it, so small pans don't fetch and swap the picture
  if (have && have.z === a.z && covers(have, { z: a.z, ...(a.need ?? a) })) {
    want = have;
    clearTimeout(timer);
    return;
  }
  want = a;
  clearTimeout(timer);
  // wait for the map to settle a moment before fetching
  timer = window.setTimeout(() => {
    const target = want;
    if (!target) return;
    const n = 1 << target.z;
    const jobs: Promise<void>[] = [];
    for (let ty = 0; ty < target.ny; ty++)
      for (let tx = 0; tx < target.nx; tx++) jobs.push(loadTile(target.z, (((target.x0 + tx) % n) + n) % n, target.y0 + ty));
    Promise.all(jobs).then(() => {
      if (!same(target, want)) return;
      // all tiles failed: nothing to add (offline, say)
      let any = false;
      for (let ty = 0; ty < target.ny && !any; ty++)
        for (let tx = 0; tx < target.nx && !any; tx++) any = tiles.get(keyOf(target.z, (((target.x0 + tx) % n) + n) % n, target.y0 + ty)) instanceof Float32Array;
      if (!any) return;
      have = build(target);
      version++;
      listeners.forEach((f) => f());
    });
  }, 220);
}
