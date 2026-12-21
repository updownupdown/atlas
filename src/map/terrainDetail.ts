// Close-up terrain. The world picture is about 10 km a pixel, which looks soft
// once the map is zoomed in. For closer views this fetches elevation tiles for
// the area on screen (Terrarium tiles, public domain data, served from AWS),
// stitches them into a single-channel elevation texture plus a tiny coarse
// reference grid, and keeps the previous zoom/area alive as a seamless fallback
// while panning or zooming so quality stays high with minimal transitions.

export const TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
export const MISSING = -30000;
const MIN_Z = 4;
const MAX_Z = 11;
const FAIL_RETRY_MS = 30_000;
const TILE_TIMEOUT_MS = 12_000;

const isCoarsePointer = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const maxTiles = () => (isCoarsePointer() ? 24 : 30);
const maxCached = () => (isCoarsePointer() ? 140 : 220);

export interface DetailArea {
  z: number;
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  /** the tiles the screen itself needs, inside the margin */
  need?: { x0: number; y0: number; nx: number; ny: number };
}

/** Single-channel elevation biased by `baseElev` for crisp R16F precision, plus a tiny coarse reference grid. */
export interface DetailData extends DetailArea {
  w: number;
  h: number;
  /** elevation minus baseElev (or MISSING when missing) */
  e: Float32Array;
  /** raw elevation in metres (used by GPU when R32F linear filtering is supported) */
  raw: Float32Array;
  /** bias subtracted from valid land elevations so high peaks retain sub-metre precision in R16F */
  baseElev: number;
  /** tiny downsampled elevation grid at about the world picture's scale */
  cw: number;
  ch: number;
  coarseElev: Float32Array;
  /** world picture texels per detail texel, as a power of two */
  coarse: number;
}

const tiles = new Map<string, Float32Array>();
const failedAt = new Map<string, number>();
const inflight = new Map<string, Promise<void>>();
const order: string[] = [];
const listeners = new Set<() => void>();

let want: DetailArea | null = null;
let have: DetailData | null = null;
let fallback: DetailData | null = null;
let version = 0;

export function detailVersion() {
  return version;
}
export function currentDetail() {
  return have;
}
/** Previous zoom/area kept alive so zooming or panning past the margin stays sharp. */
export function fallbackDetail() {
  return fallback;
}
export function onDetail(f: () => void) {
  listeners.add(f);
  return () => listeners.delete(f);
}

const keyOf = (z: number, x: number, y: number) => `${z}/${x}/${y}`;
const same = (a: DetailArea | null, b: DetailArea | null) =>
  !!a && !!b && a.z === b.z && a.x0 === b.x0 && a.y0 === b.y0 && a.nx === b.nx && a.ny === b.ny;

function tileY(lat: number, n: number) {
  const l = Math.max(-85.05, Math.min(85.05, lat)) * (Math.PI / 180);
  return ((1 - Math.log(Math.tan(l) + 1 / Math.cos(l)) / Math.PI) / 2) * n;
}

/**
 * Works out which tiles a view needs. `pts` are sample points across the
 * screen; `pxPerKm` is screen pixels per km at the centre.
 */
export function areaFor(center: [number, number], pts: [number, number][], pxPerKm: number): DetailArea | null {
  if (!pts.length || !Number.isFinite(pxPerKm) || pxPerKm <= 0) return null;
  const cos = Math.max(0.2, Math.cos((center[1] * Math.PI) / 180));
  // Aim for roughly one tile texel per screen pixel
  let z = Math.ceil(Math.log2((pxPerKm * 40075 * cos) / 256));
  if (z < MIN_Z) return null;
  z = Math.min(z, MAX_Z);
  // Unwrap longitudes around the centre so areas crossing the 180° line stay whole
  let lo0 = Infinity;
  let lo1 = -Infinity;
  let la0 = Infinity;
  let la1 = -Infinity;
  for (const [lo, la] of pts) {
    let d = lo - center[0];
    d = ((d + 540) % 360) - 180;
    const L = center[0] + d;
    lo0 = Math.min(lo0, L);
    lo1 = Math.max(lo1, L);
    la0 = Math.min(la0, la);
    la1 = Math.max(la1, la);
  }
  const limit = maxTiles();
  for (; z >= MIN_Z; z--) {
    const n = 1 << z;
    const x0 = Math.floor(((lo0 + 180) / 360) * n);
    const x1 = Math.floor(((lo1 + 180) / 360) * n);
    const y0 = Math.max(0, Math.floor(tileY(la1, n)));
    const y1 = Math.min(n - 1, Math.floor(tileY(la0, n)));
    const nx = x1 - x0 + 1;
    const ny = y1 - y0 + 1;
    // Pad by a tile on every side so small pans remain inside the sharp texture
    const py0 = Math.max(0, y0 - 1);
    const py1 = Math.min(n - 1, y1 + 1);
    const pnx = Math.min(n, nx + 2);
    const pny = py1 - py0 + 1;
    if (pnx * pny <= limit && pnx <= 12 && pny <= 12) {
      return { z, x0: nx + 2 <= n ? x0 - 1 : x0, y0: py0, nx: pnx, ny: pny, need: { x0, y0, nx, ny } };
    }
    if (nx * ny <= limit && nx <= 12 && ny <= 12 && nx <= n) {
      return { z, x0, y0, nx, ny };
    }
  }
  return null;
}

