import { contours } from 'd3-contour';
import { tint, type Terrain } from './terrain';

export type UV = [number, number];

export interface TopoOverlay {
  points?: { p: UV; label?: string; color?: string; ring?: number }[];
  lines?: { pts: UV[]; color: string; width?: number; dash?: number[]; arrow?: boolean }[];
  /** soft circle that marks an area, radius in map units */
  areas?: { p: UV; r: number; color?: string }[];
  scaleBar?: boolean;
  /** map rotated so that north points this many degrees clockwise from up */
  rotate?: number;
  north?: boolean;
  /** elevation numbers on the thick contours */
  labels?: boolean;
  /** shade the land as if lit from the north-west */
  shade?: boolean;
}

export const INK = '#18222E';
export const CONTOUR = '#9A6A3C';
export const WATER = '#2D7FB0';
const base = new WeakMap<Terrain, HTMLCanvasElement>();

/** The terrain coloured by height and lightly shaded, one pixel per node. */
export function baseImage(t: Terrain, shade = true) {
  const hit = base.get(t);
  if (hit && shade) return hit;
  const { n, h, min, max } = t;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  const cell = t.span / (n - 1);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const z = h[j * n + i];
      const [r, g, b] = tint((z - min) / Math.max(1, max - min));
      let k = 1;
      if (shade) {
        const zx = (h[j * n + Math.min(n - 1, i + 1)] - h[j * n + Math.max(0, i - 1)]) / (2 * cell);
        const zy = (h[Math.min(n - 1, j + 1) * n + i] - h[Math.max(0, j - 1) * n + i]) / (2 * cell);
        // light from the north-west, slope exaggerated a little
        const nx = -zx * 2.2, ny = -zy * 2.2, nz = 1;
        const len = Math.hypot(nx, ny, nz);
        const lx = -0.5, ly = -0.5, lz = 0.707;
        const dot = (nx * lx + ny * ly + nz * lz) / len;
        k = 0.78 + 0.32 * (dot / 0.707);
      }
      const o = (j * n + i) * 4;
      img.data[o] = Math.min(255, r * k);
      img.data[o + 1] = Math.min(255, g * k);
      img.data[o + 2] = Math.min(255, b * k);
      img.data[o + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  if (shade) base.set(t, c);
  return c;
}

const contourCache = new WeakMap<Terrain, { level: number; polys: number[][][][] }[]>();
function contourSet(t: Terrain) {
  let hit = contourCache.get(t);
  if (hit) return hit;
  const levels: number[] = [];
  for (let z = Math.ceil(t.min / t.interval) * t.interval; z < t.max; z += t.interval) levels.push(z);
  const gen = contours().size([t.n, t.n]).thresholds(levels);
  hit = gen(Array.from(t.h)).map((m) => ({ level: m.value, polys: m.coordinates as number[][][][] }));
  contourCache.set(t, hit);
  return hit;
}

function niceScale(span: number) {
  const target = span / 4;
  const opts = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  return opts.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
}
export const fmtM = (m: number) => (m >= 1000 ? `${+(m / 1000).toFixed(m % 1000 ? 1 : 0)} km` : `${Math.round(m)} m`);

/** Draws a topographic map of the terrain into a square canvas `size` CSS pixels wide. */
export function drawTopo(canvas: HTMLCanvasElement, t: Terrain, size: number, o: TopoOverlay = {}, dprOverride?: number) {
  const dpr = dprOverride ?? Math.min(3, window.devicePixelRatio || 1);
  canvas.width = canvas.height = Math.round(size * dpr);
  canvas.style.width = canvas.style.height = size + 'px';
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const rot = ((o.rotate ?? 0) * Math.PI) / 180;
  const round = rot !== 0;
  ctx.save();
  if (round) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#EFEAE0';
    ctx.fillRect(0, 0, size, size);
  }
  ctx.translate(size / 2, size / 2);
  ctx.rotate(rot);
  ctx.translate(-size / 2, -size / 2);
  // a rotated disc shows past the square's edges, so the terrain is drawn larger
  const R = size;
  const roff = (size - R) / 2;
  const toXY = (u: number, v: number): [number, number] => [roff + u * R, roff + v * R];
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(baseImage(t, o.shade !== false), 0, 0, t.n, t.n, roff - R / (2 * (t.n - 1)), roff - R / (2 * (t.n - 1)), R * (t.n / (t.n - 1)), R * (t.n / (t.n - 1)));

  // contours
  const k = R / (t.n - 1);
  const cxy = (p: number[]): [number, number] => [roff + (p[0] - 0.5) * k, roff + (p[1] - 0.5) * k];
  const set = contourSet(t);
  const labelAt: { x: number; y: number; level: number; ang: number }[] = [];
  for (const { level, polys } of set) {
    const index = Math.round(level / t.interval) % 5 === 0;
    ctx.strokeStyle = CONTOUR;
    ctx.globalAlpha = index ? 0.95 : 0.6;
    ctx.lineWidth = index ? 1.5 : 0.8;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (const poly of polys)
      for (const ring of poly) {
        ring.forEach((p, i) => {
          const [x, y] = cxy(p);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
      }
    ctx.stroke();
    ctx.globalAlpha = 1;
    // a hole inside a contour is a closed low spot: ticks point down into it
    for (const poly of polys)
      for (const ring of poly.slice(1)) {
        let mx = 0, my = 0;
        for (const p of ring) {
          mx += p[0];
          my += p[1];
        }
        mx /= ring.length;
        my /= ring.length;
        ctx.beginPath();
        let acc = 0;
        for (let i = 1; i < ring.length; i++) {
          const [x0, y0] = cxy(ring[i - 1]), [x1, y1] = cxy(ring[i]);
          acc += Math.hypot(x1 - x0, y1 - y0);
          if (acc < 9) continue;
          acc = 0;
          const [cx, cy] = cxy([mx, my]);
          const d = Math.hypot(cx - x1, cy - y1) || 1;
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 + ((cx - x1) / d) * 4, y1 + ((cy - y1) / d) * 4);
        }
        ctx.lineWidth = 1;
        ctx.strokeStyle = CONTOUR;
        ctx.stroke();
      }
    if (index && o.labels !== false) {
      // label the longest ring of this level, away from the edges
      let best: number[][] | null = null;
      for (const poly of polys) for (const ring of poly) if (!best || ring.length > best.length) best = ring;
      if (best && best.length > 20) {
        for (let tries = 0; tries < best.length; tries += 7) {
          const i = (Math.floor(best.length * 0.37) + tries) % best.length;
          const p = best[i], q = best[(i + 3) % best.length];
          if (p[0] < 6 || p[0] > t.n - 6 || p[1] < 6 || p[1] > t.n - 6) continue;
          const [x, y] = cxy(p), [x2, y2] = cxy(q);
          if (labelAt.some((l) => Math.hypot(l.x - x, l.y - y) < 46)) continue;
          let ang = Math.atan2(y2 - y, x2 - x);
          if (Math.cos(ang + rot) < 0) ang += Math.PI;
          labelAt.push({ x, y, level, ang });
          break;
        }
      }
    }
  }
  ctx.font = '600 14px Outfit Variable, Outfit, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const l of labelAt) {
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.rotate(l.ang);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(245,240,230,0.95)';
    ctx.strokeText(String(l.level), 0, 0);
    ctx.fillStyle = '#7A4E25';
    ctx.fillText(String(l.level), 0, 0);
    ctx.restore();
  }

  // overlays in map space
  for (const a of o.areas ?? []) {
    const [x, y] = toXY(a.p[0], a.p[1]);
    ctx.beginPath();
    ctx.arc(x, y, a.r * R, 0, Math.PI * 2);
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = a.color ?? INK;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const l of o.lines ?? []) {
    ctx.beginPath();
    l.pts.forEach((p, i) => {
      const [x, y] = toXY(p[0], p[1]);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.lineWidth = (l.width ?? 2.5) + 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.setLineDash(l.dash ?? []);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineWidth = l.width ?? 2.5;
    ctx.strokeStyle = l.color;
    ctx.stroke();
    ctx.setLineDash([]);
    if (l.arrow && l.pts.length > 1) {
      const [x1, y1] = toXY(...l.pts[l.pts.length - 1]);
      const back = l.pts[Math.max(0, l.pts.length - 4)];
      const [x0, y0] = toXY(back[0], back[1]);
      const a = Math.atan2(y1 - y0, x1 - x0);
      ctx.beginPath();
      ctx.moveTo(x1 + Math.cos(a) * 3, y1 + Math.sin(a) * 3);
      ctx.lineTo(x1 - Math.cos(a - 0.5) * 11, y1 - Math.sin(a - 0.5) * 11);
      ctx.lineTo(x1 - Math.cos(a + 0.5) * 11, y1 - Math.sin(a + 0.5) * 11);
      ctx.closePath();
      ctx.fillStyle = l.color;
      ctx.fill();
    }
  }
  ctx.restore();

  // points and labels stay upright
  const place = (u: number, v: number): [number, number] => {
    const [x, y] = toXY(u, v);
    const dx = x - size / 2, dy = y - size / 2;
    return [size / 2 + dx * Math.cos(rot) - dy * Math.sin(rot), size / 2 + dx * Math.sin(rot) + dy * Math.cos(rot)];
  };
  for (const p of o.points ?? []) {
    const [x, y] = place(p.p[0], p.p[1]);
    const col = p.color ?? INK;
    if (p.ring) {
      ctx.beginPath();
      ctx.arc(x, y, p.ring, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = col;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    if (p.label) {
      ctx.font = '700 17px Outfit Variable, Outfit, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const ly = y < 26 ? y + 18 : y - 17;
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeText(p.label, x, ly);
      ctx.fillStyle = col;
      ctx.fillText(p.label, x, ly);
    }
  }

  if (o.scaleBar) {
    const m = niceScale(t.span);
    const len = (m / t.span) * R;
    const x0 = round ? size / 2 - len / 2 : 12, y0 = size - (round ? 22 : 18);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.roundRect(x0 - 8, y0 - 22, len + 16, 34, 8);
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 2 ? '#fff' : INK;
      ctx.fillRect(x0 + (len / 4) * i, y0, len / 4, 5);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, y0, len, 5);
    ctx.font = '600 14px Outfit Variable, Outfit, system-ui, sans-serif';
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('0', x0 - 3, y0 - 5);
    ctx.textAlign = 'right';
    ctx.fillText(fmtM(m), x0 + len + 4, y0 - 5);
  }
  if (o.north !== false && (o.north || round)) {
    const cx = round ? size / 2 : size - 26, cy = round ? 26 : 26;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fill();
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 2);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fillStyle = '#B4463A';
    ctx.fill();
    ctx.restore();
    ctx.font = '700 14px Outfit Variable, Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const nx = cx + Math.sin(rot) * 27, ny = cy - Math.cos(rot) * 27;
    if (round) {
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.strokeText('N', nx, ny);
      ctx.fillStyle = '#B4463A';
      ctx.fillText('N', nx, ny);
    }
  }
  if (round) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(24,34,46,0.15)';
    ctx.stroke();
  }
  return { toScreen: place, R };
}
