import type { Rand } from '../lib/rand';

/**
 * Generated terrain for Map Craft. Heights sit on an n×n grid of nodes that
 * covers a square `span` metres across. Map positions are (u, v) in 0..1,
 * u to the east and v to the south (screen order), so north is v = 0.
 */
export interface Terrain {
  n: number;
  span: number;
  h: Float32Array;
  min: number;
  max: number;
  /** contour interval in metres */
  interval: number;
}

export const GRID = 97;

/* ---------- seeded gradient noise ---------- */

function makeNoise(rand: Rand) {
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const a = rand() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gy[i] = Math.sin(a);
  }
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const g = (ix: number, iy: number, dx: number, dy: number) => {
      const k = perm[(perm[ix & 255] + iy) & 255];
      return gx[k] * dx + gy[k] * dy;
    };
    const u = fade(xf), v = fade(yf);
    const a = g(xi, yi, xf, yf), b = g(xi + 1, yi, xf - 1, yf);
    const c = g(xi, yi + 1, xf, yf - 1), d = g(xi + 1, yi + 1, xf - 1, yf - 1);
    return (a + u * (b - a)) + v * ((c + u * (d - c)) - (a + u * (b - a)));
  };
}

function fbm(noise: (x: number, y: number) => number, x: number, y: number, oct = 4) {
  let s = 0, amp = 1, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    s += amp * noise(x * f + o * 17.3, y * f - o * 9.1);
    norm += amp;
    amp *= 0.42;
    f *= 2.03;
  }
  return s / norm;
}

const NICE = [2, 5, 10, 20, 25, 50, 100, 200];

export function finish(h: Float32Array, n: number, span: number, lines = 12): Terrain {
  let min = Infinity, max = -Infinity;
  for (const x of h) {
    if (x < min) min = x;
    if (x > max) max = x;
  }
  const raw = (max - min) / lines;
  const interval = NICE.find((s) => s >= raw) ?? 500;
  return { n, span, h, min, max, interval };
}

/** Rolling hills with one to three larger hills or ridges. */
export function hills(rand: Rand, opts: { span?: number; relief?: number } = {}): Terrain {
  const n = GRID;
  const span = opts.span ?? 3000;
  const relief = opts.relief ?? 160 + rand() * 380;
  const noise = makeNoise(rand);
  const scale = 1.7 + rand() * 1.3;
  const bumps = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => ({
    x: 0.15 + rand() * 0.7,
    y: 0.15 + rand() * 0.7,
    s: 0.12 + rand() * 0.18,
    a: 0.5 + rand() * 0.8,
    ang: rand() * Math.PI,
    e: 1 + rand() * 1.8,
  }));
  const tilt = [(rand() - 0.5) * 0.8, (rand() - 0.5) * 0.8];
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), v = j / (n - 1);
      let z = fbm(noise, u * scale, v * scale) * 1.1;
      for (const b of bumps) {
        const dx = u - b.x, dy = v - b.y;
        const c = Math.cos(b.ang), s = Math.sin(b.ang);
        const a = (dx * c + dy * s) / (b.s * b.e), q = (-dx * s + dy * c) / b.s;
        z += b.a * Math.exp(-(a * a + q * q));
      }
      z += tilt[0] * u + tilt[1] * v;
      h[j * n + i] = z;
    }
  smooth(h, n, 2);
  return scaleTo(h, n, span, relief, 40 + rand() * 300);
}

/** A light box blur, so contours come out as clean lines rather than speckle. */
export function smooth(h: Float32Array, n: number, passes = 1) {
  const tmp = new Float32Array(h.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        let s = 0, c = 0;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const x = i + di, y = j + dj;
            if (x < 0 || y < 0 || x >= n || y >= n) continue;
            s += h[y * n + x];
            c++;
          }
        tmp[j * n + i] = s / c;
      }
    h.set(tmp);
  }
}

function scaleTo(h: Float32Array, n: number, span: number, relief: number, base: number) {
  let min = Infinity, max = -Infinity;
  for (const x of h) {
    if (x < min) min = x;
    if (x > max) max = x;
  }
  const k = relief / Math.max(1e-6, max - min);
  for (let i = 0; i < h.length; i++) h[i] = base + (h[i] - min) * k;
  return finish(h, n, span);
}

/* ---------- landforms ---------- */

export const LANDFORMS = ['hill', 'saddle', 'ridge', 'valley', 'spur', 'depression', 'plateau', 'cliff'] as const;
export type Landform = (typeof LANDFORMS)[number];

export const LANDFORM_INFO: Record<Landform, { name: string; tip: string }> = {
  hill: { name: 'Hill top', tip: 'Closed, roughly round rings that get smaller towards the top.' },
  saddle: { name: 'Saddle', tip: 'A low dip between two high points. The contours make an hourglass.' },
  ridge: { name: 'Ridge', tip: 'A long, narrow line of high ground. The contours run alongside it in long U shapes rather than closing.' },
  valley: { name: 'Valley', tip: 'The contours form V shapes that point uphill, towards higher ground.' },
  spur: { name: 'Spur', tip: 'High ground poking out from a hillside. The V or U shapes point downhill.' },
  depression: { name: 'Hollow', tip: 'A closed low spot. Its rings have small ticks pointing down into it.' },
  plateau: { name: 'Plateau', tip: 'A flat top with steep sides: tight rings around a wide empty middle.' },
  cliff: { name: 'Cliff', tip: 'Very steep ground, where many contours crowd into one line.' },
};

