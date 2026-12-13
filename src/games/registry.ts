import type { SetKey } from '../data/sets';
import type { IconName } from '../ui/Icon';

export type Family = 'quiz' | 'map' | 'relations' | 'daily' | 'craft';

export interface GameDef {
  id: string;
  name: string;
  family: Family;
  icon: IconName;
  blurb: string;
  /** which sets this game can use; empty means it has its own content */
  sets: SetKey[];
  defaultSet?: SetKey;
  /** offer a round length */
  counts?: number[];
  defaultN?: number;
  /** offer a region filter for country-based sets */
  regions?: boolean;
  daily?: boolean;
  tint: string;
  ink: string;
}

const MAP = { tint: '#E3EEF5', ink: '#1F5F8B' };
const QUIZ = { tint: '#E6F2EF', ink: '#2B7A86' };
const REL = { tint: '#FBEBDD', ink: '#A9531A' };
const DAY = { tint: '#F6EBCB', ink: '#8A6416' };
const CRAFT = { tint: '#EEE7DA', ink: '#7A5531' };

const AREA_SETS: SetKey[] = ['countries', 'provinces', 'seas', 'straits', 'lakes', 'rivers', 'ranges', 'islands', 'deserts', 'cities', 'capitals'];

export const GAMES: GameDef[] = [
  { id: 'name-all', name: 'Name Them All', family: 'quiz', icon: 'type', blurb: 'Type every name you can and watch the map fill in', sets: ['countries', 'capitals', 'provinces', 'seas', 'rivers', 'lakes', 'ranges', 'islands', 'deserts', 'cities'], defaultSet: 'countries', regions: true, ...QUIZ },
  { id: 'find-it', name: 'Find It', family: 'quiz', icon: 'target', blurb: 'A name appears. Tap it on the map', sets: AREA_SETS, defaultSet: 'countries', counts: [5, 10, 20, 50, 0], defaultN: 10, regions: true, ...QUIZ },
  { id: 'flag-call', name: 'Flag Call', family: 'quiz', icon: 'flag', blurb: 'Name the country from its flag', sets: ['flags'], defaultSet: 'flags', counts: [5, 10, 20, 50, 0], defaultN: 10, regions: true, ...QUIZ },
  { id: 'capital-call', name: 'Capital Call', family: 'quiz', icon: 'capital', blurb: 'Name the capital of each country', sets: ['capitals'], defaultSet: 'capitals', counts: [5, 10, 20, 50, 0], defaultN: 10, regions: true, ...QUIZ },
  { id: 'pin-drop', name: 'Pin Drop', family: 'map', icon: 'pin', blurb: 'Drop a pin as close as you can. Closer scores more', sets: ['cities', 'capitals', 'countries', 'seas', 'lakes', 'ranges', 'islands', 'deserts', 'straits'], defaultSet: 'cities', counts: [5, 10, 20], defaultN: 10, regions: true, ...MAP },
  { id: 'trace-pick', name: 'Trace & Pick', family: 'map', icon: 'river', blurb: 'Several unlabelled features. Pick the one named', sets: ['rivers', 'ranges', 'lakes', 'islands', 'deserts', 'seas'], defaultSet: 'rivers', counts: [5, 10, 20], defaultN: 10, ...MAP },
  { id: 'bare-earth', name: 'Bare Earth', family: 'map', icon: 'eyeoff', blurb: 'No borders, no labels. Name the highlighted feature', sets: ['ranges', 'islands', 'deserts', 'lakes', 'seas', 'rivers', 'straits'], defaultSet: 'ranges', counts: [5, 10, 20], defaultN: 10, ...MAP },
  { id: 'shape-up', name: 'Shape Up', family: 'map', icon: 'shapes', blurb: 'Match each outline to its name', sets: ['countries', 'provinces'], defaultSet: 'countries', counts: [4, 8, 12, 20], defaultN: 8, regions: true, ...MAP },
  { id: 'anchor-pin', name: 'Anchor Pin', family: 'relations', icon: 'anchor', blurb: 'The map is centred on one city. Place the others around it', sets: [], counts: [5, 10], defaultN: 5, ...REL },
  { id: 'further-north', name: 'Further North', family: 'relations', icon: 'north', blurb: 'Which is further north, south, east or west?', sets: [], counts: [10, 20], defaultN: 10, ...REL },
  { id: 'straight-line', name: 'Straight Line', family: 'relations', icon: 'route', blurb: 'Fly straight between two cities. What do you cross?', sets: [], counts: [5, 10], defaultN: 5, ...REL },
  { id: 'border-run', name: 'Border Run', family: 'relations', icon: 'link', blurb: 'Cross land borders from one country to another', sets: [], counts: [3, 5], defaultN: 3, ...REL },
  { id: 'neighbour-ring', name: 'Neighbour Ring', family: 'relations', icon: 'ring', blurb: 'Name every country that shares a border', sets: [], counts: [3, 5, 10], defaultN: 5, ...REL },
  { id: 'joins', name: 'Joins', family: 'relations', icon: 'water', blurb: 'What a strait joins, and where a river flows', sets: [], counts: [5, 10], defaultN: 5, ...REL },
  { id: 'line-up', name: 'Line Them Up', family: 'relations', icon: 'sort', blurb: 'Put four places in order by size, people or latitude', sets: [], counts: [5, 10], defaultN: 5, ...REL },
  { id: 'bearing', name: 'Bearing', family: 'daily', icon: 'compass', blurb: 'One mystery country. Each guess gives distance and direction', sets: [], daily: true, ...DAY },
  { id: 'warmer', name: 'Warmer', family: 'daily', icon: 'thermo', blurb: 'Guesses glow warmer as you close in', sets: [], daily: true, ...DAY },
  { id: 'clues', name: 'Clues', family: 'daily', icon: 'clue', blurb: 'Region, people, size and coast tell you higher or lower', sets: [], daily: true, ...DAY },
  { id: 'cross-section', name: 'Cross Section', family: 'craft', icon: 'profile', blurb: 'Read the contours and pick the shape of the ground', sets: [], counts: [5, 10], defaultN: 5, ...CRAFT },
  { id: 'landforms', name: 'Lay of the Land', family: 'craft', icon: 'contour', blurb: 'Hill, saddle, spur or valley? Name the landform', sets: [], counts: [5, 10], defaultN: 5, ...CRAFT },
  { id: 'runoff', name: 'Runoff', family: 'craft', icon: 'water', blurb: 'Rain falls on the slope. Which way does it run?', sets: [], counts: [5, 10], defaultN: 5, ...CRAFT },
  { id: 'in-view', name: 'In View', family: 'craft', icon: 'eye', blurb: 'Can you see one point from the other, or is a hill in the way?', sets: [], counts: [5, 10], defaultN: 5, ...CRAFT },
  { id: 'pace-it', name: 'Pace It', family: 'craft', icon: 'scale', blurb: 'Use the scale bar to judge distance and walking time', sets: [], counts: [5, 10], defaultN: 5, ...CRAFT },
  { id: 'take-bearing', name: 'Take a Bearing', family: 'craft', icon: 'bearing', blurb: 'Turn the dial to the bearing from A to B, even on a turned map', sets: [], counts: [5, 10], defaultN: 5, ...CRAFT },
  { id: 'true-size', name: 'True Size', family: 'craft', icon: 'globe', blurb: 'Mercator stretches the poles. Which country is really bigger?', sets: [], counts: [5, 10], defaultN: 5, ...CRAFT },
  { id: 'coordinates', name: 'Coordinates', family: 'craft', icon: 'grid', blurb: 'Read latitude and longitude, and find a point from them', sets: [], counts: [6, 10], defaultN: 6, ...CRAFT },
  { id: 'five-taps', name: 'Five Taps', family: 'daily', icon: 'five', blurb: 'Five cities, five taps, up to 100 points each', sets: [], daily: true, ...DAY },
];

export const FAMILIES: { key: Family; label: string }[] = [
  { key: 'quiz', label: 'World Quiz' },
  { key: 'map', label: 'Map skills' },
  { key: 'relations', label: 'How places relate' },
  { key: 'daily', label: 'Daily' },
  { key: 'craft', label: 'Map Craft' },
];

export const gameDef = (id: string) => GAMES.find((g) => g.id === id);

export const REGIONS = ['Africa', 'Americas', 'Asia', 'Europe', 'Oceania'];
