import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { FeatureCollection, Geometry } from 'geojson';
import { useEffect, useState } from 'react';
import { loadShapes, type AtlasData, type Geo, type Place } from './atlas';
import type { Item, SetKey } from './sets';

/** One set of places in a pack, like "Lakes" in Canada. */
export interface PackSetMeta {
  key: string;
  label: string;
  /** the kind of place, which sets how it's drawn and scored */
  base: SetKey;
  icon: string;
  n: number;
}

export interface PackMeta {
  id: string;
  name: string;
  group: 'country' | 'closer' | 'world';
  /** west, south, east, north */
  box: [number, number, number, number];
  sets: PackSetMeta[];
  countries?: string[];
  within?: string;
  kb: number;
}

interface PackSetDoc {
  key: string;
  label: string;
  base: SetKey;
  icon: string;
  items: (Place | { id: string; country: true })[];
}

interface PackDoc {
  id: string;
  sets: PackSetDoc[];
  topo: Topology | null;
}

export const PACK_GROUPS: { key: PackMeta['group']; label: string; d: string }[] = [
  { key: 'country', label: 'Countries', d: 'States, cities, rivers and mountains of one country' },
  { key: 'closer', label: 'Closer looks', d: 'A region in more detail' },
  { key: 'world', label: 'Around the world', d: 'One kind of place, everywhere' },
];

/** A line about each pack, for its card. */
export const PACK_BLURB: Record<string, string> = {
  canada: 'Provinces, capitals, the Great Lakes and the Shield',
  usa: 'Fifty states, their capitals, rivers and ranges',
  mexico: 'States, cities and the Sierra Madre',
  brazil: 'States, the Amazon and its rivers',
  'uk-ireland': 'Nations, regions, counties and coasts',
  france: 'Regions, rivers and the Massif Central',
  germany: 'States, the Rhine and the Elbe',
  italy: 'Regions, lakes and the Apennines',
  india: 'States, the Ganges and the Deccan',
  china: 'Provinces, the Yangtze and the plateaus',
  japan: 'Prefectures, islands and peaks',
  australia: 'States, deserts and the Murray',
  ontario: 'Cities, lakes and rivers of Ontario',
  alps: 'Peaks, lakes and valleys of the Alps',
  caribbean: 'Islands, capitals and seas',
  pacific: 'Island nations across the Pacific',
  balkans: 'Countries, rivers and ranges of the Balkans',
  'east-africa': 'The great lakes of the Rift Valley',
  mountains: 'The highest peaks of every continent',
  islands: 'Big islands and island groups',
  rivers: 'The great rivers, continent by continent',
  seas: 'Seas, gulfs, straits and channels',
  deserts: 'Deserts, plains and plateaus',
  cities: 'The biggest cities on every continent',
};

/** Pack set icons, in the app's icon names. */
const ICON: Record<string, string> = { lake: 'water', peak: 'mountain', desert: 'dune', plain: 'map' };
export const packIcon = (i: string) => ICON[i] ?? i;

const BASE = import.meta.env.BASE_URL + 'data/packs/';
let indexP: Promise<PackMeta[]> | null = null;
let indexV: PackMeta[] | null = null;
const docs = new Map<string, PackDoc>();
const docP = new Map<string, Promise<PackDoc>>();

export function loadPackIndex() {
  return (indexP ??= fetch(BASE + 'index.json')
    .then((r) => {
      if (!r.ok) throw new Error('Could not load packs');
      return r.json() as Promise<PackMeta[]>;
    })
    .then((x) => (indexV = x)));
}

export function usePackIndex() {
  const [v, setV] = useState(indexV);
  useEffect(() => {
    if (!v) loadPackIndex().then(setV, () => setV([]));
  }, []);
  return v;
}

export const packMeta = (id: string) => indexV?.find((p) => p.id === id);

/** Loads a pack and adds its shapes to the map's shapes. */
export function loadPack(id: string): Promise<PackDoc> {
  let p = docP.get(id);
  if (!p) {
    p = Promise.all([
      fetch(BASE + id + '.json').then((r) => {
        if (!r.ok) throw new Error('Could not load the pack');
        return r.json() as Promise<PackDoc>;
      }),
      loadShapes(),
      loadPackIndex(),
    ]).then(([doc, shapes]) => {
      if (doc.topo)
        for (const layer of Object.keys(doc.topo.objects)) {
          const fc = feature(doc.topo, doc.topo.objects[layer] as GeometryCollection) as unknown as FeatureCollection<Geometry, { id: string }>;
          for (const f of fc.features as Geo[]) if (f.geometry) shapes.physical.set(f.properties.id, f);
        }
      docs.set(id, doc);
      return doc;
    });
    p.catch(() => docP.delete(id));
    docP.set(id, p);
  }
  return p;
}

export function usePack(id: string | undefined) {
  const [doc, setDoc] = useState(() => (id ? docs.get(id) ?? null : null));
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!id || doc?.id === id) return;
    loadPack(id).then(setDoc, () => setErr(true));
  }, [id]);
  return { doc: doc?.id === id ? doc : null, err };
}

export const packLoaded = (id: string) => docs.has(id);

const POINT: SetKey[] = ['cities', 'peaks', 'capitals'];
const itemCache = new Map<string, Item[]>();

/** The places in one set of a loaded pack, as items the games can use. */
export function packItems(data: AtlasData, id: string, setKey: string): Item[] {
  const ck = id + '/' + setKey;
  const hit = itemCache.get(ck);
  if (hit) return hit;
  const doc = docs.get(id);
  const s = doc?.sets.find((x) => x.key === setKey);
  if (!s) return [];
  const byId = new Map(data.countries.map((c) => [c.id, c]));
  const out: Item[] = [];
  for (const raw of s.items) {
    if ('country' in raw) {
      const c = byId.get(raw.id);
      if (!c) continue;
      out.push({ key: `countries:${c.id}`, id: c.id, set: 'countries', name: c.name, alt: [c.official, ...c.alt], at: c.at, size: c.size, kind: 'Country', bbox: c.bbox, shape: 'country', country: c });
      continue;
    }
    const p = raw as Place;
    out.push({
      key: `${s.base}:${p.id}`,
      id: p.id,
      set: s.base,
      name: p.name,
      alt: p.alt ?? [],
      at: p.at,
      size: p.size,
      kind: p.kind,
      bbox: p.bbox,
      shape: s.base === 'rivers' ? 'line' : POINT.includes(s.base) ? 'point' : 'area',
      place: p,
    });
  }
  itemCache.set(ck, out);
  return out;
}

/** Every item in a pack, for its mastery map and counts. */
export function allPackItems(data: AtlasData, id: string) {
  const doc = docs.get(id);
  return doc ? doc.sets.map((s) => ({ set: s, items: packItems(data, id, s.key) })) : [];
}
