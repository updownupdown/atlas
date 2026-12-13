import type { Geo, LonLat } from '../data/atlas';

/**
 * A fast painter for the orthographic globe.
 *
 * Every vertex is turned into a point on the unit sphere once. Each frame then
 * only needs a few multiplications per vertex to land on screen, which is far
 * cheaper than sending every point through d3's projection stream. That makes
 * it possible to keep the detailed borders on screen while the globe moves.
 *
 * The maths matches d3's geoOrthographic().rotate([-lon, -lat]), so anything
 * still drawn with d3 (pins, lines, rings) lines up exactly.
 */

interface Packed {
  /** x, y, z of every vertex on the unit sphere */
  v: Float64Array;
  /** where each ring or line starts in v (in vertices), plus a final end */
  starts: Int32Array;
  /** polygon rings close; lines do not */
  closed: boolean;
  /** centre of a cap holding the whole shape, and the cosine of its radius */
  cap: [number, number, number];
  capCos: number;
}

const cache = new WeakMap<object, Packed | null>();
const RAD = Math.PI / 180;

function pack(g: Geo): Packed | null {
  const geom = g.geometry;
  if (!geom) return null;
  let lines: number[][][] = [];
  let closed = true;
  if (geom.type === 'Polygon') lines = geom.coordinates as number[][][];
  else if (geom.type === 'MultiPolygon') lines = (geom.coordinates as number[][][][]).flat();
  else if (geom.type === 'LineString') {
    lines = [geom.coordinates as number[][]];
    closed = false;
  } else if (geom.type === 'MultiLineString') {
    lines = geom.coordinates as number[][][];
    closed = false;
  } else return null;
  let n = 0;
  for (const l of lines) n += l.length;
  const v = new Float64Array(n * 3);
  const starts = new Int32Array(lines.length + 1);
  let i = 0, sx = 0, sy = 0, sz = 0;
  lines.forEach((l, k) => {
    starts[k] = i;
    for (const [lon, lat] of l) {
      const cl = Math.cos(lat * RAD);
      const x = cl * Math.cos(lon * RAD), y = cl * Math.sin(lon * RAD), z = Math.sin(lat * RAD);
      v[i * 3] = x;
      v[i * 3 + 1] = y;
      v[i * 3 + 2] = z;
      sx += x;
      sy += y;
      sz += z;
      i++;
    }
  });
  starts[lines.length] = i;
  let m = Math.hypot(sx, sy, sz);
  let cap: [number, number, number] = m > 1e-9 ? [sx / m, sy / m, sz / m] : [0, 0, 1];
  let capCos = 1;
  for (let j = 0; j < i; j++) {
    const d = v[j * 3] * cap[0] + v[j * 3 + 1] * cap[1] + v[j * 3 + 2] * cap[2];
    if (d < capCos) capCos = d;
  }
  // a shape that wraps most of the way round (Antarctica, Russia) is never culled
  if (capCos < -0.2 || m < 1e-6) {
    cap = [0, 0, 1];
    capCos = -1;
  }
  return { v, starts, closed, cap, capCos };
}

function packed(g: Geo) {
  let p = cache.get(g);
  if (p === undefined) {
    p = pack(g);
    cache.set(g, p);
  }
  return p;
}

/** Warm the cache in small slices so the first frame after loading isn't slow. */
export function prepack(list: Iterable<Geo>) {
  const arr = [...list];
  let k = 0;
  const step = (deadline?: IdleDeadline) => {
    const until = performance.now() + 8;
    while (k < arr.length && (deadline ? deadline.timeRemaining() > 2 : performance.now() < until)) packed(arr[k++]);
    if (k < arr.length) idle(step);
  };
  idle(step);
}
const idle = (f: (d?: IdleDeadline) => void) =>
  'requestIdleCallback' in window ? (window as Window).requestIdleCallback(f, { timeout: 400 }) : setTimeout(() => f(), 16);

export interface View {
  center: LonLat;
  /** globe radius in px */
  r: number;
  cx: number;
  cy: number;
  /** half the canvas diagonal, for culling */
  halfDiag: number;
  /** canvas size; points far outside it are pressed onto its edge */
  w?: number;
  h?: number;
}

