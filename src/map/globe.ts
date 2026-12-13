import { geoContains, geoRotation } from 'd3-geo';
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
  /**
   * Polygons, as ranges of rings. Very large ones also keep their outline, to
   * check whether they wrap the whole visible side.
   */
  polys: { r0: number; r1: number; big: GeoJSON.Polygon | null }[];
  /**
   * Lighter copies of v and starts for drawing small: each drops the points
   * that move the outline by less than tol (on the unit sphere). Every ring
   * is kept, with at least three points.
   */
  lods: { tol: number; v: Float64Array; starts: Int32Array }[];
}

/** tolerances of the lighter copies, finest first (radians on the sphere) */
const LOD_TOLS = [0.0004, 0.0006, 0.0009, 0.0013, 0.0018, 0.0025, 0.0035, 0.005, 0.007];
/** largest error allowed on screen, in px */
const MAX_ERR_PX = 0.45;

/**
 * How far each point may be left out: the Douglas-Peucker distance at which it
 * stops mattering, never more than the point that brought it in.
 */
function importance(v: Float64Array, s0: number, s1: number, closed: boolean): { imp: Float32Array; size: number } {
  const n = s1 - s0;
  const imp = new Float32Array(n);
  let size = Infinity;
  if (n <= 3) {
    imp.fill(Infinity);
    return { imp, size: closed ? 0 : Infinity };
  }
  imp[0] = imp[n - 1] = Infinity;
  // a closed ring starts and ends at the same point, so anchor it at the
  // point farthest from the start too
  const stack: number[] = [];
  const P = (k: number) => (s0 + k) * 3;
  if (closed) {
    let far = 1, fd = -1;
    const a = P(0);
    for (let k = 1; k < n - 1; k++) {
      const q = P(k);
      const d = Math.hypot(v[q] - v[a], v[q + 1] - v[a + 1], v[q + 2] - v[a + 2]);
      if (d > fd) {
        fd = d;
        far = k;
      }
    }
    imp[far] = Infinity;
    size = fd;
    // and a third point, so even the smallest island keeps a shape
    let third = -1, td = -1;
    for (let k = 1; k < n - 1; k++) {
      if (k === far) continue;
      const d = segDist(v, P(k), a, P(far));
      if (d > td) {
        td = d;
        third = k;
      }
    }
    if (third > 0) imp[third] = Infinity;
    stack.push(0, far, Infinity, far, n - 1, Infinity);
  } else stack.push(0, n - 1, Infinity);
  while (stack.length) {
    const cap = stack.pop()!, j = stack.pop()!, i = stack.pop()!;
    if (j - i < 2) continue;
    let best = -1, bd = -1;
    const A = P(i), B = P(j);
    for (let k = i + 1; k < j; k++) {
      const d = segDist(v, P(k), A, B);
      if (d > bd) {
        bd = d;
        best = k;
      }
    }
    const val = Math.min(bd, cap);
    if (imp[best] !== Infinity) imp[best] = val;
    const c = imp[best] === Infinity ? cap : val;
    stack.push(i, best, c, best, j, c);
  }
  return { imp, size };
}

/** distance from point p to the segment a-b, all on the unit sphere */
function segDist(v: Float64Array, p: number, a: number, b: number) {
  const ax = v[a], ay = v[a + 1], az = v[a + 2];
  const ux = v[b] - ax, uy = v[b + 1] - ay, uz = v[b + 2] - az;
  const wx = v[p] - ax, wy = v[p + 1] - ay, wz = v[p + 2] - az;
  const uu = ux * ux + uy * uy + uz * uz;
  let t = uu > 1e-18 ? (wx * ux + wy * uy + wz * uz) / uu : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(wx - ux * t, wy - uy * t, wz - uz * t);
}

function buildLods(v: Float64Array, starts: Int32Array, closed: boolean): Packed['lods'] {
  const rings = starts.length - 1;
  const imps: { imp: Float32Array; size: number }[] = [];
  for (let k = 0; k < rings; k++) imps.push(importance(v, starts[k], starts[k + 1], closed));
  return LOD_TOLS.map((tol) => {
    const out: number[] = [];
    const st = new Int32Array(rings + 1);
    let n = 0;
    for (let k = 0; k < rings; k++) {
      st[k] = n;
      const { imp, size } = imps[k];
      // a ring well under a pixel across is left out; small places have their own markers
      if (size < tol * 2.5) continue;
      const s0 = starts[k];
      for (let j = 0; j < imp.length; j++) {
        if (imp[j] >= tol) {
          const q = (s0 + j) * 3;
          out.push(v[q], v[q + 1], v[q + 2]);
          n++;
        }
      }
    }
    st[rings] = n;
    return { tol, v: Float64Array.from(out), starts: st };
  });
}

