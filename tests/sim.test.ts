import { readFileSync } from 'node:fs';
import { histAnnals, verdict } from '../src/annals';
import { HISTORY, runHistory, resolveHistory } from '../src/history';
import { describe, expect, test } from 'vitest';
import { buildWorld } from '../src/world';
import { newGame, step, applyPeace, joinWar, refuseCall, TICKS_PER_MONTH, realmShare, reinforce, recallGuard, launchAttack, rivalsOf, guardCap, troopCap, troopRegen, graceMult, STALL_TICKS, CREEP_TICKS, defenseOf, guardTotal, traitOf, attackMult, lootOf, momentumOf, continueConquest, remainingRivals, declareWar, inviteAlly, goalProgress, ultimatumTarget, cedeProv, truceUntil, returnCity, curbMult, DEFECT_MONTHS, atWar, hasClaim, lendJingTerms, lendJing, sphereBlocks, cessionPlan, monthlyIncome, wouldSplit, coalitionThreat, sideOf, upgradeTech, techCost, TECH_MAX, type State } from '../src/sim';
import { runAI } from '../src/ai';
import { SCENARIOS, SCENARIO, NATIONS, setScenario, battleYear, playableOf } from '../src/scenario';
import { battleState } from '../src/sim';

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
  function siege(guard: boolean) {
    const s = newGame(world, 'zhao', 'normal', 777);
    const cp = world.byId.get('changping')!;
    const zhao = s.nations.zhao, qin = s.nations.qin;
    zhao.troops = troopCap(s, world, 'zhao'); qin.troops = 40000;
    if (guard) {
      const r = reinforce(s, world, 'zhao', cp, 99999);
      expect(r.ok).toBe(true);
      // 一城驻军有上限，且不占兵力上限
      expect(r.sent).toBeLessThanOrEqual(guardCap(s, world, cp));
      expect(troopRegen(s, world, 'zhao')).toBeGreaterThan(0);
      expect(reinforce(s, world, 'zhao', cp, 1000).ok).toBe(false);
    }
    launchAttack(s, world, 'qin', cp, 3000);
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
    expect(siege(false).taken).toBeGreaterThanOrEqual(0);
    const held = siege(true);
    expect(held.taken).toBe(-1);
    expect(held.s.provs[held.cp].controller).toBe('zhao');
  });

  test('reinforcing moves troops, recalling brings them back', () => {
    const s = newGame(world, 'zhao', 'normal', 777);
    const hd = world.byId.get('handan')!;
    const before = s.nations.zhao.troops;
    const r = reinforce(s, world, 'zhao', hd, 1000);
    expect(r.ok).toBe(true);
    expect(s.provs[hd].guard).toBe(1000);
    expect(s.nations.zhao.troops).toBe(before - 1000);
    expect(reinforce(s, world, 'zhao', world.byId.get('xianyang')!, 1000).ok).toBe(false);
    expect(recallGuard(s, 'zhao', hd)).toBe(1000);
    expect(s.provs[hd].guard).toBe(0);
  });
});

describe('contested wilderness', () => {
  /** 找一块两国都相邻的无主之地 */
  function contested() {
    const s = newGame(world, 'zhao', 'normal', 777);
    for (let p = 0; p < s.provs.length; p++) {
      if (s.provs[p].owner !== null) continue;
      const near = new Set(world.provs[p].neighbors.map((n) => s.provs[n].controller).filter((c): c is string => !!c));
      const pair = [...near].filter((id) => !s.alliances.some(([a, b]) => near.has(a) && near.has(b) && (a === id || b === id)));
      if (pair.length >= 2) return { s, p, a: pair[0], b: pair[1] };
    }
    throw new Error('no contested wilderness');
  }

  test('two armies on the same empty land fight, the larger one wins it', () => {
    const { s, p, a, b } = contested();
    s.nations[a].troops = 20000; s.nations[b].troops = 20000;
    const big = launchAttack(s, world, a, p, 6000)!;
    const small = launchAttack(s, world, b, p, 2000)!;
    expect(rivalsOf(s, big)).toContain(small);
    for (let t = 0; t < 900 && s.provs[p].controller === null; t++) { step(s, world); s.events.length = 0; }
    expect(s.provs[p].controller).toBe(a);
    // 交锋有伤亡：大军折损应多于单纯开荒
    const alone = contested();
    alone.s.nations[alone.a].troops = 20000;
    const solo = launchAttack(alone.s, world, alone.a, alone.p, 6000)!;
    let soloLeft = 0;
    for (let t = 0; t < 900 && alone.s.provs[alone.p].controller === null; t++) { soloLeft = solo.troops; step(alone.s, world); alone.s.events.length = 0; }
    expect(big.troops).toBeLessThan(soloLeft);
  });
});

describe('pacing', () => {
  test('a hopeless attack pulls back on its own instead of tying troops up forever', () => {
    const s = newGame(world, 'zhao', 'normal', 5);
    const target = s.provs.findIndex((p, i) => p.controller === 'qin' && world.provs[i].neighbors.some((n) => s.provs[n].controller === 'zhao'));
    s.provs[target].guard = 3000;
    const before = s.nations.zhao.troops;
    const a = launchAttack(s, world, 'zhao', target, 200)!;
    expect(a).toBeTruthy();
    for (let t = 0; t < STALL_TICKS + 5; t++) { step(s, world); s.events.length = 0; }
    expect(s.attacks.includes(a)).toBe(false);
    expect(s.provs[target].controller).toBe('qin');
    // 残部回营
    expect(s.nations.zhao.troops).toBeGreaterThan(before - 200);
  });

  test('enemy pushes against the player are slowed early on, by difficulty', () => {
    const easy = newGame(world, 'zhao', 'easy', 1), normal = newGame(world, 'zhao', 'normal', 1), hard = newGame(world, 'zhao', 'hard', 1);
    expect(graceMult(easy)).toBeLessThan(graceMult(normal));
    expect(graceMult(normal)).toBeLessThan(1);
    expect(graceMult(hard)).toBe(1);
    normal.month = 9;
    expect(graceMult(normal)).toBe(1);
  });
});

describe('playing Qin', () => {
  /** 秦以七成兵力攻长平，返回攻下所用的刻数 */
  function takeChangping(player: string) {
    const s = newGame(world, player, 'normal', 5);
    s.nations.qin.troops = troopCap(s, world, 'qin');
    const cp = world.byId.get('changping')!;
    const goldBefore = s.nations.qin.gold;
    const a = launchAttack(s, world, 'qin', cp, s.nations.qin.troops * 0.7)!;
    let t = 0;
    while (s.attacks.includes(a) && t < 3000) { step(s, world); s.events.length = 0; t++; }
    return { s, cp, t, goldBefore };
  }

  test('the Qin reforms are full strength for the player and halved for the computer', () => {
    const asQin = newGame(world, 'qin', 'normal', 5), asZhao = newGame(world, 'zhao', 'normal', 5);
    expect(traitOf(asQin, 'qin').attack).toBeGreaterThan(traitOf(asZhao, 'qin').attack);
    expect(traitOf(asZhao, 'qin').attack).toBeGreaterThan(1);
    expect(traitOf(asQin, 'qin').infamy).toBeLessThan(traitOf(asZhao, 'qin').infamy);
    expect(traitOf(asQin, 'zhao').attack).toBe(1.125); // 赵「胡服骑射」电脑执掌时减半
  });

  test('a big Qin army takes Changping quickly and is paid for it', () => {
    const { s, cp, t, goldBefore } = takeChangping('qin');
    expect(s.provs[cp].controller).toBe('qin');
    expect(t).toBeLessThan(150); // 约 15 秒内
    expect(s.nations.qin.gold).toBeGreaterThanOrEqual(goldBefore + lootOf(s.provs[cp].dev).gold - 1);
    expect(momentumOf(s, 'qin')).toBe(1);
    expect(attackMult(s, 'qin')).toBeGreaterThan(traitOf(s, 'qin').attack);
    // 两个月不再破城，势头散去
    s.month += 3;
    expect(momentumOf(s, 'qin')).toBe(0);
  });
});

describe('after unification', () => {
  test('a winner can keep conquering until every other state is gone', () => {
    const s = newGame(world, 'qin', 'normal', 9);
    // 把六成以上的土地划给秦，触发一统
    const sorted = s.provs.map((_, i) => i).filter((i) => s.provs[i].owner && s.provs[i].owner !== 'qin');
    for (const i of sorted) {
      if (realmShare(s, world, 'qin') >= 0.62) break;
      const o = s.provs[i].owner!;
      if (s.nations[o].capital === i) continue;
      s.provs[i].owner = 'qin'; s.provs[i].controller = 'qin';
    }
    s.month = TICKS_PER_MONTH - 1; s.tick = TICKS_PER_MONTH * 1 - 1;
    for (let t = 0; t < TICKS_PER_MONTH && !s.ended; t++) { s.events.length = 0; step(s, world, { ai: runAI }); }
    expect(s.ended?.win).toBe(true);
    expect(remainingRivals(s).length).toBeGreaterThan(0);
    expect(continueConquest(s)).toBe(true);
    expect(s.ended).toBeNull();
    // 继续征战后，不再因疆域或年限结束
    s.month = 12 * 50;
    for (let t = 0; t < TICKS_PER_MONTH * 2; t++) { s.events.length = 0; step(s, world, { ai: runAI }); }
    expect(s.ended).toBeNull();
    // 灭尽诸国才终局
    for (const id of remainingRivals(s)) s.nations[id].alive = false;
    for (let t = 0; t < TICKS_PER_MONTH && !s.ended; t++) { s.events.length = 0; step(s, world, { ai: runAI }); }
    expect(s.ended?.win).toBe(true);
    expect(s.ended?.text).toContain('尽灭诸国');
    expect(continueConquest(s)).toBe(false);
  });
});