const MARGIN = 120;

export class GlobeFrame {
  private a: number;
  private b: number;
  private sp: number;
  private cp: number;
  /** cosine of the largest angle from the centre that can be on screen */
  private seeCos: number;
  /** view centre on the unit sphere */
  private c: [number, number, number];
  constructor(private view: View) {
    const lon = view.center[0] * RAD, lat = view.center[1] * RAD;
    this.a = Math.cos(lon);
    this.b = Math.sin(lon);
    this.sp = Math.sin(lat);
    this.cp = Math.cos(lat);
    this.c = [this.cp * this.a, this.cp * this.b, this.sp];
    const s = view.halfDiag / view.r;
    // a little margin so shapes don't pop in at the edge
    this.seeCos = s >= 1 ? 0 : Math.cos(Math.min(Math.PI / 2, Math.asin(s) + 0.03));
  }

  /** Could any of the shape be on screen? */
  visible(g: Geo) {
    const p = packed(g);
    if (!p) return false;
    if (p.capCos <= -1) return true;
    const d = p.cap[0] * this.c[0] + p.cap[1] * this.c[1] + p.cap[2] * this.c[2];
    // angle(view, cap centre) - cap radius < seeing angle
    const ang = Math.acos(Math.max(-1, Math.min(1, d))) - Math.acos(Math.max(-1, Math.min(1, p.capCos)));
    return ang < Math.acos(this.seeCos);
  }

  /**
   * Add a shape to a fill path and, if given, an outline path. The fill keeps
   * hidden parts pressed onto the rim so a shape crossing the edge still fills
   * cleanly; the outline leaves hidden parts out.
   */
  add(g: Geo, fill: Path2D | null, line: Path2D | null) {
    const p = packed(g);
    if (!p || !this.visible(g)) return;
    const { v, starts, closed } = p;
    const { r, cx, cy } = this.view;
    const W = this.view.w ?? 1e6, H = this.view.h ?? 1e6;
    const x0 = -MARGIN, y0 = -MARGIN, x1 = W + MARGIN, y1 = H + MARGIN;
    const { a, b, sp, cp } = this;
    for (let k = 0; k + 1 < starts.length; k++) {
      const s0 = starts[k], s1 = starts[k + 1];
      if (s1 - s0 < 2) continue;
      // first pass: is any of this ring in front?
      let any = false;
      for (let i = s0; i < s1; i++) {
        const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
        if (sp * z + cp * (x * a + y * b) > 0) {
          any = true;
          break;
        }
      }
      if (!any) continue;
      let pen = false;
      let lastX = NaN, lastY = NaN, started = false;
      let prevIn = false;
      for (let i = s0; i < s1; i++) {
        const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
        const t = x * a + y * b;
        let px = y * a - x * b;
        let py = cp * z - sp * t;
        const front = sp * z + cp * t > 0;
        if (line) {
          if (front) {
            const X = cx + r * px, Y = cy - r * py;
            const inside = X > x0 && X < x1 && Y > y0 && Y < y1;
            if (inside || prevIn) {
              if (pen) line.lineTo(X, Y);
              else line.moveTo(X, Y);
              pen = true;
            } else pen = false; // both ends of this step are far off screen
            prevIn = inside;
          } else {
            pen = false;
            prevIn = false;
          }
        }
        if (fill && closed) {
          if (!front) {
            const n = Math.hypot(px, py) || 1;
            px /= n;
            py /= n;
          }
          // Pressing far points onto a box round the screen keeps every
          // visible pixel of the fill the same and keeps numbers small.
          let X = cx + r * px, Y = cy - r * py;
          if (X < x0) X = x0;
          else if (X > x1) X = x1;
          if (Y < y0) Y = y0;
          else if (Y > y1) Y = y1;
          if (X === lastX && Y === lastY) continue;
          if (!started) {
            fill.moveTo(X, Y);
            started = true;
          } else fill.lineTo(X, Y);
          lastX = X;
          lastY = Y;
        }
      }
      if (fill && closed) fill.closePath();
    }
  }
}