const TURN = geoRotation([17.3, 11.7, 5.9]);
const cache = new WeakMap<object, Packed | null>();
const RAD = Math.PI / 180;

function pack(g: Geo): Packed | null {
  const geom = g.geometry;
  if (!geom) return null;
  let lines: number[][][] = [];
  let closed = true;
  let polyList: number[][][][] = [];
  if (geom.type === 'Polygon') polyList = [geom.coordinates as number[][][]];
  else if (geom.type === 'MultiPolygon') polyList = geom.coordinates as number[][][][];
  if (polyList.length) lines = polyList.flat();
  else if (geom.type === 'LineString') {
    lines = [geom.coordinates as number[][]];
    closed = false;
  } else if (geom.type === 'MultiLineString') {
    lines = geom.coordinates as number[][][];
    closed = false;
  } else return null;
  // Long edges (a polygon cut along the date line has a few far-apart points
  // down the seam) are split along the great circle, so they curve with the
  // globe instead of cutting across it as straight lines.
  const MAXSEG = 1 * RAD;
  const out: number[] = [];
  const starts = new Int32Array(lines.length + 1);
  let i = 0, sx = 0, sy = 0, sz = 0;
  const push = (x: number, y: number, z: number) => {
    out.push(x, y, z);
    sx += x;
    sy += y;
    sz += z;
    i++;
  };
  lines.forEach((l, k) => {
    starts[k] = i;
    let px = 0, py = 0, pz = 0;
    l.forEach(([lon, lat], j) => {
      const cl = Math.cos(lat * RAD);
      const x = cl * Math.cos(lon * RAD), y = cl * Math.sin(lon * RAD), z = Math.sin(lat * RAD);
      if (j > 0) {
        const dot = Math.max(-1, Math.min(1, px * x + py * y + pz * z));
        const ang = Math.acos(dot);
        if (ang > MAXSEG && ang < Math.PI - 1e-6) {
          const m = Math.ceil(ang / MAXSEG);
          const sa = Math.sin(ang);
          for (let q = 1; q < m; q++) {
            const f = q / m;
            const wa = Math.sin((1 - f) * ang) / sa, wb = Math.sin(f * ang) / sa;
            push(px * wa + x * wb, py * wa + y * wb, pz * wa + z * wb);
          }
        }
      }
      push(x, y, z);
      px = x;
      py = y;
      pz = z;
    });
  });
  const v = Float64Array.from(out);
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
  const polys: Packed['polys'] = [];
  let r0 = 0;
  for (const pg of polyList) {
    const r1 = r0 + pg.length;
    // cap of the outer ring: if it reaches past a quarter of the way round,
    // the polygon may wrap the visible side
    let qx = 0, qy = 0, qz = 0;
    for (let j = starts[r0]; j < starts[r0 + 1]; j++) {
      qx += v[j * 3];
      qy += v[j * 3 + 1];
      qz += v[j * 3 + 2];
    }
    const qm = Math.hypot(qx, qy, qz);
    let qc = -1;
    if (qm > 1e-6) {
      qc = 1;
      for (let j = starts[r0]; j < starts[r0 + 1]; j++) qc = Math.min(qc, (v[j * 3] * qx + v[j * 3 + 1] * qy + v[j * 3 + 2] * qz) / qm);
    }
    // Kept turned a little, because the containment test misreads rings that
    // run exactly along the poles or the date line; points are turned to match.
    polys.push({ r0, r1, big: qc < 0.3 ? { type: 'Polygon', coordinates: pg.map((ring) => ring.map((pt) => TURN(pt as [number, number]))) } : null });
    r0 = r1;
  }
  return { v, starts, closed, cap, capCos, polys, lods: buildLods(v, starts, closed) };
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
  /** use every point, never the lighter copies (for tests) */
  exact?: boolean;
  /** largest error allowed on screen, in px (default a little under half a pixel) */
  errPx?: number;
}