describe('scenarios', () => {
  for (const sc of SCENARIOS) {
    test(`${sc.name}: map, capitals and ten years of computer play`, () => {
      setScenario(sc.id);
      try {
        const w = buildWorld();
        for (const p of w.provs) {
          expect(p.cells.length, `${sc.id} ${p.name}`).toBeGreaterThan(20);
          expect(p.neighbors.length, `${sc.id} ${p.name}`).toBeGreaterThan(0);
        }
        for (const n of sc.nations) {
          const cap = w.byId.get(n.capital);
          expect(cap, `${sc.id} ${n.id} capital`).toBeDefined();
          expect(sc.seeds[cap!][4], `${sc.id} ${n.id} owns its capital`).toBe(n.id);
        }
        for (const id of Object.keys(sc.battles)) expect(w.byId.has(id), `${sc.id} battle ${id}`).toBe(true);
        const minor = sc.nations.find((n) => n.minor)!.id;
        const s = newGame(w, minor, 'normal', 42);
        expect(s.scenario).toBe(sc.id);
        for (let m = 0; m < 120 * TICKS_PER_MONTH; m++) {
          if (s.events.length) s.events.length = 0;
          step(s, w, { ai: runAI });
          if (s.ended) s.ended = null;
        }
        for (const n of Object.values(s.nations)) {
          expect(Number.isFinite(n.troops)).toBe(true);
          expect(Number.isFinite(n.gold)).toBe(true);
        }
        // 十年里总得打过仗
        expect(s.log.some((l) => l.kind === 'war' || l.kind === 'peace')).toBe(true);
      } finally {
        setScenario('warring');
      }
    }, 60000);
  }
});

describe('battle chronicles follow the calendar', () => {
  test('every battle has a year', () => {
    for (const sc of SCENARIOS) for (const [id, text] of Object.entries(sc.battles)) expect(battleYear(text), `${sc.id} ${id}`).not.toBeNull();
  });

  test('in the Red Cliffs scenario, Yiling waits for 222 while Red Cliffs fires at once', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'shu', 'normal', 1);
      expect(battleState(s, 'chibi')).toBe('due');
      expect(battleState(s, 'yiling')).toBe('future');
      expect(battleState(s, 'guandu')).toBe('past');
      // 刘备在 208 年攻下夷陵，不应弹出夷陵之战
      const yl = w.byId.get('yiling')!;
      s.provs[yl].controller = 'wei';
      const nb = w.provs[yl].neighbors.find((n) => s.provs[n].owner !== null)!;
      s.provs[nb].owner = 'shu'; s.provs[nb].controller = 'shu';
      s.wars.push({ id: 900, name: 't', att: ['shu'], def: ['wei'], start: 0 });
      s.nations.shu.troops = 50000;
      const a = launchAttack(s, w, 'shu', yl, 40000);
      expect(a).toBeTruthy();
      for (let t = 0; t < 600 && s.provs[yl].controller !== 'shu'; t++) { step(s, w); s.events = s.events.filter((e) => e.kind === 'battle'); }
      expect(s.provs[yl].controller).toBe('shu');
      expect(s.events.some((e) => e.kind === 'battle')).toBe(false);
      s.month = (222 - 208) * 12;
      expect(battleState(s, 'yiling')).toBe('due');
    } finally {
      setScenario('warring');
    }
  });
});

describe('attacks pushed back by reinforcements', () => {
  /** 赵军先占上风，打到一半秦军大举增援，把攻势压住 */
  function pushedBack(player: string) {
    const s = newGame(world, player, 'normal', 5);
    // 只看攻势受挫的处理：名将都按兵不动
    s.posts = {}; s.pinned = Object.fromEntries((SCENARIO.generals ?? []).map((g) => [g.id, true]));
    const target = s.provs.findIndex((p, i) => p.controller === 'qin' && world.provs[i].neighbors.some((n) => s.provs[n].controller === 'zhao'));
    s.nations.zhao.troops = 50000;
    s.nations.qin.troops = troopCap(s, world, 'qin');
    const a = launchAttack(s, world, 'zhao', target, defenseOf(s, world, target) * 1.5)!;
    for (let t = 0; t < 60; t++) { step(s, world); s.events.length = 0; }
    const mid = a.progress;
    // 增援到攻方兵力只剩守备的 45% 左右
    s.provs[target].guard += (a.troops / 0.45 - defenseOf(s, world, target)) / 1.8 / 1.5;
    for (let t = 0; t < CREEP_TICKS * 2; t++) { step(s, world); s.events.length = 0; }
    return { s, a, mid };
  }
  test('the player decides whether to pull back; the computer gives up on its own', () => {
    const mine = pushedBack('zhao');
    expect(mine.mid).toBeGreaterThan(0.1);
    expect(mine.a.progress).toBeGreaterThan(0);
    expect(mine.s.attacks.includes(mine.a)).toBe(true);
    const ai = pushedBack('qin');
    expect(ai.s.attacks.includes(ai.a)).toBe(false);
  });
});

describe('human and computer are balanced separately', () => {
  test('a nation the scenario weakens for the computer is not weakened for the player', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const asWei = newGame(w, 'wei', 'normal', 1), asWu = newGame(w, 'wu', 'normal', 1);
      expect(asWei.nations.wei.strength).toBe(1);
      expect(asWu.nations.wei.strength).toBeLessThan(1);
      // 同一国，玩家执掌时兵力上限更高（常难度另有一成加成）
      expect(troopCap(asWei, w, 'wei')).toBeGreaterThan(troopCap(asWu, w, 'wei') * 1.8);
    } finally {
      setScenario('warring');
    }
  });
});

describe('auto defence', () => {
  /** 赵国同时被秦从几处攻打 */
  function invaded(ratio: number) {
    const s = newGame(world, 'zhao', 'hard', 5);
    s.defendRatio = ratio;
    s.nations.qin.troops = 60000;
    s.nations.zhao.troops = troopCap(s, world, 'zhao');
    const fronts = s.provs.map((_, i) => i).filter((i) => s.provs[i].controller === 'zhao' && world.provs[i].neighbors.some((n) => s.provs[n].controller === 'qin')).slice(0, 3);
    const attacks = fronts.map((p) => launchAttack(s, world, 'qin', p, 1500)!);
    return { s, fronts, attacks };
  }

  test('threatened towns get garrisons within the cap, and the attacks stall', () => {
    const { s, fronts, attacks } = invaded(0.5);
    for (let t = 0; t < 10; t++) { step(s, world); s.events.length = 0; }
    for (const p of fronts) expect(s.provs[p].guard, world.provs[p].name).toBeGreaterThan(0);
    const total = s.nations.zhao.troops + guardTotal(s, 'zhao');
    expect(guardTotal(s, 'zhao')).toBeLessThanOrEqual(total * 0.5 + 1);
    for (let t = 0; t < 400; t++) { step(s, world); s.events.length = 0; }
    for (const p of fronts) expect(s.provs[p].controller).toBe('zhao');
    // 秦军受挫撤走后，驻军收回
    expect(attacks.every((a) => !s.attacks.includes(a))).toBe(true);
    expect(guardTotal(s, 'zhao')).toBe(0);
  });

  test('when the enemy piles in, more troops go even past the cap, keeping a tenth in hand', () => {
    const { s, fronts } = invaded(0.4);
    for (let t = 0; t < 10; t++) { step(s, world); s.events.length = 0; }
    const before = s.provs[fronts[0]].guard;
    launchAttack(s, world, 'qin', fronts[0], 2000);
    for (let t = 0; t < 10; t++) { step(s, world); s.events.length = 0; }
    expect(s.provs[fronts[0]].guard).toBeGreaterThan(before + 500);
    const total = s.nations.zhao.troops + guardTotal(s, 'zhao');
    expect(guardTotal(s, 'zhao')).toBeGreaterThan(total * 0.4);
    expect(s.nations.zhao.troops).toBeGreaterThanOrEqual(total * 0.1 - 1);
    expect(s.log.some((l) => l.text.includes('自动守土动用后备兵力'))).toBe(true);
    for (let t = 0; t < 200; t++) { step(s, world); s.events.length = 0; }
    expect(s.provs[fronts[0]].controller).toBe('zhao');
  });

  test('switched off, nothing is sent', () => {
    const { s, fronts } = invaded(0);
    for (let t = 0; t < 10; t++) { step(s, world); s.events.length = 0; }
    for (const p of fronts) expect(s.provs[p].guard).toBe(0);
  });
});

describe('allies join only when invited', () => {
  function pact() {
    const s = newGame(world, 'zhao', 'normal', 7);
    s.alliances = [['zhao', 'yan']];
    s.opinion.yan.zhao = 80;
    return s;
  }

  test('declaring war does not drag the ally in', () => {
    const s = pact();
    const r = declareWar(s, world, 'zhao', 'wei');
    expect(r.ok).toBe(true);
    expect(r.war!.att).toEqual(['zhao']);
  });

  test('being attacked does not drag the ally in either', () => {
    const s = pact();
    const r = declareWar(s, world, 'wei', 'zhao');
    expect(r.war!.def).not.toContain('yan');
  });

  test('a friendly ally accepts the invitation, and can be asked only once', () => {
    const s = pact();
    const war = declareWar(s, world, 'wei', 'zhao').war!;
    expect(inviteAlly(s, war, 'yan').ok).toBe(true);
    expect(war.def).toContain('yan');
    expect(inviteAlly(s, war, 'yan').ok).toBe(false);
  });

  test('a cold ally declines but keeps the alliance', () => {
    const s = pact();
    s.opinion.yan.zhao = -60;
    const war = declareWar(s, world, 'zhao', 'wei').war!;
    expect(inviteAlly(s, war, 'yan').ok).toBe(false);
    expect(war.att).not.toContain('yan');
    expect(s.alliances).toContainEqual(['zhao', 'yan']);
  });
});

