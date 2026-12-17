import { describe, expect, test } from 'vitest';
import { buildWorld } from '../src/world';
import { newGame, step, applyPeace, joinWar, refuseCall, TICKS_PER_MONTH, realmShare, type State } from '../src/sim';
import { runAI } from '../src/ai';

const world = buildWorld();

function resolveEvents(s: State) {
  for (const e of s.events.splice(0)) {
    const war = 'warId' in e ? s.wars.find((w) => w.id === e.warId) : undefined;
    if (!war) continue;
    if (e.kind === 'peaceDemand') applyPeace(s, world, war, war.att.includes(e.from) ? 'att' : 'def', e.provs, e.reparations);
    if (e.kind === 'peaceOffer') applyPeace(s, world, war, war.att.includes(e.from) ? 'def' : 'att', e.provs, e.reparations);
    if (e.kind === 'callToArms') refuseCall(s, war, s.player, e.from);
    void joinWar;
  }
}

export function runMonths(s: State, months: number) {
  for (let i = 0; i < months * TICKS_PER_MONTH; i++) {
    if (s.events.length) resolveEvents(s);
    step(s, world, { ai: runAI });
    if (s.ended) s.ended = null;
  }
}

describe('world', () => {
  test('every scenario city gets a territory with neighbours', () => {
    for (const p of world.provs) {
      expect(p.cells.length, p.name).toBeGreaterThan(20);
      expect(p.neighbors.length, p.name).toBeGreaterThan(0);
    }
  });
  test('map is deterministic', () => {
    const again = buildWorld();
    expect(again.provs.map((p) => p.cells.length)).toEqual(world.provs.map((p) => p.cells.length));
  });
});

describe('simulation', () => {
  test('a full game of computer players stays sane', () => {
    const s = newGame(world, 'zhou', 'normal', 777);
    const snap: string[] = [];
    for (let y = 0; y < 39; y++) {
      runMonths(s, 12);
      for (const n of Object.values(s.nations)) {
        expect(Number.isFinite(n.troops)).toBe(true);
        expect(Number.isFinite(n.gold)).toBe(true);
      }
      if (y % 6 === 5) snap.push(`${y + 1}y: ` + s.order.filter((id) => s.nations[id].alive).map((id) => `${s.nations[id].name}${Math.round(realmShare(s, world, id) * 100)}%/${Math.round(s.nations[id].troops)}`).join(' ') + ` wars=${s.wars.length}`);
    }
    console.log(snap.join('\n'));
    for (const id of ['qin','zhao','chu']) { const n = s.nations[id]; console.log(id, Math.round(n.gold), Math.round(n.stability), Math.round(n.infamy), JSON.stringify(s.coalitions[id]??[]), s.claims.filter(c=>c.by===id).length); }
    console.log('wars declared', s.log.filter((l) => l.text.includes('宣战')).length, 'peaces', s.log.filter((l) => l.kind === 'peace').length);
    console.log(s.log.filter((l) => l.kind === 'peace' || l.kind === 'war').slice(-25).map((l) => l.text).join('\n'));
    // 39 年里必须发生过战争与议和
    expect(s.log.some((l) => l.kind === 'peace')).toBe(true);
  });
});
