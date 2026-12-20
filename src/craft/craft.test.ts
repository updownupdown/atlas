import { describe, expect, it } from 'vitest';
import { seeded } from '../lib/rand';
import { hills, landform, LANDFORMS, flowPath, sight, at, grad, bearingDeg, profile } from './terrain';
import { wrapLon, coordOptions } from './games';

describe('terrain', () => {
  it('makes every landform with sane heights', () => {
    const rand = seeded('lf');
    for (const k of LANDFORMS) {
      for (let i = 0; i < 5; i++) {
        const t = landform(k, rand);
        expect(t.max).toBeGreaterThan(t.min);
        expect(Number.isFinite(t.interval)).toBe(true);
        expect((t.max - t.min) / t.interval).toBeGreaterThan(3);
        expect((t.max - t.min) / t.interval).toBeLessThan(40);
      }
    }
  });
  it('water runs downhill', () => {
    const rand = seeded('flow');
    for (let i = 0; i < 20; i++) {
      const t = hills(rand);
      const path = flowPath(t, [0.5, 0.5]);
      for (let k = 1; k < path.length; k++) expect(at(t, ...path[k])).toBeLessThanOrEqual(at(t, ...path[k - 1]) );
    }
  });
  it('gradient points uphill and bearings read clockwise from north', () => {
    expect(bearingDeg([0.5, 0.5], [0.5, 0.2])).toBeCloseTo(0);
    expect(bearingDeg([0.5, 0.5], [0.8, 0.5])).toBeCloseTo(90);
    expect(bearingDeg([0.5, 0.5], [0.5, 0.8])).toBeCloseTo(180);
    const rand = seeded('g');
    const t = hills(rand);
    const [gx, gy] = grad(t, 0.4, 0.6);
    const e = 0.01, L = Math.hypot(gx, gy);
    expect(at(t, 0.4 + (gx / L) * e, 0.6 + (gy / L) * e)).toBeGreaterThan(at(t, 0.4 - (gx / L) * e, 0.6 - (gy / L) * e));
  });
  it('line of sight is sometimes clear and sometimes blocked', () => {
    const rand = seeded('sight');
    let seen = 0, hidden = 0;
    for (let i = 0; i < 200; i++) {
      const t = hills(rand);
      const s = sight(t, [0.2 + rand() * 0.2, 0.2 + rand() * 0.6], [0.6 + rand() * 0.2, 0.2 + rand() * 0.6]);
      if (s.clearance > 6) seen++;
      if (s.clearance < -12) hidden++;
      expect(profile(t, [0.1, 0.1], [0.9, 0.9], 20).length).toBe(21);
    }
    expect(seen).toBeGreaterThan(5);
    expect(hidden).toBeGreaterThan(20);
  });
  it('wraps longitudes and produces 4 unique coordinate options', () => {
    expect(wrapLon(190)).toBe(-170);
    expect(wrapLon(-190)).toBe(170);
    expect(wrapLon(0)).toBe(0);
    const rand = seeded('coords');
    for (const pt of [[179, 0], [-178, -10], [0, 0], [10, 50], [-165, 65]] as [number, number][]) {
      const opts = coordOptions(pt, rand);
      expect(opts.length).toBe(4);
      expect(opts).toContainEqual(pt);
      const keys = opts.map((o) => `${o[0]},${o[1]}`);
      expect(new Set(keys).size).toBe(4);
      for (const [lon, lat] of opts) {
        expect(lon).toBeGreaterThanOrEqual(-180);
        expect(lon).toBeLessThanOrEqual(180);
        expect(lat).toBeGreaterThanOrEqual(-90);
        expect(lat).toBeLessThanOrEqual(90);
      }
    }
  });
});