describe('national upgrades', () => {
  test('each level costs more, caps at five, and raises the stat', () => {
    const s = newGame(world, 'qin', 'normal', 3);
    s.nations.qin.gold = 5000;
    const cap0 = troopCap(s, world, 'qin'), atk0 = attackMult(s, 'qin');
    const costs: number[] = [];
    for (let i = 0; i < TECH_MAX; i++) { costs.push(techCost(s, 'qin', 'levy')); expect(upgradeTech(s, 'qin', 'levy').ok).toBe(true); }
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    expect(upgradeTech(s, 'qin', 'levy').ok).toBe(false);
    expect(troopCap(s, world, 'qin')).toBeGreaterThan(cap0 * 1.25);
    upgradeTech(s, 'qin', 'arms');
    expect(attackMult(s, 'qin')).toBeCloseTo(atk0 * 1.08, 5);
  });

  test('not enough gold, no upgrade', () => {
    const s = newGame(world, 'qin', 'normal', 3);
    s.nations.qin.gold = 10;
    expect(upgradeTech(s, 'qin', 'farm').ok).toBe(false);
    expect(s.nations.qin.gold).toBe(10);
  });
});

describe('allied leader makes peace', () => {
  test('a peace signed by the leading ally does not stop your own war', () => {
    setScenario('sanguo');
    const w = buildWorld();
    const s = newGame(w, 'shu', 'normal', 4);
    const war = s.wars.find((x) => x.name === '赤壁之战')!;
    expect(war.def[0]).toBe('wu');
    s.nations.shu.troops = 8000;
    const jl = w.byId.get('jiangling')!;
    const target = s.provs[jl].controller === 'wei' ? jl : s.provs.map((_, i) => i).find((i) => s.provs[i].controller === 'wei' && w.provs[i].neighbors.some((n) => s.provs[n].controller === 'shu'))!;
    const atk = launchAttack(s, w, 'shu', target, 3000)!;
    expect(atk).toBeTruthy();
    applyPeace(s, w, war, 'att', [], false);
    expect(s.wars.includes(war)).toBe(false);
    const mine = s.wars.find((x) => x.att.includes('shu') || x.def.includes('shu'))!;
    expect(mine).toBeTruthy();
    expect(mine.att[0]).toBe('shu');
    expect(mine.def).toContain('wei');
    expect(s.wars.some((x) => (x.att.includes('wu') && x.def.includes('wei')) || (x.def.includes('wu') && x.att.includes('wei')))).toBe(false);
    expect(s.attacks.includes(atk)).toBe(true);
    setScenario('warring');
  });
});

describe('infamy tools', () => {
  test('returning a ceded city refunds infamy and pleases the old owner', () => {
    const s = newGame(world, 'qin', 'normal', 6);
    const war = s.wars.find((x) => x.att.includes('qin') || x.def.includes('qin'))!;
    const zhaoCity = s.provs.map((_, i) => i).find((i) => s.provs[i].owner === 'zhao' && s.nations.zhao.capital !== i && world.provs[i].neighbors.some((n) => s.provs[n].owner === 'qin'))!;
    s.provs[zhaoCity].controller = 'qin';
    applyPeace(s, world, war, sideOf(war, 'qin')!, [zhaoCity], false);
    expect(s.provs[zhaoCity].owner).toBe('qin');
    expect(s.provs[zhaoCity].prev).toBe('zhao');
    const inf = s.nations.qin.infamy, op = s.opinion.zhao.qin;
    const r = returnCity(s, world, 'qin', zhaoCity);
    expect(r.ok).toBe(true);
    expect(s.provs[zhaoCity].owner).toBe('zhao');
    expect(s.nations.qin.infamy).toBeLessThan(inf);
    expect(s.opinion.zhao.qin).toBeGreaterThan(op);
  });

  test('a strong coalition warns before it strikes', () => {
    const s = newGame(world, 'qin', 'normal', 6);
    s.wars = [];
    s.nations.qin.infamy = 64;
    s.nations.qin.troops = 1000;
    for (const o of ['zhao', 'chu', 'wei', 'han']) { s.opinion[o].qin = -80; s.nations[o].troops = 20000; }
    s.coalitions.qin = ['zhao', 'chu', 'wei', 'han'];
    expect(coalitionThreat(s, 'qin').strong).toBe(true);
    for (let t = 0; t < TICKS_PER_MONTH * 2 && !s.events.some((e) => e.kind === 'coalitionWarn'); t++) step(s, world);
    expect(s.events.some((e) => e.kind === 'coalitionWarn')).toBe(true);
    expect(s.wars.some((w) => w.name.startsWith('合纵'))).toBe(false);
  });
});

describe('historical goals', () => {
  test('every playable nation has five to seven goals, none already met at the start', () => {
    for (const sc of SCENARIOS) {
      setScenario(sc.id);
      const w = buildWorld();
      for (const n of sc.nations.filter((x) => !x.minor)) {
        const s = newGame(w, n.id, 'normal', 2);
        expect(s.goals?.length, `${sc.id}:${n.id}`).toBeGreaterThanOrEqual(5);
        expect(s.goals!.length).toBeLessThanOrEqual(7);
        for (const g of s.goals!) {
          if (g.take) for (const id of g.take) expect(w.byId.has(id), `${sc.id}:${n.id}:${id}`).toBe(true);
          expect(goalProgress(s, w, g).done, `${sc.id}:${n.id}:${g.title}`).toBe(false);
        }
      }
    }
    setScenario('warring');
  });

  test('taking the target city pays the reward once', () => {
    const s = newGame(world, 'qin', 'normal', 3);
    const hd = world.byId.get('handan')!;
    const gold = s.nations.qin.gold;
    s.provs[hd].controller = 'qin';
    for (let t = 0; t < TICKS_PER_MONTH + 1; t++) step(s, world);
    expect(s.goals![0].done).toBe(true);
    expect(s.events.some((e) => e.kind === 'goal')).toBe(true);
    expect(s.nations.qin.gold).toBeGreaterThan(gold + 150);
  });
});

describe('ultimatum', () => {
  test('ceding a border city buys a two-year truce', () => {
    const s = newGame(world, 'han', 'normal', 3);
    s.wars = [];
    const p = ultimatumTarget(s, world, 'qin')!;
    expect(p).toBeDefined();
    expect(s.provs[p].owner).toBe('han');
    cedeProv(s, world, 'qin', p);
    expect(s.provs[p].owner).toBe('qin');
    expect(truceUntil(s, 'qin', 'han')).toBeGreaterThan(s.month + 20);
  });
});

describe('cessions stay in one piece', () => {
  const qinWar = (s: State) => {
    s.wars = [];
    declareWar(s, world, 'qin', 'zhao');
    return s.wars.find((x) => x.att.includes('qin') && x.def.includes('zhao'))!;
  };
  const touchesQin = (s: State, i: number) => world.provs[i].neighbors.some((n) => s.provs[n].owner === 'qin');

  test('a city that does not touch the winner stays with its owner', () => {
    const s = newGame(world, 'wei', 'normal', 8);
    const war = qinWar(s);
    const far = s.provs.map((_, i) => i).find((i) => s.provs[i].owner === 'zhao' && s.nations.zhao.capital !== i && !touchesQin(s, i)
      && !world.provs[i].neighbors.some((n) => touchesQin(s, n)))!;
    expect(far).toBeDefined();
    applyPeace(s, world, war, 'att', [far], false);
    expect(s.provs[far].owner).toBe('zhao');
  });

  test('a city behind a ceded border city goes with it, whatever the order', () => {
    const s = newGame(world, 'wei', 'normal', 8);
    const war = qinWar(s);
    const zhao = s.provs.map((_, i) => i).filter((i) => s.provs[i].owner === 'zhao' && s.nations.zhao.capital !== i);
    let pair: [number, number] | undefined;
    for (const a of zhao) {
      if (!touchesQin(s, a)) continue;
      const b = world.provs[a].neighbors.find((n) => zhao.includes(n) && !touchesQin(s, n));
      if (b !== undefined) { pair = [a, b]; break; }
    }
    expect(pair).toBeDefined();
    const [a, b] = pair!;
    applyPeace(s, world, war, 'att', [b, a], false);
    expect(s.provs[a].owner).toBe('qin');
    expect(s.provs[b].owner).toBe('qin');
  });

  test('a cut-off scrap of the loser is handed over too', () => {
    const s = newGame(world, 'wei', 'normal', 8);
    qinWar(s);
    // 造一块孤悬的赵地：四邻都改成秦
    const scrap = s.provs.map((_, i) => i).find((i) => s.provs[i].owner === 'zhao' && s.nations.zhao.capital !== i && world.provs[i].neighbors.length >= 2
      && world.provs[i].neighbors.every((n) => s.nations.zhao.capital !== n))!;
    for (const n of world.provs[scrap].neighbors) s.provs[n].owner = 'qin';
    const border = s.provs.map((_, i) => i).find((i) => i !== scrap && s.provs[i].owner === 'zhao' && touchesQin(s, i) && s.nations.zhao.capital !== i
      && !world.provs[scrap].neighbors.includes(i))!;
    const plan = cessionPlan(s, world, ['qin'], ['zhao'], [border]);
    expect(plan.take.map((t) => t.prov)).toContain(border);
    expect(plan.swept).toContain(scrap);
  });

  test('ultimatums and returns never leave the giver split in two', () => {
    for (const seed of [1, 2, 3, 4]) {
      const s = newGame(world, 'zhao', 'normal', seed);
      const t = ultimatumTarget(s, world, 'qin');
      if (t !== undefined) expect(wouldSplit(s, world, 'zhao', t)).toBe(false);
    }
  });
});