export function landform(kind: Landform, rand: Rand): Terrain {
  const n = GRID;
  const span = 1500 + rand() * 2000;
  const noise = makeNoise(rand);
  const ang = rand() * Math.PI * 2;
  const c = Math.cos(ang), s = Math.sin(ang);
  const g = (x: number, y: number, sx: number, sy: number) => Math.exp(-((x * x) / (sx * sx) + (y * y) / (sy * sy)));
  const smooth = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1) - 0.5, v = j / (n - 1) - 0.5;
      const a = u * c + v * s, b = -u * s + v * c; // a along the feature, b across
      const r = Math.hypot(u, v);
      let z = 0;
      switch (kind) {
        case 'hill':
          z = g(a, b, 0.2, 0.17);
          break;
        case 'saddle':
          z = g(a - 0.24, b, 0.17, 0.2) + g(a + 0.24, b, 0.17, 0.2) + 0.2 * g(a, b, 0.5, 0.12);
          break;
        case 'ridge':
          // a crest that runs right across the map, falling gently one way
          z = Math.exp(-((b * b) / (0.12 * 0.12))) * (0.85 + 0.3 * a) + 0.12 * (0.5 - Math.abs(b));
          break;
        case 'valley':
          z = 0.9 * Math.pow(Math.abs(b), 1.2) + 0.55 * (a + 0.5);
          break;
        case 'spur':
          z = 0.7 * (a + 0.5) + 0.45 * g(a + 0.05, b, 0.32, 0.12) * smooth(-0.45, 0.2, a);
          break;
        case 'depression':
          z = 0.25 * (a + 0.5) - 0.55 * g(a, b, 0.17, 0.15);
          break;
        case 'plateau':
          z = smooth(0.3, 0.18, Math.hypot(a / 1.2, b));
          break;
        case 'cliff':
          z = 0.85 / (1 + Math.exp(-a / 0.018)) + 0.3 * (a + 0.5) + 0.1 * b;
          break;
      }
      z += 0.035 * fbm(noise, (u + 0.5) * 3, (v + 0.5) * 3, 4) + 0.01 * r;
      h[j * n + i] = z;
    }
  return scaleTo(h, n, span, 120 + rand() * 220, 60 + rand() * 300);
}

/* ---------- sampling ---------- */

export function at(t: Terrain, u: number, v: number) {
  const { n, h } = t;
  const x = Math.min(n - 1.0001, Math.max(0, u * (n - 1)));
  const y = Math.min(n - 1.0001, Math.max(0, v * (n - 1)));
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Height gradient in metres per metre; x east, y south. */
export function grad(t: Terrain, u: number, v: number) {
  const e = 1 / (t.n - 1);
  const dx = (at(t, u + e, v) - at(t, u - e, v)) / (2 * e * t.span);
  const dy = (at(t, u, v + e) - at(t, u, v - e)) / (2 * e * t.span);
  return [dx, dy] as const;
}

export function profile(t: Terrain, a: [number, number], b: [number, number], k = 80) {
  return Array.from({ length: k + 1 }, (_, i) => at(t, a[0] + ((b[0] - a[0]) * i) / k, a[1] + ((b[1] - a[1]) * i) / k));
}

/** Distance in metres between two map points. */
export const dist = (t: Terrain, a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]) * t.span;

/** Compass bearing from a to b in degrees, 0 = north, clockwise. */
export function bearingDeg(a: [number, number], b: [number, number]) {
  const d = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180) / Math.PI;
  return (d + 360) % 360;
}

/** Follows the steepest way down from a point until it pools or leaves the map. */
export function flowPath(t: Terrain, p: [number, number], maxSteps = 600) {
  const out: [number, number][] = [p];
  let [u, v] = p;
  const step = 0.6 / (t.n - 1);
  for (let k = 0; k < maxSteps; k++) {
    const [gx, gy] = grad(t, u, v);
    const m = Math.hypot(gx, gy);
    if (m < 1e-4) break;
    const nu = u - (gx / m) * step, nv = v - (gy / m) * step;
    if (nu < 0 || nu > 1 || nv < 0 || nv > 1) break;
    // stop once it pools: the next step would climb
    if (at(t, nu, nv) > at(t, u, v)) break;
    u = nu;
    v = nv;
    out.push([u, v]);
    if (k > 8) {
      const q = out[out.length - 9];
      if (Math.hypot(q[0] - u, q[1] - v) < step * 2) break;
    }
  }
  return out;
}

/**
 * Can an eye `eye` metres above a see a point `eye` metres above b?
 * Returns the lowest clearance in metres (negative means blocked) and where.
 */
export function sight(t: Terrain, a: [number, number], b: [number, number], eye = 2) {
  const k = 160;
  const za = at(t, a[0], a[1]) + eye, zb = at(t, b[0], b[1]) + eye;
  let worst = Infinity, where = 0;
  // the ground right by each person is left out: they stand on it
  for (let i = Math.ceil(k * 0.07); i <= Math.floor(k * 0.93); i++) {
    const f = i / k;
    const ground = at(t, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f);
    const ray = za + (zb - za) * f;
    if (ray - ground < worst) {
      worst = ray - ground;
      where = f;
    }
  }
  return { clearance: worst, where };
}

/* ---------- colours ---------- */

const STOPS: [number, [number, number, number]][] = [
  [0, [206, 224, 190]],
  [0.35, [226, 232, 196]],
  [0.65, [236, 222, 186]],
  [0.85, [222, 198, 166]],
  [1, [210, 186, 158]],
];

export function tint(f: number): [number, number, number] {
  f = Math.min(1, Math.max(0, f));
  for (let i = 1; i < STOPS.length; i++) {
    if (f <= STOPS[i][0]) {
      const [f0, c0] = STOPS[i - 1], [f1, c1] = STOPS[i];
      const k = (f - f0) / (f1 - f0);
      return [0, 1, 2].map((x) => c0[x] + (c1[x] - c0[x]) * k) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}
