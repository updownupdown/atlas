import type { AtlasData } from './atlas';
import { items, type Item, type SetKey } from './sets';
import type { IconName } from '../ui/Icon';

export interface CuratedDef {
  id: string;
  name: string;
  blurb: string;
  group: 'starter' | 'theme' | 'physical';
  set: SetKey;
  icon: IconName;
  tint: string;
  ink: string;
  /** item IDs from atlas.json (country ISO-3 or physical layer id) */
  ids?: string[];
  /** optional predicate over the full set when rule-defined cleanly */
  match?: (it: Item) => boolean;
  /** optional map framing box [west, south, east, north] */
  box?: [number, number, number, number];
  /** compatible game ids, most fitting first */
  games: string[];
  /** default include territories when building the base pool */
  territories?: boolean;
}

const BLUE = { tint: '#E3EEF5', ink: '#1F5F8B' };
const TEAL = { tint: '#E6F2EF', ink: '#2B7A86' };
const AMBER = { tint: '#FBEBDD', ink: '#A9531A' };
const EARTH = { tint: '#EEE7DA', ink: '#7A5531' };

export const CURATED_GROUPS: { key: CuratedDef['group']; label: string }[] = [
  { key: 'starter', label: 'Start here' },
  { key: 'theme', label: 'Themed collections' },
  { key: 'physical', label: 'Hand-picked land & water' },
];