describe('upkeep', () => {
  test('a small state at full strength still makes money', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'shu', 'normal', 3);
      s.wars = [];
      const n = s.nations.shu;
      n.troops = 50000;
      n.stability = 20;
      expect(monthlyIncome(s, 'shu')).toBeGreaterThan(0);
    } finally {
      setScenario('warring');
    }
  });
});

describe('borrowing Jingzhou (赤壁)', () => {
  const run = (s: State, w: ReturnType<typeof buildWorld>, months: number) => {
    for (let t = 0; t < months * TICKS_PER_MONTH; t++) {
      for (const e of s.events.splice(0)) void e;
      step(s, w, { ai: runAI });
      if (s.ended) s.ended = null;
    }
  };

  test('Wu leaves 荆南 to Liu Bei while they are allied', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'wei', 'normal', 5);
      expect(sphereBlocks(s, 'wu', 'jingnan')).toBe(true);
      s.alliances = [];
      expect(sphereBlocks(s, 'wu', 'jingnan')).toBe(false);
    } finally { setScenario('warring'); }
  });

  test('Wu lends the Jingzhou cities it holds and Liu Bei gets claims on the rest', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'wei', 'normal', 5);
      const jl = w.byId.get('jiangling')!;
      s.provs[jl].owner = 'wu'; s.provs[jl].controller = 'wu';
      const terms = lendJingTerms(s, w);
      expect(terms.provs).toContain(jl);
      lendJing(s, w, terms.provs, terms.claims);
      expect(s.provs[jl].owner).toBe('shu');
      expect(s.provs[jl].prev).toBe('wu');
      const cs = w.byId.get('changsha')!;
      expect(s.claims.some((c) => c.by === 'shu' && c.prov === cs)).toBe(true);
    } finally { setScenario('warring'); }
  });

  test('the event fires once around 210 when the alliance holds', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'wei', 'normal', 9);
      run(s, w, 30);
      const fired = s.scripted?.lendJing;
      if (s.alliances.some(([a, b]) => (a === 'wu' && b === 'shu') || (a === 'shu' && b === 'wu'))) expect(fired).toBeGreaterThanOrEqual(20);
      expect(s.log.filter((l) => l.text.startsWith('借荆州')).length).toBeLessThanOrEqual(1);
    } finally { setScenario('warring'); }
  });

  test('as Sun Quan you are asked first', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'wu', 'normal', 9);
      s.month = 23;
      for (let t = 0; t < TICKS_PER_MONTH * 2 && !s.events.some((e) => e.kind === 'history' && e.key === 'lendJing'); t++) {
        s.events = s.events.filter((e) => e.kind === 'history' && e.key === 'lendJing');
        step(s, w);
      }
      expect(s.events.some((e) => e.kind === 'history' && e.key === 'lendJing' && e.ask)).toBe(true);
    } finally { setScenario('warring'); }
  });
});

describe('historical events', () => {
  test('every event has a unique key, a known decider and a sane window', () => {
    const keys = new Set<string>();
    for (const h of HISTORY) {
      expect(keys.has(h.key)).toBe(false); keys.add(h.key);
      expect(h.from).toBeLessThan(h.until);
      setScenario(h.scenario);
      expect(NATIONS.some((n) => n.id === h.who)).toBe(true);
      for (const id of h.notify) expect(NATIONS.some((n) => n.id === id)).toBe(true);
    }
    setScenario('warring');
    for (const sc of ['warring', 'chuhan', 'sanguo', 'suimo']) expect(HISTORY.filter((h) => h.scenario === sc).length).toBeGreaterThanOrEqual(3);
  });

  test('为义帝发丧 sends Han against Chu with a claim on 彭城', () => {
    setScenario('chuhan');
    try {
      const w = buildWorld();
      const s = newGame(w, 'han', 'normal', 3);
      s.month = 14;
      runHistory(s, w);
      const ev = s.events.find((e) => e.kind === 'history' && e.key === 'yiDi');
      expect(ev && ev.kind === 'history' && ev.ask).toBe(true);
      if (ev && ev.kind === 'history') resolveHistory(s, w, ev.key, ev.data, true);
      expect(atWar(s, 'han', 'chu')).toBe(true);
      expect(hasClaim(s, 'han', w.byId.get('pengcheng')!)).toBe(true);
      expect(s.scripted?.yiDi).toBe(14);
    } finally { setScenario('warring'); }
  });

  test('an AI decider follows history and the other side is told', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'jingnan', 'normal', 3);
      s.month = 11;
      s.wars = s.wars.filter((x) => !(x.att.includes('shu') || x.def.includes('shu')) || !(x.att.includes('jingnan') || x.def.includes('jingnan')));
      runHistory(s, w);
      expect(atWar(s, 'shu', 'jingnan')).toBe(true);
      expect(s.provs.filter((p, i) => p.owner === 'jingnan' && hasClaim(s, 'shu', i)).length).toBeGreaterThan(0);
      expect(s.events.some((e) => e.kind === 'history')).toBe(false); // 荆南不在通知名单里
    } finally { setScenario('warring'); }
  });

  test('湘水划界 asks Liu Bei to return what was lent', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'shu', 'normal', 5);
      const jl = w.byId.get('jiangling')!;
      s.provs[jl].owner = 'wu'; s.provs[jl].controller = 'wu';
      lendJing(s, w, [jl], []);
      expect(s.lent).toContain(jl);
      s.provs[jl].core = true; // 借来多年已化为本土，仍算借地
      s.scripted = { lendJing: 20 };
      s.month = 84;
      runHistory(s, w);
      const ev = s.events.find((e) => e.kind === 'history' && e.key === 'xiangShui');
      expect(ev && ev.kind === 'history' && ev.ask).toBe(true);
      if (!ev || ev.kind !== 'history') return;
      expect(ev.data.claims).toContain(jl);
      resolveHistory(s, w, ev.key, ev.data, true);
      for (const p of ev.data.provs) expect(s.provs[p].owner).toBe('wu');
      // 不能连成一片的借地留在刘备手里，免得出飞地
      for (const p of ev.data.claims.filter((x) => !ev.data.provs.includes(x))) expect(s.provs[p].owner).toBe('shu');
    } finally { setScenario('warring'); }
  });

  test('events past their window are marked missed', () => {
    setScenario('suimo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'tang', 'normal', 5);
      s.month = 40;
      runHistory(s, w);
      expect(s.scripted?.jiangdu).toBe(-1);
    } finally { setScenario('warring'); }
  });
});

describe('historical mode', () => {
  const run = (s: State, w: ReturnType<typeof buildWorld>, months: number) => {
    for (let t = 0; t < months * TICKS_PER_MONTH; t++) { s.events.length = 0; step(s, w, { ai: runAI }); if (s.ended) s.ended = null; }
  };

  test('computer states follow the timeline: Qin takes Han around 前230', () => {
    const s = newGame(world, 'yan', 'normal', 3, true);
    s.month = 347; // 前232年12月
    for (const id of s.order) s.nations[id].troops = 0; // 让电脑无力自行开战也看得出是史实在推进
    run(s, world, 15);
    expect(s.nations.han.alive).toBe(false);
    expect(s.provs[world.byId.get('xinzheng')!].owner).toBe('qin');
    expect(s.log.some((l) => l.text.startsWith('史实：内史腾攻韩'))).toBe(true);
  });

  test('the computer does not start wars of its own', () => {
    const s = newGame(world, 'yan', 'normal', 4, true);
    run(s, world, 24);
    const wars = s.wars.filter((x) => !x.att.includes('yan') && !x.def.includes('yan'));
    expect(wars.every((x) => x.name === '长平之役')).toBe(true);
    expect(s.attacks.filter((a) => a.by !== 'yan' && s.provs[a.target].controller !== 'yan').length).toBe(0);
  });

  test('when history comes for you, that state declares war instead of taking your towns', () => {
    const s = newGame(world, 'han', 'normal', 5, true);
    s.month = 347;
    run(s, world, 2);
    expect(atWar(s, 'qin', 'han')).toBe(true);
    expect(s.provs[world.byId.get('xinzheng')!].owner).toBe('han');
  });

  test('events fire on their date in historical mode even when the usual conditions fail', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'wei', 'normal', 6, true);
      s.alliances = [];
      s.month = 24;
      runHistory(s, w);
      expect(s.scripted?.lendJing).toBe(24);
    } finally { setScenario('warring'); }
  });
});

