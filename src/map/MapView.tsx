import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  geoAzimuthalEquidistant,
  geoContains,
  geoDistance,
  geoEqualEarth,
  geoGraticule10,
  geoInterpolate,
  geoOrthographic,
  geoPath,
  type GeoProjection,
} from 'd3-geo';
import type { Geo, LonLat, Shapes } from '../data/atlas';
import { loadHiCountries, loadDetail, type Detail } from '../data/atlas';
import { useShapes } from '../data/useAtlas';
import { GlobeFrame, prepack } from './globe';
import { geoEqualEarthRaw } from 'd3-geo';
import { renderTerrain, terrainReady } from './terrain';
import { areaFor, onDetail, wantDetail } from './terrainDetail';
import { getSettings, useSettings } from '../store/settings';

export type ProjectionKind = 'globe' | 'flat' | 'azimuthal';

export interface PhysicalDraw {
  id: string;
  fill?: string;
  stroke?: string;
  width?: number;
  dash?: number[];
  label?: string;
}

export interface Pin {
  at: LonLat;
  color?: string;
  kind?: 'pin' | 'dot' | 'ring' | 'star' | 'peak';
  label?: string;
}

export interface Scene {
  /** fill colour per country; undefined means plain land */
  countryFill?: (id: string) => string | undefined;
  /** crisp border stroke colour per country (e.g. for crosshair aim or selection) */
  countryStroke?: (id: string) => string | undefined;
  borders?: boolean;
  land?: boolean;
  depth?: boolean;
  graticule?: boolean;
  /** draw the mountain ranges as soft relief */
  relief?: boolean;
  physical?: PhysicalDraw[];
  lines?: { coords: LonLat[]; color: string; width?: number; dash?: number[] }[];
  pins?: Pin[];
  labels?: { at: LonLat; text: string; color?: string; size?: number }[];
  /** small countries get a tappable dot */
  markers?: { id: string; at: LonLat; fill: string }[];
  /** rings drawn at a fixed km radius */
  circles?: { at: LonLat; km: number; color: string; /** a ring of this many screen pixels at least */ px?: number }[];
  /** false keeps this map plain even when the terrain look is on */
  terrain?: boolean;
  /** province and state lines, shown once the map is zoomed in */
  adm1?: boolean;
}

export interface MapHandle {
  flyTo: (center: LonLat, zoom?: number, ms?: number) => void;
  fitBox: (bbox: [number, number, number, number], ms?: number) => void;
  /** Frame two places together, the short way round. */
  fitPoints: (a: LonLat, b: LonLat, ms?: number) => void;
  view: () => { center: LonLat; zoom: number };
  /** what sits under the middle of the map, where a crosshair points */
  aim: () => { at: LonLat; hit: string | undefined };
}

interface Props {
  scene: Scene;
  projection?: ProjectionKind;
  center?: LonLat;
  zoom?: number;
  minZoom?: number;
  maxZoom?: number;
  interactive?: boolean;
  onTap?: (p: LonLat, hit: string | undefined) => void;
  /** which shapes a tap can hit: countries, or physical feature ids */
  hit?: 'countries' | string[];
  className?: string;
  ariaLabel?: string;
  /** azimuthal only: how many km from the centre to the edge of the shorter side */
  azKm?: number;
  /** called after the view moves, at most once a frame */
  onView?: (center: LonLat, zoom: number) => void;
}

const C = {
  // Plain mode: clearly darker water than cream land (#FAF7EF), softer borders
  sea: '#80B1CF',
  seaShelf: '#A2CBE0',
  seaDeep: '#6599BC',
  lake: '#70A7C8',
  land: '#FAF7EF',
  border: '#C6B79C',
  shore: 'rgba(210,232,244,0.52)',
  coast: 'rgba(34,74,104,0.34)',
  neutral: '#EEEAE0',
  grat: 'rgba(24,64,96,0.08)',
  gratTerr: 'rgba(255,255,255,0.11)',
  relief: 'rgba(150,120,80,0.16)',
  // Terrain mode: classic Swiss/NatGeo darker ocean & lakes so water is unmistakable
  tSeaShelf: '#8BBAD4',
  tSeaMid: '#6FA1C4',
  tSeaDeep: '#5388AD',
  tLake: '#639DC2',
  tShoreGlow: 'rgba(184,224,242,0.22)',
  tShoreInner: 'rgba(206,235,248,0.17)',
  tCoast: 'rgba(24,58,86,0.30)',
  tLakeLine: 'rgba(24,58,86,0.26)',
  tBorder: 'rgba(92,76,54,0.38)',
};

const majorLakesCache = new WeakMap<Shapes, Geo[]>();
function getMajorLakes(sh: Shapes): Geo[] {
  let list = majorLakesCache.get(sh);
  if (!list) {
    list = [];
    for (const [id, g] of sh.physical) if (id.startsWith('lk:')) list.push(g);
    majorLakesCache.set(sh, list);
  }
  return list;
}

// depth.json has polar/antimeridian vertices rounded slightly past ±90°/±180°
// (e.g. 90.00000000000003), which triggers a vertical seam in d3-geo's Equal Earth
// antimeridian clipper. Clamping safely eliminates the seam.
const flatDepthCache = new WeakMap<Shapes, Geo[]>();
function clampCoords(c: unknown): unknown {
  if (typeof (c as number[])[0] === 'number') {
    const [x, y] = c as number[];
    return [Math.max(-179.999, Math.min(179.999, x)), Math.max(-89.999, Math.min(89.999, y))];
  }
  return (c as unknown[]).map(clampCoords);
}
function getFlatDepth(sh: Shapes): Geo[] {
  let list = flatDepthCache.get(sh);
  if (!list) {
    list = sh.depth.map((g) => ({
      ...g,
      geometry: g.geometry.type === 'GeometryCollection'
        ? g.geometry
        : ({ ...g.geometry, coordinates: clampCoords(g.geometry.coordinates) } as Geo['geometry']),
    }));
    flatDepthCache.set(sh, list);
  }
  return list;
}

