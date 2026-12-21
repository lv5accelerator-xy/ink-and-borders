// 成就：跨局记录在本机浏览器里，与存档分开。本局经历记在 State.ach，由 trackAchievements 每帧检查。
import type { World } from './world';
import {
  type State, MOMENTUM_MAX, TECH_IDS, TECH_MAX, atWar, currentYear, techLevel, troopCap, totalMonths,
} from './sim';
import { histAnnals } from './annals';
import { HISTORY } from './history';

export type AchCat = '一统' | '剧本' | '战法' | '外交' | '史事' | '经营';
export interface AchDef { id: string; cat: AchCat; name: string; desc: string; hidden?: boolean }

export const ACH_CATS: AchCat[] = ['一统', '剧本', '战法', '外交', '史事', '经营'];
export const ACHIEVEMENTS: AchDef[] = [
  { id: 'unify', cat: '一统', name: '天下归一', desc: '在任一剧本中一统天下。' },
  { id: 'all-gone', cat: '一统', name: '四海归一', desc: '一统后选“继续征战”，灭尽诸国。' },
  { id: 'early', cat: '一统', name: '早于青史', desc: '一统的年份比史实更早。' },
  { id: 'defy', cat: '一统', name: '逆天改命', desc: '执掌史上败亡的一方，一统天下。' },
  { id: 'hard', cat: '一统', name: '知难而进', desc: '在“难”难度下一统天下。' },
  { id: 'sc-warring', cat: '剧本', name: '秦灭六国', desc: '在「战国 · 秦灭六国」中一统天下。' },
  { id: 'sc-chuhan', cat: '剧本', name: '楚汉定鼎', desc: '在「秦末 · 楚汉争霸」中一统天下。' },
  { id: 'sc-sanguo', cat: '剧本', name: '三分归一', desc: '在「三国 · 赤壁鏖兵」中一统天下。' },
  { id: 'sc-suimo', cat: '剧本', name: '隋唐鼎革', desc: '在「隋唐 · 隋末群雄」中一统天下。' },
  { id: 'all-eras', cat: '剧本', name: '遍历诸朝', desc: '四个剧本都一统过。' },
  { id: 'momentum', cat: '战法', name: '势如破竹', desc: '“势如破竹”叠满三层。' },
  { id: 'blitz', cat: '战法', name: '一年灭国', desc: '宣战后一年之内灭掉对方。' },
  { id: 'underdog', cat: '战法', name: '以少胜多', desc: '攻破兵力上限是你两倍以上的国家的都城。' },
  { id: 'hold3', cat: '战法', name: '金城汤池', desc: '三座城邑同时被攻，全部守住。' },
  { id: 'cornered', cat: '战法', name: '困兽犹斗', desc: '同时与三国交战，撑满一年不亡。', hidden: true },
  { id: 'faithful', cat: '外交', name: '信义之师', desc: '一统天下，且全程没有背盟。' },
  { id: 'infamous', cat: '外交', name: '恶名昭彰', desc: '恶名曾达 200 以上，仍然一统天下。', hidden: true },
  { id: 'coalition', cat: '外交', name: '合纵不破', desc: '合纵之师来伐，战事结束时没丢一城。' },
  { id: 'return', cat: '外交', name: '弃城安民', desc: '归还一座城邑，以降恶名。', hidden: true },
  { id: 'all-events', cat: '史事', name: '顺天应时', desc: '一局之中，本剧本的史事全部触发。' },
  { id: 'rewrite', cat: '史事', name: '改写青史', desc: '拒绝一件史事，不照史实而行。', hidden: true },
  { id: 'hist-mode', cat: '史事', name: '史笔如铁', desc: '开着史实模式一统天下。' },
  { id: 'battles', cat: '史事', name: '古战新声', desc: '攻下有经典战役纪事的城邑 5 次。' },
  { id: 'tech', cat: '经营', name: '五业俱兴', desc: '五项国力全部满级。' },
  { id: 'rich', cat: '经营', name: '富甲天下', desc: '国库达到 5000 金。' },
  { id: 'army', cat: '经营', name: '兵精粮足', desc: '兵力上限达到 5 万。' },
];
export const achDef = (id: string) => ACHIEVEMENTS.find((a) => a.id === id);

// ---------- 本机存储 ----------
export const ACH_KEY = 'ink-and-borders:achievements:v1';
let memory: Record<string, number> = {};
let loaded = false;
export function unlockedAch(): Record<string, number> {
  if (!loaded) {
    loaded = true;
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(ACH_KEY) : null;
      if (raw) { const v = JSON.parse(raw); if (v && typeof v === 'object') memory = { ...v, ...memory }; }
    } catch { /* 浏览器不让读就只记在内存里 */ }
  }
  return { ...memory };
}
function storeAch(v: Record<string, number>) {
  memory = { ...v };
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(ACH_KEY, JSON.stringify(v)); } catch { /* 忽略 */ }
}
/** 测试用：清空成就。 */
export function resetAch() { memory = {}; loaded = true; try { if (typeof localStorage !== 'undefined') localStorage.removeItem(ACH_KEY); } catch { /* 忽略 */ } }

const UNIFY_RE = /一统|四海归一/;
export const isUnified = (s: State) => !!s.ended?.win && UNIFY_RE.test(s.ended.text);