describe('map fill and annals', () => {
  test('southern Fujian and Taiwan are on every map, and Taiwan can be reached across the strait', () => {
    for (const sc of ['warring', 'chuhan', 'sanguo', 'suimo']) {
      setScenario(sc);
      const w = buildWorld();
      const tw = w.byId.get('yizhou')!, mn = w.byId.get('minnan')!;
      expect(w.provs[tw].cells.length, sc).toBeGreaterThan(300);
      expect(w.provs[mn].cells.length, sc).toBeGreaterThan(150);
      expect(w.provs[tw].neighbors).toContain(mn);
    }
    setScenario('warring');
  });

  test('your wars and peace go into the annals', () => {
    const s = newGame(world, 'zhao', 'normal', 3);
    declareWar(s, world, 'zhao', 'yan');
    const war = s.wars.find((x) => x.att.includes('zhao') && x.def.includes('yan'))!;
    applyPeace(s, world, war, 'att', [], false);
    const texts = (s.annals ?? []).map((a) => a.text);
    expect(texts[0]).toContain('执掌赵国');
    expect(texts.some((t) => t.startsWith('向燕国宣战'))).toBe(true);
    expect(texts.some((t) => t.startsWith('与燕国议和'))).toBe(true);
  });

  test('the ending compares your result with history', () => {
    const yl = (y: number) => (y < 0 ? `前${-y}` : `${y}`);
    expect(verdict(histAnnals('warring', 'qin'), { unified: true, dead: false, year: -235, share: 0.6 }, yl)).toContain('比史实早 14 年');
    expect(verdict(histAnnals('warring', 'han'), { unified: false, dead: true, year: -240, share: 0 }, yl)).toContain('比史实早亡 10 年');
    expect(verdict(histAnnals('suimo', 'wagang'), { unified: true, dead: false, year: 630, share: 0.6 }, yl)).toContain('改写');
    for (const sc of SCENARIOS) for (const n of playableOf(sc)) expect(histAnnals(sc.id, n.id), `${sc.id}:${n.id}`).toBeTruthy();
  });
});

describe('player feedback link', () => {
  test('prefills a GitHub issue with version and game info', async () => {
    const { feedbackUrl, feedbackInfo, APP_VERSION, FEEDBACK_REPO } = await import('../src/feedback');
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(APP_VERSION).toBe(pkg.version);
    const c = { where: '结局', scenario: '三国 · 赤壁鏖兵', nation: '刘备', difficulty: '常', historical: true, date: '210年3月' };
    const url = new URL(feedbackUrl(c));
    expect(url.origin + url.pathname).toBe(`https://github.com/${FEEDBACK_REPO}/issues/new`);
    expect(url.searchParams.get('title')).toBe(`试玩反馈 v${pkg.version}（赤壁鏖兵 · 刘备）：`);
    const body = url.searchParams.get('body')!;
    for (const t of [`版本：v${pkg.version}`, '剧本：三国 · 赤壁鏖兵', '势力：刘备', '难度：常 · 史实模式开', '游戏日期：210年3月', '入口：结局']) expect(body).toContain(t);
    expect(feedbackInfo({ where: '开局画面' })).not.toContain('剧本');
    expect(url.toString().length).toBeLessThan(6000);
  });
});

describe('saves from an older map', () => {
  test('a save whose cities do not match its own city list is not offered or loaded', async () => {
    const store: Record<string, string> = {};
    (globalThis as any).localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
    const { saveGame, loadGame, saveMeta } = await import('../src/save');
    setScenario('chuhan');
    const w = buildWorld();
    const s = newGame(w, 'han', 'normal', 7);
    expect(saveGame(s)).toBe(true);
    expect(saveMeta()).not.toBeNull();
    expect(loadGame()?.provs.length).toBe(s.provs.length);
    const old = JSON.parse(store['ink-and-borders:save:v1']);
    old.state.provs.splice(-3, 2);
    store['ink-and-borders:save:v1'] = JSON.stringify(old);
    expect(saveMeta()).toBeNull();
    expect(loadGame()).toBeNull();
    delete (globalThis as any).localStorage;
    setScenario('warring');
  });
});

describe('achievements', () => {
  const game = (sc: string, who: string, diff: 'easy' | 'normal' | 'hard' = 'normal', hist = false) => {
    setScenario(sc);
    const w = buildWorld();
    return { w, s: newGame(w, who, diff, 11, hist) };
  };
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();

  test('unifying unlocks the matching ones once', async () => {
    const A = await import('../src/achievements');
    A.resetAch();
    const { w, s } = game('sanguo', 'wei', 'hard', true);
    expect(A.trackAchievements(s, w)).toEqual([]);
    s.ended = { win: true, text: '曹操据有天下六成之地，一统天下！' };
    const got = ids(A.trackAchievements(s, w));
    expect(got).toEqual(['faithful', 'hard', 'hist-mode', 'sc-sanguo', 'unify'].sort());
    expect(A.trackAchievements(s, w)).toEqual([]);
    expect(s.ach?.got).toEqual(expect.arrayContaining(['unify', 'sc-sanguo']));
    expect(Object.keys(A.unlockedAch())).toContain('hist-mode');
    setScenario('warring');
  });

  test('a fallen side unifying early, breaking faith, and high infamy', async () => {
    const A = await import('../src/achievements');
    A.resetAch();
    const { w, s } = game('warring', 'zhao');
    s.nations.zhao.infamy = 230;
    A.trackAchievements(s, w);
    achNoteForTest(s);
    s.ended = { win: true, text: '赵国一统天下！' };
    const got = ids(A.trackAchievements(s, w));
    expect(got).toContain('defy');
    expect(got).toContain('infamous');
    expect(got).not.toContain('faithful');
    expect(got).not.toContain('early');
    setScenario('warring');
  });

  test('time-out win is not a unification', async () => {
    const A = await import('../src/achievements');
    A.resetAch();
    const { w, s } = game('warring', 'qin');
    s.ended = { win: true, text: '至前221年，秦国疆域冠绝诸侯。' };
    expect(A.trackAchievements(s, w)).toEqual([]);
    setScenario('warring');
  });

  test('holding three besieged cities, wealth, a coalition beaten off', async () => {
    const A = await import('../src/achievements');
    A.resetAch();
    const { w, s } = game('warring', 'qin');
    const mine = s.provs.flatMap((p, i) => (p.owner === 'qin' ? [i] : [])).slice(0, 3);
    s.attacks = mine.map((t) => ({ by: 'zhao', target: t })) as any;
    A.trackAchievements(s, w);
    s.attacks = [];
    expect(ids(A.trackAchievements(s, w))).toContain('hold3');
    s.wars.push({ id: 9999, name: '合纵伐秦', att: ['zhao', 'wei'], def: ['qin'], start: s.month });
    s.month++; A.trackAchievements(s, w);
    s.wars = s.wars.filter((x) => x.id !== 9999);
    s.nations.qin.gold = 6000;
    s.month++;
    const got = ids(A.trackAchievements(s, w));
    expect(got).toContain('coalition');
    expect(got).toContain('rich');
    setScenario('warring');
  });

  test('losing a besieged city spoils it', async () => {
    const A = await import('../src/achievements');
    A.resetAch();
    const { w, s } = game('warring', 'qin');
    const mine = s.provs.flatMap((p, i) => (p.owner === 'qin' ? [i] : [])).slice(0, 3);
    s.attacks = mine.map((t) => ({ by: 'zhao', target: t })) as any;
    A.trackAchievements(s, w);
    s.provs[mine[0]].owner = 'zhao';
    s.attacks = [];
    expect(ids(A.trackAchievements(s, w))).not.toContain('hold3');
    setScenario('warring');
  });

  test('all four scenarios unlock 遍历诸朝', async () => {
    const A = await import('../src/achievements');
    A.resetAch();
    for (const [sc, who] of [['warring', 'qin'], ['chuhan', 'han'], ['sanguo', 'wei'], ['suimo', 'tang']] as const) {
      const { w, s } = game(sc, who);
      s.ended = { win: true, text: '一统天下！' };
      const got = ids(A.trackAchievements(s, w));
      if (sc === 'suimo') expect(got).toContain('all-eras'); else expect(got).not.toContain('all-eras');
      if (sc === 'warring') expect(got).toContain('early');
    }
    setScenario('warring');
  });

  test('wiping out a state within a year of war', async () => {
    const A = await import('../src/achievements');
    A.resetAch();
    const { w, s } = game('warring', 'qin');
    s.wars.push({ id: 9998, name: '秦韩之战', att: ['qin'], def: ['han'], start: s.month });
    A.trackAchievements(s, w);
    s.month += 6;
    s.provs[s.nations.han.capital].owner = 'qin'; s.provs[s.nations.han.capital].controller = 'qin';
    s.nations.han.alive = false;
    s.wars = s.wars.filter((x) => x.id !== 9998);
    expect(ids(A.trackAchievements(s, w))).toContain('blitz');
    setScenario('warring');
  });
});

function achNoteForTest(s: State) { s.ach = { ...(s.ach ?? {}), betray: true }; }

