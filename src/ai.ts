// 电脑对手：每 10 帧决定进攻，每月决定建造、外交、宣战与议和。
import {
  type State, type War, type Building, COST, ultimatumTarget, realmShare, TECH_IDS, TECH_MAX, techCost, techLevel, upgradeTech, alliesOf, allied, allianceAcceptance, applyPeace, atWar, build,
  buildCost, sphereBlocks, canAttack, declareWar, defenseOf, enemiesOf, fabricateClaim, hasClaim, claimPending, launchAttack,
  makeAlliance, neighbors, ownedDev, peaceAcceptable, peaceCost, provinceCost, cessionPlan, rand, sideOf, troopCap,
  truceUntil, warScore, warsOf, monthlyIncome, recruit, reinforce, recallGuard, incomingAttacks, agendaOf,
} from './sim';
import type { World } from './world';
import { aiFree } from './timeline';

const AGGRO: Record<string, number> = { exp: 1.25, opp: 1.6, cau: 2.2 };

export function runAI(s: State, world: World, phase: 'tick' | 'month', includePlayer = false) {
  s.order.forEach((id, idx) => {
    const n = s.nations[id];
    if (!n.alive || (id === s.player && !includePlayer)) return;
    if (phase === 'tick') {
      if ((s.tick + idx) % 10 === 0) { defend(s, world, id); tactics(s, world, id); }
    } else {
      for (let p = 0; p < s.provs.length; p++) if (s.provs[p].controller === id && s.provs[p].guard > 0 && !incomingAttacks(s, p).length) recallGuard(s, id, p);
      economy(s, world, id);
      diplomacy(s, world, id);
      peace(s, world, id);
    }
  });
}

const DEFEND: Record<string, number> = { exp: 0.5, opp: 0.65, cau: 0.85 };

/** 自家城邑受到威胁时派兵增援。 */
function defend(s: State, world: World, id: string) {
  const n = s.nations[id];
  const cap = troopCap(s, world, id);
  // 分崩离析之国（passive）州郡各自为战，不派援兵
  if (n.troops < cap * 0.1 || n.passive) return;
  const chance = DEFEND[n.ai] * (s.difficulty === 'easy' ? 0.6 : s.difficulty === 'hard' ? 1.15 : 1);
  for (const a of s.attacks) {
    if (s.provs[a.target].controller !== id || a.by === id) continue;
    const def = defenseOf(s, world, a.target);
    if (a.troops < def * 0.6 || a.progress < 0.15) continue;
    if (rand(s) > chance) continue;
    reinforce(s, world, id, a.target, Math.min(n.troops * 0.4, a.troops * 0.5));
    if (n.troops < cap * 0.1) return;
  }
}

/** 一方（含盟友）可动用的兵力。分崩离析之国的兵四散各地，只按四成算。 */
function sideTroops(s: State, ids: string[]) { return ids.reduce((a, id) => a + (s.nations[id].alive ? s.nations[id].troops * (s.nations[id].passive ? 0.4 : 1) : 0), 0); }

function tactics(s: State, world: World, id: string) {
  const n = s.nations[id];
  const cap = troopCap(s, world, id);
  const mine = s.attacks.filter((a) => a.by === id);
  // 攻势被守军增援压住时，有余兵就加派，免得白白撤回
  if (n.troops > cap * 0.15) {
    for (const a of mine) {
      const def = defenseOf(s, world, a.target);
      if (a.troops >= def * 1.15 || a.progress > 0.85) continue;
      const add = Math.min(n.troops * 0.5, def * 1.4 - a.troops);
      if (add > 50) { launchAttack(s, world, id, a.target, add); return; }
    }
  }
  const maxAttacks = 1 + Math.min(3, Math.floor(cap / 5000)) + (n.minor ? -1 : 0);
  if (mine.length >= Math.max(1, maxAttacks)) return;
  const enemies = enemiesOf(s, id);
  const atWarNow = enemies.length > 0;
  if (n.troops < cap * (atWarNow ? 0.2 : 0.55)) return;
  // 和平时期只开拓蛮荒，且一次一处
  if (!atWarNow && mine.length) return;

  let best = -1, bestScore = -Infinity, bestNeed = 0;
  // 议程：按本国历史目标优先取哪几座城
  const ag = agendaOf(s, world, id);
  for (let p = 0; p < s.provs.length; p++) {
    const pr = s.provs[p];
    if (pr.controller === id) continue;
    if (pr.controller === null) {
      if (n.minor || s.historical) continue;
      if (pr.owner !== null) continue;
    } else if (!enemies.includes(pr.controller) || sphereBlocks(s, id, pr.controller) || !aiFree(s, id, pr.controller)) continue;
    if (mine.some((a) => a.target === p)) continue;
    if (!canAttack(s, world, id, p).ok) continue;
    const def = Math.max(30, defenseOf(s, world, p));
    const need = def * 1.35;
    if (need > n.troops * 0.7) continue;
    let score = (pr.dev + 1) / (def / 1000 + 0.5);
    if (pr.owner === id) score *= 3; // 收复失地
    if (pr.controller && s.nations[pr.controller].capital === p) score *= 1.5;
    if (pr.controller === null) score *= atWarNow ? 0.2 : 1;
    if (ag?.provs.includes(p)) score *= 2.5;
    score *= 0.85 + rand(s) * 0.3;
    if (score > bestScore) { bestScore = score; best = p; bestNeed = need; }
  }
  if (best < 0) return;
  const commit = Math.min(n.troops * 0.7, Math.max(bestNeed, n.troops * (atWarNow ? 0.35 : 0.25)));
  launchAttack(s, world, id, best, commit);
}