const DEG = 180 / Math.PI;

export const MapView = forwardRef<MapHandle, Props>(function MapView(
  { scene, projection = 'globe', center = [10, 25], zoom = 1, minZoom = 0.8, maxZoom = 60, interactive = true, onTap, hit = 'countries', className, ariaLabel, azKm = 3000, onView },
  ref,
) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const shapes = useShapes();
  const st = useRef({
    center: center as LonLat,
    zoom,
    w: 0,
    h: 0,
    base: 0,
    dpr: 1,
    dragging: false,
    hi: null as Map<string, Geo> | null,
    anim: 0,
    vel: [0, 0] as [number, number],
    raf: 0,
    /** set when detailed shapes can't keep up while moving on this device */
    slow: 0,
    lastMs: 0,
    /** true while a glide or flight is running */
    moving: false,
  });
  const props = useRef({ scene, projection, onTap, hit, minZoom, maxZoom, shapes, azKm, interactive, onView });
  props.current = { scene, projection, onTap, hit, minZoom, maxZoom, shapes, azKm, interactive, onView };
  const lastView = useRef('');
  const detail = useRef<Detail | null | 'loading'>(null);
  const hitAt = useRef<((p: LonLat, x: number, y: number, proj: GeoProjection) => string | undefined) | null>(null);

  const makeProj = (): GeoProjection => {
    const s = st.current;
    const kind = props.current.projection;
    // the base size only follows width changes, so a footer growing or
    // shrinking under the map does not make the globe jump in size
    const base = s.base || Math.min(s.w, s.h) / 2;
    if (kind === 'flat') {
      const p = geoEqualEarth().rotate([-s.center[0], 0]).center([0, s.center[1]]).translate([s.w / 2, s.h / 2]);
      p.scale((s.w / 5.5) * s.zoom);
      return p;
    }
    if (kind === 'azimuthal') {
      return geoAzimuthalEquidistant().rotate([-s.center[0], -s.center[1]]).translate([s.w / 2, s.h / 2]).scale(((base * 0.92) / (props.current.azKm / 6371)) * s.zoom).clipAngle(179.9);
    }
    return geoOrthographic().rotate([-s.center[0], -s.center[1]]).translate([s.w / 2, s.h / 2]).scale(base * 0.92 * s.zoom).clipAngle(90).precision(0.6);
  };

  const draw = () => {
    geoMs = 0;
    const t0 = performance.now();
    paint();
    const s = st.current;
    const ov = props.current.onView;
    if (ov) {
      const k = `${s.center[0].toFixed(4)},${s.center[1].toFixed(4)},${s.zoom.toFixed(3)}`;
      if (k !== lastView.current) {
        lastView.current = k;
        ov(s.center, s.zoom);
      }
    }
    const ms = performance.now() - t0;
    s.lastMs = ms;
    // If moving frames are slow on this device, thin the shapes a little more
    // while moving. Most phones never need this.
    if ((s.dragging || s.moving) && ms > 30) s.slow = Math.min(s.slow + 1, 5);
    else if ((s.dragging || s.moving) && ms < 14) s.slow = Math.max(s.slow - 1, 0);
    if (perfOverlay && canvas.current) {
      const ctx = canvas.current.getContext('2d')!;
      ctx.font = '600 12px sans-serif';
      ctx.fillStyle = '#18222E';
      ctx.fillText(`${ms.toFixed(1)} ms (shapes ${geoMs.toFixed(1)}) ${st.current.slow >= 3 ? 'thin' : 'fine'} ${st.current.w}x${st.current.h}@${st.current.dpr}`, 8, 16);
    }
  };

  const useHiNow = () => {
    const s = st.current;
    if (!s.hi) return false;
    // Flat maps still go through d3, which is too slow for detail while moving.
    if (props.current.projection !== 'globe') return !s.dragging && !s.moving && s.zoom >= 2.2;
    // The globe always draws the detailed shapes, thinned to what the screen
    // can show. On a slow device it thins them a little more while moving.
    return true;
  };

  const paint = () => {
    const cv = canvas.current;
    const sh = props.current.shapes;
    const s = st.current;
    if (!cv || !s.w) return;
    const ctx = cv.getContext('2d')!;
    const sc = props.current.scene;
    const kind = props.current.projection;
    ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    ctx.clearRect(0, 0, s.w, s.h);
    const proj = makeProj();
    const path = geoPath(proj, ctx);
    const globe = kind === 'globe';
    const r = proj.scale();
    // Render shaded land relief offscreen on the GPU with landOnly so exact
    // vector coastlines and darker vector water handle every shore crisply.
    let terr = false;
    let tcv: HTMLCanvasElement | null = null;
    if (sh && sc.terrain !== false && sc.land !== false && getSettings().mapStyle !== 'plain' && terrainReady(schedule)) {
      const rot = proj.rotate() as [number, number, number];
      tcv = renderTerrain({
        kind,
        w: s.w,
        h: s.h,
        dpr: s.dpr,
        translate: proj.translate() as [number, number],
        scale: r,
        rotate: rot,
        c0: kind === 'flat' ? (geoEqualEarthRaw(0, (s.center[1] * Math.PI) / 180) as [number, number]) : undefined,
        landOnly: true,
      });
      terr = !!tcv;
      // ask for close-up relief for what's on screen (fetched once the map settles)
      if (tcv && s.w * s.h > 200 * 200) {
        const pts: LonLat[] = [];
        for (let i = 0; i <= 4; i++)
          for (let j = 0; j <= 4; j++) {
            const q = proj.invert?.([(s.w * i) / 4, (s.h * j) / 4]);
            if (q && isFinite(q[0]) && isFinite(q[1])) pts.push(q as LonLat);
          }
        const pxKm = kind === 'flat' ? (r * 1.16) / 6371 : r / 6371;
        wantDetail(areaFor(s.center, pts, pxKm));
      }
    }

    // Ocean / sphere base (consistent vector water across all zooms — zero pop!)
    const shelfFill = terr
      ? sc.depth === false || kind === 'azimuthal'
        ? C.tSeaMid
        : C.tSeaShelf
      : kind === 'azimuthal'
        ? C.seaShelf
        : sc.depth === false
          ? C.sea
          : C.seaShelf;
    if (globe) {
      const [cx, cy] = proj.translate();
      drawAir(ctx, proj, r);
      ctx.save();
      ctx.shadowColor = 'rgba(20,34,48,0.20)';
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 10;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = shelfFill;
      ctx.fill();
      ctx.restore();
    } else {
      ctx.beginPath();
      path({ type: 'Sphere' });
      ctx.fillStyle = shelfFill;
      ctx.fill();
    }

    if (!sh) return;
    const useHi = useHiNow();
    const cshape = (id: string) => (useHi && s.hi!.get(id)) || sh.countries.get(id);
    // On the globe, shapes go through the fast painter; flat maps use d3.
    const gf = globe ? new GlobeFrame({ center: s.center, r, cx: proj.translate()[0], cy: proj.translate()[1], halfDiag: Math.hypot(s.w, s.h) / 2, w: s.w, h: s.h, errPx: s.slow >= 3 && (s.dragging || s.moving) ? 1.1 : undefined }) : null;
    const shapePath = (list: Iterable<Geo>, withLine = false): [Path2D, Path2D | null] => {
      const tg = performance.now();
      try {
        const f = new Path2D();
        const l = withLine && gf ? new Path2D() : null;
        if (gf) for (const g of list) gf.add(g, f, l);
        else {
          const pp = geoPath(proj, f as unknown as CanvasRenderingContext2D);
          for (const g of list) pp(g);
        }
        return [f, l];
      } finally {
        geoMs += performance.now() - tg;
      }
    };

    // Vector bathymetry with softly feathered contours so depth steps read smoothly
    if (sc.depth !== false && kind !== 'azimuthal') {
      const depthSrc = kind === 'flat' ? getFlatDepth(sh) : sh.depth;
      const deep = depthSrc.filter((d) => d.properties.id !== 'd200');
      const mid = depthSrc.filter((d) => d.properties.id === 'd200');
      const [midP] = shapePath(mid);
      const [deepP] = shapePath(deep);
      ctx.save();
      ctx.beginPath();
      if (globe) {
        const [cx, cy] = proj.translate();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      } else {
        path({ type: 'Sphere' });
      }
      ctx.clip();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      const bScale = globe ? Math.min(1.65, 0.85 + s.zoom * 0.18) : Math.min(1.3, 0.32 + s.zoom * 0.18);
      const midRgb = terr ? '111,161,196' : '128,177,207';
      const deepRgb = terr ? '83,136,173' : '101,153,188';
      // Mid-depth continental shelf drop (d200) — softly feathered in 3 concentric bands
      if (!s.dragging || s.slow < 3) {
        ctx.strokeStyle = `rgba(${midRgb},0.10)`;
        ctx.lineWidth = 18 * bScale;
        ctx.stroke(midP);
        ctx.strokeStyle = `rgba(${midRgb},0.17)`;
        ctx.lineWidth = 10 * bScale;
        ctx.stroke(midP);
      }
      ctx.strokeStyle = `rgba(${midRgb},0.26)`;
      ctx.lineWidth = 4 * bScale;
      ctx.stroke(midP);
      ctx.fillStyle = terr ? C.tSeaMid : C.sea;
      ctx.fill(midP);
      // Abyssal deep ocean basins (d3000) — softly feathered in 3 concentric bands
      if (!s.dragging || s.slow < 3) {
        ctx.strokeStyle = `rgba(${deepRgb},0.09)`;
        ctx.lineWidth = 22 * bScale;
        ctx.stroke(deepP);
        ctx.strokeStyle = `rgba(${deepRgb},0.15)`;
        ctx.lineWidth = 12 * bScale;
        ctx.stroke(deepP);
      }
      ctx.strokeStyle = `rgba(${deepRgb},0.24)`;
      ctx.lineWidth = 5 * bScale;
      ctx.stroke(deepP);
      ctx.fillStyle = terr ? C.tSeaDeep : C.seaDeep;
      ctx.fill(deepP);
      ctx.restore();
    }

    if (sc.graticule) {
      ctx.beginPath();
      path(geoGraticule10());
      ctx.strokeStyle = terr ? C.gratTerr : C.grat;
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    // physical fills drawn under the land (seas, oceans, straits)
    const phys = sc.physical ?? [];
    const isWater = (id: string) => id.startsWith('sea:') || id.startsWith('oc:') || id.startsWith('st:');
    const physUnder = phys.filter((p) => isWater(p.id));
    const physOver = phys.filter((p) => !isWater(p.id));
    const drawPhys = (list: PhysicalDraw[]) => {
      for (const p of list) {
        const g = sh.physical.get(p.id);
        if (!g) continue;
        const line = g.geometry.type.includes('Line');
        let fp: Path2D | null = null;
        let lp: Path2D | null = null;
        if (gf) {
          fp = p.fill && !line ? new Path2D() : null;
          lp = p.stroke || line ? new Path2D() : null;
          gf.add(g, fp, lp);
        } else {
          ctx.beginPath();
          path(g);
        }
        if (p.fill && !line) {
          ctx.fillStyle = p.fill;
          if (fp) ctx.fill(fp);
          else ctx.fill();
        }
        if (p.stroke || line) {
          ctx.strokeStyle = p.stroke ?? '#4F8DB5';
          ctx.lineWidth = p.width ?? 1.6;
          ctx.setLineDash(p.dash ?? []);
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          if (lp) ctx.stroke(lp);
          else ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    };

    if (sc.land !== false) {
      // Plain land in one path, coloured countries grouped by colour. Each
      // shape is projected once and the same paths give fills and outlines.
      const fill = sc.countryFill;
      const plain: Geo[] = [];
      const byColour = new Map<string, Geo[]>();
      for (const [id] of sh.countries) {
        const g = cshape(id)!;
        const f = fill?.(id);
        if (f) {
          const arr = byColour.get(f);
          if (arr) arr.push(g);
          else byColour.set(f, [g]);
        } else plain.push(g);
      }
      for (const g of sh.neutral) plain.push((useHi && s.hi!.get(g.properties.id)) || g);
      const [plainF, plainL] = shapePath(plain, true);
      const groups: [string, Path2D][] = [[C.land, plainF]];
      const outlines: Path2D[] = [plainL ?? plainF];
      for (const [f, list] of byColour) {
        const [cf, cl] = shapePath(list, true);
        groups.push([f, cf]);
        outlines.push(cl ?? cf);
      }
      const allLand = new Path2D();
      for (const [, p] of groups) allLand.addPath(p);

      // Build sea clip once for shallow-water glow and delicate sea-side coast edge
      let sea: Path2D | null = null;
      if (kind !== 'azimuthal') {
        sea = new Path2D();
        sea.rect(-10, -10, s.w + 20, s.h + 20);
        sea.addPath(allLand);
        // Subtle shallow coastal water wash on the sea side of every coast & island
        ctx.save();
        ctx.clip(sea, 'evenodd');
        ctx.lineJoin = 'round';
        ctx.strokeStyle = terr ? C.tShoreGlow : C.shore;
        ctx.lineWidth = terr ? (kind === 'flat' && s.zoom < 2 ? 3.4 : s.zoom > 3 ? 10 : 6.5) : (s.zoom > 3 ? 4.2 : 3.0);
        for (const o of outlines) ctx.stroke(o);
        if (terr && !s.dragging) {
          ctx.strokeStyle = C.tShoreInner;
          ctx.lineWidth = kind === 'flat' && s.zoom < 2 ? 1.6 : s.zoom > 3 ? 3.8 : 2.6;
          for (const o of outlines) ctx.stroke(o);
        }
        ctx.restore();
      }

      // Draw seas/oceans/straits overlays above bathymetry glow & beneath land
      drawPhys(physUnder);

      if (terr && tcv) {
        // Clip GPU shaded relief strictly to exact vector land polygons — zero
        // coastal bleed, razor-sharp fjords and islands at every zoom level.
        ctx.save();
        ctx.clip(allLand);
        ctx.drawImage(tcv, 0, 0, s.w, s.h);
        // Coloured countries tint the terrain while preserving hillshade detail
        ctx.globalAlpha = 0.54;
        for (const [f, p] of groups.slice(1)) {
          ctx.fillStyle = f;
          ctx.fill(p);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
      } else {
        for (const [f, p] of groups) {
          ctx.fillStyle = f;
          ctx.fill(p);
        }
        if (sc.relief) drawRelief(ctx, shapePath, sh);
      }

      ctx.lineJoin = 'round';
      if (sc.borders !== false) {
        ctx.strokeStyle = terr ? C.tBorder : C.border;
        ctx.lineWidth = s.zoom > 3 ? 0.85 : 0.58;
        for (const o of outlines) ctx.stroke(o);
      }

      // Refined, softer coastline edge clipped strictly to the sea side (never borders)
      if (sea) {
        ctx.save();
        ctx.clip(sea, 'evenodd');
        ctx.strokeStyle = terr ? C.tCoast : C.coast;
        ctx.lineWidth = s.zoom > 3 ? 1.1 : 0.85;
        for (const o of outlines) ctx.stroke(o);
        ctx.restore();
      } else if (sc.borders === false) {
        ctx.strokeStyle = terr ? C.tCoast : C.coast;
        ctx.lineWidth = 0.7;
        for (const o of outlines) ctx.stroke(o);
      }

      if (sc.countryStroke) {
        const byStroke = new Map<string, Geo[]>();
        for (const [id] of sh.countries) {
          const stc = sc.countryStroke(id);
          if (!stc) continue;
          const g = cshape(id)!;
          const arr = byStroke.get(stc);
          if (arr) arr.push(g);
          else byStroke.set(stc, [g]);
        }
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.lineWidth = s.zoom > 3 ? 2.4 : 1.8;
        for (const [stc, list] of byStroke) {
          const [sf, sl] = shapePath(list, true);
          ctx.strokeStyle = stc;
          ctx.stroke(sl ?? sf);
        }
      }

      // Load high-detail lakes & province lines when zoomed in
      if (s.zoom >= 1.4 && kind !== 'azimuthal' && detail.current === null) {
        detail.current = 'loading';
        loadDetail()
          .then((d) => {
            prepack([...d.adm1, ...d.lakes]);
            detail.current = d;
            schedule();
          })
          .catch(() => (detail.current = null));
      }
      const det = detail.current;
      const hasDet = det && det !== 'loading';
      if (hasDet && sc.adm1 && s.zoom >= 2.2) {
        const L = new Path2D();
        if (gf) for (const g of det.adm1) gf.add(g, null, L);
        else {
          const pp = geoPath(proj, L as unknown as CanvasRenderingContext2D);
          for (const g of det.adm1) pp(g);
        }
        ctx.strokeStyle = terr ? 'rgba(95,78,52,0.45)' : 'rgba(140,120,90,0.48)';
        ctx.lineWidth = s.zoom > 6 ? 0.95 : 0.7;
        ctx.setLineDash([4, 3]);
        ctx.stroke(L);
        ctx.setLineDash([]);
      }

      // Always draw crisp, darker lakes at every zoom (major lakes globally; all
      // 854 lakes once zoomed in) so lakes always read clearly as water.
      if (kind !== 'azimuthal') {
        const useDetLakes = s.zoom >= 1.4 && hasDet && !(s.slow >= 3 && s.dragging);
        const lakeList = useDetLakes ? det.lakes : getMajorLakes(sh);
        if (lakeList.length) {
          const [lf] = shapePath(lakeList);
          ctx.fillStyle = terr ? C.tLake : C.lake;
          ctx.fill(lf);
          ctx.strokeStyle = terr ? C.tLakeLine : C.coast;
          ctx.lineWidth = terr ? (s.zoom > 3 ? 0.8 : 0.55) : 0.55;
          ctx.stroke(lf);
        }
      }
    } else {
      drawPhys(physUnder);
    }
    drawPhys(physOver);

    for (const l of sc.lines ?? []) {
      ctx.beginPath();
      path({ type: 'LineString', coordinates: l.coords });
      ctx.strokeStyle = l.color;
      ctx.lineWidth = l.width ?? 2.5;
      ctx.setLineDash(l.dash ?? []);
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const visible = (p: LonLat) => !globe || geoDistance(p, s.center) < Math.PI / 2 - 0.02;
    for (const c of sc.circles ?? []) {
      ctx.beginPath();
      if (c.px) {
        // a ring that keeps its size on screen, so small things stay easy to find at any zoom
        if (!visible(c.at)) continue;
        const xy = proj(c.at);
        if (!xy) continue;
        const kmPx = (r * c.km) / 6371;
        ctx.arc(xy[0], xy[1], Math.max(c.px, kmPx), 0, Math.PI * 2);
      } else path(geoCircleAt(c.at, c.km));
      ctx.strokeStyle = c.color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // sphere rim and soft directional light for tactile 3D depth
    if (globe) {
      const [cx, cy] = proj.translate();
      const g = ctx.createRadialGradient(cx - r * 0.36, cy - r * 0.4, r * 0.06, cx, cy, r);
      g.addColorStop(0, 'rgba(255,255,255,0.22)');
      g.addColorStop(0.5, 'rgba(255,255,255,0)');
      g.addColorStop(0.84, 'rgba(22,56,88,0.05)');
      g.addColorStop(0.95, 'rgba(20,50,82,0.14)');
      g.addColorStop(1, 'rgba(18,46,76,0.23)');
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      // crisp inner Fresnel rim highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.44)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0, r - 0.7), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(24,62,92,0.26)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    for (const m of sc.markers ?? []) {
      if (!visible(m.at)) continue;
      const xy = proj(m.at);
      if (!xy) continue;
      ctx.beginPath();
      ctx.arc(xy[0], xy[1], Math.min(7, 2.2 + s.zoom * 1.3), 0, Math.PI * 2);
      ctx.fillStyle = m.fill;
      ctx.fill();
      ctx.strokeStyle = 'rgba(24,34,46,0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    for (const p of sc.pins ?? []) {
      if (!visible(p.at)) continue;
      const xy = proj(p.at);
      if (!xy) continue;
      drawPin(ctx, xy[0], xy[1], p);
    }
    // Labels are placed one by one; each takes the first spot near its point
    // that doesn't overlap a label already placed (or, failing that, the spot
    // that overlaps least), so names stay readable at any zoom.
    const placed: [number, number, number, number][] = [];
    const overlap = (b: [number, number, number, number]) => {
      let a = 0;
      for (const o of placed) {
        const w = Math.min(b[2], o[2]) - Math.max(b[0], o[0]), h = Math.min(b[3], o[3]) - Math.max(b[1], o[1]);
        if (w > 0 && h > 0) a += w * h;
      }
      return a;
    };
    for (const l of sc.labels ?? []) {
      if (!visible(l.at)) continue;
      const xy = proj(l.at);
      if (!xy) continue;
      const size = l.size ?? 15;
      ctx.font = `600 ${size}px 'Outfit Variable', Outfit, sans-serif`;
      const tw = ctx.measureText(l.text).width + 6, th = size + 4;
      let best: [number, number] = [xy[0], xy[1]], bestA = Infinity;
      for (const [dx, dy] of LABEL_SPOTS) {
        const x = xy[0] + dx * (tw / 2 + 4), y = xy[1] + dy * th;
        const a = overlap([x - tw / 2, y - th / 2, x + tw / 2, y + th / 2]);
        if (a < bestA) {
          bestA = a;
          best = [x, y];
          if (a === 0) break;
        }
      }
      placed.push([best[0] - tw / 2, best[1] - th / 2, best[0] + tw / 2, best[1] + th / 2]);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineJoin = 'round';
      ctx.strokeText(l.text, best[0], best[1]);
      ctx.fillStyle = l.color ?? '#18222E';
      ctx.fillText(l.text, best[0], best[1]);
    }
  };

  const schedule = () => {
    const s = st.current;
    if (s.raf) return;
    s.raf = requestAnimationFrame(() => {
      s.raf = 0;
      draw();
    });
  };

  const clampZoom = (z: number) => Math.max(props.current.minZoom, Math.min(props.current.maxZoom, z));

  const flyTo = (c: LonLat, z?: number, ms = 750) => {
    const s = st.current;
    const from = s.center, z0 = s.zoom, z1 = clampZoom(z ?? s.zoom);
    const interp = geoInterpolate(from, c);
    const t0 = performance.now();
    const id = ++s.anim;
    const step = () => {
      if (id !== s.anim) return;
      const t = Math.min(1, (performance.now() - t0) / ms);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      s.center = interp(e) as LonLat;
      // zoom out a little in the middle of long flights
      const far = geoDistance(from, c);
      const dip = Math.sin(Math.PI * e) * Math.min(0.6, far / 2);
      s.zoom = Math.exp(Math.log(z0) + (Math.log(z1) - Math.log(z0)) * e) * (1 - dip * 0.5);
      if (s.zoom < props.current.minZoom) s.zoom = props.current.minZoom;
      s.moving = t < 1;
      draw();
      if (t < 1) requestAnimationFrame(step);
      else maybeHi();
    };
    if (ms <= 0) {
      s.center = c;
      s.zoom = z1;
      draw();
      maybeHi();
    } else requestAnimationFrame(step);
  };

  /** The zoom at which a box fills the map, measured with the real projection. */
  const fitZoom = (c: LonLat, b: [number, number, number, number]): number | null => {
    const s = st.current;
    if (!s.w || !s.h) return null;
    const keep = { center: s.center, zoom: s.zoom };
    s.center = c;
    s.zoom = 1;
    const p = makeProj();
    s.center = keep.center;
    s.zoom = keep.zoom;
    const [tx, ty] = p.translate();
    let dx = 0;
    let dy = 0;
    const N = 12;
    for (let i = 0; i <= N; i++) {
      for (const [x, y] of [
        [b[0] + ((b[2] - b[0]) * i) / N, b[1]],
        [b[0] + ((b[2] - b[0]) * i) / N, b[3]],
        [b[0], b[1] + ((b[3] - b[1]) * i) / N],
        [b[2], b[1] + ((b[3] - b[1]) * i) / N],
      ]) {
        const q = p([x, y]);
        if (!q) return null;
        dx = Math.max(dx, Math.abs(q[0] - tx));
        dy = Math.max(dy, Math.abs(q[1] - ty));
      }
    }
    if (dx < 1e-6 && dy < 1e-6) return null;
    return Math.min((s.w * 0.46) / Math.max(dx, 1e-6), (s.h * 0.46) / Math.max(dy, 1e-6));
  };

  const fitBox = (b: [number, number, number, number], ms = 750) => {
    const lat = (b[1] + b[3]) / 2;
    let lon = (b[0] + b[2]) / 2;
    let wdeg = b[2] - b[0];
    if (wdeg > 180) {
      // crosses the antimeridian
      wdeg = 360 - wdeg;
      lon = lon + 180;
    }
    const ext = Math.max(wdeg * Math.cos((lat * Math.PI) / 180), b[3] - b[1], 3) / 2;
    const k = props.current.projection === 'flat' ? 120 : 46;
    const c: LonLat = [((lon + 540) % 360) - 180, lat];
    flyTo(c, clampZoom(Math.min(fitZoom(c, [lon - wdeg / 2, b[1], lon + wdeg / 2, b[3]]) ?? k / ext, 30)), ms);
  };

  const maybeHi = () => {
    const s = st.current;
    if (s.moving) {
      s.moving = false;
      schedule();
    }
    if (!s.hi) {
      loadHiCountries().then((m) => {
        if (!s.hi) prepack(m.values());
        s.hi = m;
        schedule();
      });
    }
  };

  const fitPoints = (a: LonLat, b: LonLat, ms = 750) => {
    const mid = geoInterpolate(a, b)(0.5) as LonLat;
    const half = Math.max(geoDistance(a, b) / 2, 0.03);
    if (props.current.projection === 'globe') {
      flyTo(mid, clampZoom(Math.min(0.8 / Math.sin(Math.min(half, 1.4)), 30)), ms);
      return;
    }
    let dl = b[0] - a[0];
    if (dl > 180) dl -= 360;
    if (dl < -180) dl += 360;
    const w = Math.abs(dl) / 2 + 2, h = Math.abs(a[1] - b[1]) / 2 + 2;
    fitBox([mid[0] - w, Math.max(-85, mid[1] - h), mid[0] + w, Math.min(85, mid[1] + h)], ms);
  };

  const aim = () => {
    const s = st.current;
    const proj = makeProj();
    return { at: s.center, hit: hitAt.current?.(s.center, s.w / 2, s.h / 2, proj) };
  };
  useImperativeHandle(ref, () => ({ flyTo, fitBox, fitPoints, view: () => ({ center: st.current.center, zoom: st.current.zoom }), aim }));

  // redraw on scene or projection change
  const mapStyle = useSettings().mapStyle;
  useEffect(() => {
    schedule();
  }, [scene, projection, shapes, mapStyle]);

  // redraw when close-up relief arrives
  useEffect(() => {
    const off = onDetail(schedule);
    return () => {
      off();
    };
  }, []);

  useEffect(() => {
    if (shapes) prepack([...shapes.countries.values(), ...shapes.neutral, ...shapes.depth, ...shapes.physical.values()]);
  }, [shapes]);

  // size
  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => {
      const s = st.current;
      const r = el.getBoundingClientRect();
      // A short map (keyboard up, a tall footer) still gets a good-sized globe;
      // its top and bottom can run off the edge, and it pans.
      const want = Math.min(r.width, Math.max(r.height, r.width * 0.9)) / 2;
      if (!s.base || Math.abs(r.width - s.w) > 1 || want > s.base + 40) s.base = want;
      s.w = r.width;
      s.h = r.height;
      s.dpr = Math.min(2, window.devicePixelRatio || 1);
      const cv = canvas.current!;
      cv.width = Math.round(r.width * s.dpr);
      cv.height = Math.round(r.height * s.dpr);
      draw();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // gestures
  useEffect(() => {
    const el = canvas.current!;
    const pts = new Map<number, { x: number; y: number }>();
    let start: { x: number; y: number; t: number } | null = null;
    let moved = false;
    let pinch: { d: number; z: number; mx: number; my: number } | null = null;
    let last = { x: 0, y: 0, t: 0 };
    let wheelTimer = 0;

    const degPerPx = () => {
      const p = makeProj();
      return DEG / p.scale();
    };

    const panBy = (dx: number, dy: number) => {
      const s = st.current;
      const k = degPerPx();
      const lat0 = s.center[1];
      const coslat = Math.max(props.current.projection === 'globe' ? 0.25 : 0.3, Math.cos((lat0 * Math.PI) / 180));
      s.center = [((s.center[0] - (dx * k) / coslat + 540) % 360) - 180, Math.max(-85, Math.min(85, lat0 + dy * k))];
    };

    const down = (e: PointerEvent) => {
      // A primary pointer starts a fresh gesture, so drop any pointer whose
      // release we never heard about (it would otherwise look like a pinch).
      if (e.isPrimary) {
        pts.clear();
        pinch = null;
      }
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* capture is a nicety */
      }
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      st.current.anim++;
      st.current.vel = [0, 0];
      st.current.moving = false;
      if (pts.size === 1) {
        start = { x: e.clientX, y: e.clientY, t: performance.now() };
        last = { x: e.clientX, y: e.clientY, t: performance.now() };
        moved = false;
      } else if (pts.size === 2 && props.current.interactive) {
        const [a, b] = [...pts.values()];
        pinch = {
          d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
          z: st.current.zoom,
          mx: (a.x + b.x) / 2,
          my: (a.y + b.y) / 2,
        };
        moved = true;
      }
    };
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId)!;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const s = st.current;
      if (!props.current.interactive) {
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) moved = true;
        return;
      }
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (d > 0) s.zoom = clampZoom((pinch.z * d) / pinch.d);
        panBy(mx - pinch.mx, my - pinch.my);
        pinch.mx = mx;
        pinch.my = my;
        s.dragging = true;
        schedule();
        return;
      }
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 7) moved = true;
      if (!moved) return;
      s.dragging = true;
      panBy(dx, dy);
      const now = performance.now();
      const dt = Math.max(1, now - last.t);
      s.vel = [(e.clientX - last.x) / dt, (e.clientY - last.y) / dt];
      last = { x: e.clientX, y: e.clientY, t: now };
      schedule();
    };
    const up = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId);
      const s = st.current;
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) {
        s.dragging = false;
        if (!moved && start && performance.now() - start.t < 600) tap(e);
        else if (moved && props.current.interactive) {
          // a little momentum
          let [vx, vy] = s.vel;
          if (performance.now() - last.t > 80) vx = vy = 0;
          const id = ++s.anim;
          const glide = () => {
            if (id !== s.anim) return;
            vx *= 0.92;
            vy *= 0.92;
            if (Math.hypot(vx, vy) < 0.02) {
              s.moving = false;
              draw();
              maybeHi();
              return;
            }
            s.moving = true;
            panBy(vx * 16, vy * 16);
            draw();
            requestAnimationFrame(glide);
          };
          requestAnimationFrame(glide);
        }
        start = null;
      }
    };
    const tap = (e: PointerEvent) => {
      const cb = props.current.onTap;
      if (!cb) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const proj = makeProj();
      const p = proj.invert?.([x, y]) as LonLat | null;
      if (!p || isNaN(p[0])) return;
      if (props.current.projection === 'globe' && geoDistance(p, st.current.center) > Math.PI / 2) return;
      cb(p, hitTest(p, x, y, proj));
    };
    const dblclick = (e: MouseEvent) => {
      if (!props.current.interactive) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const proj = makeProj();
      const p = proj.invert?.([x, y]) as LonLat | null;
      if (!p || isNaN(p[0])) return;
      if (props.current.projection === 'globe' && geoDistance(p, st.current.center) > Math.PI / 2) return;
      flyTo(p, clampZoom(st.current.zoom * 1.9), 360);
    };
    hitAt.current = (p, x, y, proj) => hitTest(p, x, y, proj);
    const hitTest = (p: LonLat, x: number, y: number, proj: GeoProjection): string | undefined => {
      const sh = props.current.shapes;
      if (!sh) return;
      const h = props.current.hit;
      // small markers first
      let best: string | undefined, bd = 13;
      for (const m of props.current.scene.markers ?? []) {
        const xy = proj(m.at);
        if (!xy) continue;
        const d = Math.hypot(xy[0] - x, xy[1] - y);
        if (d < bd) {
          bd = d;
          best = m.id;
        }
      }
      if (best) return best;
      if (h === 'countries') {
        for (const [id, g] of sh.countries) if (inBox(g, p) && geoContains(g, p)) return id;
        return;
      }
      for (const id of h) {
        const g = sh.physical.get(id);
        if (g && g.geometry.type.includes('Polygon') && geoContains(g, p)) return id;
      }
      return;
    };
    const wheel = (e: WheelEvent) => {
      if (!props.current.interactive) return;
      e.preventDefault();
      const s = st.current;
      s.anim++;
      s.zoom = clampZoom(s.zoom * Math.exp(-e.deltaY * 0.0015));
      schedule();
      clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(maybeHi, 200);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('dblclick', dblclick);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      clearTimeout(wheelTimer);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('lostpointercapture', up);
      el.removeEventListener('dblclick', dblclick);
      el.removeEventListener('wheel', wheel);
    };
  }, []);

  useEffect(() => {
    maybeHi();
  }, []);

  return (
    <div ref={wrap} className={'mapwrap ' + (className ?? '')} role="img" aria-label={ariaLabel ?? 'Map'}>
      <canvas ref={canvas} />
    </div>
  );
});