describe('surrender events pay the side that receives them', () => {
  test('李密降唐 hands 唐 the 瓦岗 army, extra troops and its cities', () => {
    setScenario('suimo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'tang', 'normal', 5);
      s.wars = s.wars.filter((x) => !(x.att.concat(x.def).includes('wagang') && x.att.concat(x.def).includes('tang')));
      const cap0 = s.nations.wagang.capital;
      const nb = w.provs[cap0].neighbors.find((x) => s.provs[x].owner !== 'wagang')!;
      s.provs[nb].owner = 'tang'; s.provs[nb].controller = 'tang';
      const mine = s.provs.flatMap((p, i) => (p.owner === 'wagang' ? [i] : []));
      const keep = cessionPlan(s, w, ['tang'], ['wagang'], mine).take.map((t) => t.prov);
      expect(keep.length).toBeGreaterThan(0);
      for (const p of mine) if (!keep.slice(0, 3).includes(p)) { s.provs[p].owner = 'xia'; s.provs[p].controller = 'xia'; }
      s.nations.wagang.troops = 4000;
      const before = s.nations.tang.troops;
      const cap = troopCap(s, w, 'tang');
      s.month = 21;
      runHistory(s, w);
      expect(s.scripted?.liMi).toBe(21);
      expect(s.nations.tang.troops - before).toBeGreaterThanOrEqual(Math.min(4000 + cap * 0.15, cap * 1.5 - before) - 1);
      expect(s.provs.filter((p) => p.owner === 'wagang').length).toBe(0);
      expect(s.nations.wagang.alive).toBe(false);
    } finally { setScenario('warring'); }
  });

  test('南征四郡 brings one commandery over at once', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'shu', 'normal', 5);
      const before = s.provs.filter((p) => p.owner === 'shu').length;
      s.month = 11;
      runHistory(s, w);
      const ev = s.events.find((e) => e.kind === 'history' && e.key === 'southFour');
      if (ev && ev.kind === 'history') resolveHistory(s, w, ev.key, ev.data, true);
      expect(s.provs.filter((p) => p.owner === 'shu').length).toBe(before + 1);
      expect(atWar(s, 'shu', 'jingnan')).toBe(true);
    } finally { setScenario('warring'); }
  });

  test('刘备入蜀 gives 刘备 troops and gold', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'yi', 'normal', 5);
      s.nations.shu.troops = 0;
      const gold = s.nations.shu.gold;
      s.month = 36;
      runHistory(s, w);
      const ev = s.events.find((e) => e.kind === 'history' && e.key === 'intoShu');
      if (ev && ev.kind === 'history') resolveHistory(s, w, ev.key, ev.data, true);
      expect(s.nations.shu.troops).toBeGreaterThan(troopCap(s, w, 'shu') * 0.19);
      expect(s.nations.shu.gold).toBe(gold + 100);
    } finally { setScenario('warring'); }
  });
});

describe('隋末 and 赤壁 balance', () => {
  test('cities held from a crumbling 隋 come over after three months', () => {
    setScenario('suimo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'tang', 'normal', 5);
      const p = w.byId.get('huoyi')!;
      s.provs[p].controller = 'tang'; s.provs[p].heldSince = s.month;
      for (let i = 0; i < DEFECT_MONTHS * TICKS_PER_MONTH + 2; i++) { step(s, w); s.events = []; }
      expect(s.provs[p].owner).toBe('tang');
    } finally { setScenario('warring'); }
  });

  test('西取关中 gives 唐 claims on the 关中 road', () => {
    setScenario('suimo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'tang', 'normal', 5);
      s.month = 3;
      runHistory(s, w);
      const ev = s.events.find((e) => e.kind === 'history' && e.key === 'guanzhong');
      expect(ev && ev.kind === 'history' && ev.ask).toBe(true);
      if (ev && ev.kind === 'history') resolveHistory(s, w, ev.key, ev.data, true);
      expect(hasClaim(s, 'tang', w.byId.get('daxing')!)).toBe(true);
    } finally { setScenario('warring'); }
  });

  test('曹操 is held back until 火烧赤壁, and 南征四郡 waits for it', () => {
    setScenario('sanguo');
    try {
      const w = buildWorld();
      const s = newGame(w, 'wu', 'normal', 5);
      expect(curbMult(s, 'wei', 'shu')).toBeLessThan(0.5);
      expect(curbMult(s, 'wei', 'yi')).toBe(1);
      s.month = 11;
      runHistory(s, w);
      expect(s.scripted?.chibi).toBe(11);
      // 赤壁之后曹军北还，攻孙刘仍打五折，30 个月后恢复
      expect(curbMult(s, 'wei', 'shu')).toBe(0.5);
      expect(s.attacks.some((a) => a.by === 'wei' && ['wu', 'shu'].includes(s.provs[a.target].owner ?? ''))).toBe(false);
      const s2 = newGame(w, 'wu', 'normal', 5);
      s2.month = 11; s2.scripted = { chibi: undefined as any };
      delete s2.scripted.chibi;
      // 赤壁之战还在打、火烧赤壁还没发生：不南征
      const south = HISTORY.find((h) => h.key === 'southFour')!;
      expect(south.ready(s2, w)).toBe(false);
    } finally { setScenario('warring'); }
  });
});

describe('terrain: passes, river crossings and navies', () => {
  test('every scenario map is whole: no orphan pieces, every city owns land', () => {
    for (const sc of SCENARIOS) {
      setScenario(sc.id);
      const w = buildWorld();
      for (const p of w.provs) expect(p.cells.length, `${sc.id}:${p.id}`).toBeGreaterThan(20);
    }
    setScenario('warring');
  });

  test('crossing the Yangtze is slow unless you have a navy; passes are hard to take', async () => {
    const { waterBetween } = await import('../src/world');
    const { crossingMult, passOf, PASS_MULT, WATER_MULT } = await import('../src/sim');
    const scn = await import('../src/scenario');
    setScenario('sanguo');
    const SCENARIO = scn.SCENARIO;
    const w = buildWorld();
    const jl = w.byId.get('jiangling')!, wl = w.byId.get('wuling')!;
    expect(waterBetween(w, jl, wl)).toBe(1);
    // 曹操攻武陵：只能从江陵渡江，推进慢四成
    const asWei = newGame(w, 'wei', 'normal', 1);
    asWei.provs[wl].controller = 'jingnan';
    for (const n of w.provs[wl].neighbors) if (n !== jl && waterBetween(w, n, wl) === 0) asWei.provs[n].controller = 'jingnan';
    asWei.provs[jl].controller = 'wei';
    expect(crossingMult(asWei, w, 'wei', wl)).toBe(WATER_MULT[1]);
    // 孙权有水军：渡江反而更快
    const asWu = newGame(w, 'wu', 'normal', 1);
    for (const n of w.provs[wl].neighbors) asWu.provs[n].controller = n === jl ? 'wu' : 'jingnan';
    expect(crossingMult(asWu, w, 'wu', wl)).toBeGreaterThan(1);
    // 剑阁：天险守备另加三成
    const jm = w.byId.get('jiameng')!;
    expect(passOf(w, jm)).toBe('剑阁');
    const d1 = defenseOf(asWei, w, jm);
    const saved = SCENARIO.passes!.jiameng;
    delete SCENARIO.passes!.jiameng;
    const d0 = defenseOf(asWei, w, jm);
    SCENARIO.passes!.jiameng = saved;
    expect(d1 / d0).toBeCloseTo(PASS_MULT, 5);
    setScenario('warring');
  });
});

describe('赤壁之后：单独议和与曹军北还', () => {
  test('刘备可以不等孙权，自己与曹操谈和；曹操赤壁败后两年多无力南下', async () => {
    const { splitFromWar } = await import('../src/sim');
    setScenario('sanguo');
    const w = buildWorld();
    const s = newGame(w, 'shu', 'normal', 1);
    const war = s.wars.find((x) => [...x.att, ...x.def].includes('shu') && [...x.att, ...x.def].includes('wei'))!;
    expect(war).toBeTruthy();
    const side = sideOf(war, 'shu')!;
    expect(war[side][0]).not.toBe('shu');
    const own = splitFromWar(s, war, 'shu')!;
    expect(own.att).toEqual(['shu']);
    expect(own.def).toContain('wei');
    expect(own.start).toBe(war.start);
    expect(sideOf(war, 'shu')).toBeFalsy();
    expect(atWar(s, 'wu', 'wei')).toBe(true);
    // 赤壁后的约束：电脑曹操攻孙刘推进减半，30 个月后恢复
    s.scripted = { ...(s.scripted ?? {}), chibi: s.month };
    expect(curbMult(s, 'wei', 'shu')).toBe(0.5);
    s.month += 31;
    expect(curbMult(s, 'wei', 'shu')).toBe(1);
    setScenario('warring');
  });
});

describe('besieged cities can take any number of defenders', () => {
  test('a city under attack has no per-city garrison cap', () => {
    const s = newGame(world, 'zhao', 'normal', 3);
    const cp = s.nations.zhao.capital;
    const cap = troopCap(s, world, 'zhao');
    const calm = guardCap(s, world, cp);
    expect(calm).toBeLessThan(cap);
    const nb = world.provs[cp].neighbors.find((n) => s.provs[n].controller && s.provs[n].controller !== 'zhao')!;
    const foe = s.provs[nb]?.controller ?? 'qin';
    s.attacks.push({ id: s.nextId++, by: foe, target: cp, troops: 99999, progress: 0 });
    expect(guardCap(s, world, cp)).toBeGreaterThan(calm);
    expect(guardCap(s, world, cp)).toBeLessThanOrEqual(cap);
  });
});