function touchLRU(k: string) {
  const idx = order.indexOf(k);
  if (idx >= 0) order.splice(idx, 1);
  order.push(k);
  const cap = maxCached();
  while (order.length > cap) {
    const old = order.shift()!;
    tiles.delete(old);
  }
}

function loadTile(z: number, x: number, y: number): Promise<void> {
  const n = 1 << z;
  const xx = ((x % n) + n) % n;
  const k = keyOf(z, xx, y);
  if (tiles.has(k)) {
    touchLRU(k);
    return Promise.resolve();
  }
  const fAt = failedAt.get(k);
  if (fAt && Date.now() - fAt < FAIL_RETRY_MS) return Promise.resolve();
  const running = inflight.get(k);
  if (running) return running;

  const p = new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(to);
      inflight.delete(k);
      resolve();
    };
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const to = window.setTimeout(() => {
      failedAt.set(k, Date.now());
      img.src = '';
      finish();
    }, TILE_TIMEOUT_MS);
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, 256, 256).data;
        const e = new Float32Array(256 * 256);
        for (let i = 0; i < e.length; i++) {
          e[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
        }
        failedAt.delete(k);
        tiles.set(k, e);
        touchLRU(k);
      } catch {
        failedAt.set(k, Date.now());
      }
      finish();
    };
    img.onerror = () => {
      failedAt.set(k, Date.now());
      finish();
    };
    img.src = `${TILE_URL}${z}/${xx}/${y}.png`;
  });
  inflight.set(k, p);
  return p;
}

/** Light box blur on the tiny coarse grid only (sub-millisecond on phones). */
function blurGrid(a: Float32Array, w: number, h: number, r: number) {
  if (r < 1) return;
  const tmp = new Float32Array(Math.max(w, h));
  for (let y = 0; y < h; y++) {
    let sum = 0;
    const row = y * w;
    for (let i = -r; i <= r; i++) sum += a[row + Math.max(0, Math.min(w - 1, i))];
    for (let x = 0; x < w; x++) {
      tmp[x] = sum / (2 * r + 1);
      sum += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
    }
    for (let x = 0; x < w; x++) a[row + x] = tmp[x];
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += a[Math.max(0, Math.min(h - 1, i)) * w + x];
    for (let y = 0; y < h; y++) {
      tmp[y] = sum / (2 * r + 1);
      sum += a[Math.min(h - 1, y + r + 1) * w + x] - a[Math.max(0, y - r) * w + x];
    }
    for (let y = 0; y < h; y++) a[y * w + x] = tmp[y];
  }
}

