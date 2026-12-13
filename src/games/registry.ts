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
  defaultN?: number;
  /** offer a region filter for country-based sets */
  regions?: boolean;
  daily?: boolean;
  /** how to play, shown on the setup screen */
  about: string;
  /** a choice of how the rounds are made, shown on the setup screen */
  modes?: { key: string; label: string; d: string; icon: IconName }[];
  defaultMode?: string;
  /** label above the modes */
  modeLabel?: string;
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
  { id: 'name-all', name: 'Name Them All', family: 'quiz', icon: 'type', blurb: 'Type every name you can and watch the map fill in', about: "Type names one after another. Each right answer fills in on the map, and the clock keeps going until you stop or give up.", sets: ['countries', 'capitals', 'provinces', 'seas', 'rivers', 'lakes', 'ranges', 'islands', 'deserts', 'cities'], defaultSet: 'countries', regions: true, ...QUIZ },
  { id: 'find-it', name: 'Find It', family: 'quiz', icon: 'target', blurb: 'A name appears. Tap it on the map', about: "A place is named at the top. Tap it on the map. You get a second try if you miss, and the map shows the answer after that.", sets: AREA_SETS, defaultSet: 'countries', defaultN: 6, regions: true, ...QUIZ },
  { id: 'flag-call', name: 'Flag Call', family: 'quiz', icon: 'flag', blurb: 'Whose flag is this? Pick from four look-alikes', about: "A flag appears. Pick the country it belongs to from four with look-alike flags, then see where that country is on the map.", modeLabel: 'Flags of', defaultMode: 'countries', modes: [{ key: 'countries', label: 'Countries', d: 'The 195 independent countries', icon: 'flag' }, { key: 'minor', label: 'Territories and others', d: 'Places like Greenland, Hong Kong and Taiwan', icon: 'island' }, { key: 'all', label: 'Both', d: 'Countries and territories together', icon: 'globe' }], sets: ['flags'], defaultSet: 'flags', defaultN: 6, regions: true, ...QUIZ },
  { id: 'capital-call', name: 'Capital Call', family: 'quiz', icon: 'capital', blurb: 'Pick the capital of each country', about: "A country is named. Pick its capital from four nearby cities, then see where it sits on the map.", sets: ['capitals'], defaultSet: 'capitals', defaultN: 6, regions: true, ...QUIZ },
  { id: 'pin-drop', name: 'Pin Drop', family: 'map', icon: 'pin', blurb: 'Drop a pin as close as you can. Closer scores more', about: "A place is named. Tap the map to drop your pin as close as you can. The nearer you are, the more points you score, up to 100 a round.", sets: ['cities', 'capitals', 'countries', 'peaks', 'seas', 'lakes', 'ranges', 'islands', 'deserts', 'straits'], defaultSet: 'cities', defaultN: 6, regions: true, ...MAP },
  { id: 'trace-pick', name: 'Trace & Pick', family: 'map', icon: 'river', blurb: 'Several unlabelled features. Pick the one named', about: "A few features are drawn on the map with no labels. Pick the one that matches the name at the top.", sets: ['rivers', 'ranges', 'lakes', 'islands', 'deserts', 'seas'], defaultSet: 'rivers', defaultN: 6, ...MAP },
  { id: 'bare-earth', name: 'Bare Earth', family: 'map', icon: 'eyeoff', blurb: 'No borders, no labels. Which feature is highlighted?', about: "The map shows no borders and no labels. Pick the highlighted feature from four nearby ones, using the shape of the land around it.", sets: ['ranges', 'islands', 'deserts', 'lakes', 'seas', 'rivers', 'straits'], defaultSet: 'ranges', defaultN: 6, ...MAP },
  { id: 'zoom-out', name: 'Zoom Out', family: 'map', icon: 'zoomout', blurb: 'Which place is this? The view widens with each miss', about: "The map starts close in on a place, with no labels. Pick what's under the crosshair from six choices. Each wrong guess widens the view, five views in all, and borders appear in the last two. The sooner you name it, the more points you score.", sets: ['countries', 'capitals', 'cities', 'peaks', 'lakes', 'islands'], defaultSet: 'countries', defaultN: 6, regions: true, ...MAP },
  { id: 'shape-up', name: 'Shape Up', family: 'map', icon: 'shapes', blurb: 'Match each outline to its name', about: "Outlines appear without a map around them. Match each outline to its name.", sets: ['countries', 'provinces'], defaultSet: 'countries', defaultN: 6, regions: true, ...MAP },
  { id: 'anchor-pin', name: 'Anchor Pin', family: 'relations', icon: 'anchor', blurb: 'The map is centred on one city. Place the others around it', about: "The map is centred on one city, with rings every 1,000 km. Drop a pin where each other city lies, by direction and distance from the centre.", modeLabel: "Distance", defaultMode: 'mid', modes: [{"key": "near", "label": "Nearby", "d": "Cities up to about 2,000 km away", "icon": "pin"}, {"key": "mid", "label": "Regional", "d": "Cities up to about 4,000 km away", "icon": "anchor"}, {"key": "far", "label": "Far", "d": "Cities up to about 8,000 km away", "icon": "globe"}], regions: true, sets: [], defaultN: 6, ...REL },
  { id: 'further-north', name: 'Further North', family: 'relations', icon: 'north', blurb: 'Which is further north, south, east or west?', about: "Two cities are named. Pick the one that lies further in the direction asked: north, south, east or west.", modeLabel: "Directions", defaultMode: 'all', modes: [{"key": "all", "label": "All four", "d": "North, south, east and west", "icon": "compass"}, {"key": "ns", "label": "North and south", "d": "Compare latitude only", "icon": "north"}, {"key": "ew", "label": "East and west", "d": "Compare longitude only", "icon": "route"}], regions: true, sets: [], defaultN: 6, ...REL },
  { id: 'straight-line', name: 'Straight Line', family: 'relations', icon: 'route', blurb: 'Fly straight between two cities. What do you cross?', about: "Follow the straight flight path between two cities. Pick the country the path flies over.", modeLabel: "Flights", defaultMode: 'long', modes: [{"key": "short", "label": "Short hops", "d": "1,500 to 4,000 km, fewer countries", "icon": "route"}, {"key": "long", "label": "Long haul", "d": "2,500 to 9,000 km", "icon": "globe"}], sets: [], defaultN: 6, ...REL },
  { id: 'border-run', name: 'Border Run', family: 'relations', icon: 'link', blurb: 'Cross land borders from one country to another', about: "Get from one country to another by crossing land borders only. Tap neighbouring countries one at a time, in as few steps as you can.", modeLabel: "Route length", defaultMode: 'mid', modes: [{"key": "short", "label": "Short", "d": "Two or three borders to cross", "icon": "link"}, {"key": "mid", "label": "Medium", "d": "Three to five borders", "icon": "route"}, {"key": "long", "label": "Long", "d": "Five to seven borders", "icon": "globe"}], sets: [], defaultN: 3, ...REL },
  { id: 'neighbour-ring', name: 'Neighbour Ring', family: 'relations', icon: 'ring', blurb: 'Find every country that shares a border', about: "A country is highlighted. Put the crosshair on each country that shares a land border with it.", modeLabel: "Neighbours", defaultMode: 'any', modes: [{"key": "few", "label": "A few", "d": "Countries with two to four neighbours", "icon": "ring"}, {"key": "any", "label": "Any", "d": "Two to nine neighbours", "icon": "globe"}, {"key": "many", "label": "Lots", "d": "Countries with five or more", "icon": "shapes"}], regions: true, sets: [], defaultN: 6, ...REL },
  { id: 'joins', name: 'Joins', family: 'relations', icon: 'water', blurb: 'What a strait joins, and where a river flows', about: "For a strait, pick the two seas it joins. For a river, pick the countries it flows through.", modeLabel: "Ask about", defaultMode: 'both', modes: [{"key": "both", "label": "Straits and rivers", "d": "A mix of both", "icon": "water"}, {"key": "straits", "label": "Straits", "d": "Which two seas does it join?", "icon": "strait"}, {"key": "rivers", "label": "Rivers", "d": "Which countries does it flow through?", "icon": "river"}], sets: [], defaultN: 6, ...REL },
  { id: 'line-up', name: 'Line Them Up', family: 'relations', icon: 'sort', blurb: 'Put four places in order by size, people or latitude', about: "Four places appear. Drag them into order, by people, size or how far north they are.", modeLabel: "Order by", defaultMode: 'mixed', modes: [{"key": "mixed", "label": "A mix", "d": "People, size and latitude", "icon": "sort"}, {"key": "pop", "label": "People", "d": "Most people to fewest", "icon": "city"}, {"key": "area", "label": "Size", "d": "Largest to smallest", "icon": "shapes"}, {"key": "lat", "label": "Latitude", "d": "North to south", "icon": "north"}], regions: true, sets: [], defaultN: 6, ...REL },
  { id: 'bearing', name: 'Bearing', family: 'daily', icon: 'compass', blurb: 'One mystery country. Each guess gives distance and direction', about: "Guess the mystery country by putting the crosshair on it. Each guess tells you how far away it is and which way to go.", sets: [], daily: true, ...DAY },
  { id: 'warmer', name: 'Warmer', family: 'daily', icon: 'thermo', blurb: 'Guesses glow warmer as you close in', about: "Guess the mystery country by putting the crosshair on it. Each guess is coloured warmer the closer it is, so you can close in on the map.", sets: [], daily: true, ...DAY },
  { id: 'clues', name: 'Clues', family: 'daily', icon: 'clue', blurb: 'Region, people, size and coast tell you higher or lower', about: "Guess the mystery country by putting the crosshair on it. Each guess says whether the answer is in the same region and has more or fewer people, a bigger or smaller area, and a coast.", sets: [], daily: true, ...DAY },
  { id: 'cross-section', name: 'Cross Section', family: 'craft', icon: 'profile', blurb: 'Read the contours and pick the shape of the ground', about: "A line is drawn across a contour map. Pick the profile that shows the shape of the ground along it.", modeLabel: "Map style", defaultMode: 'shaded', modes: [{"key": "shaded", "label": "Contours with shading", "d": "Hill shading helps you read the shape", "icon": "contour"}, {"key": "lines", "label": "Contour lines only", "d": "Like a printed map, a little harder", "icon": "profile"}], sets: [], defaultN: 6, ...CRAFT },
  { id: 'landforms', name: 'Lay of the Land', family: 'craft', icon: 'contour', blurb: 'Hill, saddle, spur or valley? Name the landform', about: "Read the contour lines inside the circle and name the landform: a hill, saddle, spur, valley and more.", modeLabel: "Map style", defaultMode: 'shaded', modes: [{"key": "shaded", "label": "Contours with shading", "d": "Hill shading helps you read the shape", "icon": "contour"}, {"key": "lines", "label": "Contour lines only", "d": "Like a printed map, a little harder", "icon": "profile"}], sets: [], defaultN: 6, ...CRAFT },
  { id: 'runoff', name: 'Runoff', family: 'craft', icon: 'water', blurb: 'Rain falls on the slope. Which way does it run?', about: "Rain falls at the marked point. Pick the way the water runs, always straight downhill across the contours.", modeLabel: "Map style", defaultMode: 'shaded', modes: [{"key": "shaded", "label": "Contours with shading", "d": "Hill shading helps you read the shape", "icon": "contour"}, {"key": "lines", "label": "Contour lines only", "d": "Like a printed map, a little harder", "icon": "profile"}], sets: [], defaultN: 6, ...CRAFT },
  { id: 'in-view', name: 'In View', family: 'craft', icon: 'eye', blurb: 'Can you see one point from the other, or is a hill in the way?', about: "Two points are marked. Decide whether you could see one from the other, or whether higher ground is in the way.", modeLabel: "Map style", defaultMode: 'shaded', modes: [{"key": "shaded", "label": "Contours with shading", "d": "Hill shading helps you read the shape", "icon": "contour"}, {"key": "lines", "label": "Contour lines only", "d": "Like a printed map, a little harder", "icon": "profile"}], sets: [], defaultN: 6, ...CRAFT },
  { id: 'pace-it', name: 'Pace It', family: 'craft', icon: 'scale', blurb: 'Use the scale bar to judge distance and walking time', about: "Use the scale bar to judge the distance between two points, and how long it would take to walk.", modeLabel: "Map style", defaultMode: 'shaded', modes: [{"key": "shaded", "label": "Contours with shading", "d": "Hill shading helps you read the shape", "icon": "contour"}, {"key": "lines", "label": "Contour lines only", "d": "Like a printed map, a little harder", "icon": "profile"}], sets: [], defaultN: 6, ...CRAFT },
  { id: 'take-bearing', name: 'Take a Bearing', family: 'craft', icon: 'bearing', blurb: 'Turn the dial to the bearing from A to B, even on a turned map', about: "Turn the dial to the compass bearing from A to B. Watch the north arrow, since some maps are turned.", modeLabel: "Map style", defaultMode: 'shaded', modes: [{"key": "shaded", "label": "Contours with shading", "d": "Hill shading helps you read the shape", "icon": "contour"}, {"key": "lines", "label": "Contour lines only", "d": "Like a printed map, a little harder", "icon": "profile"}], sets: [], defaultN: 6, ...CRAFT },
  { id: 'true-size', name: 'True Size', family: 'craft', icon: 'globe', blurb: 'Mercator stretches the poles. Which country is really bigger?', about: "The Mercator map makes places near the poles look bigger than they are. Pick the country that is really larger.", modeLabel: "Rounds", defaultMode: 'tricky', modes: [{"key": "tricky", "label": "Mostly tricky", "d": "Usually the stretched map points the wrong way", "icon": "globe"}, {"key": "mixed", "label": "Mixed", "d": "Any pair of big countries", "icon": "shapes"}], sets: [], defaultN: 6, ...CRAFT },
  { id: 'coordinates', name: 'Coordinates', family: 'craft', icon: 'grid', blurb: 'Read latitude and longitude, and find a point from them', about: "Read the latitude and longitude of a place on the map, or find the place from its numbers.", modeLabel: "Questions", defaultMode: 'both', modes: [{"key": "both", "label": "Both ways", "d": "Read some, find some", "icon": "grid"}, {"key": "read", "label": "Read", "d": "Name the numbers for a marked place", "icon": "pin"}, {"key": "place", "label": "Find", "d": "Find the place from its numbers", "icon": "target"}], sets: [], defaultN: 6, ...CRAFT },
  { id: 'five-taps', name: 'Five Taps', family: 'daily', icon: 'five', blurb: 'Five cities, five taps, up to 100 points each', about: "Move the map so the crosshair sits on each of five cities, then place your pin. Each city scores up to 100 points.", sets: [], daily: true, ...DAY },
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