describe('v0.18: 推荐势力、议程、方针、劝退合纵', () => {
  test('every scenario recommends a playable faction', () => {
    for (const sc of SCENARIOS) {
      expect(sc.recommend, sc.id).toBeTruthy();
      expect(playableOf(sc).map((n) => n.id)).toContain(sc.recommend!.id);
    }
  });

  test('AI agenda follows its first unfinished history goal', async () => {
    const { agendaOf } = await import('../src/sim');
    setScenario('sanguo');
    const w = buildWorld();
    const s = newGame(w, 'shu', 'normal', 1);
    const ag = agendaOf(s, w, 'wei')!;
    expect(ag.title).toBe('赤壁再战，取夏口');
    expect(ag.provs).toEqual([w.byId.get('xiakou')]);
    s.provs[w.byId.get('xiakou')!].controller = 'wei';
    expect(agendaOf(s, w, 'wei')!.title).toBe('平定江东，下吴');
    setScenario('warring');
  });

  test('conquering a nation asks for a doctrine; the doctrine takes effect for a year', async () => {
    const { chooseDoctrine, DOCTRINE_MONTHS } = await import('../src/sim');
    const s = newGame(world, 'wei', 'normal', 1);
    const target = 'wey';
    for (const p of s.provs) if (p.owner === target) p.controller = 'wei';
    // 最后一座城由玩家攻下：把它交回卫，再让魏攻破
    const cap = s.nations[target].capital;
    s.provs[cap].controller = target;
    declareWar(s, world, 'wei', target);
    s.events = [];
    s.nations.wei.troops = 60000;
    launchAttack(s, world, 'wei', cap, 50000);
    for (let t = 0; t < 600 && s.nations[target].alive; t++) {
      s.events = s.events.filter((e) => e.kind === 'doctrine');
      if (s.events.length) break;
      step(s, world);
    }
    expect(s.nations[target].alive).toBe(false);
    expect(s.events.some((e) => e.kind === 'doctrine')).toBe(true);
    const before = attackMult(s, 'wei');
    chooseDoctrine(s, 'war');
    expect(attackMult(s, 'wei')).toBeCloseTo(before * 1.15, 5);
    s.month += DOCTRINE_MONTHS;
    const lapsed = attackMult(s, 'wei');
    const saved = s.doctrine; s.doctrine = undefined;
    expect(lapsed).toBeCloseTo(attackMult(s, 'wei'), 5);
    s.doctrine = saved;
  });

  test('a lukewarm coalition member can be bought out; a furious one cannot', async () => {
    const { bribeOut, coalitionResolve, bribeCost, BRIBE_RESOLVE_MAX } = await import('../src/sim');
    const s = newGame(world, 'qin', 'normal', 1);
    s.coalitions.qin = ['qi', 'yan', 'chu'];
    s.opinion.qi.qin = -30; s.opinion.yan.qin = -30; s.opinion.chu.qin = -100;
    s.nations.qin.gold = 5000;
    expect(coalitionResolve(s, world, 'qin', 'qi')).toBeLessThanOrEqual(BRIBE_RESOLVE_MAX);
    const cost = bribeCost(s, world, 'qin', 'qi');
    const r = bribeOut(s, world, 'qi');
    expect(r.ok).toBe(true);
    expect(s.nations.qin.gold).toBe(5000 - cost);
    expect(s.coalitions.qin).not.toContain('qi');
    expect(s.bribed?.qi).toBeGreaterThan(s.month);
    expect(bribeOut(s, world, 'chu').ok).toBe(false);
  });
});

describe('successions and province features', () => {
  test('玄武门之变 renames 唐 to 李世民; 曹操 dies in 220', async () => {
    const sc = await import('../src/scenario');
    const { buildWorld } = await import('../src/world');
    const { newGame } = await import('../src/sim');
    const { runSuccessions } = await import('../src/history');
    sc.setScenario('suimo');
    let w = buildWorld();
    let s = newGame(w, 'xia', 'normal');
    s.month = 113; runSuccessions(s);
    expect(s.nations.tang.full).toBe('李渊'); // 玄武门之变还没发生
    s.scripted!.xuanwu = 113; s.month = 114; runSuccessions(s);
    expect(s.nations.tang.full).toBe('李世民');
    // 王世充篡隋只在电脑执掌隋时发生
    s.month = 30; runSuccessions(s);
    expect(s.nations.sui.full).toBe('王世充');
    expect(s.nations.sui.name).toBe('郑');
    s = newGame(w, 'sui', 'normal'); s.month = 30; runSuccessions(s);
    expect(s.nations.sui.full).toBe('隋室');
    sc.setScenario('sanguo');
    w = buildWorld();
    s = newGame(w, 'wei', 'normal'); s.events = [];
    s.month = 144; runSuccessions(s);
    expect(s.nations.wei.full).toBe('曹丕');
    expect(s.events.some((e) => e.kind === 'succession')).toBe(true);
    sc.setScenario('warring');
  });

  test('features add income, regen and attack only while owned and held', async () => {
    const sc = await import('../src/scenario');
    const { buildWorld } = await import('../src/world');
    const { newGame, monthlyIncome, featureCount, featureOf, attackMult } = await import('../src/sim');
    sc.setScenario('suimo');
    const w = buildWorld();
    const s = newGame(w, 'tang', 'normal');
    const luokou = w.byId.get('luokou')!;
    expect(featureOf(s, luokou)).toBe('granary');
    const hd = w.byId.get('hedong')!;
    s.provs[hd].owner = s.provs[hd].controller = 'tang';
    const base = featureCount(s, 'tang', 'salt');
    const inc = monthlyIncome(s, 'tang');
    s.provs[hd].controller = 'sui';
    expect(featureCount(s, 'tang', 'salt')).toBe(base - 1);
    expect(monthlyIncome(s, 'tang')).toBeLessThan(inc);
    const a0 = attackMult(s, 'tang');
    const my = w.byId.get('mayi')!;
    s.provs[my].owner = s.provs[my].controller = 'tang';
    expect(attackMult(s, 'tang')).toBeGreaterThan(a0);
    sc.setScenario('warring');
  });
});

describe('generals, supply and save migration', () => {
  test('generals dispatch to attacks and threatened cities; player can pin', async () => {
    const sc = await import('../src/scenario');
    const { buildWorld } = await import('../src/world');
    const sim = await import('../src/sim');
    sc.setScenario('warring');
    const w = buildWorld();
    const s = sim.newGame(w, 'qin', 'normal');
    s.events = [];
    expect(sim.generalsOf(s, 'qin').map((g) => g.id)).toContain('baiqi');
    const t = w.byId.get('changping')!;
    s.attacks.push({ id: 999, by: 'qin', target: t, troops: 5000, progress: 0 });
    for (let i = 0; i < 10; i++) sim.step(s, w);
    expect(s.posts?.baiqi).toEqual({ kind: 'atk', id: 999 });
    expect(sim.generalOf(s, { kind: 'atk', id: 999 })?.id).toBe('baiqi');
    // 玩家亲自派白起坐镇咸阳，自动调度不再挪动
    const xy = w.byId.get('xianyang')!;
    sim.assignGeneral(s, 'baiqi', { kind: 'prov', p: xy });
    for (let i = 0; i < 20; i++) sim.step(s, w);
    expect(s.posts?.baiqi).toEqual({ kind: 'prov', p: xy });
    // 白起前257年后不再领兵
    s.month = 40;
    expect(sim.generalsOf(s, 'qin').some((g) => g.id === 'baiqi')).toBe(false);
  });

  test('far conquests advance slower', async () => {
    const sc = await import('../src/scenario');
    const { buildWorld } = await import('../src/world');
    const sim = await import('../src/sim');
    sc.setScenario('warring');
    const w = buildWorld();
    const s = sim.newGame(w, 'qin', 'normal');
    const near = w.byId.get('yewang')!, far = w.byId.get('linzi')!;
    expect(sim.supplyMult(s, w, 'qin', near)).toBe(1);
    expect(sim.supplyHops(s, w, 'qin', far)).toBeGreaterThan(sim.SUPPLY_FREE);
    expect(sim.supplyMult(s, w, 'qin', far)).toBeLessThan(1);
    expect(sim.supplyMult(s, w, 'qin', far)).toBeGreaterThanOrEqual(sim.SUPPLY_MIN);
  });

  test('old saves made before cities were added are moved onto the new map by name', async () => {
    const sc = await import('../src/scenario');
    const { buildWorld } = await import('../src/world');
    const sim = await import('../src/sim');
    const { migrateMap } = await import('../src/save');
    sc.setScenario('sanguo');
    const w = buildWorld();
    const s = sim.newGame(w, 'shu', 'normal');
    const ids = sc.SEEDS.map((r) => r[0]);
    const gone = ['juyan', 'minnan', 'yizhou'].map((id) => ids.indexOf(id)).sort((a, b) => b - a);
    const xk = ids.indexOf('xiakou');
    s.provs[xk].guard = 777;
    const old = JSON.parse(JSON.stringify(s)) as typeof s;
    for (const i of gone) old.provs.splice(i, 1);
    const shift = (i: number) => i - gone.filter((g) => g < i).length;
    for (const n of Object.values(old.nations)) n.capital = shift(n.capital);
    const m = migrateMap(old);
    expect(m.provs.length).toBe(ids.length);
    expect(m.provs[xk].guard).toBe(777);
    expect(m.nations.shu.capital).toBe(s.nations.shu.capital);
    expect(m.provs[ids.indexOf('juyan')].owner).toBe(null);
    sc.setScenario('warring');
  });

  test('a general replaced by the player goes back to automatic dispatch', async () => {
    const sc = await import('../src/scenario');
    const { buildWorld } = await import('../src/world');
    const sim = await import('../src/sim');
    sc.setScenario('sanguo');
    const w = buildWorld();
    const s = sim.newGame(w, 'wei', 'normal');
    const ye = w.byId.get('ye')!;
    sim.assignGeneral(s, 'zhangliao', { kind: 'prov', p: ye });
    sim.assignGeneral(s, 'caoren', { kind: 'prov', p: ye });
    expect(s.posts?.caoren).toEqual({ kind: 'prov', p: ye });
    expect(s.pinned?.caoren).toBe(true);
    expect(s.posts?.zhangliao).toBe(null);
    expect(s.pinned?.zhangliao).toBeUndefined();
    sc.setScenario('warring');
  });

  test('a post that no longer holds reads as idle', async () => {
    const sc = await import('../src/scenario');
    const { buildWorld } = await import('../src/world');
    const sim = await import('../src/sim');
    sc.setScenario('warring');
    const w = buildWorld();
    const s = sim.newGame(w, 'qin', 'normal');
    const g = sim.generalsOf(s, 'qin').find((x) => x.id === 'baiqi')!;
    s.attacks.push({ id: 999, by: 'qin', target: w.byId.get('changping')!, troops: 5000, progress: 0 });
    sim.assignGeneral(s, 'baiqi', { kind: 'atk', id: 999 });
    expect(sim.postOf(s, g)).toEqual({ kind: 'atk', id: 999 });
    sim.retreat(s, 999);
    expect(sim.postOf(s, g)).toBe(null);
    const xy = w.byId.get('xianyang')!;
    sim.assignGeneral(s, 'baiqi', { kind: 'prov', p: xy });
    s.provs[xy].controller = 'zhao';
    expect(sim.postOf(s, g)).toBe(null);
  });

  test('time to capture is right from the first ticks of an attack', async () => {
    const { etaText } = await import('../src/ui');
    // 匀速推进，每刻 1/120，即全程 4 个月；滑动平均与 stepAttacks 相同
    const a = { id: 1, by: 'qin', target: 0, troops: 1, progress: 0, rate: 0, age: 0 };
    for (let i = 0; i < 3; i++) { a.progress += 1 / 120; a.rate = a.rate * 0.95 + (1 / 120) * 0.05; a.age++; }
    expect(etaText(a)).toBe(' · 约4月');
  });

  test('cities noted for the coalition achievement move with the map', async () => {
    const sc = await import('../src/scenario');
    const { buildWorld } = await import('../src/world');
    const sim = await import('../src/sim');
    const { migrateMap } = await import('../src/save');
    sc.setScenario('sanguo');
    const w = buildWorld();
    const s = sim.newGame(w, 'shu', 'normal');
    const ids = sc.SEEDS.map((r) => r[0]);
    // 存档名单倒序，并多一座现已删去的城
    const oldIds = [...ids].reverse().concat('gone');
    s.provs = [...s.provs].reverse().concat({ ...s.provs[0] });
    s.ach = { coal: { 5: [oldIds.indexOf('xiakou'), oldIds.indexOf('gone')] } };
    expect(migrateMap(s, oldIds).ach?.coal).toEqual({ 5: [ids.indexOf('xiakou')] });
    sc.setScenario('warring');
  });
});

