import { useEffect, useState } from 'react';
import { db } from './db';

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function prettyDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export interface DailyState<T = unknown> {
  done: boolean;
  won?: boolean;
  data: T;
}

export async function loadDaily<T>(game: string, date: string): Promise<DailyState<T> | undefined> {
  return (await db()).get('daily', `${game}:${date}`);
}

export async function saveDaily<T>(game: string, date: string, st: DailyState<T>) {
  await (await db()).put('daily', st, `${game}:${date}`);
  window.dispatchEvent(new Event('atlas-daily'));
}

export function useDailyStatus(games: string[], date: string) {
  const [map, setMap] = useState<Record<string, DailyState | undefined>>({});
  useEffect(() => {
    let live = true;
    const load = async () => {
      const out: Record<string, DailyState | undefined> = {};
      for (const g of games) out[g] = await loadDaily(g, date);
      if (live) setMap(out);
    };
    load();
    window.addEventListener('atlas-daily', load);
    return () => {
      live = false;
      window.removeEventListener('atlas-daily', load);
    };
  }, [games.join(','), date]);
  return map;
}
