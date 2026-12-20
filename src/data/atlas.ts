import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, Geometry } from 'geojson';

export type LonLat = [number, number];

export interface Country {
  id: string;
  iso2: string;
  name: string;
  official: string;
  alt: string[];
  capital: string[];
  capitalAt: LonLat | null;
  region: string;
  subregion: string;
  pop: number;
  area: number;
  landlocked: boolean;
  main: boolean;
  neighbours: string[];
  at: LonLat;
  bbox: [number, number, number, number];
  size: number;
}

export interface Place {
  id: string;
  name: string;
  kind: string;
  at: LonLat;
  bbox?: [number, number, number, number];
  size: number;
  alt?: string[];
  countries: string[];
  joins?: string[];
  pop?: number;
  elev?: number;
}

export interface City {
  id: string;
  name: string;
  country: string;
  at: LonLat;
  pop: number;
  capital: boolean;
  big: boolean;
}

export interface AtlasData {
  countries: Country[];
  cities: City[];
  peaks: { name: string; at: LonLat; elev: number }[];
  layers: Record<string, Place[]>;
  sources: { name: string; licence: string; url: string }[];
}

export type Geo = Feature<Geometry, { id: string }>;

export interface Shapes {
  countries: Map<string, Geo>;
  neutral: Geo[];
  /** physical shapes by feature id */
  physical: Map<string, Geo>;
  depth: Geo[];
}

const BASE = import.meta.env.BASE_URL + 'data/';

async function getJSON<T>(name: string): Promise<T> {
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error('Could not load ' + name);
  return res.json();
}

function topoFeatures(topo: Topology, layer: string): Geo[] {
  const obj = topo.objects[layer] as GeometryCollection | undefined;
  if (!obj) return [];
  const fc = feature(topo, obj) as unknown as FeatureCollection<Geometry, { id: string }>;
  // A place too small for a file's detail level comes with no shape. Leave it out.
  return (fc.features as Geo[]).filter((f) => f.geometry);
}

let dataP: Promise<AtlasData> | null = null;
let loP: Promise<Shapes> | null = null;
let hiP: Promise<Map<string, Geo>> | null = null;

export function loadData() {
  return (dataP ??= getJSON<AtlasData>('atlas.json'));
}

export function loadShapes() {
  return (loP ??= Promise.all([
    getJSON<Topology>('world-lo.json'),
    getJSON<Topology>('physical.json'),
    getJSON<Topology>('depth.json'),
  ]).then(([lo, phys, depth]) => {
    const countries = new Map(topoFeatures(lo, 'countries').map((f) => [f.properties.id, f]));
    const physical = new Map<string, Geo>();
    for (const layer of Object.keys(phys.objects)) for (const f of topoFeatures(phys, layer)) physical.set(f.properties.id, f);
    return { countries, neutral: topoFeatures(lo, 'neutral'), physical, depth: topoFeatures(depth, 'depth') };
  }));
}

/** Detailed borders and coasts, loaded once the app is idle. */
export function loadHiCountries() {
  return (hiP ??= getJSON<Topology>('world-hi.json').then(
    (hi) => new Map(topoFeatures(hi, 'countries').concat(topoFeatures(hi, 'neutral')).map((f) => [f.properties.id, f])),
  ));
}

/** Province and state lines for the whole world, and the smaller lakes. Loaded when a close view needs them. */
export interface Detail {
  adm1: Geo[];
  lakes: Geo[];
}
let detP: Promise<Detail> | null = null;
export function loadDetail() {
  // the build names its layers adm1-lines and lakes-s; take whichever starts with the name
  const pick = (t: Topology, n: string) => topoFeatures(t, Object.keys(t.objects).find((k) => k === n || k.startsWith(n + '-')) ?? n);
  return (detP ??= getJSON<Topology>('detail.json').then((t) => ({ adm1: pick(t, 'adm1'), lakes: pick(t, 'lakes') })));
}

export const flagUrl = (iso2: string) => import.meta.env.BASE_URL + 'flags/' + iso2 + '.svg';

/** Names that read with "the" in a sentence, like "the flag of the Netherlands". */
const WITH_THE = /^(Netherlands|United States|United Kingdom|United Arab Emirates|Philippines|Bahamas|Gambia|Maldives|Marshall Islands|Solomon Islands|Comoros|Seychelles|Czech Republic|Central African Republic|Dominican Republic|DR Congo|Democratic Republic of the Congo|Republic of the Congo|Vatican City|Cayman Islands|Faroe Islands|Falkland Islands|Cook Islands|British Virgin Islands|United States Virgin Islands|Turks and Caicos Islands|Northern Mariana Islands|Åland Islands|Cocos \(Keeling\) Islands|Pitcairn Islands)$/;
export const theName = (name: string) => (WITH_THE.test(name) ? 'the ' + name : name);
