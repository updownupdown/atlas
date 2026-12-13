import { geoContains, geoInterpolate } from 'd3-geo';
import type { Geo, LonLat } from '../data/atlas';

const R = 6371;
const rad = Math.PI / 180;

export function km(a: LonLat, b: LonLat) {
  const p1 = a[1] * rad, p2 = b[1] * rad;
  const dp = p2 - p1, dl = (b[0] - a[0]) * rad;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing from a to b in degrees, 0 = north. */
export function bearing(a: LonLat, b: LonLat) {
  const p1 = a[1] * rad, p2 = b[1] * rad, dl = (b[0] - a[0]) * rad;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

const DIRS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const compass = (deg: number) => DIRS[Math.round(deg / 45) % 8];

/** Point at distance (km) and bearing (deg) from a start point. */
export function destination(a: LonLat, deg: number, dist: number): LonLat {
  const d = dist / R, t = deg * rad, p1 = a[1] * rad, l1 = a[0] * rad;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [((l2 / rad + 540) % 360) - 180, p2 / rad];
}

export function forEachPoint(g: Geo, cb: (p: LonLat) => void) {
  const walk = (c: unknown): void => {
    if (typeof (c as number[])[0] === 'number') cb(c as LonLat);
    else (c as unknown[]).forEach(walk);
  };
  const geom = g.geometry;
  if (geom.type === 'GeometryCollection') return;
  walk(geom.coordinates);
}

const isArea = (g: Geo) => g.geometry.type === 'Polygon' || g.geometry.type === 'MultiPolygon';

/** Nearest point of a shape to p: distance 0 inside an area, else to the nearest vertex. */
export function nearest(p: LonLat, g: Geo): { d: number; at: LonLat } {
  if (isArea(g) && geoContains(g, p)) return { d: 0, at: p };
  let best = Infinity;
  let at: LonLat = p;
  let prev: LonLat | null = null;
  forEachPoint(g, (q) => {
    const d = km(p, q);
    if (d < best) {
      best = d;
      at = q;
    }
    // also check points along each segment, which matters on long simplified edges
    if (prev && km(prev, q) > 30) {
      for (const t of [0.25, 0.5, 0.75]) {
        const m: LonLat = [prev[0] + (q[0] - prev[0]) * t, prev[1] + (q[1] - prev[1]) * t];
        const dm = km(p, m);
        if (dm < best) {
          best = dm;
          at = m;
        }
      }
    }
    prev = q;
  });
  return { d: best, at };
}

export const distToShape = (p: LonLat, g: Geo) => nearest(p, g).d;

/** Shortest distance between two shapes, sampled on their vertices. 0 if they touch. */
export function distShapes(a: Geo, b: Geo) {
  const pa: LonLat[] = [];
  forEachPoint(a, (p) => pa.push(p));
  const pb: LonLat[] = [];
  forEachPoint(b, (p) => pb.push(p));
  const step = (n: number) => Math.max(1, Math.floor(n / 400));
  let best = Infinity;
  const sa = step(pa.length), sb = step(pb.length);
  for (let i = 0; i < pa.length; i += sa)
    for (let j = 0; j < pb.length; j += sb) {
      const d = km(pa[i], pb[j]);
      if (d < best) best = d;
    }
  return best < 25 ? 0 : best;
}

export function arc(a: LonLat, b: LonLat, n = 48): LonLat[] {
  const f = geoInterpolate(a, b);
  return Array.from({ length: n + 1 }, (_, i) => f(i / n) as LonLat);
}

export function fmtKm(d: number) {
  if (d < 1) return '0 km';
  if (d < 10) return d.toFixed(1) + ' km';
  return Math.round(d).toLocaleString() + ' km';
}

export function fmtNum(n: number) {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
  if (n >= 1e3) return Math.round(n / 1e3) + 'K';
  return String(n);
}