function economy(s: State, world: World, id: string) {
  const n = s.nations[id];
  const owned = s.provs.map((p, i) => [p, i] as const).filter(([p]) => p.owner === id && p.controller === id);
  if (!owned.length) return;
  const reserve = 40;
  const tryBuild = (b: Building, pick: (typeof owned)[number] | undefined) => {
    if (!pick) return false;
    if (n.gold - buildCost(s, id, b) < reserve) return false;
    return build(s, id, pick[1], b).ok;
  };
  const byDev = owned.slice().sort((a, b) => b[0].dev - a[0].dev);
  // 先建市集，再建城，边境险要处修关
  const income = monthlyIncome(s, id);
  if (income < 6 || rand(s) < 0.4) { if (tryBuild('market', byDev.find(([p]) => !p.market))) return; }
  if (tryBuild('city', byDev.find(([p]) => !p.city && p.core))) return;
  const enemies = new Set(enemiesOf(s, id));
  const border = owned.filter(([, i]) => world.provs[i].neighbors.some((x) => {
    const o = s.provs[x].controller;
    return o && o !== id && (enemies.has(o) || (s.opinion[id][o] ?? 0) < -30);
  }));
  border.sort((a, b) => b[0].dev - a[0].dev);
  if (tryBuild('fort', border.find(([p]) => !p.fort))) return;
  // 太平时有余财，升级国力（先补最低的一项）
  // 大国不升级，免得强者愈强；国力是给中小国家追赶用的
  if (!enemies.size && rand(s) < 0.3 && realmShare(s, world, id) < 0.25) {
    const t = TECH_IDS.slice().sort((x, y) => techLevel(s, id, x) - techLevel(s, id, y))[0];
    if (techLevel(s, id, t) < TECH_MAX && n.gold - techCost(s, id, t) >= 150) { upgradeTech(s, id, t); return; }
  }
  // 战时有余财则募兵
  if (enemies.size && n.gold > 220 && n.troops < troopCap(s, world, id) * 0.8) recruit(s, world, id);
}

function diplomacy(s: State, world: World, id: string) {
  const n = s.nations[id];
  const cap = troopCap(s, world, id);
  const nb = [...neighbors(s, world, id)].filter((x): x is string => !!x && s.nations[x].alive);

  // 结盟：与有共同威胁的邻国
  if (alliesOf(s, id).length < 2 && rand(s) < 0.15) {
    const threats = s.order.filter((o) => o !== id && s.nations[o].alive && (s.opinion[id][o] ?? 0) <= -30);
    for (const t of threats) {
      const partner = s.order.find((o) => o !== id && o !== t && s.nations[o].alive && !allied(s, id, o) && !atWar(s, id, o)
        && (s.opinion[o][t] ?? 0) <= -20 && (s.opinion[id][o] ?? 0) >= -5);
      if (!partner) continue;
      if (partner === s.player) {
        // 同一国三年内只向玩家提一次，且须对玩家有好感，免得请求刷屏
        if (n.nextDemand <= s.month && (s.opinion[id][s.player] ?? 0) >= 10 && alliesOf(s, s.player).length < 3
          && !s.events.some((e) => e.kind === 'allianceOffer') && allianceAcceptance(s, world, s.player, id).ok) {
          n.nextDemand = s.month + 36;
          s.events.push({ id: s.nextId++, kind: 'allianceOffer', from: id });
        }
      } else if (allianceAcceptance(s, world, id, partner).ok) {
        makeAlliance(s, id, partner);
      }
      break;
    }
  }

  // 宣战（史实模式下电脑不自行开战，照史实进程来）
  if (s.historical || warsOf(s, id).length || n.minor || n.passive) return;
  if (n.troops < cap * 0.75 || n.stability < 35) return;
  const myPower = n.troops + alliesOf(s, id).reduce((a, x) => a + s.nations[x].troops * 0.5, 0);
  let target: string | null = null, best = 0;
  for (const t of nb) {
    if (allied(s, id, t) || truceUntil(s, id, t) || sphereBlocks(s, id, t)) continue;
    const theirSide = [t, ...alliesOf(s, t).filter((x) => x !== id)];
    const ratio = myPower / Math.max(1, sideTroops(s, theirSide));
    const ag = agendaOf(s, world, id);
    const want = ratio * (1 + Math.max(0, -(s.opinion[id][t] ?? 0)) / 100) * (ag?.provs.some((p) => s.provs[p].controller === t) ? 1.5 : 1);
    if (want > best) { best = want; target = t; }
  }
  // 天下大势：年代越晚，列国越不甘守成
  const era = Math.max(0.7, 1 - s.month / (12 * 40));
  if (!target || best < AGGRO[n.ai] * era * (s.difficulty === 'easy' && target === s.player ? 1.3 : 1)) return;
  const claimable = s.provs.map((p, i) => [p, i] as const).filter(([p, i]) => p.owner === target
    && world.provs[i].neighbors.some((x) => s.provs[x].owner === id));
  const claimed = claimable.some(([, i]) => hasClaim(s, id, i));
  if (claimed || n.ai === 'exp' && rand(s) < 0.15) {
    // 对玩家先下最后通牒：割一座边城，否则宣战（一年内不重复）
    if (target === s.player && (n.ultimatumAt ?? -99) + 12 <= s.month && !s.events.some((e) => e.kind === 'ultimatum')) {
      const prov = ultimatumTarget(s, world, id);
      if (prov !== undefined) {
        n.ultimatumAt = s.month;
        s.events.push({ id: s.nextId++, kind: 'ultimatum', from: id, prov });
        return;
      }
    }
    declareWar(s, world, id, target);
    return;
  }
  const pending = claimable.some(([, i]) => claimPending(s, id, i));
  if (!pending && n.gold >= COST.claim + 20) {
    const pick = claimable.sort((a, b) => b[0].dev - a[0].dev)[0];
    if (pick) fabricateClaim(s, world, id, pick[1]);
  }
}

