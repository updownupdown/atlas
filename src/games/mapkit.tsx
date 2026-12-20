import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type React from 'react';
import { MapView, type MapHandle, type ProjectionKind, type Scene } from '../map/MapView';
import { Icon } from '../ui/Icon';
import type { AtlasData, LonLat, Shapes } from '../data/atlas';
import type { Item } from '../data/sets';
import { distToShape } from '../map/geo';
import { getSettings } from '../store/settings';

/** A game map with zoom buttons that starts framed on a box. */
export const GameMap = forwardRef<
  MapHandle,
  {
    scene: Scene;
    onTap?: (p: LonLat, hit: string | undefined) => void;
    box?: [number, number, number, number] | null;
    projection?: ProjectionKind;
    center?: LonLat;
    zoom?: number;
    controls?: boolean;
    interactive?: boolean;
    azKm?: number;
    label?: string;
    style?: React.CSSProperties;
    /** drawn over the map, centred */
    overlay?: React.ReactNode;
    onView?: (center: LonLat, zoom: number) => void;
  }
>(function GameMap({ scene, onTap, box, projection, center, zoom, controls = true, interactive = true, azKm, label, style, overlay, onView }, ref) {
  const m = useRef<MapHandle>(null);
  useImperativeHandle(ref, () => m.current!);
  useEffect(() => {
    if (box) setTimeout(() => m.current?.fitBox(box, 0), 30);
  }, []);
  const proj = projection ?? getSettings().view;
  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', ...style }}>
      <MapView ref={m} scene={scene} onTap={onTap} projection={proj} center={center ?? [10, 25]} zoom={zoom ?? (proj === 'flat' ? 1 : 0.95)} interactive={interactive} azKm={azKm} ariaLabel={label} onView={onView} />
      {overlay}
      {controls && interactive && (
        <div className="mapctl">
          <button className="iconbtn" aria-label="Zoom in" onClick={() => { const v = m.current!.view(); m.current!.flyTo(v.center, v.zoom * 1.8, 300); }}>
            <Icon name="plus" />
          </button>
          <button className="iconbtn" aria-label="Zoom out" onClick={() => { const v = m.current!.view(); m.current!.flyTo(v.center, v.zoom / 1.8, 300); }}>
            <Icon name="minus" />
          </button>
        </div>
      )}
    </div>
  );
});

export const REGION_BOX: Record<string, [number, number, number, number]> = {
  Europe: [-24, 35, 42, 70],
  Africa: [-18, -35, 52, 37],
  Americas: [-168, -55, -35, 72],
  Asia: [26, -10, 146, 55],
  Oceania: [112, -47, 182, 2],
};

export function unionBox(list: { bbox?: [number, number, number, number]; at: LonLat }[]): [number, number, number, number] | null {
  if (!list.length) return null;
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  for (const it of list) {
    const b = it.bbox ?? [it.at[0], it.at[1], it.at[0], it.at[1]];
    x0 = Math.min(x0, b[0]);
    y0 = Math.min(y0, b[1]);
    x1 = Math.max(x1, b[2]);
    y1 = Math.max(y1, b[3]);
  }
  // a box wider than half the world is better shown whole
  if (x1 - x0 > 200) return null;
  return [x0, y0, x1, y1];
}

export function itemBox(it: Item, padKm = 300): [number, number, number, number] {
  const b = it.bbox ?? [it.at[0], it.at[1], it.at[0], it.at[1]];
  const pad = padKm / 111;
  const w = b[2] - b[0] > 200 ? null : b;
  if (!w) return [it.at[0] - 20, it.at[1] - 15, it.at[0] + 20, it.at[1] + 15];
  return [w[0] - pad, Math.max(-85, w[1] - pad), w[2] + pad, Math.min(85, w[3] + pad)];
}

export function pointGeo(at: LonLat) {
  return { type: 'Feature' as const, properties: { id: '' }, geometry: { type: 'Point' as const, coordinates: at } };
}

/** Distance in km from a tap to an item's shape (0 inside it). */
export function distToItem(p: LonLat, it: Item, shapes: Shapes | null): number {
  if (it.set === 'capitals' || it.shape === 'point') return distToShape(p, pointGeo(it.at));
  const g = it.shape === 'country' ? shapes?.countries.get(it.id) : shapes?.physical.get(it.id);
  if (!g) return distToShape(p, pointGeo(it.at));
  return distToShape(p, g);
}

/** Work out which item of the pool a tap meant. */
export function resolveTap(p: LonLat, hit: string | undefined, pool: Item[], shapes: Shapes | null, zoom: number): { it: Item | null; d: number } {
  const countryish = pool[0]?.shape === 'country' && pool[0].set !== 'capitals';
  if (countryish) {
    if (hit) {
      const it = pool.find((x) => x.id === hit);
      if (it) return { it, d: 0 };
    }
  }
  const tol = Math.max(25, 420 / Math.max(zoom, 0.5));
  let best: Item | null = null;
  let bd = Infinity;
  for (const it of pool) {
    const d = distToItem(p, it, shapes);
    if (d < bd) {
      bd = d;
      best = it;
    }
  }
  return bd <= tol ? { it: best, d: bd } : { it: null, d: bd };
}

