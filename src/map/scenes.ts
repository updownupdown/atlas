import type { AtlasData } from '../data/atlas';
import { items, type Item, type SetKey } from '../data/sets';
import { mastery, type Mastery } from '../store/progress';
import type { PhysicalDraw, Pin, Scene } from './MapView';

export const M_HEX: Record<Mastery, string> = {
  unseen: '#E8E2D4',
  learning: '#F2C46D',
  known: '#86C5B6',
  mastered: '#2B7A86',
};

export function alpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export const HI = '#D9732B';
export const GOOD = '#2B7A86';
export const BAD = '#B4463A';

/** Part of a scene that shows one item in a colour. */
export function highlight(it: Item, colour = HI, opts: { label?: boolean; fillAlpha?: number } = {}): Partial<Scene> {
  const label = opts.label ? it.name : undefined;
  if (it.set === 'capitals' || it.shape === 'point') {
    return { pins: [{ at: it.at, color: colour, kind: 'pin', label }] };
  }
  if (it.shape === 'country') {
    // A country too small to see at world scale also gets a ring, so the eye can find it.
    const s: Partial<Scene> = { countryFill: (id) => (id === it.id ? colour : undefined) };
    if (it.size < 80) s.circles = [{ at: it.at, km: 140, color: colour }];
    if (label) s.labels = [{ at: it.at, text: label }];
    return s;
  }
  const d: PhysicalDraw =
    it.shape === 'line'
      ? { id: it.id, stroke: colour, width: 4 }
      : it.set === 'straits'
        ? { id: it.id, fill: colour, stroke: colour, width: 6 }
        : { id: it.id, fill: alpha(colour, opts.fillAlpha ?? 0.55), stroke: colour, width: 2 };
  const s: Partial<Scene> = { physical: [d] };
  if (it.set === 'straits') s.circles = [{ at: it.at, km: 90, px: 16, color: colour }];
  if (label) s.labels = [{ at: it.at, text: label }];
  return s;
}

export function merge(...parts: Partial<Scene>[]): Scene {
  const out: Scene = { land: true, depth: true };
  const fills: ((id: string) => string | undefined)[] = [];
  const strokes: ((id: string) => string | undefined)[] = [];
  for (const p of parts) {
    for (const [k, v] of Object.entries(p)) {
      if (v === undefined) continue;
      if (k === 'countryFill') fills.push(v as (id: string) => string | undefined);
      else if (k === 'countryStroke') strokes.push(v as (id: string) => string | undefined);
      else if (Array.isArray(v)) (out as Record<string, unknown>)[k] = [...(((out as Record<string, unknown>)[k] as unknown[]) ?? []), ...v];
      else (out as Record<string, unknown>)[k] = v;
    }
  }
  if (fills.length)
    out.countryFill = (id) => {
      for (let i = fills.length - 1; i >= 0; i--) {
        const c = fills[i](id);
        if (c) return c;
      }
      return undefined;
    };
  if (strokes.length)
    out.countryStroke = (id) => {
      for (let i = strokes.length - 1; i >= 0; i--) {
        const c = strokes[i](id);
        if (c) return c;
      }
      return undefined;
    };
  return out;
}

/** The home globe for one layer, coloured by how well each item is known. */
export function layerScene(data: AtlasData, set: SetKey, territories: boolean): Scene {
  const list = items(data, set, territories);
  const m = new Map(list.map((it) => [it.id, mastery(it.key)]));
  if (set === 'countries' || set === 'flags' || set === 'capitals') {
    return {
      borders: true,
      countryFill: (id) => {
        const s = m.get(id);
        return s && s !== 'unseen' ? M_HEX[s] : undefined;
      },
      markers: data.countries
        .filter((c) => c.size < 75 && m.has(c.id))
        .map((c) => ({ id: c.id, at: c.at, fill: m.get(c.id) === 'unseen' ? '#FFFFFF' : M_HEX[m.get(c.id)!] })),
      pins: set === 'capitals' ? list.filter((it) => m.get(it.id) !== 'unseen').map((it): Pin => ({ at: it.at, kind: 'dot', color: '#18222E' })) : undefined,
    };
  }
  if (set === 'cities' || set === 'peaks') {
    const peak = set === 'peaks';
    return {
      borders: !peak,
      relief: peak,
      pins: list.map((it): Pin => ({ at: it.at, kind: peak ? 'peak' : 'dot', color: m.get(it.id) === 'unseen' ? (peak ? '#8A6A43' : '#B9B0A0') : M_HEX[m.get(it.id)!] })),
    };
  }
  const water = set === 'seas' || set === 'lakes' || set === 'straits';
  const physical: PhysicalDraw[] = list.map((it) => {
    const s = m.get(it.id)!;
    // Water shapes sit on a richer darker sea, so unseen ones get a deeper translucent tint with a soft light edge.
    const col = s === 'unseen' ? (water ? '#18496B' : '#B9AD97') : M_HEX[s];
    if (it.shape === 'line') return { id: it.id, stroke: s === 'unseen' ? '#2E74A6' : col, width: s === 'unseen' ? 2.1 : 3 };
    if (set === 'straits') {
      return {
        id: it.id,
        fill: s === 'unseen' ? alpha(col, 0.42) : col,
        stroke: s === 'unseen' ? 'rgba(220,239,249,0.78)' : col,
        width: s === 'unseen' ? 1.5 : 7,
      };
    }
    if (water) {
      const fillA = s === 'unseen' ? 0.18 : s === 'mastered' ? 0.78 : 0.68;
      const stroke = s === 'unseen' ? 'rgba(222,242,252,0.48)' : s === 'mastered' ? 'rgba(214,242,242,0.85)' : alpha(col, 1);
      return { id: it.id, fill: alpha(col, fillA), stroke, width: s === 'unseen' ? 1.15 : 1.8 };
    }
    return { id: it.id, fill: alpha(col, s === 'unseen' ? 0.25 : 0.6), stroke: alpha(col, 0.9), width: 1 };
  });
  // Straits are small, so a delicate ring around each one helps the eye find it.
  const circles = set === 'straits' ? list.map((it) => ({ at: it.at, km: 60, px: 13, color: m.get(it.id) === 'unseen' ? 'rgba(228,244,252,0.78)' : M_HEX[m.get(it.id)!] })) : undefined;
  return { borders: set === 'provinces', relief: set === 'ranges', physical, circles };
}
