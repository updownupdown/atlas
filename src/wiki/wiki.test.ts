import { describe, it, expect } from 'vitest';
import { parseSections } from './wiki';

describe('wikipedia text', () => {
  it('splits sections, keeps subheads and drops reference lists', () => {
    const t = 'Lede.\n\n\n== History ==\nOld times.\n\n=== Early ===\nVery old.\n=== Empty ===\n\n== Geography ==\nHills.\n\n== See also ==\nOther.\n\n== References ==\nRef.';
    const s = parseSections(t);
    expect(s.map((x) => x.title)).toEqual(['History', 'Geography']);
    expect(s[0].body).toEqual([{ kind: 'p', text: 'Old times.' }, { kind: 'h', text: 'Early' }, { kind: 'p', text: 'Very old.' }]);
  });
});
