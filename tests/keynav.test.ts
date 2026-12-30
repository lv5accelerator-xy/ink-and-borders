import { describe, expect, test } from 'vitest';
import { arrowDir, nextProv, type Dir } from '../src/keynav';
import { SCENARIOS, setScenario } from '../src/scenario';
import { buildWorld } from '../src/world';

const DIRS: Dir[] = ['up', 'down', 'left', 'right'];
const VEC = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;

describe('方向键选城', () => {
  test('只认四个方向键', () => {
    expect(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].map(arrowDir)).toEqual(DIRS);
    expect(arrowDir('KeyQ')).toBeNull();
    expect(arrowDir('Enter')).toBeNull();
  });

  for (const sc of SCENARIOS) {
    test(`${sc.id}：每一步都朝所按的方向，从任一城出发能走到所有城`, () => {
      setScenario(sc.id);
      const w = buildWorld();
      const adj = w.provs.map((a, i) => DIRS.map((d) => {
        const t = nextProv(w, i, d);
        if (t !== i) {
          const b = w.provs[t];
          expect((b.seedX - a.seedX) * VEC[d][0] + (b.seedY - a.seedY) * VEC[d][1], `${a.name} ${d} ${b.name}`).toBeGreaterThan(0);
        }
        return t;
      }));
      for (let start = 0; start < adj.length; start++) {
        const seen = new Set([start]);
        const queue = [start];
        while (queue.length) for (const t of adj[queue.pop()!]) if (!seen.has(t)) { seen.add(t); queue.push(t); }
        expect(seen.size, `从${w.provs[start].name}出发`).toBe(w.provs.length);
      }
      setScenario('warring');
    });
  }

  test('地图边上没有城的方向，留在原处', () => {
    setScenario('warring');
    const w = buildWorld();
    const top = w.provs.reduce((a, b) => (b.seedY < a.seedY ? b : a));
    expect(nextProv(w, top.index, 'up')).toBe(top.index);
  });
});
