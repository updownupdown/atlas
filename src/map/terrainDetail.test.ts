import { describe, expect, it } from 'vitest';
import { areaFor } from './terrainDetail';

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
});