describe('generals: attack, defence and civil roles', () => {
  /** 史料只留下少数人物的势力：攻、守、内政不足三位。 */
  const THIN = new Set(['warring:han', 'warring:yan', 'chuhan:qi', 'chuhan:zhao', 'chuhan:yan', 'chuhan:wei', 'chuhan:jiujiang', 'sanguo:liang', 'suimo:qinxue', 'suimo:liangxiao', 'suimo:wu']);
  test('every playable nation has three generals of each role, ids are unique', async () => {
    const sc = await import('../src/scenario');
    for (const def of SCENARIOS) {
      const gens = def.generals ?? [];
      expect(new Set(gens.map((g) => g.id)).size, def.id).toBe(gens.length);
      for (const g of gens) expect(def.nations.some((n) => n.id === g.nation), `${def.id}:${g.id}`).toBe(true);
      for (const n of playableOf(def)) {
        for (const r of ['atk', 'def', 'gov'] as const) {
          const c = gens.filter((g) => g.nation === n.id && sc.roleOf(g) === r).length;
          if (THIN.has(`${def.id}:${n.id}`)) expect(c, `${def.id}:${n.id}:${r}`).toBeLessThanOrEqual(3);
          else expect(c, `${def.id}:${n.id}:${r}`).toBe(3);
        }
      }
    }
  });

  test('civil officials are posted to own towns and bring gold; special produce gives more', async () => {
    const sim = await import('../src/sim');
    setScenario('warring');
    const w = buildWorld();
    const s = sim.newGame(w, 'qin', 'normal', 3);
    s.events = [];
    const before = monthlyIncome(s, 'qin');
    for (let i = 0; i < 10; i++) sim.step(s, w);
    expect(s.posts?.fanju?.kind).toBe('gov');
    const at = (s.posts!.fanju as { p: number }).p;
    expect(s.provs[at].owner).toBe('qin');
    expect(monthlyIncome(s, 'qin')).toBeGreaterThan(before);
    const fanju = SCENARIO.generals!.find((g) => g.id === 'fanju')!;
    // 盐铁之地（蜀）比同等发展的寻常城多出金
    const shu = w.byId.get('shu')!, yong = w.byId.get('yong')!;
    const plain = sim.govYield(s, fanju, yong).gold / (0.8 + 0.25 * s.provs[yong].dev);
    expect(sim.govYield(s, fanju, shu).gold).toBeGreaterThan((0.8 + 0.25 * s.provs[shu].dev) * plain + 2);
    // 马场之地给攻城加成
    const beidi = w.byId.get('beidi')!;
    expect(sim.govYield(s, fanju, beidi).atk).toBeGreaterThan(0);
    // 内政官不能督战、坐镇；攻将不能派驻
    sim.assignGeneral(s, 'fanju', { kind: 'prov', p: yong });
    expect(s.posts!.fanju).toEqual({ kind: 'gov', p: at });
    sim.assignGeneral(s, 'baiqi', { kind: 'gov', p: yong });
    expect(s.posts!.baiqi?.kind).not.toBe('gov');
    sim.assignGeneral(s, 'fanju', { kind: 'gov', p: beidi });
    expect(sim.postOf(s, fanju)).toEqual({ kind: 'gov', p: beidi });
    const a0 = attackMult(s, 'qin');
    sim.assignGeneral(s, 'fanju', { kind: 'gov', p: yong });
    expect(attackMult(s, 'qin')).toBeLessThan(a0);
  });

  test('an attack general follows his plan town by town', async () => {
    const sim = await import('../src/sim');
    setScenario('warring');
    const w = buildWorld();
    const s = sim.newGame(w, 'qin', 'normal', 4);
    s.events = [];
    const a1 = w.byId.get('changping')!;
    const a2 = w.provs[a1].neighbors.find((n) => s.provs[n].controller === 'zhao' && !w.provs[n].neighbors.some((m) => s.provs[m].controller === 'qin'))!;
    expect(a2).toBeDefined();
    s.nations.qin.troops = 40000;
    sim.setPlan(s, 'baiqi', [a1, a2]);
    expect(sim.startPlan(s, w, 'baiqi', 20000).ok).toBe(true);
    const first = s.attacks.find((a) => a.by === 'qin' && a.target === a1)!;
    expect(sim.generalOf(s, { kind: 'atk', id: first.id })?.id).toBe('baiqi');
    expect(s.plans?.baiqi).toEqual([a2]);
    first.progress = 0.999;
    for (let i = 0; i < 3; i++) sim.step(s, w);
    expect(s.provs[a1].controller).toBe('qin');
    const second = s.attacks.find((a) => a.by === 'qin' && a.target === a2);
    expect(second).toBeDefined();
    expect(sim.postOf(s, SCENARIO.generals!.find((g) => g.id === 'baiqi')!)).toEqual({ kind: 'atk', id: second!.id });
    expect(s.plans?.baiqi).toBeUndefined();
  });

  test('a plan town that cannot be attacked leaves the general waiting with his plan', async () => {
    const sim = await import('../src/sim');
    setScenario('warring');
    const w = buildWorld();
    const s = sim.newGame(w, 'qin', 'normal', 4);
    s.events = [];
    const a1 = w.byId.get('changping')!;
    const far = w.byId.get('linzi')!; // 齐，未交战
    s.nations.qin.troops = 40000;
    sim.setPlan(s, 'baiqi', [a1, far]);
    sim.startPlan(s, w, 'baiqi', 20000);
    s.attacks.find((a) => a.target === a1)!.progress = 0.999;
    for (let i = 0; i < 3; i++) sim.step(s, w);
    expect(s.attacks.some((a) => a.by === 'qin' && a.target === far)).toBe(false);
    expect(s.plans?.baiqi).toEqual([far]);
    expect(s.pinned?.baiqi).toBe(true);
    for (let i = 0; i < 20; i++) sim.step(s, w);
    expect(s.pinned?.baiqi).toBe(true); // 有计划在身，不交还自动调度
  });

  test('old saves: a general whose role changed is re-posted, and new goals are added', async () => {
    const sim = await import('../src/sim');
    const { addNewGoals } = await import('../src/save');
    setScenario('sanguo');
    const w = buildWorld();
    const s = sim.newGame(w, 'shu', 'normal', 5);
    s.events = [];
    const xk = w.byId.get('xiakou')!;
    s.posts = { zhugeliang: { kind: 'prov', p: xk } }; // v0.20 时诸葛亮是守将
    const zgl = SCENARIO.generals!.find((g) => g.id === 'zhugeliang')!;
    expect(sim.postOf(s, zgl)).toBe(null);
    for (let i = 0; i < 10; i++) sim.step(s, w);
    expect(s.posts.zhugeliang?.kind).toBe('gov');
    const all = s.goals!.length;
    s.goals = s.goals!.slice(0, 3);
    addNewGoals(s);
    expect(s.goals.length).toBe(all);
    setScenario('warring');
  });
});
