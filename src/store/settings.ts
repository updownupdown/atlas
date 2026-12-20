import { useSyncExternalStore } from 'react';

export interface Settings {
  view: 'globe' | 'flat';
  territories: boolean;
  hints: boolean;
  /** terrain shows relief and land colours under the shapes */
  mapStyle: 'terrain' | 'plain';
}

const DEFAULTS: Settings = { view: 'globe', territories: false, hints: true, mapStyle: 'terrain' };
const KEY = 'atlas.settings';
const store = typeof localStorage === 'undefined' ? null : localStorage;
let saved: Partial<Settings> = {};
try {
  saved = JSON.parse(store?.getItem(KEY) || '{}') as Partial<Settings>;
} catch {
  saved = {};
}
let cur: Settings = { ...DEFAULTS, ...saved };
const subs = new Set<() => void>();

export function getSettings() {
  return cur;
}

export function setSettings(p: Partial<Settings>) {
  cur = { ...cur, ...p };
  store?.setItem(KEY, JSON.stringify(cur));
  subs.forEach((s) => s());
}

export function useSettings() {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => cur,
  );
}
