import { describe, expect, test } from 'vitest';
import { buildWorld } from '../src/world';
import { newGame, step, applyPeace, joinWar, refuseCall, TICKS_PER_MONTH, realmShare, reinforce, recallGuard, launchAttack, type State } from '../src/sim';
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

describe('reinforcement', () => {
  /** 赵国长平受秦军进攻：只看攻防，不跑电脑决策。 */
  function siege(guardShare: number) {
    const s = newGame(world, 'zhao', 'normal', 777);
    const cp = world.byId.get('changping')!;
    const zhao = s.nations.zhao, qin = s.nations.qin;
    zhao.troops = 20000; qin.troops = 40000;
    if (guardShare > 0) {
      const r = reinforce(s, 'zhao', cp, zhao.troops * guardShare);
      expect(r.ok).toBe(true);
    }
    launchAttack(s, world, 'qin', cp, 12000);
    let taken = -1;
    for (let t = 0; t < 600 && taken < 0; t++) {
      step(s, world);
      s.events.length = 0;
      if (s.provs[cp].controller === 'qin') taken = t;
      if (!s.attacks.some((a) => a.by === 'qin' && a.target === cp)) break;
    }
    return { s, cp, taken };
  }

  test('an undefended town falls, a reinforced one holds', () => {
    expect(siege(0).taken).toBeGreaterThanOrEqual(0);
    const held = siege(0.6);
    expect(held.taken).toBe(-1);
    expect(held.s.provs[held.cp].controller).toBe('zhao');
  });

  test('reinforcing moves troops, recalling brings them back', () => {
    const s = newGame(world, 'zhao', 'normal', 777);
    const hd = world.byId.get('handan')!;
    const before = s.nations.zhao.troops;
    const r = reinforce(s, 'zhao', hd, 1000);
    expect(r.ok).toBe(true);
    expect(s.provs[hd].guard).toBe(1000);
    expect(s.nations.zhao.troops).toBe(before - 1000);
    expect(reinforce(s, 'zhao', world.byId.get('xianyang')!, 1000).ok).toBe(false);
    expect(recallGuard(s, 'zhao', hd)).toBe(1000);
    expect(s.provs[hd].guard).toBe(0);
  });
});