/** 每帧调用。返回这次新达成的成就，交给界面弹出提示。 */
export function trackAchievements(s: State, w: World): AchDef[] {
  const me = s.nations[s.player];
  if (!me) return [];
  const t = (s.ach ??= {});
  const hit: string[] = [];
  const pass = (id: string, ok: unknown) => { if (ok) hit.push(id); };

  // 金城汤池：三城同时被攻，攻势散尽时城都还在
  const besieged = [...new Set(s.attacks.filter((a) => a.by !== s.player && s.provs[a.target]?.owner === s.player).map((a) => a.target))];
  if (!t.siege && besieged.length >= 3) t.siege = besieged.slice();
  if (t.siege) {
    if (t.siege.some((p) => s.provs[p].owner !== s.player)) t.siege = null;
    else {
      for (const p of besieged) if (!t.siege.includes(p)) t.siege.push(p);
      if (!t.siege.some((p) => besieged.includes(p))) { pass('hold3', true); t.siege = null; }
    }
  }

  if (t.lastMonth !== s.month) {
    t.lastMonth = s.month;
    const others = s.order.filter((id) => id !== s.player);
    // 一年灭国、以少胜多：拿上个月的记录比
    const prevAlive = t.alive ?? others.filter((id) => s.nations[id].alive);
    for (const id of others) {
      const n = s.nations[id];
      if (prevAlive.includes(id) && !n.alive && t.warStart?.[id] !== undefined && s.provs[n.capital]?.owner === s.player && s.month - t.warStart[id] <= 12) pass('blitz', true);
      const ctl = s.provs[n.capital]?.controller ?? null;
      if (t.capCtl && t.capCtl[id] !== undefined && t.capCtl[id] !== s.player && ctl === s.player && (t.caps?.[id] ?? 0) >= 2 * (t.caps?.[s.player] ?? Infinity)) pass('underdog', true);
    }
    t.alive = others.filter((id) => s.nations[id].alive);
    t.warStart ??= {};
    for (const id of others) {
      if (s.nations[id].alive && atWar(s, s.player, id)) t.warStart[id] ??= s.month;
      else delete t.warStart[id];
    }
    t.caps = {}; t.capCtl = {};
    for (const id of s.order) if (s.nations[id].alive) { t.caps[id] = troopCap(s, w, id); t.capCtl[id] = s.provs[s.nations[id].capital]?.controller ?? null; }

    // 困兽犹斗
    const foes = others.filter((id) => s.nations[id].alive && !s.nations[id].minor && atWar(s, s.player, id));
    if (me.alive && foes.length >= 3) { t.threeSince ??= s.month; if (t.threeSince < 0) t.threeSince = s.month; pass('cornered', s.month - t.threeSince >= 12); }
    else t.threeSince = -1;

    // 合纵不破：合纵之师来伐时记下城邑，战事结束时一城不少
    t.coal ??= {};
    for (const war of s.wars) if (war.name.startsWith('合纵伐') && war.def.includes(s.player) && !t.coal[war.id]) t.coal[war.id] = s.provs.flatMap((p, i) => (p.owner === s.player ? [i] : []));
    for (const [wid, provs] of Object.entries(t.coal)) {
      if (s.wars.some((x) => x.id === Number(wid))) continue;
      pass('coalition', me.alive && provs.every((p) => s.provs[p].owner === s.player));
      delete t.coal[wid];
    }

    t.peakInfamy = Math.max(t.peakInfamy ?? 0, me.infamy);
    pass('momentum', (me.momentum ?? 0) >= MOMENTUM_MAX);
    pass('tech', TECH_IDS.every((k) => techLevel(s, s.player, k) >= TECH_MAX));
    pass('rich', me.gold >= 5000);
    pass('army', troopCap(s, w, s.player) >= 50000);
    const evs = HISTORY.filter((h) => h.scenario === s.scenario);
    pass('all-events', evs.length > 0 && evs.every((h) => (s.scripted?.[h.key] ?? -1) >= 0));
  }
  pass('return', t.returned);
  pass('rewrite', t.rewrite);
  pass('battles', (t.battles ?? 0) >= 5);

  // 结局
  if (s.ended && t.endSeen !== s.ended.text) {
    t.endSeen = s.ended.text;
    t.peakInfamy = Math.max(t.peakInfamy ?? 0, me.infamy);
    if (isUnified(s)) {
      const h = histAnnals(s.scenario, s.player);
      const year = currentYear({ ...s, month: s.endless ? s.month : Math.min(s.month, totalMonths() - 1) });
      pass('unify', true);
      pass('all-gone', /四海归一/.test(s.ended.text));
      pass('early', h?.fate.kind === 'unify' && year < h.fate.year);
      pass('defy', h?.fate.kind === 'fall');
      pass('hard', s.difficulty === 'hard');
      pass(`sc-${s.scenario}`, true);
      pass('faithful', !t.betray);
      pass('infamous', (t.peakInfamy ?? 0) >= 200);
      pass('hist-mode', !!s.historical);
    }
  }

  if (!hit.length) return [];
  const have = unlockedAch();
  const fresh = [...new Set(hit)].filter((id) => !have[id] && achDef(id));
  if (!fresh.length) return [];
  const now = Date.now();
  for (const id of fresh) have[id] = now;
  if (['sc-warring', 'sc-chuhan', 'sc-sanguo', 'sc-suimo'].every((id) => have[id]) && !have['all-eras']) { have['all-eras'] = now; fresh.push('all-eras'); }
  storeAch(have);
  (t.got ??= []).push(...fresh);
  return fresh.map((id) => achDef(id)!);
}