export const CURATED: CuratedDef[] = [
  {
    id: 'world-essentials',
    name: 'World essentials',
    blurb: '27 major nations across every continent',
    group: 'starter',
    set: 'countries',
    icon: 'globe',
    ...BLUE,
    ids: [
      'USA', 'CAN', 'MEX', 'BRA', 'ARG', 'COL',
      'GBR', 'FRA', 'DEU', 'ITA', 'ESP', 'POL', 'UKR', 'RUS', 'TUR',
      'EGY', 'NGA', 'ZAF', 'ETH', 'KEN',
      'SAU', 'IND', 'CHN', 'JPN', 'KOR', 'IDN', 'AUS',
    ],
    games: ['find-it', 'zoom-out', 'shape-up', 'pin-drop', 'name-all'],
  },
  {
    id: 'iconic-capitals',
    name: 'Iconic capitals',
    blurb: '38 well-known capitals around the globe',
    group: 'starter',
    set: 'capitals',
    icon: 'capital',
    ...TEAL,
    ids: [
      'GBR', 'FRA', 'DEU', 'ITA', 'ESP', 'PRT', 'NLD', 'BEL', 'AUT', 'CHE', 'SWE', 'NOR', 'GRC', 'POL', 'UKR', 'RUS', 'TUR',
      'USA', 'CAN', 'MEX', 'BRA', 'ARG', 'CHL', 'PER', 'COL',
      'EGY', 'MAR', 'KEN', 'ZAF', 'NGA',
      'IND', 'CHN', 'JPN', 'KOR', 'THA', 'IDN', 'AUS', 'NZL',
    ],
    games: ['capital-call', 'find-it', 'pin-drop', 'zoom-out', 'name-all'],
  },
  {
    id: 'tricky-capitals',
    name: 'Tricky capitals',
    blurb: 'Not the biggest city: Canberra, Brasília, Abuja, Bern…',
    group: 'starter',
    set: 'capitals',
    icon: 'sparkle',
    ...AMBER,
    ids: [
      'AUS', 'BRA', 'CAN', 'USA', 'TUR', 'ZAF', 'IND', 'CHN', 'PAK', 'MMR',
      'NGA', 'MAR', 'TZA', 'CIV', 'CHE', 'NZL', 'VNM', 'KAZ', 'ECU',
      'ARE', 'BOL', 'BLZ', 'PHL', 'LKA', 'BDI', 'BEN', 'SWZ',
    ],
    games: ['capital-call', 'pin-drop', 'find-it', 'zoom-out', 'name-all'],
  },
  {
    id: 'lookalike-flags',
    name: 'Look-alike flags',
    blurb: 'Classic mix-ups: Chad, Romania, Monaco, Nordic crosses…',
    group: 'starter',
    set: 'flags',
    icon: 'flag',
    ...AMBER,
    ids: [
      'ROU', 'TCD', 'MDA', 'AND', 'IDN', 'MCO', 'POL', 'SGP',
      'IRL', 'CIV', 'ITA', 'IND', 'NER',
      'NLD', 'LUX', 'PRY', 'HRV', 'FRA',
      'RUS', 'SVK', 'SVN', 'SRB', 'CZE',
      'AUS', 'NZL', 'FJI', 'TUV',
      'NOR', 'ISL', 'DNK', 'FIN', 'SWE',
      'COL', 'ECU', 'VEN', 'SEN', 'MLI', 'GIN', 'CMR',
      'EGY', 'IRQ', 'SYR', 'YEM', 'SDN', 'HTI', 'LIE', 'QAT', 'BHR',
    ],
    games: ['flag-call', 'find-it'],
  },
  {
    id: 'microstates',
    name: 'Microstates & tiny nations',
    blurb: 'Small on the map, easy to miss on a globe',
    group: 'theme',
    set: 'countries',
    icon: 'target',
    ...TEAL,
    match: (it) => !!it.country?.main && it.country.area < 4000,
    games: ['find-it', 'pin-drop', 'flag-call', 'capital-call', 'name-all'],
  },
  {
    id: 'landlocked',
    name: 'Landlocked nations',
    blurb: 'Every independent country with no ocean coast',
    group: 'theme',
    set: 'countries',
    icon: 'compass',
    ...EARTH,
    match: (it) => !!it.country?.main && it.country.landlocked,
    games: ['find-it', 'shape-up', 'pin-drop', 'capital-call', 'name-all'],
  },
  {
    id: 'island-nations',
    name: 'Island nations',
    blurb: 'Sovereign states surrounded by water',
    group: 'theme',
    set: 'countries',
    icon: 'island',
    ...BLUE,
    ids: [
      'JPN', 'GBR', 'IRL', 'ISL', 'MDG', 'IDN', 'PHL', 'LKA', 'TWN', 'SGP',
      'NZL', 'AUS', 'PNG', 'FJI', 'WSM', 'TON', 'VUT', 'SLB',
      'CUB', 'JAM', 'HTI', 'DOM', 'BHS', 'BRB', 'TTO',
      'MLT', 'CYP', 'MDV', 'BHR', 'SYC', 'MUS', 'COM', 'CPV', 'STP', 'BRN', 'TLS',
    ],
    territories: true,
    games: ['find-it', 'flag-call', 'capital-call', 'zoom-out', 'name-all'],
  },
  {
    id: 'mediterranean',
    name: 'Mediterranean world',
    blurb: 'The countries ringing the Mediterranean Sea',
    group: 'theme',
    set: 'countries',
    icon: 'wave',
    ...BLUE,
    ids: [
      'ESP', 'FRA', 'MCO', 'ITA', 'SVN', 'HRV', 'BIH', 'MNE', 'ALB', 'GRC',
      'TUR', 'SYR', 'LBN', 'ISR', 'PSE', 'EGY', 'LBY', 'TUN', 'DZA', 'MAR',
      'MLT', 'CYP',
    ],
    box: [-10, 29, 39, 47],
    games: ['find-it', 'capital-call', 'flag-call', 'shape-up', 'name-all'],
  },
  {
    id: 'nordic-baltic',
    name: 'Nordic & Baltic',
    blurb: 'Northern Europe from Iceland to Lithuania',
    group: 'theme',
    set: 'countries',
    icon: 'north',
    ...TEAL,
    ids: ['ISL', 'NOR', 'SWE', 'FIN', 'DNK', 'EST', 'LVA', 'LTU'],
    box: [-26, 53, 32, 72],
    games: ['find-it', 'flag-call', 'capital-call', 'shape-up', 'name-all'],
  },
  {
    id: 'southeast-asia',
    name: 'Southeast Asia',
    blurb: 'Mainland and maritime states between India and Australia',
    group: 'theme',
    set: 'countries',
    icon: 'map',
    ...AMBER,
    ids: ['THA', 'VNM', 'LAO', 'KHM', 'MMR', 'MYS', 'SGP', 'BRN', 'IDN', 'PHL', 'TLS'],
    box: [91, -12, 142, 29],
    games: ['find-it', 'capital-call', 'flag-call', 'shape-up', 'name-all'],
  },
  {
    id: 'silk-road',
    name: 'Silk Road & Caucasus',
    blurb: 'Central Asia, the Caucasus, Turkey and Iran',
    group: 'theme',
    set: 'countries',
    icon: 'route',
    ...EARTH,
    ids: ['TUR', 'GEO', 'ARM', 'AZE', 'IRN', 'TKM', 'UZB', 'KAZ', 'KGZ', 'TJK', 'AFG', 'MNG'],
    box: [25, 25, 120, 56],
    games: ['find-it', 'capital-call', 'flag-call', 'shape-up', 'name-all'],
  },
  {
    id: 'south-america',
    name: 'South America',
    blurb: 'All 12 sovereign countries of the continent',
    group: 'theme',
    set: 'countries',
    icon: 'shapes',
    ...TEAL,
    ids: ['BRA', 'ARG', 'CHL', 'PER', 'COL', 'VEN', 'ECU', 'BOL', 'PRY', 'URY', 'GUY', 'SUR'],
    box: [-83, -56, -34, 13],
    games: ['find-it', 'capital-call', 'flag-call', 'shape-up', 'name-all'],
  },
  {
    id: 'great-rivers',
    name: 'Great rivers',
    blurb: '30 iconic rivers without obscure tributaries',
    group: 'physical',
    set: 'rivers',
    icon: 'stream',
    ...BLUE,
    ids: [
      'rv:nile', 'rv:amazon', 'rv:yangtze', 'rv:yellow-river', 'rv:mississippi', 'rv:missouri',
      'rv:danube', 'rv:volga', 'rv:dnieper', 'rv:elbe', 'rv:vistula',
      'rv:ganges', 'rv:indus', 'rv:brahmaputra', 'rv:mekong', 'rv:irrawaddy',
      'rv:tigris', 'rv:euphrates', 'rv:congo', 'rv:niger', 'rv:zambezi', 'rv:orange',
      'rv:orinoco', 'rv:parana', 'rv:colorado', 'rv:columbia', 'rv:rio-grande',
      'rv:mackenzie', 'rv:yukon', 'rv:murray',
    ],
    games: ['trace-pick', 'bare-earth', 'find-it', 'name-all'],
  },
  {
    id: 'great-lakes',
    name: 'World’s great lakes',
    blurb: 'The 24 best-known lakes on every continent',
    group: 'physical',
    set: 'lakes',
    icon: 'water',
    ...BLUE,
    ids: [
      'lk:superior', 'lk:huron', 'lk:michigan', 'lk:erie', 'lk:ontario',
      'lk:great-bear', 'lk:great-slave', 'lk:winnipeg', 'lk:great-salt', 'lk:nicaragua',
      'lk:titicaca', 'lk:nyanza', 'lk:tanganyika', 'lk:malawi', 'lk:turkana', 'lk:chad', 'lk:tana',
      'lk:baikal', 'lk:balkhash', 'lk:issyk-kul', 'lk:tonle-sap', 'lk:qinghai',
      'lk:ladoga', 'lk:vanern',
    ],
    games: ['find-it', 'trace-pick', 'bare-earth', 'zoom-out', 'name-all'],
  },
  {
    id: 'iconic-peaks',
    name: 'Iconic peaks & volcanoes',
    blurb: 'Famous summits from Everest and Denali to Kilimanjaro',
    group: 'physical',
    set: 'peaks',
    icon: 'mountain',
    ...EARTH,
    ids: [
      'pk:mount-everest', 'pk:k2', 'pk:dhaulagiri', 'pk:nanda-devi', 'pk:mount-kailash',
      'pk:aconcagua', 'pk:chimborazo', 'pk:denali', 'pk:mount-whitney', 'pk:mount-shasta', 'pk:mount-hood', 'pk:mount-baker',
      'pk:mount-kilimanjaro', 'pk:mount-kenya', 'pk:jbel-toubkal', 'pk:ras-dashen',
      'pk:mont-blanc', 'pk:mount-elbrus', 'pk:vinson-massif', 'pk:puncak-jaya',
      'pk:mount-kosciuszko', 'pk:mount-kinabalu', 'pk:klyuchevskaya-sopka', 'pk:grand-teton',
    ],
    games: ['pin-drop', 'zoom-out'],
  },
  {
    id: 'key-straits',
    name: 'Maritime straits & passages',
    blurb: 'Global shipping chokepoints and famous channels',
    group: 'physical',
    set: 'straits',
    icon: 'strait',
    ...TEAL,
    ids: [
      'st:strait-of-gibraltar', 'st:bosporus', 'st:english-channel', 'st:strait-of-malacca',
      'st:singapore-strait', 'st:taiwan-strait', 'st:korea-strait', 'st:luzon-strait',
      'st:makassar-strait', 'st:torres-strait', 'st:bass-strait', 'st:la-perouse-strait',
      'st:florida-strait', 'st:yucatan-channel', 'st:davis-strait', 'st:hudson-strait',
      'st:northwest-passage', 'st:mozambique-channel',
    ],
    games: ['find-it', 'pin-drop', 'bare-earth'],
  },
  {
    id: 'true-deserts',
    name: 'Deserts & plateaus',
    blurb: 'Curated real deserts, basins and great plateaus',
    group: 'physical',
    set: 'deserts',
    icon: 'dune',
    ...EARTH,
    ids: [
      'ds:sahara', 'ds:gobi-desert', 'ds:kalahari-desert', 'ds:namib', 'ds:atacama-desert',
      'ds:rub-al-khali', 'ds:thar-desert', 'ds:karakum-desert', 'ds:kyzyl-kum', 'ds:syrian-desert',
      'ds:great-victoria-desert', 'ds:great-sandy-desert', 'ds:great-basin', 'ds:libyan-desert', 'ds:nubian-desert',
      'ds:tibetan-plateau', 'ds:deccan-plateau', 'ds:mongolian-plateau', 'ds:central-siberian-plateau',
      'ds:brazilian-highlands', 'ds:amazon-basin', 'ds:congo-basin', 'ds:tarim-basin', 'ds:great-plains', 'ds:pampas', 'ds:sahel',
    ],
    games: ['find-it', 'trace-pick', 'bare-earth', 'name-all'],
  },
];

export const curatedDef = (id: string) => CURATED.find((c) => c.id === id);

const itemCache = new WeakMap<AtlasData, Map<string, Item[]>>();

export function curatedItems(data: AtlasData, id: string): Item[] {
  let byAtlas = itemCache.get(data);
  if (!byAtlas) itemCache.set(data, (byAtlas = new Map()));
  const cached = byAtlas.get(id);
  if (cached) return cached;
  const def = curatedDef(id);
  if (!def) return [];
  const base = items(data, def.set, def.territories ?? false);
  let out: Item[];
  if (def.ids) {
    const byId = new Map(base.map((it) => [it.id, it]));
    const seen = new Set<string>();
    out = [];
    for (const raw of def.ids) {
      if (seen.has(raw)) continue;
      seen.add(raw);
      const it = byId.get(raw);
      if (it) out.push(it);
    }
  } else if (def.match) {
    out = base.filter(def.match);
  } else {
    out = base;
  }
  byAtlas.set(id, out);
  return out;
}
