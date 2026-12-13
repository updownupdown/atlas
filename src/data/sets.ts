import type { AtlasData, Country, LonLat, Place } from './atlas';

/** A thing you can learn: a country, a sea, a river, a city... */
export interface Item {
  key: string; // mastery key: set:id
  id: string; // shape id (country id or physical id)
  set: SetKey;
  name: string;
  alt: string[];
  at: LonLat;
  size: number;
  kind: string;
  bbox?: [number, number, number, number];
  shape: 'country' | 'area' | 'line' | 'point';
  country?: Country;
  place?: Place;
}

export type SetKey =
  | 'countries'
  | 'flags'
  | 'capitals'
  | 'seas'
  | 'straits'
  | 'rivers'
  | 'lakes'
  | 'ranges'
  | 'islands'
  | 'deserts'
  | 'cities'
  | 'provinces'
  | 'peaks';

export interface SetDef {
  key: SetKey;
  label: string;
  group: 'Human' | 'Physical' | 'Regional';
  colour: string;
  /** can it be found by tapping a shape on the map */
  tappable: boolean;
}

export const SETS: SetDef[] = [
  { key: 'countries', label: 'Countries', group: 'Human', colour: '#1F5F8B', tappable: true },
  { key: 'capitals', label: 'Capitals', group: 'Human', colour: '#1F5F8B', tappable: true },
  { key: 'flags', label: 'Flags', group: 'Human', colour: '#1F5F8B', tappable: true },
  { key: 'cities', label: 'Big cities', group: 'Human', colour: '#1F5F8B', tappable: false },
  { key: 'seas', label: 'Oceans & seas', group: 'Physical', colour: '#2F7FB0', tappable: true },
  { key: 'straits', label: 'Straits', group: 'Physical', colour: '#2F7FB0', tappable: true },
  { key: 'rivers', label: 'Rivers', group: 'Physical', colour: '#2F7FB0', tappable: false },
  { key: 'lakes', label: 'Lakes', group: 'Physical', colour: '#2F7FB0', tappable: true },
  { key: 'ranges', label: 'Mountain ranges', group: 'Physical', colour: '#8A6A43', tappable: true },
  { key: 'islands', label: 'Islands & peninsulas', group: 'Physical', colour: '#8A6A43', tappable: true },
  { key: 'deserts', label: 'Deserts & plains', group: 'Physical', colour: '#8A6A43', tappable: true },
  { key: 'provinces', label: 'Provinces & states', group: 'Regional', colour: '#1F5F8B', tappable: true },
  { key: 'peaks', label: 'Mountains', group: 'Physical', colour: '#8A6A43', tappable: false },
];

export const setDef = (k: SetKey) => SETS.find((s) => s.key === k)!;

const cache = new Map<string, Item[]>();

export function countryPool(data: AtlasData, territories: boolean) {
  return data.countries.filter((c) => c.main || territories);
}

export function items(data: AtlasData, set: SetKey, territories = false): Item[] {
  const ck = set + territories;
  const hit = cache.get(ck);
  if (hit) return hit;
  let out: Item[] = [];
  const fromCountry = (c: Country, name: string, alt: string[]): Item => ({
    key: `${set}:${c.id}`,
    id: c.id,
    set,
    name,
    alt,
    at: set === 'capitals' && c.capitalAt ? c.capitalAt : c.at,
    size: c.size,
    kind: set === 'capitals' ? 'Capital' : 'Country',
    bbox: c.bbox,
    shape: 'country',
    country: c,
  });
  if (set === 'countries' || set === 'flags') out = countryPool(data, territories).map((c) => fromCountry(c, c.name, [c.official, ...c.alt]));
  else if (set === 'capitals')
    out = countryPool(data, territories)
      .filter((c) => c.capital.length)
      .map((c) => fromCountry(c, c.capital[0], c.capital.slice(1)));
  else {
    const layers = set === 'seas' ? [...(data.layers.oceans ?? []), ...(data.layers.seas ?? [])] : (data.layers[set] ?? []);
    out = layers.map((p) => ({
      key: `${set}:${p.id}`,
      id: p.id,
      set,
      name: p.name,
      alt: p.alt ?? [],
      at: p.at,
      size: p.size,
      kind: p.kind,
      bbox: p.bbox,
      shape: set === 'rivers' ? 'line' : set === 'cities' || set === 'peaks' ? 'point' : 'area',
      place: p,
    }));
  }
  cache.set(ck, out);
  return out;
}