const boxCache = new WeakMap<Geo, [number, number, number, number]>();
function inBox(g: Geo, p: LonLat) {
  let b = boxCache.get(g);
  if (!b) {
    let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
    const walk = (c: unknown): void => {
      if (typeof (c as number[])[0] === 'number') {
        const [x, y] = c as number[];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      } else (c as unknown[]).forEach(walk);
    };
    if (g.geometry.type !== 'GeometryCollection') walk(g.geometry.coordinates);
    b = [x0 - 0.5, y0 - 0.5, x1 + 0.5, y1 + 0.5];
    boxCache.set(g, b);
  }
  return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
}

function geoCircleAt(at: LonLat, kmR: number) {
  const steps = 72;
  const coords: LonLat[] = [];
  const d = kmR / 6371;
  const lat1 = (at[1] * Math.PI) / 180, lon1 = (at[0] * Math.PI) / 180;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(t));
    const lon2 = lon1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    coords.push([(lon2 * 180) / Math.PI, (lat2 * 180) / Math.PI]);
  }
  return { type: 'LineString' as const, coordinates: coords };
}

function drawRelief(ctx: CanvasRenderingContext2D, shapePath: (l: Iterable<Geo>, line?: boolean) => [Path2D, Path2D | null], sh: Shapes) {
  const ranges: Geo[] = [];
  for (const [id, g] of sh.physical) if (id.startsWith('rg:')) ranges.push(g);
  const [f, l] = shapePath(ranges, true);
  ctx.fillStyle = C.relief;
  ctx.fill(f);
  ctx.strokeStyle = 'rgba(140,110,70,0.18)';
  ctx.lineWidth = 0.8;
  ctx.stroke(l ?? f);
}

