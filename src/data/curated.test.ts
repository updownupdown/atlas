import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { AtlasData } from './atlas';
import { CURATED, curatedItems } from './curated';
import { gameDef } from '../games/registry';
import { matches } from './match';
import { km } from '../map/geo';
import { makeJoinQs } from '../games/relations';
import { seeded } from '../lib/rand';

const data = JSON.parse(readFileSync(new URL('../../public/data/atlas.json', import.meta.url), 'utf8')) as AtlasData;

describe('curated quizzes', () => {
  it('resolves every curated collection ID with no missing items or invalid games', () => {
    expect(CURATED.length).toBeGreaterThanOrEqual(15);
    const seenIds = new Set<string>();
    for (const def of CURATED) {
      expect(seenIds.has(def.id), `duplicate curated id ${def.id}`).toBe(false);
      seenIds.add(def.id);
      const list = curatedItems(data, def.id);
      if (def.ids) {
        const uniqueRequested = new Set(def.ids);
        expect(list.length, `${def.id} resolved ${list.length}/${uniqueRequested.size}`).toBe(uniqueRequested.size);
      }
      expect(list.length, `${def.id} should have at least 8 items`).toBeGreaterThanOrEqual(8);
      for (const gid of def.games) {
        expect(gameDef(gid), `unknown game ${gid} in ${def.id}`).toBeTruthy();
      }
    }
  });

  it('has unique keys inside every curated collection', () => {
    for (const def of CURATED) {
      const list = curatedItems(data, def.id);
      expect(new Set(list.map((it) => it.key)).size).toBe(list.length);
    }
  });
});

describe('atlas data integrity', () => {
  it('gives every main country valid capital coordinates', () => {
    for (const c of data.countries) {
      if (!c.main) continue;
      expect(c.capital.length, `${c.name} capital`).toBeGreaterThan(0);
      expect(c.capitalAt, `${c.name} capitalAt`).toBeTruthy();
      const [lon, lat] = c.capitalAt!;
      expect(lon).toBeGreaterThanOrEqual(-180);
      expect(lon).toBeLessThanOrEqual(180);
      expect(lat).toBeGreaterThanOrEqual(-90);
      expect(lat).toBeLessThanOrEqual(90);
    }
  });

  it('places corrected capitals accurately', () => {
    const byId = new Map(data.countries.map((c) => [c.id, c]));
    // Pretoria (not Bloemfontein)
    expect(km(byId.get('ZAF')!.capitalAt!, [28.188, -25.747])).toBeLessThan(15);
    // Dodoma (not Dar es Salaam)
    expect(km(byId.get('TZA')!.capitalAt!, [35.752, -6.163])).toBeLessThan(15);
    // Gitega (not Bujumbura)
    expect(km(byId.get('BDI')!.capitalAt!, [29.925, -3.428])).toBeLessThan(15);
    // Yamoussoukro (not Abidjan)
    expect(km(byId.get('CIV')!.capitalAt!, [-5.276, 6.818])).toBeLessThan(15);
    // Juba, Ramallah, Yaren present
    expect(km(byId.get('SSD')!.capitalAt!, [31.582, 4.859])).toBeLessThan(15);
    expect(km(byId.get('PSE')!.capitalAt!, [35.203, 31.903])).toBeLessThan(15);
    expect(km(byId.get('NRU')!.capitalAt!, [166.931, -0.547])).toBeLessThan(15);
  });

  it('matches common aliases and cleaned names', () => {
    const byId = new Map(data.countries.map((c) => [c.id, c]));
    expect(matches('Turkey', byId.get('TUR')!, false)).toBe(true);
    expect(matches('Czech Republic', byId.get('CZE')!, false)).toBe(true);
    expect(matches('Cabo Verde', byId.get('CPV')!, false)).toBe(true);
    expect(matches('Burma', byId.get('MMR')!, false)).toBe(true);
    const victoria = data.layers.lakes.find((l) => l.id === 'lk:nyanza')!;
    expect(victoria.name).toBe('Lake Victoria');
    expect(matches('Nyanza', victoria, false)).toBe(true);
    expect(matches('Victoria', victoria, false)).toBe(true);
    // double spaces cleaned
    for (const c of data.cities) expect(c.name).not.toMatch(/  /);
  });

  it('connects Strait of Gibraltar to Atlantic Ocean and Mediterranean Sea in oceans/seas', () => {
    const waters = new Set([...data.layers.oceans, ...data.layers.seas].map((w) => w.name));
    const gib = data.layers.straits.find((s) => s.id === 'st:strait-of-gibraltar')!;
    expect(gib.joins).toEqual(['Atlantic Ocean', 'Mediterranean Sea']);
    for (const w of gib.joins!) expect(waters.has(w)).toBe(true);
    const yuc = data.layers.straits.find((s) => s.id === 'st:yucatan-channel')!;
    expect(yuc.joins).toEqual(['Caribbean Sea', 'Gulf of Mexico']);
    for (const w of yuc.joins!) expect(waters.has(w)).toBe(true);
  });

  it('gives Joins river questions balanced option counts', () => {
    const qs = makeJoinQs(data, 40, seeded('joins-bal'), 'rivers');
    for (const q of qs) {
      expect(q.opts.length).toBe(6);
      expect(new Set(q.opts).size).toBe(6);
      for (const c of q.correct) expect(q.opts).toContain(c);
    }
  });
});
