import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.stubGlobal('fetch', async (u: string) => ({ ok: true, json: async () => JSON.parse(readFileSync('public/data/' + u.split('/').pop(), 'utf8')) }));
import { loadData, loadShapes } from '../data/atlas';
import { makeLineQs } from './relations';
import { seeded } from '../lib/rand';
describe('straight line', () => {
  it('makes questions', async () => {
    const data = await loadData(); const shapes = await loadShapes();
    for (const s of ['1', '2', '3', 'x', String(Date.now())]) {
      const qs = makeLineQs(data, shapes, 5, seeded(s));
      expect(qs.length).toBe(5);
      for (const q of qs) expect(q.opts).toContain(q.answer);
    }
  }, 60000);
});