export function buildDetail(a: DetailArea, getTile: (z: number, x: number, y: number) => Float32Array | undefined): DetailData {
  const w = a.nx * 256;
  const h = a.ny * 256;
  const raw = new Float32Array(w * h);
  const n = 1 << a.z;

  // First pass: stitch raw elevation and compute land mean for R16F bias
  let sumLand = 0;
  let countLand = 0;
  for (let ty = 0; ty < a.ny; ty++) {
    for (let tx = 0; tx < a.nx; tx++) {
      const tile = getTile(a.z, (((a.x0 + tx) % n) + n) % n, a.y0 + ty);
      for (let y = 0; y < 256; y++) {
        const dstRow = (ty * 256 + y) * w + tx * 256;
        if (!tile) {
          raw.fill(MISSING, dstRow, dstRow + 256);
          continue;
        }
        const srcRow = y * 256;
        for (let x = 0; x < 256; x++) {
          const v = tile[srcRow + x];
          raw[dstRow + x] = v;
          if (v > 0) {
            sumLand += v;
            countLand++;
          }
        }
      }
    }
  }

  // Bias valid values around the scene's average land height so fp16 keeps sharp precision even in the Himalayas
  const baseElev = countLand > 0 ? Math.round(sumLand / countLand) : 0;
  const e = new Float32Array(w * h);
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    e[i] = v < -20000 ? MISSING : v - baseElev;
  }

  // Build tiny coarse grid (~1/coarse of full size) instead of blurring millions of pixels
  const coarsePow = Math.max(0, a.z + 8 - 12);
  const coarse = 1 << coarsePow;
  const step = Math.max(4, Math.min(32, coarse * 2));
  const cw = Math.max(2, Math.ceil(w / step));
  const ch = Math.max(2, Math.ceil(h / step));
  const coarseElev = new Float32Array(cw * ch);
  for (let cy = 0; cy < ch; cy++) {
    const yStart = cy * step;
    const yEnd = Math.min(h, yStart + step);
    for (let cx = 0; cx < cw; cx++) {
      const xStart = cx * step;
      const xEnd = Math.min(w, xStart + step);
      let s = 0;
      let c = 0;
      for (let y = yStart; y < yEnd; y += 2) {
        const row = y * w;
        for (let x = xStart; x < xEnd; x += 2) {
          const v = raw[row + x];
          if (v > -20000) {
            s += Math.max(0, v);
            c++;
          }
        }
      }
      coarseElev[cy * cw + cx] = c ? s / c : 0;
    }
  }
  blurGrid(coarseElev, cw, ch, 1);

  return { ...a, w, h, e, raw, baseElev, cw, ch, coarseElev, coarse };
}

let timer = 0;

/** Whether area `a` holds every tile of area `b` (same zoom; x wraps round the world). */
function covers(a: DetailArea, b: DetailArea) {
  const n = 1 << a.z;
  const dx = (((b.x0 - a.x0) % n) + n) % n;
  return b.y0 >= a.y0 && b.y0 + b.ny <= a.y0 + a.ny && dx + b.nx <= a.nx;
}

/** Asks for detail for this area. Keeps existing detail live until every tile arrives. */
export function wantDetail(a: DetailArea | null) {
  if (!a) {
    want = null;
    clearTimeout(timer);
    return;
  }
  if (same(a, want) || same(a, have)) {
    want = a;
    return;
  }
  // Already covered at the same zoom: keep rendering immediately with zero flicker or fetch
  if (have && have.z === a.z && covers(have, { z: a.z, ...(a.need ?? a) })) {
    want = have;
    clearTimeout(timer);
    return;
  }
  want = a;
  clearTimeout(timer);
  // Short settle keeps panning snappy while avoiding unnecessary fetches during fast flicks
  timer = window.setTimeout(() => {
    const target = want;
    if (!target) return;
    const n = 1 << target.z;
    const jobs: Promise<void>[] = [];
    for (let ty = 0; ty < target.ny; ty++) {
      for (let tx = 0; tx < target.nx; tx++) {
        jobs.push(loadTile(target.z, (((target.x0 + tx) % n) + n) % n, target.y0 + ty));
      }
    }
    Promise.all(jobs).then(() => {
      if (!same(target, want)) return;
      let any = false;
      for (let ty = 0; ty < target.ny && !any; ty++) {
        for (let tx = 0; tx < target.nx && !any; tx++) {
          any = tiles.has(keyOf(target.z, (((target.x0 + tx) % n) + n) % n, target.y0 + ty));
        }
      }
      if (!any) return;
      const next = buildDetail(target, (z, x, y) => tiles.get(keyOf(z, (((x % (1 << z)) + (1 << z)) % (1 << z)), y)));
      if (have && have.z !== next.z) fallback = have;
      else if (have && !covers(next, { z: have.z, ...(have.need ?? have) })) fallback = have;
      have = next;
      version++;
      listeners.forEach((f) => f());
    });
  }, 90);
}