const MARGIN = 120;
const EMPTY = new Uint8Array(0);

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
    const { r, cx, cy } = this.view;
    // the lightest copy whose error stays under a fraction of a pixel
    let { v, starts } = p;
    const closed = p.closed;
    const allow = (this.view.errPx ?? MAX_ERR_PX) / r;
    if (!this.view.exact) for (const L of p.lods) if (L.tol <= allow) ({ v, starts } = L);
    const W = this.view.w ?? 1e6, H = this.view.h ?? 1e6;
    const x0 = -MARGIN, y0 = -MARGIN, x1 = W + MARGIN, y1 = H + MARGIN;
    const { a, b, sp, cp } = this;

    // outlines of polygons being filled are drawn in the same pass below
    if (line && !(fill && closed)) {
      for (let k = 0; k + 1 < starts.length; k++) {
        const s0 = starts[k], s1 = starts[k + 1];
        if (s1 - s0 < 2) continue;
        let pen = false, prevIn = false;
        for (let i = s0; i < s1; i++) {
          const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
          const t = x * a + y * b;
          if (sp * z + cp * t > 0) {
            const X = cx + r * (y * a - x * b), Y = cy - r * (cp * z - sp * t);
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
      }
    }
    if (!fill || !closed) return;

    // pen state, shared by every polygon of this shape
    let rec: number[][] | null = null;
    let cur: number[] = [];
    let lastX = NaN, lastY = NaN, started = false;
    const put = (X: number, Y: number) => {
      if (X < x0) X = x0;
      else if (X > x1) X = x1;
      if (Y < y0) Y = y0;
      else if (Y > y1) Y = y1;
      if (X === lastX && Y === lastY) return;
      if (!started) {
        fill.moveTo(X, Y);
        started = true;
      } else fill.lineTo(X, Y);
      if (rec) cur.push(X, Y);
      lastX = X;
      lastY = Y;
    };
    const close = () => {
      if (started) fill.closePath();
      if (rec && cur.length) rec.push(cur);
      cur = [];
      started = false;
      lastX = lastY = NaN;
    };
    const rimPt = (q: number) => put(cx + r * Math.cos(q), cy - r * Math.sin(q));
    const runs: { pts: number[]; a0: number; a1: number }[] = [];

    for (const poly of p.polys) {
      // points of this polygon, kept only for very large ones
      rec = poly.big ? [] : null;
      runs.length = 0;

      // Like d3's clipping: each ring is cut where it passes behind the globe
      // into runs that are in front. Every run starts where the ring comes
      // over the rim and ends where it goes back. The runs are then joined
      // by walking clockwise along the rim from each run's end to the next
      // run's start, which keeps the inside of the polygon on the right, as
      // its rings are drawn.
      for (let k = poly.r0; k < poly.r1; k++) {
        const s0 = starts[k];
        let n = starts[k + 1] - s0;
        if (n < 3) continue;
        // rings repeat their first point at the end
        const e = s0 + n - 1;
        if (v[e * 3] === v[s0 * 3] && v[e * 3 + 1] === v[s0 * 3 + 1] && v[e * 3 + 2] === v[s0 * 3 + 2]) n--;
        let h = -1;
        let any = false;
        for (let j = 0; j < n; j++) {
          const i = s0 + j;
          if (sp * v[i * 3 + 2] + cp * (v[i * 3] * a + v[i * 3 + 1] * b) > 0) any = true;
          else if (h < 0) h = j;
          if (any && h >= 0) break;
        }
        if (!any) continue;
        let pen = false, prevIn = false;
        const stroke = (X: number, Y: number) => {
          const inside = X > x0 && X < x1 && Y > y0 && Y < y1;
          if (inside || prevIn) {
            if (pen) line!.lineTo(X, Y);
            else line!.moveTo(X, Y);
            pen = true;
          } else pen = false; // both ends of this step are far off screen
          prevIn = inside;
        };
        if (h < 0) {
          // all in front: draw it as it is
          for (let j = 0; j <= n; j++) {
            const i = s0 + (j % n);
            const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
            const t = x * a + y * b;
            const X = cx + r * (y * a - x * b), Y = cy - r * (cp * z - sp * t);
            if (j < n) put(X, Y);
            if (line) stroke(X, Y);
          }
          close();
          continue;
        }
        // start from a hidden point so every run is whole
        let run: { pts: number[]; a0: number; a1: number } | null = null;
        let px0 = 0, py0 = 0, pz0 = 0, pd = -1;
        for (let jj = 0; jj <= n; jj++) {
          const i = s0 + ((h + jj) % n);
          const x = v[i * 3], y = v[i * 3 + 1], z = v[i * 3 + 2];
          const t = x * a + y * b;
          const d = sp * z + cp * t;
          if (jj > 0 && d > 0 !== pd > 0) {
            const f = pd / (pd - d);
            const qx = px0 + (x - px0) * f, qy = py0 + (y - py0) * f, qz = pz0 + (z - pz0) * f;
            const qt = qx * a + qy * b;
            const ang = Math.atan2(cp * qz - sp * qt, qy * a - qx * b);
            if (d > 0) run = { pts: [cx + r * Math.cos(ang), cy - r * Math.sin(ang)], a0: ang, a1: ang };
            else if (run) {
              run.pts.push(cx + r * Math.cos(ang), cy - r * Math.sin(ang));
              run.a1 = ang;
              runs.push(run);
              run = null;
            }
          }
          if (d > 0) {
            const X = cx + r * (y * a - x * b), Y = cy - r * (cp * z - sp * t);
            if (run) run.pts.push(X, Y);
            if (line) stroke(X, Y);
          } else {
            pen = false;
            prevIn = false;
          }
          px0 = x;
          py0 = y;
          pz0 = z;
          pd = d;
        }
      }
      const TAU = 2 * Math.PI;
      const used = runs.length ? new Uint8Array(runs.length) : EMPTY;
      for (let s = 0; s < runs.length; s++) {
        if (used[s]) continue;
        let at = s;
        for (let guard = 0; guard <= runs.length; guard++) {
          used[at] = 1;
          const run = runs[at];
          for (let i = 0; i < run.pts.length; i += 2) put(run.pts[i], run.pts[i + 1]);
          // the next start met going clockwise (angle falling) from this end
          let best = -1, bestD = Infinity;
          for (let o = 0; o < runs.length; o++) {
            let dd = (run.a1 - runs[o].a0) % TAU;
            if (dd < 0) dd += TAU;
            if (dd < 1e-12) dd = o === at ? TAU : 0;
            if (dd < bestD) {
              bestD = dd;
              best = o;
            }
          }
          // A shape smaller than a hemisphere can never wrap more than half
          // the rim. When one seems to, it is a sliver just over the edge whose
          // ends came out in the wrong order: close it straight instead of
          // filling the whole globe.
          if (poly.big || bestD <= Math.PI) {
            const steps = Math.ceil(bestD / 0.06);
            for (let j = 1; j < steps; j++) rimPt(run.a1 - (bestD * j) / steps);
          }
          if (best === s || used[best]) break;
          at = best;
        }
        close();
      }

      // Where the outline crosses the rim, the walk above already settles which
      // side is inside. Only a polygon that never meets the rim needs a check.
      if (!poly.big || runs.length) continue;
      // A polygon bigger than the visible side (a wide sea, say) may need the
      // other side of its outline filled. Check a few points on screen against
      // the polygon itself and, if they disagree, flip it by adding the rim.
      let wrong = 0, votes = 0, area = 0;
      for (const ring of rec!) {
        for (let i = 0; i < ring.length; i += 2) {
          const j = (i + 2) % ring.length;
          area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1];
        }
      }
      const vw = Math.min(W, 4000), vh = Math.min(H, 4000);
      for (const [fx, fy] of PROBES) {
        const X = vw * fx, Y = vh * fy;
        const ux = (X - cx) / r, uy = -(Y - cy) / r;
        const q2 = ux * ux + uy * uy;
        if (q2 > 0.96) continue;
        const dz = Math.sqrt(1 - q2);
        // back from the screen to the sphere
        const z = cp * uy + sp * dz;
        const t = cp * dz - sp * uy;
        const x = t * a - ux * b;
        const y = t * b + ux * a;
        const inSphere = geoContains(poly.big, TURN([Math.atan2(y, x) / RAD, Math.asin(Math.max(-1, Math.min(1, z))) / RAD]));
        const inFlat = windingAt(rec!, X, Y) !== 0;
        votes++;
        if (inSphere !== inFlat) wrong++;
        if (votes >= 3) break;
      }
      if (!votes || wrong * 2 <= votes) continue;
      // rim the other way round to the outline, so the two cancel inside it
      const dir = area >= 0 ? 1 : -1; // screen y points down: a positive sum is clockwise, the rim here runs anticlockwise
      started = false;
      lastX = lastY = NaN;
      const steps = 120;
      for (let j = 0; j <= steps; j++) {
        const q = (dir * 2 * Math.PI * j) / steps;
        put(cx + r * Math.cos(q), cy - r * Math.sin(q));
      }
      fill.closePath();
    }
  }
}

/** places on screen (as parts of its width and height) to test a big polygon */
const PROBES: [number, number][] = [
  [0.5, 0.5], [0.3, 0.35], [0.7, 0.65], [0.65, 0.3], [0.35, 0.7], [0.5, 0.2], [0.5, 0.8], [0.2, 0.5], [0.8, 0.5],
];

function windingAt(rings: number[][], x: number, y: number) {
  let w = 0;
  for (const s of rings) {
    const n = s.length;
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n;
      const xa = s[i], ya = s[i + 1], xb = s[j], yb = s[j + 1];
      if (ya <= y) {
        if (yb > y && (xb - xa) * (y - ya) - (x - xa) * (yb - ya) > 0) w++;
      } else if (yb <= y && (xb - xa) * (y - ya) - (x - xa) * (yb - ya) < 0) w--;
    }
  }
  return w;
}