/** Faint outlines of every item, so the player can see what can be tapped. */
export function poolScene(pool: Item[], data: AtlasData, colourOf: (it: Item) => string | undefined, scoped = false): Partial<Scene> {
  const s0 = pool[0];
  if (!s0) return {};
  if (s0.shape === 'country' && s0.set !== 'capitals') {
    const m = new Map(pool.map((it) => [it.id, it]));
    return {
      borders: true,
      countryFill: (id) => {
        const it = m.get(id);
        return it ? colourOf(it) : scoped ? '#ECE7DC' : undefined;
      },
      markers: data.countries.filter((c) => c.size < 75 && m.has(c.id)).map((c) => ({ id: c.id, at: c.at, fill: colourOf(m.get(c.id)!) ?? '#FBFAF6' })),
    };
  }
  if (s0.set === 'capitals' || s0.shape === 'point') {
    return { borders: true, pins: pool.map((it) => ({ at: it.at, kind: 'dot' as const, color: colourOf(it) ?? '#7C8794' })) };
  }
  const water = s0.set === 'seas' || s0.set === 'lakes' || s0.set === 'straits';
  return {
    borders: s0.set === 'provinces',
    relief: s0.set === 'ranges',
    physical: pool.map((it) => {
      const c = colourOf(it);
      const base = water ? '#8FB0C4' : '#B3A68E';
      if (it.shape === 'line') return { id: it.id, stroke: c ?? base, width: c ? 4 : 2.5 };
      if (it.set === 'straits') return { id: it.id, fill: c ?? base, stroke: c ?? base, width: 6 };
      return { id: it.id, fill: c ? c + 'CC' : base + '30', stroke: c ?? base, width: c ? 2 : 1 };
    }),
    circles: s0.set === 'straits' ? pool.map((it) => ({ at: it.at, km: 70, color: colourOf(it) ?? '#8FB0C4' })) : undefined,
  };
}

/** A crosshair in the middle of the map: two thin lines. The pin goes where they cross. */
export function Crosshair() {
  return (
    <div className="crosshair" aria-hidden="true">
      <svg viewBox="0 0 28 28" width="28" height="28">
        <path d="M14 2v24M2 14h24" stroke="#fff" strokeWidth="3" strokeOpacity="0.85" />
        <path d="M14 2v24M2 14h24" stroke="#18222E" strokeWidth="1.25" />
      </svg>
    </div>
  );
}

/** Soft blue for what sits under the crosshair. */
export const AIM_FILL = 'rgba(31,95,139,0.26)';
export const AIM_LINE = '#1F5F8B';

/** The part of a scene that marks what is under the crosshair, without naming it. */
export function aimPart(it: Item): Partial<Scene> {
  if (it.shape === 'country' && it.set !== 'capitals')
    return {
      countryFill: (id) => (id === it.id ? AIM_FILL : undefined),
      countryStroke: (id) => (id === it.id ? AIM_LINE : undefined),
    };
  if (it.set === 'capitals' || it.shape === 'point') return { pins: [{ at: it.at, color: AIM_LINE, kind: 'ring' }] };
  if (it.shape === 'line') return { physical: [{ id: it.id, stroke: AIM_LINE, width: 4 }] };
  return { physical: [{ id: it.id, fill: AIM_FILL, stroke: AIM_LINE, width: it.set === 'straits' ? 6 : 2 }] };
}

/** Shades and outlines the country under the crosshair. */
export function aimCountry(id: string | undefined): Partial<Scene> {
  return id
    ? {
        countryFill: (c) => (c === id ? AIM_FILL : undefined),
        countryStroke: (c) => (c === id ? AIM_LINE : undefined),
      }
    : {};
}

/**
 * Follows what is under the crosshair as the map moves. compute turns the map's
 * middle point into a key (a country id, an item key); the game only re-renders
 * when that key changes.
 */
export function useAim(map: React.RefObject<MapHandle | null>, compute: (a: { at: LonLat; hit: string | undefined; zoom: number }) => string | undefined, active = true) {
  const [k, setK] = useState<string | undefined>();
  const fn = useRef(compute);
  fn.current = compute;
  const on = useRef(active);
  on.current = active;
  const onView = useCallback(() => {
    const m = map.current;
    if (!m || !on.current) return;
    const a = m.aim();
    setK(fn.current({ ...a, zoom: m.view().zoom }));
  }, [map]);
  useEffect(() => {
    if (active) onView();
  }, [active, onView]);
  return [active ? k : undefined, onView] as const;
}
