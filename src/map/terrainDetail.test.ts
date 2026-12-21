import { describe, expect, it } from 'vitest';
import { areaFor, buildDetail, MISSING } from './terrainDetail';
import { terrainKey } from './terrain';

const grid = (c: [number, number], d: number) => {
  const pts: [number, number][] = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) pts.push([c[0] + (i * d) / 2, c[1] + (j * d) / 2]);
  return pts;
};

describe('close-up terrain tiles', () => {
  it('asks for nothing when the map is zoomed out', () => {
    expect(areaFor([10, 46], grid([10, 46], 40), 0.02)).toBeNull();
  });
  it('picks a zoom that fits a phone screen in a few tiles', () => {
    const a = areaFor([14.8, 46.1], grid([14.8, 46.1], 2.5), 0.6)!;
    expect(a).not.toBeNull();
    expect(a.z).toBeGreaterThanOrEqual(6);
    expect(a.nx * a.ny).toBeLessThanOrEqual(30);
  });
  it('keeps an area across the 180° line whole', () => {
    const a = areaFor([179.5, -17], [[178.8, -16], [-179.6, -18], [179.5, -17]], 0.8)!;
    expect(a.nx).toBeLessThanOrEqual(12);
  });
  it('biases elevations around land mean, preserves missing tiles, and builds a compact coarse grid', () => {
    const t0 = new Float32Array(256 * 256).fill(4200);
    t0[10] = 4350;
    const d = buildDetail({ z: 6, x0: 10, y0: 20, nx: 2, ny: 1 }, (_z, x) => (x === 10 ? t0 : undefined));
    expect(d.w).toBe(512);
    expect(d.h).toBe(256);
    expect(d.baseElev).toBe(4200);
    expect(d.raw[0]).toBe(4200);
    expect(d.e[0]).toBe(0);
    expect(d.e[10]).toBe(150);
    expect(d.raw[256]).toBe(MISSING);
    expect(d.e[256]).toBe(MISSING);
    expect(d.cw).toBeGreaterThanOrEqual(2);
    expect(d.cw).toBeLessThan(d.w);
    expect(d.ch).toBeGreaterThanOrEqual(2);
    expect(d.ch).toBeLessThan(d.h);
    expect(d.coarseElev.length).toBe(d.cw * d.ch);
  });
  it('includes landOnly in terrain cache key', () => {
    const base = {
      kind: 'globe' as const,
      w: 800,
      h: 600,
      dpr: 2,
      translate: [400, 300] as [number, number],
      scale: 280,
      rotate: [-10, -45, 0] as [number, number, number],
    };
    expect(terrainKey({ ...base, landOnly: true })).not.toBe(terrainKey({ ...base, landOnly: false }));
  });
});