let geoMs = 0;
/** spots to try for a label, in half-widths across and line heights down */
const LABEL_SPOTS: [number, number][] = [
  [0, 0], [0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1], [0, -2], [0, 2], [2, 0], [-2, 0], [0, -3], [0, 3],
];

const perfOverlay = typeof location !== 'undefined' && location.search.includes('perf');

function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, p: Pin) {
  const col = p.color ?? '#D9732B';
  ctx.save();
  if (p.kind === 'peak') {
    ctx.beginPath();
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x + 7.5, y + 5);
    ctx.lineTo(x - 7.5, y + 5);
    ctx.closePath();
    ctx.shadowColor = 'rgba(24,34,46,0.3)';
    ctx.shadowBlur = 4;
    ctx.fillStyle = col;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  } else if (p.kind === 'dot' || p.kind === 'ring' || p.kind === 'star') {
    ctx.beginPath();
    ctx.arc(x, y, p.kind === 'ring' ? 9 : 6.5, 0, Math.PI * 2);
    if (p.kind === 'ring') {
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(24,34,46,0.3)';
      ctx.shadowBlur = 4;
      ctx.fillStyle = col;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
  } else {
    ctx.translate(x, y);
    ctx.shadowColor = 'rgba(24,34,46,0.3)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-3, -8, -10, -12, -10, -21);
    ctx.arc(0, -21, 10, Math.PI, 0);
    ctx.bezierCurveTo(10, -12, 3, -8, 0, 0);
    ctx.fillStyle = col;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(0, -21, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }
  if (p.label) {
    ctx.restore();
    ctx.save();
    ctx.font = `600 15px 'Outfit Variable', Outfit, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineJoin = 'round';
    const ty = p.kind === 'pin' || !p.kind ? y - 38 : y - 14;
    ctx.strokeText(p.label, x, ty);
    ctx.fillStyle = '#18222E';
    ctx.fillText(p.label, x, ty);
  }
  ctx.restore();
}

function drawAir(ctx: CanvasRenderingContext2D, proj: GeoProjection, r: number) {
  const [cx, cy] = proj.translate();
  // a thin pale atmosphere around the globe
  const air = ctx.createRadialGradient(cx, cy, r * 0.97, cx, cy, r * 1.09);
  air.addColorStop(0, 'rgba(150,195,222,0.45)');
  air.addColorStop(1, 'rgba(150,195,222,0)');
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.09, 0, Math.PI * 2);
  ctx.fillStyle = air;
  ctx.fill();
}
