import { openDB, type IDBPDatabase } from 'idb';

let dbp: Promise<IDBPDatabase> | null = null;

export function db() {
  return (dbp ??= openDB('atlas', 1, {
    upgrade(d) {
      d.createObjectStore('cards');
      d.createObjectStore('daily');
      d.createObjectStore('kv');
    },
  }));
}

export async function getAll<T>(store: string): Promise<Map<string, T>> {
  const d = await db();
  const tx = d.transaction(store);
  const out = new Map<string, T>();
  let cur = await tx.store.openCursor();
  while (cur) {
    out.set(String(cur.key), cur.value as T);
    cur = await cur.continue();
  }
  return out;
}

export async function put(store: string, key: string, value: unknown) {
  return (await db()).put(store, value, key);
}

export async function clear(store: string) {
  return (await db()).clear(store);
}