function peace(s: State, world: World, id: string) {
  for (const war of s.wars.slice()) {
    const side = sideOf(war, id);
    if (!side || war[side][0] !== id) continue; // 只有战争领袖议和
    const other = side === 'att' ? 'def' : 'att';
    const enemyLead = war[other][0];
    if (!aiFree(s, id, enemyLead)) continue;
    const score = warScore(s, war, side);
    const months = s.month - war.start;
    const n = s.nations[id];

    if (score >= 25 || (months >= 12 && score >= 10) || (months >= 24 && score >= 5)) {
      // 索要已占之地
      const occupied = s.provs.map((p, i) => [p, i] as const)
        .filter(([p]) => p.owner && war[other].includes(p.owner) && p.controller && war[side].includes(p.controller))
        .sort((a, b) => b[0].dev - a[0].dev);
      const provs: number[] = [];
      let cost = 0;
      for (const [, i] of occupied) {
        const c = provinceCost(s, war, i, other);
        if (cost + c > score) continue;
        // 只要能和自家连成一片的城，跟自己不接壤的不索要
        if (cessionPlan(s, world, war[side], war[other], [...provs, i]).skipped.includes(i)) continue;
        provs.push(i); cost += c;
      }
      const reparations = cost + 10 <= score;
      if (!provs.length && !reparations) continue;
      if (enemyLead === s.player) {
        if (n.nextDemand > s.month) continue;
        n.nextDemand = s.month + 8;
        s.events.push({ id: s.nextId++, kind: 'peaceDemand', from: id, warId: war.id, provs, reparations });
      } else if (peaceAcceptable(s, war, side, provs, reparations)) {
        applyPeace(s, world, war, side, provs, reparations);
      }
      continue;
    }

    if (enemyLead === s.player) {
      if (n.nextDemand > s.month) continue;
      // 败局已定，向玩家求和
      if (score <= -35) {
        const occupied = s.provs.map((p, i) => [p, i] as const)
          .filter(([p]) => p.owner && war[side].includes(p.owner) && p.controller && war[other].includes(p.controller))
          .sort((a, b) => a[0].dev - b[0].dev);
        const provs: number[] = [];
        let cost = 0;
        for (const [, i] of occupied) {
          const c = provinceCost(s, war, i, side);
          if (cost + c > -score * 0.8) break;
          if (cessionPlan(s, world, war[other], war[side], [...provs, i]).skipped.includes(i)) continue;
          provs.push(i); cost += c;
        }
        n.nextDemand = s.month + 10;
        s.events.push({ id: s.nextId++, kind: 'peaceOffer', from: id, warId: war.id, provs, reparations: provs.length === 0 });
      } else if (months >= 24 && Math.abs(score) < 15) {
        n.nextDemand = s.month + 12;
        s.events.push({ id: s.nextId++, kind: 'whitePeace', from: id, warId: war.id });
      }
      continue;
    }

    if (months >= 24 && Math.abs(score) < 15) {
      applyPeace(s, world, war, side, [], false);
    }
  }
  void peaceCost; void ownedDev; void (null as unknown as War);
}
