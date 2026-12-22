// 游戏规则与状态推进。状态是纯数据（可直接存档），World 是只读的地理。
import { GOALS, rewardText, type GoalDef, type Reward } from './goals';
import { JING_PROVS } from './scenarios/sanguo';
import { FEATURES, type FeatureKind, type GeneralDef, roleOf, BATTLES, INITIAL_ALLIANCES, INITIAL_INFAMY, INITIAL_WARS, NATIONS, OPINIONS, SCENARIO, SEEDS, START_YEAR, END_YEAR, TRAITS, battleYear, yearLabel, type Personality } from './scenario';
import { waterBetween, type World } from './world';
import { runHistory } from './history';
import { runTimeline } from './timeline';

export const TPS = 10; // 每秒逻辑帧（1 倍速）
export const TICKS_PER_MONTH = 30;
/** 当前剧本从开局到年限的总月数。 */
export function totalMonths() { return (END_YEAR - START_YEAR + 1) * 12; }
export const SAVE_VERSION = 1;

export const COST = { city: 150, fort: 120, market: 100, claim: 30, gift: 50 } as const;
export const CLAIM_MONTHS = 2;
export const TRUCE_MONTHS = 24;
export const CORE_MONTHS = 24;
export const WIN_SHARE = 0.6;

export type Difficulty = 'easy' | 'normal' | 'hard';
export type Building = 'city' | 'fort' | 'market';

export interface Nation {
  id: string; name: string; full: string; color: string;
  capital: number; ai: Personality; minor: boolean;
  alive: boolean;
  troops: number; gold: number; stability: number; infamy: number;
  nextDemand: number; // AI 下次可以向玩家提出和约的月份
  momentum: number;      // 势如破竹：连续攻破敌城的层数（0–3）
  momentumUntil: number; // 势头保持到哪一个月
  strength: number;      // 剧本给的兵力系数
  passive?: boolean;     // 电脑执掌时从不主动宣战
  tech?: Partial<Record<TechId, number>>; // 花金钱升级的国力，各 0–5 级
  ultimatumAt?: number; // 上次向玩家下最后通牒的月份
}

export interface Prov {
  owner: string | null; controller: string | null;
  core: boolean; ownedSince: number;
  dev: number;
  city: boolean; fort: boolean; market: boolean;
  garrison: number; // 蛮荒之地的守军
  guard: number;    // 控制者派驻的守军（增援），不计入机动兵力
  heldSince?: number; // 被占领（控制者不是主人）起始月份
  prev?: string;    // 议和割让前的原主，可以归还
}

export interface Attack { id: number; by: string; target: number; troops: number; progress: number; met?: string[]; stall?: number; age?: number; snap?: number; emerg?: boolean; rate?: number; }
/** 名将的去处：督战某路进攻，或坐镇某城；内政官派驻某城（gov）。 */
export type Post = { kind: 'atk'; id: number } | { kind: 'prov'; p: number } | { kind: 'gov'; p: number };
/** 成就要看的本局经历，由 sim 里的几处钩子和 achievements.ts 的跟踪器写入。 */
export interface AchTrack {
  betray?: boolean; returned?: boolean; rewrite?: boolean; battles?: number;
  peakInfamy?: number; lastMonth?: number; endSeen?: string;
  warStart?: Record<string, number>; caps?: Record<string, number>; capCtl?: Record<string, string | null>; alive?: string[];
  siege?: number[] | null; threeSince?: number; coal?: Record<string, number[]>;
  got?: string[];
}
/** 记一笔玩家的经历，供成就判断。 */
export function achNote(s: State, key: 'betray' | 'returned' | 'rewrite' | 'battles') {
  const t = (s.ach ??= {});
  if (key === 'battles') t.battles = (t.battles ?? 0) + 1; else t[key] = true;
}

export interface War { id: number; name: string; att: string[]; def: string[]; start: number; invited?: string[]; }
export interface Claim { by: string; prov: number; ready: number; }
export interface Truce { a: string; b: string; until: number; }
export interface LogEntry { month: number; text: string; kind: 'info' | 'war' | 'peace' | 'battle' | 'diplo' | 'bad' | 'good'; }

export type PlayerEvent =
  | { id: number; kind: 'peaceDemand'; from: string; warId: number; provs: number[]; reparations: boolean }
  | { id: number; kind: 'peaceOffer'; from: string; warId: number; provs: number[]; reparations: boolean }
  | { id: number; kind: 'whitePeace'; from: string; warId: number }
  | { id: number; kind: 'allianceOffer'; from: string }
  | { id: number; kind: 'callToArms'; from: string; warId: number; side: 'att' | 'def' }
  | { id: number; kind: 'battle'; prov: number }
  | { id: number; kind: 'coalition'; target: string; members: string[] }
  | { id: number; kind: 'coalitionWarn'; members: string[] }
  | { id: number; kind: 'goal'; index: number }
  | { id: number; kind: 'doctrine'; fallen: string }
  | { id: number; kind: 'ultimatum'; from: string; prov: number }
  | { id: number; kind: 'succession'; nation: string; was: string; text: string }
  | { id: number; kind: 'history'; key: string; ask: boolean; data: { provs: number[]; claims: number[] } };

export interface State {
  version: number;
  scenario: string; // 剧本 id
  scripted?: Record<string, number>; // 剧本专属历史事件：已触发的月份，-1 表示错过
  histNo?: string[]; // 历史事件里没照史实办的
  ach?: AchTrack; // 成就用的本局记录
  lent?: number[]; // 借荆州借出的城
  historical?: boolean; // 史实模式：电脑照史实进程扩张
  annals?: { month: number; text: string }[]; // 本局你这一国的大事，结局时对照史实
  annalShare?: number; // 已记入年表的疆域里程碑
  timeline?: Record<string, number>; // 史实进程各步：最近一次推进的月份，-1 已完
  seed: number; rng: number;
  tick: number; month: number;
  player: string; difficulty: Difficulty;
  nations: Record<string, Nation>;
  order: string[];
  provs: Prov[];
  attacks: Attack[];
  wars: War[];
  claims: Claim[];
  alliances: [string, string][];
  truces: Truce[];
  opinion: Record<string, Record<string, number>>;
  coalitions: Record<string, string[]>;
  log: LogEntry[];
  events: PlayerEvent[];
  battlesSeen: number[];
  coalWarned?: number; // 上次提醒合纵将来伐的月份
  doctrine?: { key: DoctrineKey; until: number }; // 灭国后所选方针，到 until 月为止
  bribed?: Record<string, number>; // 被你劝退出合纵的国家：到该月前不再加入合纵
  chronicle?: { prov: number; month: number; by: string; from?: string | null }[]; // 史册：触发过的经典战役
  goals?: (GoalDef & { done: boolean })[]; // 玩家的历史目标
  nextId: number;
  mapVersion: number;
  ended: null | { win: boolean; text: string };
  defendRatio?: number; // 自动守土：守土兵力上限占总兵力的比例，0 或缺省为关闭
  endless: boolean; // 一统之后选择继续征战：不再看疆域与年限，灭尽诸国才终局
  posts?: Record<string, Post | null>; // 名将的去处
  pinned?: Record<string, boolean>; // 玩家亲自安排的名将，不被自动调度挪走
  gensSeen?: Record<string, number>; // 名将已报过的状态：1 可领兵，2 不再领兵
  plans?: Record<string, number[]>; // 攻将的进攻计划：眼下这路打下之后依次要攻的城
}

// ---------- 工具 ----------

export function rand(s: State): number {
  // mulberry32
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function dateLabel(month: number): string {
  let year = START_YEAR + Math.floor(month / 12);
  if (START_YEAR < 0 && year >= 0) year += 1; // 没有公元 0 年
  return `${year < 0 ? yearLabel(year) : START_YEAR < 0 ? `公元${year}` : year}年${(month % 12) + 1}月`;
}

/** 当前的公历年份（公元前为负）。 */
export function currentYear(s: State) {
  let y = START_YEAR + Math.floor(s.month / 12);
  if (START_YEAR < 0 && y >= 0) y += 1;
  return y;
}

/**
 * 战役纪事此时是否该弹出：开局之前的旧战役随时可作古战场纪事；
 * 开局之后才发生的战役，要等到那一年（含）以后才触发，免得赤壁刚打就弹出夷陵。
 */
export function battleState(s: State, provId: string): 'none' | 'past' | 'due' | 'future' {
  const text = BATTLES[provId];
  if (!text) return 'none';
  const y = battleYear(text);
  if (y === null || y < START_YEAR) return 'past';
  return currentYear(s) >= y ? 'due' : 'future';
}

/** 记入你这一国的年表（结局时与史实对照）。 */
export function annal(s: State, text: string) {
  (s.annals ??= []).push({ month: s.month, text });
  if (s.annals.length > 120) s.annals.splice(1, s.annals.length - 120);
}

export function log(s: State, text: string, kind: LogEntry['kind'] = 'info') {
  s.log.push({ month: s.month, text, kind });
  if (s.log.length > 200) s.log.splice(0, s.log.length - 200);
}

export function nameOf(s: State, id: string | null): string {
  return id ? s.nations[id]?.full ?? id : '蛮荒';
}

export function provName(world: World, p: number) { return world.provs[p].name; }

// ---------- 建局 ----------

export function newGame(world: World, player: string, difficulty: Difficulty, seed = Date.now() % 1e9, historical = false): State {
  const nations: Record<string, Nation> = {};
  for (const d of NATIONS) {
    nations[d.id] = {
      id: d.id, name: d.name, full: d.full, color: d.color, capital: world.byId.get(d.capital)!,
      ai: d.ai, minor: d.minor, alive: true, troops: 0, gold: d.minor ? 40 : 120,
      // 剧本里的兵力系数与开局稳定度是给电脑对局调的平衡：压低的只压电脑，玩家执掌时不吃亏
      stability: d.id === player ? Math.max(d.stability ?? 60, 50) : d.stability ?? 60,
      infamy: INITIAL_INFAMY[d.id] ?? 0, nextDemand: 0, momentum: 0, momentumUntil: 0, tech: {},
      strength: d.id === player ? Math.max(1, d.strength ?? 1) : d.strength ?? 1, passive: d.passive,
    };
  }
  const provs: Prov[] = SEEDS.map((row) => ({
    owner: row[4], controller: row[4], core: row[4] !== null, ownedSince: -CORE_MONTHS,
    dev: row[5], city: false, fort: false, market: false,
    garrison: 0, guard: 0,
  }));
  for (const n of Object.values(nations)) {
    provs[n.capital].city = true;
    provs[n.capital].fort = !n.minor;
  }
  provs.forEach((p, i) => { if (p.owner === null) p.garrison = wildGarrison(world, i, p.dev); });

  const opinion: Record<string, Record<string, number>> = {};
  for (const a of NATIONS) { opinion[a.id] = {}; for (const b of NATIONS) if (a.id !== b.id) opinion[a.id][b.id] = 0; }
  for (const [a, b, v] of OPINIONS) { opinion[a][b] = v; opinion[b][a] = v; }

  const s: State = {
    version: SAVE_VERSION, scenario: SCENARIO.id, seed, rng: seed | 0, tick: 0, month: 0, player, difficulty,
    nations, order: NATIONS.map((n) => n.id), provs, attacks: [], wars: [], claims: [],
    alliances: INITIAL_ALLIANCES.map(([a, b]) => [a, b] as [string, string]), truces: [], opinion, coalitions: {}, log: [], events: [], battlesSeen: [],
    nextId: 1, mapVersion: 1, ended: null, endless: false, historical: historical || undefined,
  };
  for (const n of Object.values(nations)) n.troops = Math.round(troopCap(s, world, n.id) * 0.6);
  for (const w of INITIAL_WARS) s.wars.push({ id: s.nextId++, name: w.name, att: [...w.att], def: [...w.def], start: w.start ?? 0 });
  s.goals = (GOALS[`${SCENARIO.id}:${player}`] ?? []).map((g) => ({ ...g, done: false }));
  const me = nations[player].full;
  log(s, `${SCENARIO.opening}天下大势，由你执掌${me}${/[国室楚魏周越]$/.test(me) ? '' : '一方'}。`, 'info');
  annal(s, `执掌${me}，据城 ${provs.filter((p) => p.owner === player).length} 座`);
  return s;
}

export function wildGarrison(world: World, p: number, dev: number) {
  return Math.round((350 + world.provs[p].cells.length * 0.6) * dev);
}

// ---------- 统计 ----------

export function econMult(s: State, id: string) {
  return 0.55 + (s.nations[id].stability / 100) * 0.6;
}

/** 玩家执掌之国的兵力与收入加成：人控与电脑分开平衡，难度越低玩家越占便宜。 */
export const PLAYER_BONUS: Record<Difficulty, number> = { easy: 1.25, normal: 1.1, hard: 1 };

export function aiBonus(s: State, id: string) {
  if (id === s.player) return PLAYER_BONUS[s.difficulty];
  return s.difficulty === 'easy' ? 0.85 : s.difficulty === 'hard' ? 1.25 : 1;
}

/** 国策修正，无国策时为中性值。电脑执掌时效果减半，免得其他国家开局就被压垮。 */
export function traitOf(s: State | null, id: string) {
  const t = TRAITS[id];
  if (!t) return { name: '', lines: [] as string[], attack: 1, infamy: 1, coreMonths: CORE_MONTHS, allyWill: 0, defense: 1, income: 1, cap: 1, regen: 1, naval: 0 };
  const full = { ...t, income: t.income ?? 1, cap: t.cap ?? 1, regen: t.regen ?? 1, naval: t.naval ?? 0 };
  if (!s || id === s.player) return full;
  const half = (v: number) => 1 + (v - 1) / 2;
  return { ...full, attack: half(full.attack), infamy: half(full.infamy), coreMonths: Math.round((full.coreMonths + CORE_MONTHS) / 2), allyWill: full.allyWill / 2, defense: half(full.defense),
    income: half(full.income), cap: half(full.cap), regen: half(full.regen), naval: full.naval ? half(full.naval) : 0 };
}

/** 势如破竹：两个月内每攻破一座敌城叠一层，每层攻城推进快 15%，最多三层。 */
export const MOMENTUM_MAX = 3;
export const MOMENTUM_STEP = 0.15;
export const MOMENTUM_MONTHS = 2;
export function momentumOf(s: State, id: string) {
  const n = s.nations[id];
  return n.momentum > 0 && n.momentumUntil >= s.month ? n.momentum : 0;
}

// ---------- 国力：花金钱升级 ----------

export type TechId = 'arms' | 'walls' | 'levy' | 'farm' | 'post';
export const TECH: Record<TechId, { name: string; what: string; step: number }> = {
  arms: { name: '军械', what: '攻城推进', step: 0.08 },
  walls: { name: '城防', what: '城邑守备', step: 0.08 },
  levy: { name: '征募', what: '兵力上限', step: 0.06 },
  farm: { name: '屯田', what: '每月收入', step: 0.08 },
  post: { name: '驿传', what: '兵力回复', step: 0.12 },
};
export const TECH_IDS = Object.keys(TECH) as TechId[];
export const TECH_MAX = 5;
export function techLevel(s: State, id: string, t: TechId) { return s.nations[id].tech?.[t] ?? 0; }
export function techMult(s: State, id: string, t: TechId) { return 1 + TECH[t].step * techLevel(s, id, t); }
/** 每级越来越贵：100、160、256、410、655 金。 */
export function techCost(s: State, id: string, t: TechId) { return Math.round(100 * Math.pow(1.6, techLevel(s, id, t))); }
export function upgradeTech(s: State, id: string, t: TechId): { ok: boolean; why?: string } {
  const n = s.nations[id];
  const lv = techLevel(s, id, t);
  if (lv >= TECH_MAX) return { ok: false, why: `${TECH[t].name}已满级` };
  const cost = techCost(s, id, t);
  if (n.gold < cost) return { ok: false, why: `需要 ${cost} 金` };
  n.gold -= cost;
  (n.tech ??= {})[t] = lv + 1;
  if (id === s.player) log(s, `${TECH[t].name}升至 ${lv + 1} 级，${TECH[t].what} +${Math.round(TECH[t].step * (lv + 1) * 100)}%。`, 'good');
  return { ok: true };
}

/** 攻城推进速度倍数：国策 × 势如破竹 × 军械。 */
/** 剧本里某方在某件史事之前攻打某些势力受限（如赤壁之前北军不习水战）。 */
export function curbMult(s: State, by: string, target: string | null) {
  let m = 1;
  for (const c of SCENARIO.curbs ?? []) {
    if (c.by !== by || !target || !c.vs.includes(target)) continue;
    if (c.until && (s.scripted?.[c.until] ?? undefined) !== undefined) continue;
    if (c.after) {
      const at = s.scripted?.[c.after];
      if (at === undefined || at < 0 || s.month >= at + (c.months ?? 0)) continue;
    }
    m *= by === s.player ? c.playerMult : c.mult;
  }
  return m;
}

/** 分崩之国（passive）被人占住的州郡，满三个月便归附占领者。 */
export const DEFECT_MONTHS = 3;
function defections(s: State, world: World) {
  const moved = new Map<string, number[]>();
  s.provs.forEach((p, i) => {
    const o = p.owner, c = p.controller;
    if (!o || !c || o === c || !s.nations[o]?.passive || !s.nations[c]?.alive) return;
    if (s.month - (p.heldSince ?? s.month) < DEFECT_MONTHS) return;
    p.prev = o; p.owner = c; p.core = false; p.ownedSince = s.month;
    (moved.get(c) ?? moved.set(c, []).get(c)!).push(i);
  });
  for (const [c, ps] of moved) {
    const from = s.nations[s.provs[ps[0]].prev!];
    const msg = `${ps.map((i) => provName(world, i)).join('、')}背${from.name}归附${nameOf(s, c)}。`;
    log(s, msg, c === s.player ? 'good' : 'info');
    if (c === s.player) annal(s, msg.replace(/。$/, ''));
    s.mapVersion++;
  }
  for (const id of s.order) if (s.nations[id].alive && s.nations[id].passive && !s.provs.some((p) => p.owner === id || p.controller === id)) destroy(s, id, `${s.nations[id].full}已亡`);
}

export function attackMult(s: State, id: string) {
  return traitOf(s, id).attack * (1 + MOMENTUM_STEP * momentumOf(s, id)) * techMult(s, id, 'arms') * (doctrineOn(s, id, 'war') ? 1.15 : 1)
    * (1 + 0.04 * Math.min(3, featureCount(s, id, 'horse'))) * (1 + govBonus(s, id).atk);
}

// ---------- 地块特性：马场、盐铁、粮仓、名都 ----------

/** 某城的特性（剧本里没写的为 null）。 */
export function featureOf(s: State, p: number): FeatureKind | null {
  const id = SEEDS[p]?.[0];
  return (id && SCENARIO.features?.[id]) || null;
}
export function featureName(k: FeatureKind) { return FEATURES[k].name; }
/** 一国据有并控制的某种特性城数。 */
export function featureCount(s: State, id: string, kind: FeatureKind) {
  const f = SCENARIO.features;
  if (!f) return 0;
  let c = 0;
  s.provs.forEach((p, i) => { if (p.owner === id && p.controller === id && f[SEEDS[i][0]] === kind) c++; });
  return c;
}

// ---------- 方针：玩家每灭一国，选一个下一阶段的方向 ----------

export type DoctrineKey = 'rest' | 'war' | 'soft';
export const DOCTRINE_MONTHS = 12;
export const DOCTRINES: Record<DoctrineKey, { name: string; what: string }> = {
  rest: { name: '休养生息', what: '一年内兵力回复快三成，稳定当即 +5' },
  war: { name: '厉兵秣马', what: '一年内攻城推进快一成半' },
  soft: { name: '怀柔远人', what: '一年内恶名每月多降一倍，新得之地化为本土快半年' },
};
export function doctrineOn(s: State, id: string, key: DoctrineKey) {
  return id === s.player && s.doctrine?.key === key && s.month < s.doctrine.until;
}
export function chooseDoctrine(s: State, key: DoctrineKey) {
  s.doctrine = { key, until: s.month + DOCTRINE_MONTHS };
  if (key === 'rest') s.nations[s.player].stability = Math.min(100, s.nations[s.player].stability + 5);
  log(s, `定下方针「${DOCTRINES[key].name}」：${DOCTRINES[key].what}。`, 'good');
}

// ---------- 电脑各国的议程：按本国历史目标扩张 ----------

/** 一国眼下的议程：历史目标里第一条还没达成、要取城的那条。 */
export function agendaOf(s: State, world: World, id: string): { title: string; provs: number[] } | null {
  for (const g of GOALS[`${s.scenario}:${id}`] ?? []) {
    if (!g.take) continue;
    const provs = g.take.map((x) => world.byId.get(x)).filter((p): p is number => p !== undefined && s.provs[p].controller !== id);
    if (provs.length) return { title: g.title, provs };
  }
  return null;
}

// ---------- 合纵：逐个劝退 ----------

/** 合纵成员的参战意愿（0–100）：越恨你、兵越多、离你越近越坚决。 */
export function coalitionResolve(s: State, world: World, target: string, m: string) {
  const hate = Math.max(0, -(s.opinion[m][target] ?? 0));
  const border = s.provs.some((p, i) => p.controller === m && world.provs[i].neighbors.some((x) => s.provs[x].controller === target));
  const strength = Math.min(1.5, s.nations[m].troops / Math.max(1, s.nations[target].troops));
  return Math.round(Math.min(100, hate * 0.8 + (border ? 20 : 0) + strength * 15));
}
export const BRIBE_RESOLVE_MAX = 70;
export function bribeCost(s: State, world: World, target: string, m: string) {
  return Math.round(60 + coalitionResolve(s, world, target, m) * 3 + s.nations[m].troops * 0.01);
}
/** 花钱劝一国退出针对你的合纵；正与你交战的，一并罢兵停战。 */
export function bribeOut(s: State, world: World, m: string): { ok: boolean; why?: string; cost?: number } {
  const me = s.player;
  const members = s.coalitions[me] ?? [];
  if (!members.includes(m)) return { ok: false, why: '它不在合纵之中' };
  const resolve = coalitionResolve(s, world, me, m);
  if (resolve > BRIBE_RESOLVE_MAX) return { ok: false, why: '它恨你入骨，不肯退出' };
  const cost = bribeCost(s, world, me, m);
  if (s.nations[me].gold < cost) return { ok: false, why: `需要 ${cost} 金` };
  s.nations[me].gold -= cost;
  s.coalitions[me] = members.filter((x) => x !== m);
  if (s.coalitions[me].length < 2) delete s.coalitions[me];
  (s.bribed ??= {})[m] = s.month + 24;
  s.opinion[m][me] = Math.max(-20, (s.opinion[m][me] ?? 0) + 30);
  for (const war of s.wars.slice()) {
    const side = sideOf(war, m);
    if (!side || !war[side === 'att' ? 'def' : 'att'].includes(me)) continue;
    war[side] = war[side].filter((x) => x !== m);
    s.attacks = s.attacks.filter((a) => {
      const hit = (a.by === m && s.provs[a.target].controller === me) || (a.by === me && s.provs[a.target].controller === m);
      if (hit) s.nations[a.by].troops += Math.floor(a.troops * 0.9);
      return !hit;
    });
    s.provs.forEach((p) => {
      if ((p.owner === me && p.controller === m) || (p.owner === m && p.controller === me)) { p.guard = 0; p.controller = p.owner; }
    });
    s.truces.push({ a: m, b: me, until: s.month + TRUCE_MONTHS });
    if (!war.att.length || !war.def.length) s.wars = s.wars.filter((x) => x !== war);
  }
  log(s, `你以 ${cost} 金劝${s.nations[m].full}退出合纵。`, 'diplo');
  s.mapVersion++;
  return { ok: true, cost };
}

/** 攻破敌城（非蛮荒）所得：缴获钱粮，收编降卒。 */
export function lootOf(dev: number) { return { gold: dev * 8, troops: dev * 60 }; }

export function troopCap(s: State, world: World, id: string) {
  let cap = 400;
  s.provs.forEach((p, i) => {
    if (p.controller !== id) return;
    // 本国核心地最多，新得之地次之，战时占领的敌城也立即提供部分兵源
    if (p.owner === id) cap += p.dev * (p.core ? 110 : 55) + (p.city ? 500 : 0);
    else cap += p.dev * 30;
    void i;
  });
  void world;
  return Math.round(cap * aiBonus(s, id) * (s.nations[id].strength ?? 1) * techMult(s, id, 'levy') * traitOf(s, id).cap);
}

export const UPKEEP_PER_TROOP = 0.003;
export const UPKEEP_CAP = 0.7;

export function monthlyIncome(s: State, id: string) {
  let g = 0;
  for (const p of s.provs) {
    if (p.owner !== id || p.controller !== id) continue;
    g += p.dev * (p.core ? 0.6 : 0.3) + (p.market ? 1 + p.dev * 0.3 : 0) + (p.city ? 0.5 : 0);
  }
  g += 2 * featureCount(s, id, 'salt') + 1.5 * featureCount(s, id, 'metro') + govBonus(s, id).gold;
  g *= econMult(s, id) * aiBonus(s, id) * techMult(s, id, 'farm') * traitOf(s, id).income;
  // 养兵开支最多吃掉收入的七成：兵满的小国不至于只守不打也年年亏空
  const upkeep = Math.min((s.nations[id].troops + guardTotal(s, id)) * UPKEEP_PER_TROOP, g * UPKEEP_CAP);
  return g - upkeep;
}

export function ownedDev(s: State, id: string, coreOnly = false) {
  let d = 0;
  for (const p of s.provs) if (p.owner === id && (!coreOnly || p.core)) d += p.dev;
  return d;
}

export function ownedCells(s: State, world: World, id: string) {
  let c = 0;
  s.provs.forEach((p, i) => { if (p.owner === id) c += world.provs[i].cells.length; });
  return c;
}

export function controlledCells(s: State, world: World, id: string) {
  let c = 0;
  s.provs.forEach((p, i) => { if (p.controller === id) c += world.provs[i].cells.length; });
  return c;
}

export function realmShare(s: State, world: World, id: string) {
  let c = 0;
  s.provs.forEach((p, i) => { if (p.owner === id && !world.provs[i].wild) c += world.provs[i].cells.length; });
  return c / world.realmCells;
}

export function overextension(s: State, id: string) {
  const total = ownedDev(s, id);
  if (!total) return 0;
  return ((total - ownedDev(s, id, true)) / total) * 100;
}

export function buildCost(s: State, id: string, b: Building) {
  let have = 0;
  for (const p of s.provs) if (p.owner === id && p[b]) have++;
  return Math.round(COST[b] * (1 + have * 0.15));
}

// ---------- 外交关系 ----------

export function allied(s: State, a: string, b: string) {
  return s.alliances.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}
export function alliesOf(s: State, a: string) {
  return s.alliances.flatMap(([x, y]) => (x === a ? [y] : y === a ? [x] : [])).filter((id) => s.nations[id].alive);
}
export function truceUntil(s: State, a: string, b: string) {
  const t = s.truces.find((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a));
  return t && t.until > s.month ? t.until : 0;
}
export function warBetween(s: State, a: string, b: string): War | undefined {
  return s.wars.find((w) => (w.att.includes(a) && w.def.includes(b)) || (w.att.includes(b) && w.def.includes(a)));
}
export function atWar(s: State, a: string, b: string) { return !!warBetween(s, a, b); }
export function enemiesOf(s: State, a: string): string[] {
  const out = new Set<string>();
  for (const w of s.wars) {
    if (w.att.includes(a)) w.def.forEach((d) => out.add(d));
    if (w.def.includes(a)) w.att.forEach((d) => out.add(d));
  }
  return [...out];
}
export function warsOf(s: State, a: string) { return s.wars.filter((w) => w.att.includes(a) || w.def.includes(a)); }
export function sideOf(w: War, a: string): 'att' | 'def' | null { return w.att.includes(a) ? 'att' : w.def.includes(a) ? 'def' : null; }

export function addOpinion(s: State, a: string, b: string, v: number) {
  if (a === b || !s.opinion[a]) return;
  s.opinion[a][b] = Math.max(-100, Math.min(100, (s.opinion[a][b] ?? 0) + v));
}

export function hasClaim(s: State, by: string, prov: number) {
  return s.claims.some((c) => c.by === by && c.prov === prov && c.ready <= s.month);
}
export function claimPending(s: State, by: string, prov: number) {
  return s.claims.some((c) => c.by === by && c.prov === prov && c.ready > s.month);
}

/** 两国是否接壤（按控制的土地）。 */
export function neighbors(s: State, world: World, a: string): Set<string | null> {
  const out = new Set<string | null>();
  s.provs.forEach((p, i) => {
    if (p.controller !== a && p.owner !== a) return;
    for (const n of world.provs[i].neighbors) {
      const o = s.provs[n].owner;
      if (o !== a) out.add(o);
    }
  });
  return out;
}

// ---------- 军事 ----------

export function terrainMul(world: World, p: number) { return 1 + world.provs[p].rough * 1.1; }

/** 天险关隘的守备倍数。 */
export const PASS_MULT = 1.3;
export function passOf(world: World, p: number): string | null { return SCENARIO.passes?.[world.provs[p].id] ?? null; }

/** 隔水进攻：大江大河、海峡推进慢四成，一般河流慢两成；有水军的势力反而更快。 */
export const WATER_MULT: Record<number, number> = { 1: 0.6, 2: 0.8 };
/** 攻方从自家控制的哪种地界进攻 p：0 有陆路，1 只能渡大江大河或海，2 只能渡河。 */
export function crossingOf(s: State, world: World, by: string, p: number) {
  let best = 9;
  for (const n of world.provs[p].neighbors) {
    if (s.provs[n].controller !== by) continue;
    best = Math.min(best, waterBetween(world, n, p));
    if (best === 0) return 0;
  }
  return best === 9 ? 0 : best;
}
export function crossingMult(s: State, world: World, by: string, p: number) {
  const w = crossingOf(s, world, by, p);
  if (!w) return 1;
  const nv = traitOf(s, by).naval;
  return nv ? nv : WATER_MULT[w];
}

/** 某省当前的守备力量（不含攻方）。 */
export function defenseOf(s: State, world: World, p: number): number {
  const pr = s.provs[p];
  const tm = terrainMul(world, p) * (pr.fort ? 1.75 : 1) * (pr.controller && s.nations[pr.controller].capital === p ? 1.25 : 1)
    * (passOf(world, p) ? PASS_MULT : 1) * (featureOf(s, p) === 'metro' ? 1.15 : 1);
  if (!pr.controller) return pr.garrison * tm;
  const d = s.nations[pr.controller];
  const cells = Math.max(1, controlledCells(s, world, d.id));
  const share = (d.troops / cells) * world.provs[p].cells.length;
  const gen = generalOf(s, { kind: 'prov', p });
  return (share * 1.4 + pr.guard * GUARD_MULT + pr.dev * 30) * tm * traitOf(s, d.id).defense * techMult(s, d.id, 'walls')
    * (gen && gen.nation === d.id ? (gen.kind === 'def' ? 1 + gen.v : 1 + gen.v / 2) : 1);
}

/** 攻势毫无进展多少刻后自行撤回（约 6 秒）。 */
export const STALL_TICKS = 60;
/** 久攻不下的检查间隔（约 12 秒）。 */
export const CREEP_TICKS = 120;

/** 开局缓冲：前若干月，敌军攻打玩家城邑推进放慢。 */
export const GRACE: Record<Difficulty, { months: number; mult: number }> = {
  easy: { months: 18, mult: 0.45 }, normal: { months: 9, mult: 0.6 }, hard: { months: 0, mult: 1 },
};
export function graceMult(s: State) {
  const g = GRACE[s.difficulty];
  return s.month < g.months ? g.mult : 1;
}
export function graceLeft(s: State) { return Math.max(0, GRACE[s.difficulty].months - s.month); }

/** 驻军守城的效率：同样的兵，驻守比分散在全国更顶用。 */
export const GUARD_MULT = 1.8;

/** 一国派驻在各城的守军总数。 */
export function guardTotal(s: State, id: string) {
  let g = 0;
  for (const p of s.provs) if (p.controller === id) g += p.guard;
  return g;
}

/** 正在攻打某省的敌军。 */
export function incomingAttacks(s: State, p: number) {
  const ctrl = s.provs[p].controller;
  return s.attacks.filter((a) => a.target === p && a.by !== ctrl);
}

/** 派兵增援自己控制的城邑：兵力从机动兵力转为该城守军。 */
function formatNum(v: number) { return v >= 10000 ? `${(v / 10000).toFixed(1)}万` : `${Math.round(v)}`; }

/** 一城最多可驻的兵：本国兵力上限的四成，有关隘再多五成；全国驻军合计不超过兵力上限。 */
export function guardCap(s: State, world: World, p: number) {
  const pr = s.provs[p];
  if (!pr.controller) return 0;
  const cap = troopCap(s, world, pr.controller);
  // 平时一城最多驻全国兵力上限的四成；城被攻打时不设单城上限，全国兵力都可调来死守
  const besieged = s.attacks.some((a) => a.target === p && a.by !== pr.controller);
  const city = besieged ? cap : Math.round(cap * 0.4 * (pr.fort ? 1.5 : 1));
  const room = cap - (guardTotal(s, pr.controller) - pr.guard);
  return Math.max(0, Math.min(city, room));
}

export function reinforce(s: State, world: World, by: string, p: number, troops: number): { ok: boolean; why?: string; sent?: number } {
  const pr = s.provs[p];
  if (pr.controller !== by) return { ok: false, why: '只能增援自己控制的城邑' };
  const n = s.nations[by];
  const room = Math.floor(guardCap(s, world, p) - pr.guard);
  if (room < 50) return { ok: false, why: `此城驻军已满（最多 ${formatNum(guardCap(s, world, p))}）` };
  troops = Math.floor(Math.min(troops, n.troops, room));
  if (troops < 50) return { ok: false, why: '兵力不足' };
  n.troops -= troops;
  pr.guard += troops;
  return { ok: true, sent: troops };
}

/** 自动守土每隔几刻检查一次。 */
export const AUTO_DEFEND_TICKS = 5;
/** 自动守土把攻守比压到这个值以下：攻方推不动，过一会儿便会受挫撤回。 */
export const AUTO_DEFEND_TARGET = 0.45;
/** 告急时动用守土上限外的兵力，但机动兵力至少留总兵力的这一成。 */
export const AUTO_DEFEND_KEEP = 0.1;

/**
 * 自动守土（只管玩家）：敌军撤走的城邑收回驻军；正受攻打的城邑按需派兵，
 * 推进最快的先救，全国驻军合计不超过总兵力（机动兵力 + 驻军）的设定比例。
 */
export function autoDefend(s: State, world: World) {
  const id = s.player;
  const n = s.nations[id];
  const ratio = s.defendRatio ?? 0;
  if (!n?.alive || ratio <= 0) return;
  for (let p = 0; p < s.provs.length; p++) {
    if (s.provs[p].controller === id && s.provs[p].guard > 0 && !incomingAttacks(s, p).length) recallGuard(s, id, p);
  }
  const threats = s.attacks.filter((a) => a.by !== id && s.provs[a.target].controller === id).sort((a, b) => b.progress - a.progress);
  if (!threats.length) return;
  const total = n.troops + guardTotal(s, id);
  let budget = total * ratio - guardTotal(s, id);
  // 城邑快守不住时突破守土上限，动用机动兵力，只留一成在手
  let reserve = n.troops - total * AUTO_DEFEND_KEEP;
  /** 把这座城的守备补到能压住来敌；返回还差多少守备。 */
  const shore = (p: number, limit: number) => {
    const enemy = incomingAttacks(s, p).reduce((t, x) => t + x.troops, 0);
    const def = defenseOf(s, world, p);
    const want = enemy / AUTO_DEFEND_TARGET;
    if (def >= want || limit < 50) return { sent: 0, short: Math.max(0, want - def), enemy, def };
    // 每一个驻兵能添多少守备（地形、关隘、都城都算在内）
    const pr = s.provs[p];
    pr.guard += 1000;
    const per = (defenseOf(s, world, p) - def) / 1000;
    pr.guard -= 1000;
    const need = Math.ceil((want - def) / Math.max(0.1, per));
    const r = reinforce(s, world, id, p, Math.min(need, limit));
    const sent = r.ok ? r.sent! : 0;
    return { sent, short: Math.max(0, want - defenseOf(s, world, p)), enemy, def: defenseOf(s, world, p) };
  };
  const targets = [...new Set(threats.map((a) => a.target))];
  // 第一轮：在守土上限内，推进最快的先救
  for (const p of targets) {
    if (budget < 50 || n.troops < 50) break;
    const r = shore(p, budget);
    budget -= r.sent; reserve -= r.sent;
  }
  // 第二轮：仍压不住、攻势还在推进的城，动用上限外的兵力
  for (const p of targets) {
    if (reserve < 50 || n.troops < 50) break;
    const enemy = incomingAttacks(s, p).reduce((t, x) => t + x.troops, 0);
    if (enemy / Math.max(30, defenseOf(s, world, p)) < 0.5) continue;
    const r = shore(p, reserve);
    reserve -= r.sent;
    const a = threats.find((x) => x.target === p);
    if (r.sent > 0 && a && !a.emerg) {
      a.emerg = true;
      log(s, `${provName(world, p)}吃紧，自动守土动用后备兵力增援。`, 'war');
    }
  }
}

/** 撤回某城守军；正受攻打时撤出会有折损。 */
export function recallGuard(s: State, by: string, p: number): number {
  const pr = s.provs[p];
  if (pr.controller !== by || pr.guard <= 0) return 0;
  const back = Math.floor(pr.guard * (incomingAttacks(s, p).length ? 0.8 : 1));
  s.nations[by].troops += back;
  pr.guard = 0;
  return back;
}

/** 城邑易主前处理原守军：按比例退回原控制者。 */
function dropGuard(s: State, p: number, refund: number) {
  const pr = s.provs[p];
  if (pr.guard > 0 && pr.controller && s.nations[pr.controller]?.alive) s.nations[pr.controller].troops += Math.floor(pr.guard * refund);
  pr.guard = 0;
}

export function canAttack(s: State, world: World, by: string, p: number): { ok: boolean; why?: string } {
  const pr = s.provs[p];
  if (pr.controller === by) return { ok: false, why: '已在你的控制之下' };
  const touching = world.provs[p].neighbors.some((n) => s.provs[n].controller === by);
  if (!touching) return { ok: false, why: '需要与你控制的土地相邻' };
  if (pr.controller === null) return { ok: true };
  if (!atWar(s, by, pr.controller)) return { ok: false, why: `与${nameOf(s, pr.controller)}并未交战` };
  return { ok: true };
}

export function launchAttack(s: State, world: World, by: string, p: number, troops: number): Attack | null {
  const n = s.nations[by];
  troops = Math.floor(Math.min(troops, n.troops));
  if (troops < 50 || !canAttack(s, world, by, p).ok) return null;
  n.troops -= troops;
  const existing = s.attacks.find((a) => a.by === by && a.target === p);
  if (existing) { existing.troops += troops; return existing; }
  const a: Attack = { id: s.nextId++, by, target: p, troops, progress: 0 };
  s.attacks.push(a);
  return a;
}

function endAttack(s: State, a: Attack, refund: number) {
  s.nations[a.by].troops += Math.max(0, Math.floor(a.troops * refund));
  s.attacks = s.attacks.filter((x) => x !== a);
}

export function retreat(s: State, attackId: number) {
  const a = s.attacks.find((x) => x.id === attackId);
  if (a) endAttack(s, a, 0.75);
}

function setController(s: State, world: World, p: number, by: string) {
  const pr = s.provs[p];
  const prev = pr.controller;
  dropGuard(s, p, 0.2);
  pr.controller = by;
  pr.heldSince = s.month;
  if (pr.owner === null) {
    // 开拓蛮荒：直接成为属地
    pr.owner = by; pr.core = false; pr.ownedSince = s.month; pr.garrison = 0;
    s.nations[by].infamy += pr.dev * 0.5 * traitOf(s, by).infamy;
    if (by === s.player) log(s, `开拓${provName(world, p)}，纳入版图。`, 'good');
  } else if (by === s.player || prev === s.player || pr.owner === s.player) {
    const capOf = Object.values(s.nations).find((x) => x.capital === p && x.alive);
    if (capOf && by === s.player && capOf.id !== s.player) annal(s, `攻破${capOf.full}都城${provName(world, p)}`);
    else if (capOf && capOf.id === s.player && prev === s.player) annal(s, `都城${provName(world, p)}为${nameOf(s, by)}所破`);
    const what = pr.owner === by ? `收复${provName(world, p)}` : `${nameOf(s, by)}攻占${provName(world, p)}`;
    log(s, what, by === s.player ? 'good' : 'bad');
  }
  const bs = battleState(s, world.provs[p].id);
  if ((bs === 'past' || bs === 'due') && !s.battlesSeen.includes(p) && prev && pr.owner !== null) {
    s.battlesSeen.push(p);
    (s.chronicle ??= []).push({ prov: p, month: s.month, by: pr.controller ?? by, from: prev });
    s.events.push({ id: s.nextId++, kind: 'battle', prov: p });
    if (pr.controller === s.player) achNote(s, 'battles');
  }
  s.mapVersion++;
  // 被占领者的其他进攻若失去依托，在下次检查时撤回
  if (prev && s.nations[prev] && !s.provs.some((x) => x.controller === prev)) checkCollapse(s, world, prev);
}

/** 同一城邑上与 a 交锋的他国军队：空地上谁都要争，有主之地只有彼此交战的才会打起来；盟友不相攻。 */
export function rivalsOf(s: State, a: Attack): Attack[] {
  const unowned = s.provs[a.target].owner === null;
  return s.attacks.filter((o) => o !== a && o.target === a.target && o.by !== a.by && !allied(s, a.by, o.by)
    && (unowned || atWar(s, a.by, o.by)));
}

/** 攻守兵力比超过此值不再加快推进。 */
export const MAX_RATIO = 6;

/** 两军相遇时每刻折损对方兵力的比例 */
export const CLASH_RATE = 0.004;

function stepAttacks(s: State, world: World) {
  // 先按本刻开始时的兵力结算争地交锋，双方同时折损
  const opp = new Map<Attack, number>();
  for (const a of s.attacks) {
    const rv = rivalsOf(s, a);
    if (!rv.length) continue;
    opp.set(a, rv.reduce((t, o) => t + Math.max(0, o.troops), 0));
    a.met ??= [];
    for (const o of rv) {
      if (a.met.includes(o.by)) continue;
      a.met.push(o.by);
      if (a.by === s.player) log(s, `我军与${nameOf(s, o.by)}军在${provName(world, a.target)}遭遇，两军交锋。`, 'war');
      if (s.provs[a.target].owner === null && !atWar(s, a.by, o.by)) addOpinion(s, a.by, o.by, -8);
    }
  }
  for (const [a, o] of opp) a.troops = Math.max(0, a.troops - CLASH_RATE * o);
  for (const a of [...s.attacks]) {
    const pr = s.provs[a.target];
    const att = s.nations[a.by];
    if (!att.alive) { s.attacks = s.attacks.filter((x) => x !== a); continue; }
    const ok = canAttack(s, world, a.by, a.target);
    if (!ok.ok) { endAttack(s, a, pr.controller === a.by ? 1 : 0.7); continue; }
    const def = Math.max(30, defenseOf(s, world, a.target));
    const r = a.troops / def;
    // 兵力优势越大推进越快，六倍封顶：大军压境时城邑应声而下
    const gen = generalOf(s, { kind: 'atk', id: a.id });
    const crossing = gen?.kind === 'naval' && crossingOf(s, world, a.by, a.target) ? Math.max(1, crossingMult(s, world, a.by, a.target)) : crossingMult(s, world, a.by, a.target);
    const pr8 = (0.0055 * Math.pow(Math.max(0, Math.min(r, MAX_RATIO)), 0.8)) / terrainMul(world, a.target)
      * attackMult(s, a.by)
      * (pr.controller === s.player && a.by !== s.player ? graceMult(s) : 1)
      * curbMult(s, a.by, pr.controller)
      * crossing * generalAtkMult(gen) * supplyMult(s, world, a.by, a.target);
    const before = a.progress;
    // 兵力远逊守军时，攻势被逐步压回
    const o = opp.get(a);
    if (o !== undefined) {
      // 争地：兵多者推进，兵少者被挤退
      const share = a.troops / Math.max(1, a.troops + o);
      a.progress = Math.max(0, a.progress + pr8 * (share - 0.35) / 0.65 * (r >= 0.5 ? 1 : 0.5));
    } else a.progress = r >= 0.5 ? a.progress + pr8 : Math.max(0, a.progress - pr8 * (0.5 - r) * 4);
    a.rate = (a.rate ?? 0) * 0.95 + (a.progress - before) * 0.05;
    // 攻方每推进 1 单位，折损守备力量的一半
    a.troops = Math.max(0, a.troops - 0.5 * def * pr8);
    if (pr.controller) {
      const d = s.nations[pr.controller];
      const cells = Math.max(1, controlledCells(s, world, d.id));
      const local = (d.troops / cells) * world.provs[a.target].cells.length;
      const loss = 0.8 * (local + pr.guard) * pr8;
      const fromGuard = local + pr.guard > 0 ? loss * (pr.guard / (local + pr.guard)) : 0;
      pr.guard = Math.max(0, pr.guard - fromGuard);
      d.troops = Math.max(0, d.troops - (loss - fromGuard));
    } else {
      pr.garrison = Math.max(0, pr.garrison - pr.garrison * pr8 * 0.9);
    }
    // 攻势受挫：兵力远逊、毫无进展时，残部自行撤回，免得空耗
    a.stall = r < 0.5 && a.progress <= 0.001 && o === undefined ? (a.stall ?? 0) + 1 : 0;
    // 久攻不下：每 CREEP_TICKS 刻检查一次，推进不足 3% 也算受挫（守军不断增援时会这样）。
    // 只管电脑；玩家的进攻打到一半被压住时，撤不撤由玩家自己决定。
    a.age = (a.age ?? 0) + 1;
    let creeping = false;
    if (a.age % CREEP_TICKS === 0) {
      creeping = a.by !== s.player && o === undefined && a.progress - (a.snap ?? 0) < 0.03;
      a.snap = a.progress;
    }
    if ((a.stall >= STALL_TICKS || creeping) && a.troops > 1) {
      if (a.by === s.player) log(s, `攻打${provName(world, a.target)}受挫，残部撤回。`, 'bad');
      endAttack(s, a, 0.6);
      continue;
    }
    if (a.troops <= 1) {
      s.attacks = s.attacks.filter((x) => x !== a);
      if (a.by === s.player) log(s, `进攻${provName(world, a.target)}的军队${opp.has(a) ? '在争夺中' : ''}兵尽而退。`, 'bad');
      continue;
    }
    if (a.progress >= 1) {
      s.attacks = s.attacks.filter((x) => x !== a);
      const fromEnemy = pr.controller !== null;
      setController(s, world, a.target, a.by);
      att.troops += Math.floor(a.troops);
      if (fromEnemy) sack(s, world, a.by, a.target);
      if (gen && gen.nation === a.by && s.plans?.[gen.id]) continuePlan(s, world, gen, Math.floor(a.troops));
      // 同一省份上的其他进攻
      for (const o of s.attacks.filter((x) => x.target === a.target)) {
        if (o.by === a.by || !canAttack(s, world, o.by, a.target).ok) {
          if (o.by === s.player) log(s, `${provName(world, a.target)}已被${nameOf(s, a.by)}抢先拿下，我军撤回。`, 'bad');
          endAttack(s, o, 0.9);
        }
        else o.progress = Math.min(o.progress, 0.2);
      }
    }
  }
}

/** 攻破敌城：缴获钱粮、收编降卒，并叠一层势如破竹。 */
function sack(s: State, world: World, by: string, p: number) {
  const n = s.nations[by];
  const loot = lootOf(s.provs[p].dev);
  const room = Math.max(0, troopCap(s, world, by) * 1.1 - n.troops);
  const troops = Math.floor(Math.min(loot.troops, room));
  n.gold += loot.gold;
  n.troops += troops;
  const prev = momentumOf(s, by);
  n.momentum = Math.min(MOMENTUM_MAX, prev + 1);
  n.momentumUntil = s.month + MOMENTUM_MONTHS;
  if (by === s.player) {
    const streak = n.momentum > prev && n.momentum >= 2 ? `，势如破竹（攻城加快 ${Math.round(n.momentum * MOMENTUM_STEP * 100)}%）` : '';
    log(s, `攻破${provName(world, p)}，缴获 ${loot.gold} 金${troops > 0 ? `，收编降卒 ${troops}` : ''}${streak}。`, 'good');
  }
}

/** 一国已无任何控制的土地：灭国，其土地归占领者。 */
function checkCollapse(s: State, world: World, id: string) {
  const n = s.nations[id];
  if (!n.alive) return;
  if (s.provs.some((p) => p.controller === id)) return;
  // 失去全部土地：所有自有省份归当前控制者
  s.provs.forEach((p, i) => {
    if (p.owner === id) {
      p.owner = p.controller; p.core = false; p.ownedSince = s.month;
      if (p.controller) addInfamy(s, world, p.controller, p.dev, hasClaim(s, p.controller, i));
    }
  });
  destroy(s, id, `${n.full}已亡`);
}

function destroy(s: State, id: string, text: string) {
  const n = s.nations[id];
  n.alive = false; n.troops = 0;
  s.attacks = s.attacks.filter((a) => a.by !== id);
  for (const w of s.wars) { w.att = w.att.filter((x) => x !== id); w.def = w.def.filter((x) => x !== id); }
  s.wars = s.wars.filter((w) => w.att.length && w.def.length);
  s.alliances = s.alliances.filter(([a, b]) => a !== id && b !== id);
  delete s.coalitions[id];
  for (const k of Object.keys(s.coalitions)) s.coalitions[k] = s.coalitions[k].filter((x) => x !== id);
  s.claims = s.claims.filter((c) => c.by !== id);
  log(s, `${text}。`, id === s.player ? 'bad' : 'war');
  if (id !== s.player && s.provs[n.capital]?.owner === s.player) {
    annal(s, `灭${n.full}`);
    if (s.nations[s.player].alive && !s.ended) s.events.push({ id: s.nextId++, kind: 'doctrine', fallen: id });
  }
  s.mapVersion++;
}

export function addInfamy(s: State, world: World, by: string, dev: number, claimed: boolean) {
  const gain = dev * (claimed ? 1.5 : 3) * traitOf(s, by).infamy;
  s.nations[by].infamy += gain;
  const nb = neighbors(s, world, by);
  for (const o of s.order) {
    if (o === by || !s.nations[o].alive) continue;
    addOpinion(s, o, by, -gain * (nb.has(o) ? 1.2 : 0.5));
  }
}

// ---------- 宣战、结盟、和谈 ----------

export function declareWar(s: State, world: World, by: string, target: string): { ok: boolean; why?: string; war?: War } {
  if (by === target || !s.nations[target].alive) return { ok: false, why: '无效目标' };
  if (atWar(s, by, target)) return { ok: false, why: '已在交战' };
  const n = s.nations[by];
  const claimed = s.provs.some((p, i) => p.owner === target && hasClaim(s, by, i));
  const truce = truceUntil(s, by, target) > 0;
  const wasAlly = allied(s, by, target);
  if (wasAlly) {
    s.alliances = s.alliances.filter(([a, b]) => !((a === by && b === target) || (a === target && b === by)));
    n.stability -= 20;
    if (by === s.player) achNote(s, 'betray');
    for (const o of s.order) addOpinion(s, o, by, -25);
    log(s, `${n.full}背盟攻打${nameOf(s, target)}，天下侧目。`, 'bad');
  }
  if (!claimed) { n.stability -= 12; n.infamy += 5; }
  if (truce) { n.stability -= 15; for (const o of s.order) addOpinion(s, o, by, -15); }
  addOpinion(s, target, by, -40);
  const war: War = { id: s.nextId++, name: `${n.name}${s.nations[target].name}之战`, att: [by], def: [target], start: s.month };
  s.wars.push(war);
  log(s, `${n.full}向${nameOf(s, target)}宣战${claimed ? '' : '（师出无名）'}。`, 'war');
  if (by === s.player) annal(s, `向${nameOf(s, target)}宣战`);
  else if (target === s.player) annal(s, `${nameOf(s, by)}来犯`);
  // 合纵：攻打合纵对象时，其他成员随同出兵；合纵对象攻打成员时，其他成员来援
  const coalitionOf = (x: string) => s.coalitions[x] ?? [];
  if (coalitionOf(target).includes(by)) {
    for (const m of coalitionOf(target)) if (m !== by && m !== s.player && s.nations[m].alive && !atWar(s, m, target) && !truceUntil(s, m, target)) joinWar(s, war, m, 'att');
  }
  if (coalitionOf(by).includes(target)) {
    for (const m of coalitionOf(by)) if (m !== target && m !== s.player && s.nations[m].alive && !atWar(s, m, by)) joinWar(s, war, m, 'def');
  }
  // 守方盟友
  for (const al of alliesOf(s, target)) {
    if (al === by || atWar(s, al, by) || allied(s, al, by)) continue;
    callAlly(s, war, al, 'def', target);
  }
  // 攻方盟友
  for (const al of alliesOf(s, by)) {
    if (al === target || allied(s, al, target) || atWar(s, al, target) || truceUntil(s, al, target)) continue;
    callAlly(s, war, al, 'att', by);
  }
  s.mapVersion++;
  return { ok: true, war };
}

function callAlly(s: State, war: War, ally: string, side: 'att' | 'def', caller: string) {
  // 你的盟友只在你邀请时参战
  if (caller === s.player) return;
  if (ally === s.player) {
    s.events.push({ id: s.nextId++, kind: 'callToArms', from: caller, warId: war.id, side });
    return;
  }
  const enemyLeader = side === 'def' ? war.att[0] : war.def[0];
  // 被国策“远交近攻”的国家攻打时，盟友更不敢来援
  const will = side === 'def' ? 25 + traitOf(s, enemyLeader).allyWill : -5;
  if ((s.opinion[ally][caller] ?? 0) + will + (-(s.opinion[ally][enemyLeader] ?? 0)) * 0.3 >= 0) joinWar(s, war, ally, side);
}

/** 你邀请盟友参战。盟友按好感和敌我形势决定，拒绝不断盟，但同一场战争只能请一次。 */
export function inviteAlly(s: State, war: War, ally: string): { ok: boolean; why: string } {
  const me = s.player;
  const side = war.att.includes(me) ? 'att' : war.def.includes(me) ? 'def' : null;
  if (!side) return { ok: false, why: '你不在这场战争中' };
  if (!allied(s, me, ally) || !s.nations[ally].alive) return { ok: false, why: '对方不是你的盟国' };
  if (war.att.includes(ally) || war.def.includes(ally)) return { ok: false, why: '对方已在战中' };
  if ((war.invited ?? []).includes(ally)) return { ok: false, why: '这场战争已经请过了' };
  (war.invited ??= []).push(ally);
  const enemies = side === 'att' ? war.def : war.att;
  const leader = enemies[0];
  const name = nameOf(s, ally);
  if (enemies.some((e) => allied(s, ally, e))) {
    log(s, `${name}与${nameOf(s, leader)}亦有盟约，婉拒参战。`, 'diplo');
    return { ok: false, why: `${name}与敌方也有盟约，婉拒参战` };
  }
  if (enemies.some((e) => truceUntil(s, ally, e))) {
    log(s, `${name}与${nameOf(s, leader)}尚在停战期，婉拒参战。`, 'diplo');
    return { ok: false, why: `${name}与敌方尚在停战期，婉拒参战` };
  }
  const will = side === 'def' ? 30 + traitOf(s, leader).allyWill : 5;
  const score = (s.opinion[ally][me] ?? 0) + will - (s.opinion[ally][leader] ?? 0) * 0.3;
  if (score >= 0) {
    joinWar(s, war, ally, side);
    addOpinion(s, ally, me, -5);
    return { ok: true, why: `${name}应邀参战` };
  }
  log(s, `${name}婉拒参加${war.name}。`, 'diplo');
  return { ok: false, why: `${name}婉拒参战，好感不够` };
}

export function joinWar(s: State, war: War, who: string, side: 'att' | 'def') {
  if (war[side].includes(who)) return;
  war[side].push(who);
  log(s, `${nameOf(s, who)}加入${war.name}，站在${nameOf(s, war[side][0])}一方。`, 'war');
  s.mapVersion++;
}

export function refuseCall(s: State, war: War, who: string, caller: string) {
  s.alliances = s.alliances.filter(([a, b]) => !((a === who && b === caller) || (a === caller && b === who)));
  s.nations[who].stability -= 5;
  if (who === s.player) achNote(s, 'betray');
  addOpinion(s, caller, who, -40);
  log(s, `${nameOf(s, who)}拒绝援助${nameOf(s, caller)}，盟约破裂。`, 'diplo');
  void war;
}

export function allianceAcceptance(s: State, world: World, from: string, to: string): { ok: boolean; why: string } {
  const op = s.opinion[to][from] ?? 0;
  if (!s.nations[to].alive) return { ok: false, why: '对方已亡' };
  if (atWar(s, from, to)) return { ok: false, why: '两国正在交战' };
  if (allied(s, from, to)) return { ok: false, why: '已是盟国' };
  if (alliesOf(s, to).length >= 3) return { ok: false, why: '对方盟友已多' };
  let score = op - 20;
  // 共同的敌人或威胁
  const threat = s.order.find((o) => o !== from && o !== to && s.nations[o].alive && (s.opinion[to][o] ?? 0) <= -30 && (s.opinion[from][o] ?? 0) <= -20);
  if (threat) score += 30;
  if (enemiesOf(s, to).some((e) => enemiesOf(s, from).includes(e))) score += 30;
  if ((s.coalitions[from] ?? []).includes(to)) score -= 100;
  score -= s.nations[from].infamy * 0.5;
  void world;
  return score >= 0 ? { ok: true, why: '愿结盟好' } : { ok: false, why: `对方兴趣不足（好感 ${Math.round(op)}）` };
}

export function makeAlliance(s: State, a: string, b: string) {
  if (allied(s, a, b)) return;
  s.alliances.push([a, b]);
  addOpinion(s, a, b, 20); addOpinion(s, b, a, 20);
  log(s, `${nameOf(s, a)}与${nameOf(s, b)}结为盟好。`, 'diplo');
}

export function breakAlliance(s: State, a: string, b: string) {
  s.alliances = s.alliances.filter(([x, y]) => !((x === a && y === b) || (x === b && y === a)));
  addOpinion(s, b, a, -30);
  log(s, `${nameOf(s, a)}与${nameOf(s, b)}解除盟约。`, 'diplo');
}

export function sendGift(s: State, from: string, to: string): boolean {
  const n = s.nations[from];
  if (n.gold < COST.gift) return false;
  n.gold -= COST.gift;
  const cur = s.opinion[to][from] ?? 0;
  addOpinion(s, to, from, Math.max(5, 25 * (1 - Math.max(0, cur) / 100)));
  log(s, `${nameOf(s, from)}遣使赠礼于${nameOf(s, to)}。`, 'diplo');
  return true;
}

export function fabricateClaim(s: State, world: World, by: string, prov: number): { ok: boolean; why?: string } {
  const pr = s.provs[prov];
  const n = s.nations[by];
  if (!pr.owner || pr.owner === by) return { ok: false, why: '只能宣称他国的城邑' };
  if (hasClaim(s, by, prov) || claimPending(s, by, prov)) return { ok: false, why: '已有宣称' };
  const near = world.provs[prov].neighbors.some((x) => s.provs[x].owner === by || s.provs[x].controller === by);
  if (!near) return { ok: false, why: '只能宣称与你接壤的城邑' };
  if (n.gold < COST.claim) return { ok: false, why: `需要 ${COST.claim} 金` };
  n.gold -= COST.claim;
  s.claims.push({ by, prov, ready: s.month + CLAIM_MONTHS });
  if (by === s.player) log(s, `谋士着手为${provName(world, prov)}罗织名分，${CLAIM_MONTHS}个月后可作为宣战理由。`, 'info');
  return { ok: true };
}

export function build(s: State, by: string, prov: number, b: Building): { ok: boolean; why?: string } {
  const pr = s.provs[prov];
  if (pr.owner !== by || pr.controller !== by) return { ok: false, why: '只能在自己控制的城邑建造' };
  if (pr[b]) return { ok: false, why: '已建造' };
  const cost = buildCost(s, by, b);
  if (s.nations[by].gold < cost) return { ok: false, why: `需要 ${cost} 金` };
  s.nations[by].gold -= cost;
  pr[b] = true;
  if (b === 'city') pr.dev += 1;
  s.mapVersion++;
  return { ok: true };
}

export const RECRUIT_COST = 100;
/** 募兵：花金钱立即补充兵力（上限为兵力上限的 110%）。 */
export function recruit(s: State, world: World, by: string): { ok: boolean; why?: string; added?: number } {
  const n = s.nations[by];
  const cap = troopCap(s, world, by);
  if (n.gold < RECRUIT_COST) return { ok: false, why: `需要 ${RECRUIT_COST} 金` };
  const room = cap * 1.1 - n.troops;
  if (room < 50) return { ok: false, why: '兵力已满' };
  const added = Math.round(Math.min(room, cap * 0.12 + 300));
  n.gold -= RECRUIT_COST;
  n.troops += added;
  return { ok: true, added };
}

/** 从 side 一方看的战争分数，-100..100。 */
export function warScore(s: State, war: War, side: 'att' | 'def'): number {
  const mine = war[side], theirs = war[side === 'att' ? 'def' : 'att'];
  let theirDev = 0, takenFromThem = 0, myDev = 0, takenFromMe = 0, caps = 0;
  s.provs.forEach((p, i) => {
    if (!p.owner) return;
    if (theirs.includes(p.owner)) {
      theirDev += p.dev;
      if (p.controller && mine.includes(p.controller)) { takenFromThem += p.dev; if (s.nations[p.owner].capital === i) caps += 15; }
    } else if (mine.includes(p.owner)) {
      myDev += p.dev;
      if (p.controller && theirs.includes(p.controller)) { takenFromMe += p.dev; if (s.nations[p.owner].capital === i) caps -= 15; }
    }
  });
  const v = (takenFromThem / Math.max(1, theirDev)) * 120 - (takenFromMe / Math.max(1, myDev)) * 120 + caps;
  return Math.max(-100, Math.min(100, Math.round(v)));
}

/** 割让某城邑的分数代价。 */
export function provinceCost(s: State, war: War, prov: number, loserSide: 'att' | 'def') {
  let total = 0;
  for (const p of s.provs) if (p.owner && war[loserSide].includes(p.owner)) total += p.dev;
  return Math.max(4, Math.round((s.provs[prov].dev / Math.max(1, total)) * 110));
}
export const REPARATIONS_COST = 10;

export function peaceCost(s: State, war: War, provs: number[], reparations: boolean, loserSide: 'att' | 'def') {
  return provs.reduce((a, p) => a + provinceCost(s, war, p, loserSide), 0) + (reparations ? REPARATIONS_COST : 0);
}

/** 对方（AI）是否接受 winnerSide 提出的条件。 */
export function peaceAcceptable(s: State, war: War, winnerSide: 'att' | 'def', provs: number[], reparations: boolean): boolean {
  const loserSide = winnerSide === 'att' ? 'def' : 'att';
  const score = warScore(s, war, winnerSide);
  const cost = peaceCost(s, war, provs, reparations, loserSide);
  const months = s.month - war.start;
  const exhaustion = Math.min(20, months / 2);
  const loserLeader = war[loserSide][0];
  // 守方全境已失，只能接受
  if (!s.provs.some((p) => p.owner === loserLeader && p.controller === loserLeader)) return true;
  if (!provs.length && !reparations) return score >= -5 || months >= 30;
  return cost <= score + exhaustion * 0.5 && score > 0;
}

// ---------- 割地成片 ----------

/** 某国的陆上疆土分成几块（按城邑相邻）。owners 可临时改写某些城的归属，用来预演割地。 */
function landPieces(s: State, world: World, id: string, owner: (i: number) => string | null | undefined = (i) => s.provs[i].owner): number[][] {
  const seen = new Set<number>(), pieces: number[][] = [];
  for (let i = 0; i < s.provs.length; i++) {
    if (owner(i) !== id || seen.has(i)) continue;
    const piece: number[] = [], stack = [i];
    seen.add(i);
    while (stack.length) {
      const c = stack.pop()!;
      piece.push(c);
      for (const nb of world.provs[c].neighbors) if (!seen.has(nb) && owner(nb) === id) { seen.add(nb); stack.push(nb); }
    }
    pieces.push(piece);
  }
  return pieces;
}

/** 割走 p 之后，owner 的疆土会不会被切成更多块（留下飞地）。 */
export function wouldSplit(s: State, world: World, owner: string, p: number) {
  const before = landPieces(s, world, owner).length;
  const after = landPieces(s, world, owner, (i) => (i === p ? undefined : s.provs[i].owner)).length;
  return after > before;
}

export interface Cession { take: { prov: number; to: string }[]; skipped: number[]; swept: number[] }

/**
 * 议和割地的实际方案，避免飞地和犬牙交错：
 * 1. 一座城只割给与它接壤的胜方（已割到手的城也算接壤），优先给占着它的那国；
 *    跟哪个胜方都不接壤的城不割，留给原主。
 * 2. 割完后，败方若剩下不连本土的零碎（一两座城）且四周只与胜方相邻，一并割给胜方。
 */
export function cessionPlan(s: State, world: World, winners: string[], losers: string[], provs: number[]): Cession {
  const owner = new Map<number, string | null | undefined>();
  const own = (i: number) => (owner.has(i) ? owner.get(i) : s.provs[i].owner);
  const take: { prov: number; to: string }[] = [];
  let left = [...new Set(provs)].filter((p) => { const o = s.provs[p].owner; return !!o && losers.includes(o); });
  for (let progress = true; progress && left.length;) {
    progress = false;
    for (const p of [...left]) {
      const touch = new Map<string, number>();
      for (const nb of world.provs[p].neighbors) { const o = own(nb); if (o && winners.includes(o)) touch.set(o, (touch.get(o) ?? 0) + 1); }
      if (!touch.size) continue;
      const ctrl = s.provs[p].controller;
      const to = ctrl && touch.has(ctrl) ? ctrl : [...touch].sort((a, b) => b[1] - a[1] || winners.indexOf(a[0]) - winners.indexOf(b[0]))[0][0];
      owner.set(p, to); take.push({ prov: p, to });
      left = left.filter((x) => x !== p);
      progress = true;
    }
  }
  const swept: number[] = [];
  for (const id of losers) {
    if (!s.nations[id]?.alive) continue;
    const pieces = landPieces(s, world, id, own);
    if (pieces.length < 2) continue;
    const cap = s.nations[id].capital;
    const main = pieces.find((pc) => pc.includes(cap) && own(cap) === id) ?? pieces.reduce((a, b) => (b.length > a.length ? b : a));
    for (const pc of pieces) {
      if (pc === main || pc.length > 2) continue;
      const touch = new Map<string, number>();
      let foreign = false;
      for (const p of pc) for (const nb of world.provs[p].neighbors) {
        const o = own(nb);
        if (!o || o === id) continue;
        if (winners.includes(o)) touch.set(o, (touch.get(o) ?? 0) + 1); else foreign = true;
      }
      if (foreign || !touch.size) continue;
      const to = [...touch].sort((a, b) => b[1] - a[1])[0][0];
      for (const p of pc) { owner.set(p, to); take.push({ prov: p, to }); swept.push(p); }
    }
  }
  return { take, skipped: left, swept };
}

/**
 * 单独议和：你随盟主参战、盟主迟迟不和时，可以从这场战争里分出来，自己与敌方谈。
 * 你与敌方另起一场战争（开战月份照旧，厌战照算），议和由你主持；盟主那边的战事不受影响。
 */
export function splitFromWar(s: State, war: War, me: string): War | null {
  const side = sideOf(war, me);
  if (!side || war[side][0] === me) return null;
  const foes = war[side === 'att' ? 'def' : 'att'].filter((x) => s.nations[x].alive);
  if (!foes.length) return null;
  war[side] = war[side].filter((x) => x !== me);
  const own: War = { id: s.nextId++, name: `${s.nations[me].name}${s.nations[foes[0]].name}之战`, att: [me], def: foes, start: war.start };
  s.wars.push(own);
  log(s, `你不再等${nameOf(s, war[side][0] ?? me)}主持议和，与${nameOf(s, foes[0])}另开和谈。`, 'diplo');
  s.mapVersion++;
  return own;
}

export function applyPeace(s: State, world: World, war: War, winnerSide: 'att' | 'def', provs: number[], reparations: boolean) {
  // 你只是参战一方、由别国主持议和时，和约不替你作主：你退出这份和约，与敌方另起一场战争，议和由你自己主持
  const me = s.player;
  const mySide = sideOf(war, me);
  // 只在你正打着（有进军、或占着敌城）时才不随盟主罢兵；闲着就一同议和
  const foesOf = mySide ? war[mySide === 'att' ? 'def' : 'att'] : [];
  const fighting = !!mySide && (s.attacks.some((a) => a.by === me && foesOf.includes(s.provs[a.target].controller ?? ''))
    || s.provs.some((p) => p.controller === me && !!p.owner && foesOf.includes(p.owner)));
  if (mySide && war[mySide][0] !== me && s.nations[me].alive && fighting) {
    const foes = war[mySide === 'att' ? 'def' : 'att'].slice();
    war[mySide] = war[mySide].filter((x) => x !== me);
    applyPeace(s, world, war, winnerSide, provs.filter((p) => s.provs[p].owner !== me), reparations);
    const live = foes.filter((x) => s.nations[x].alive);
    if (live.length) {
      const own: War = { id: s.nextId++, name: `${s.nations[me].name}${s.nations[live[0]].name}之战`, att: [me], def: live, start: s.month };
      s.wars.push(own);
      log(s, `${nameOf(s, war[mySide][0] ?? me)}已与${nameOf(s, live[0])}议和，你未在和约上署名，与${nameOf(s, live[0])}的战事继续，议和改由你主持。`, 'war');
      s.mapVersion++;
    }
    return;
  }
  const loserSide = winnerSide === 'att' ? 'def' : 'att';
  const winners = war[winnerSide], losers = war[loserSide];
  const wLead = winners[0], lLead = losers[0];
  const parts: string[] = [];
  const plan = cessionPlan(s, world, winners, losers, provs);
  for (const { prov: p, to: taker } of plan.take) {
    const pr = s.provs[p];
    const from = pr.owner!;
    if (pr.controller !== taker) dropGuard(s, p, 1);
    pr.owner = taker; pr.controller = taker; pr.core = false; pr.ownedSince = s.month; pr.prev = from;
    s.nations[from].stability -= 3;
    addInfamy(s, world, taker, pr.dev, hasClaim(s, taker, p));
    s.claims = s.claims.filter((c) => c.prov !== p || c.by !== taker);
    parts.push(provName(world, p));
  }
  if (plan.skipped.length) parts.push(`${plan.skipped.map((p) => provName(world, p)).join('、')}与胜方不接壤，仍归原主`);
  if (reparations) {
    const amt = Math.round(Math.min(400, Math.max(30, s.nations[lLead].gold * 0.3)));
    s.nations[lLead].gold -= amt; s.nations[wLead].gold += amt;
    parts.push(`赔款 ${amt} 金`);
  }
  // 归还其余占领
  s.provs.forEach((p) => {
    if (!p.owner) return;
    const ownerSide = sideOf(war, p.owner), ctrlSide = p.controller ? sideOf(war, p.controller) : null;
    if (ownerSide && ctrlSide && ownerSide !== ctrlSide) {
      if (p.guard > 0 && p.controller) s.nations[p.controller].troops += Math.floor(p.guard);
      p.guard = 0;
      p.controller = p.owner;
    }
  });
  const all = [...war.att, ...war.def];
  s.attacks = s.attacks.filter((a) => {
    if (!all.includes(a.by)) return true;
    const ctrl = s.provs[a.target].controller;
    if (ctrl && all.includes(ctrl) && sideOf(war, ctrl) !== sideOf(war, a.by)) { s.nations[a.by].troops += Math.floor(a.troops * 0.9); return false; }
    return true;
  });
  for (const a of war.att) for (const d of war.def) s.truces.push({ a, b: d, until: s.month + TRUCE_MONTHS });
  s.wars = s.wars.filter((w) => w !== war);
  const terms = parts.length ? parts.join('、') : '白和，各守疆界';
  log(s, `${war.name}议和：${nameOf(s, wLead)}胜，${terms}。`, 'peace');
  if (all.includes(s.player)) {
    const foe = (sideOf(war, s.player) === winnerSide ? losers : winners)[0];
    annal(s, `与${nameOf(s, foe)}议和${winners.includes(s.player) ? '，胜' : '，败'}：${terms}`);
  }
  s.mapVersion++;
  for (const id of losers) if (!s.provs.some((p) => p.owner === id)) destroy(s, id, `${s.nations[id].full}已亡`);
}

// ---------- 每月 ----------

function monthly(s: State, world: World) {
  s.month++;
  for (const id of s.order) {
    const n = s.nations[id];
    if (!n.alive) continue;
    n.gold += monthlyIncome(s, id);
    if (n.gold < 0) { n.stability -= 1; n.gold = Math.max(n.gold, -200); }
    const oe = overextension(s, id);
    const target = 60 - Math.max(0, oe - 25) * 0.6 - (warsOf(s, id).length ? 5 : 0);
    n.stability += Math.sign(target - n.stability) * Math.min(1, Math.abs(target - n.stability));
    n.stability = Math.max(0, Math.min(100, n.stability));
    n.infamy = Math.max(0, n.infamy - INFAMY_DECAY * (doctrineOn(s, id, 'soft') ? 2 : 1));
  }
  // 化为核心
  s.provs.forEach((p) => {
    if (p.owner && !p.core && p.controller === p.owner && s.month - p.ownedSince >= traitOf(s, p.owner).coreMonths - (doctrineOn(s, p.owner, 'soft') ? 6 : 0)) {
      p.core = true;
      s.mapVersion++;
    }
  });
  // 好感回落
  for (const a of s.order) for (const b of s.order) {
    if (a === b) continue;
    const v = s.opinion[a][b];
    const base = allied(s, a, b) ? 40 : 0;
    if (v !== base) s.opinion[a][b] = v + Math.sign(base - v) * Math.min(0.5, Math.abs(base - v));
  }
  s.truces = s.truces.filter((t) => t.until > s.month);
  s.claims = s.claims.filter((c) => s.month - c.ready < 120 && s.provs[c.prov].owner !== c.by);
  revolts(s, world);
  defections(s, world);
  coalitions(s, world);
  checkEnd(s, world);
}

function revolts(s: State, world: World) {
  for (const id of s.order) {
    const n = s.nations[id];
    if (!n.alive || n.stability >= 25) continue;
    if (rand(s) > 0.08) continue;
    const cand = s.provs.map((p, i) => [p, i] as const).filter(([p]) => p.owner === id && p.controller === id && !p.core);
    if (!cand.length) continue;
    const [, i] = cand[Math.floor(rand(s) * cand.length)];
    breakAway(s, world, i);
    log(s, `${provName(world, i)}民变，脱离${n.full}的统治。`, id === s.player ? 'bad' : 'info');
  }
}

/** 一城脱离原主，成为无主之地（有守军）。原主若一城不剩即亡。 */
export function breakAway(s: State, world: World, i: number) {
  const p = s.provs[i];
  const id = p.owner;
  dropGuard(s, i, 1);
  p.prev = id ?? p.prev; p.owner = null; p.controller = null; p.core = false; p.garrison = wildGarrison(world, i, p.dev);
  s.attacks = s.attacks.filter((a) => a.target !== i || a.by !== id);
  s.mapVersion++;
  if (id && s.nations[id]?.alive && !s.provs.some((x) => x.owner === id || x.controller === id)) destroy(s, id, `${s.nations[id].full}已亡`);
}

export const COALITION_FORM = 50;
export const COALITION_STRIKE = 70;
export const COALITION_BREAK = 30;
export const INFAMY_DECAY = 0.6;

/** 合纵形势：成员、双方兵力，以及恶名到 70 时合纵之师敢不敢来伐。 */
export function coalitionThreat(s: State, id: string) {
  const n = s.nations[id];
  const members = (s.coalitions[id] ?? []).filter((m) => s.nations[m].alive);
  const theirs = n.troops + alliesOf(s, id).reduce((t, x) => t + s.nations[x].troops * 0.5, 0);
  const ours = members.filter((m) => m !== s.player).reduce((t, m) => t + s.nations[m].troops, 0);
  // 还没结成合纵时，看哪些国家对它恨到会加入
  const likely = s.order.filter((o) => o !== id && s.nations[o].alive && !allied(s, o, id) && (s.opinion[o][id] ?? 0) <= -25 && !members.includes(o));
  return { members, likely, ours, theirs, strong: members.length >= 2 && ours >= theirs * 0.9 };
}

// ---------- 最后通牒 ----------

/** 电脑向玩家宣战前，先索要一座边城。 */
export function ultimatumTarget(s: State, world: World, from: string): number | undefined {
  const me = s.player;
  const cand = s.provs.map((p, i) => [p, i] as const).filter(([p, i]) => p.owner === me && p.controller === me && s.nations[me].capital !== i
    && world.provs[i].neighbors.some((x) => s.provs[x].owner === from) && !wouldSplit(s, world, me, i));
  if (!cand.length || s.provs.filter((p) => p.owner === me).length < 2) return undefined;
  cand.sort((a, b) => (hasClaim(s, from, b[1]) ? 100 : 0) + b[0].dev - ((hasClaim(s, from, a[1]) ? 100 : 0) + a[0].dev));
  return cand[0][1];
}

/** 接受最后通牒：割城，换两年停战。 */
export function cedeProv(s: State, world: World, from: string, p: number) {
  const me = s.player;
  const pr = s.provs[p];
  if (pr.owner !== me) return;
  dropGuard(s, p, 1);
  pr.owner = from; pr.controller = from; pr.core = false; pr.ownedSince = s.month; pr.prev = me;
  s.attacks = s.attacks.filter((a) => a.target !== p);
  s.truces.push({ a: from, b: me, until: s.month + 24 });
  s.nations[me].stability -= 4;
  addOpinion(s, from, me, 10);
  log(s, `你割让${provName(world, p)}予${nameOf(s, from)}，换得两年停战。`, 'bad');
  s.mapVersion++;
}

// ---------- 历史目标 ----------

/** 目标进度：要取的城邑已据有几座，或疆域到了几成。 */
export function goalProgress(s: State, world: World, g: GoalDef): { have: number; need: number; done: boolean } {
  if (g.take) {
    const ids = g.take.map((id) => world.byId.get(id)).filter((i): i is number => i !== undefined);
    const have = ids.filter((i) => s.provs[i].controller === s.player).length;
    return { have, need: ids.length, done: ids.length > 0 && have === ids.length };
  }
  const share = realmShare(s, world, s.player);
  return { have: share, need: g.share ?? 1, done: share >= (g.share ?? 1) };
}

export function grantReward(s: State, world: World, id: string, r: Reward) {
  const n = s.nations[id];
  if (r.gold) n.gold += r.gold;
  if (r.stability) n.stability = Math.min(100, n.stability + r.stability);
  if (r.infamy) n.infamy = Math.max(0, n.infamy + r.infamy);
  if (r.troops) n.troops = Math.min(troopCap(s, world, id) * 1.25, n.troops + r.troops);
  if (r.tech) { if (techLevel(s, id, r.tech) < TECH_MAX) (n.tech ??= {})[r.tech] = techLevel(s, id, r.tech) + 1; else n.gold += 150; }
}

function checkGoals(s: State, world: World) {
  if (!s.goals || !s.nations[s.player].alive) return;
  s.goals.forEach((g, i) => {
    if (g.done || !goalProgress(s, world, g).done) return;
    g.done = true;
    grantReward(s, world, s.player, g.reward);
    log(s, `历史目标「${g.title}」达成：${rewardText(g.reward)}。`, 'good');
    annal(s, `达成「${g.title}」`);
    s.events.push({ id: s.nextId++, kind: 'goal', index: i });
  });
}

/** 归还议和割来、尚未化为本土的城邑：恶名按当初所涨的退回，原主好感大增。 */
export function returnCity(s: State, world: World, by: string, p: number): { ok: boolean; why?: string; infamy?: number } {
  const pr = s.provs[p];
  const to = pr.prev;
  if (pr.owner !== by || pr.controller !== by) return { ok: false, why: '不是你据有的城邑' };
  if (pr.core) return { ok: false, why: '已化为本土，不能归还' };
  if (!to || to === by || !s.nations[to].alive) return { ok: false, why: '原主已不在' };
  if (atWar(s, by, to)) return { ok: false, why: '正与原主交战' };
  if (s.nations[by].capital === p) return { ok: false, why: '不能归还都城' };
  if (!world.provs[p].neighbors.some((x) => s.provs[x].owner === to)) return { ok: false, why: '原主已不与此城接壤，归还会成飞地' };
  if (wouldSplit(s, world, by, p)) return { ok: false, why: '归还会把你的疆土切成两块' };
  const cut = Math.min(s.nations[by].infamy, pr.dev * 3);
  if (by === s.player) achNote(s, 'returned');
  s.nations[by].infamy -= cut;
  dropGuard(s, p, 1);
  pr.owner = to; pr.controller = to; pr.core = true; pr.ownedSince = s.month; pr.prev = by;
  s.attacks = s.attacks.filter((a) => a.target !== p);
  addOpinion(s, to, by, 35);
  const nb = neighbors(s, world, by);
  for (const o of s.order) if (o !== by && o !== to && s.nations[o].alive && nb.has(o)) addOpinion(s, o, by, 6);
  log(s, `${nameOf(s, by)}将${provName(world, p)}归还${nameOf(s, to)}，诸侯称善。`, 'good');
  s.mapVersion++;
  return { ok: true, infamy: cut };
}

function coalitions(s: State, world: World) {
  for (const id of s.order) {
    const n = s.nations[id];
    if (!n.alive) continue;
    let members = s.coalitions[id] ?? [];
    if (n.infamy < COALITION_BREAK && members.length) {
      delete s.coalitions[id];
      log(s, `针对${n.full}的合纵瓦解。`, 'diplo');
      continue;
    }
    if (n.infamy >= COALITION_FORM) {
      const cand = s.order.filter((o) => o !== id && s.nations[o].alive && !allied(s, o, id) && (s.opinion[o][id] ?? 0) <= -25
        && !(id === s.player && (s.bribed?.[o] ?? -1) > s.month));
      const fresh = cand.filter((c) => !members.includes(c));
      if (cand.length >= 2 && fresh.length) {
        const wasEmpty = !members.length;
        members = [...new Set([...members, ...cand])];
        s.coalitions[id] = members;
        if (wasEmpty) {
          log(s, `${members.map((m) => s.nations[m].name).join('、')}合纵以抗${n.name}！`, 'war');
          if (id === s.player || members.includes(s.player)) s.events.push({ id: s.nextId++, kind: 'coalition', target: id, members });
        }
      }
    }
    members = s.coalitions[id] ?? [];
    // 合纵之师来伐前先有风声：恶名逼近 70、合纵兵力又足时，提醒玩家一次（一年内不重复）
    if (id === s.player && n.infamy >= COALITION_STRIKE - 8 && n.infamy < COALITION_STRIKE && coalitionThreat(s, id).strong && (s.coalWarned ?? -99) + 12 <= s.month) {
      s.coalWarned = s.month;
      log(s, `${members.map((m) => s.nations[m].name).join('、')}厉兵秣马，恶名再涨到 ${COALITION_STRIKE} 便要共伐${n.name}。`, 'bad');
      s.events.push({ id: s.nextId++, kind: 'coalitionWarn', members: members.slice() });
    }
    if (n.infamy >= COALITION_STRIKE && members.length >= 2) {
      const active = members.filter((m) => s.nations[m].alive);
      if (active.length >= 2 && !active.some((m) => atWar(s, m, id)) && !active.some((m) => truceUntil(s, m, id))) {
        const leader = active.slice().sort((a, b) => ownedDev(s, b) - ownedDev(s, a))[0];
        if (leader === s.player) continue; // 玩家自己决定是否发兵
        // 合纵诸国兵力加起来不及对方，便不敢发兵
        const theirs = n.troops + alliesOf(s, id).reduce((t, x) => t + s.nations[x].troops * 0.5, 0);
        const ours = active.filter((m) => m !== s.player).reduce((t, m) => t + s.nations[m].troops, 0);
        if (ours < theirs * 0.9) continue;
        const war: War = { id: s.nextId++, name: `合纵伐${n.name}`, att: [], def: [id], start: s.month };
        for (const m of active) if (m !== s.player) war.att.push(m);
        if (!war.att.length) continue;
        s.wars.push(war);
        log(s, `合纵之师${war.att.map((m) => s.nations[m].name).join('、')}共伐${n.full}！`, 'war');
        if (active.includes(s.player)) s.events.push({ id: s.nextId++, kind: 'callToArms', from: war.att[0], warId: war.id, side: 'att' });
        for (const al of alliesOf(s, id)) if (!war.att.includes(al)) callAlly(s, war, al, 'def', id);
        s.mapVersion++;
      }
    }
  }
  void world;
}

/** 尚存的其他国家（含小国）。 */
export function remainingRivals(s: State) {
  return s.order.filter((id) => id !== s.player && s.nations[id].alive);
}

/** 一统之后继续征战：清掉结局，直到灭尽诸国。 */
export function continueConquest(s: State) {
  if (!s.ended?.win || !remainingRivals(s).length) return false;
  s.ended = null;
  s.endless = true;
  log(s, `天下虽已归心，尚有${remainingRivals(s).map((id) => s.nations[id].name).join('、')}未服。继续征战，灭尽诸国方休。`, 'war');
  s.mapVersion++;
  return true;
}

function checkEnd(s: State, world: World) {
  if (s.ended) return;
  checkEnd0(s, world);
  const e = s.ended as State['ended'];
  if (e) annal(s, e.text.replace(/[。！]$/, ''));
}

function checkEnd0(s: State, world: World) {
  const me = s.nations[s.player];
  if (!me.alive) { s.ended = { win: false, text: `${me.full}社稷倾覆。` }; return; }
  if (s.endless) {
    if (!remainingRivals(s).length) s.ended = { win: true, text: `${me.full}尽灭诸国，四海归一！` };
    return;
  }
  const rivals = s.order.filter((id) => id !== s.player && !s.nations[id].minor && s.nations[id].alive);
  const share = realmShare(s, world, s.player);
  if (!rivals.length || share >= WIN_SHARE) {
    s.ended = { win: true, text: `${me.full}${!rivals.length ? '尽灭群雄' : `据有天下六成之地`}，一统天下！` };
    return;
  }
  if (s.month >= totalMonths()) {
    const ranking = s.order.filter((id) => s.nations[id].alive).sort((a, b) => realmShare(s, world, b) - realmShare(s, world, a));
    const win = ranking[0] === s.player;
    s.ended = { win, text: win ? `至${yearLabel(END_YEAR)}年，${me.full}疆域冠绝诸侯。` : `至${yearLabel(END_YEAR)}年，天下最强者为${nameOf(s, ranking[0])}。` };
  }
}

// ---------- 推进 ----------

export interface Hooks { ai?: (s: State, world: World, phase: 'tick' | 'month') => void; }

/** 每个逻辑帧的兵力回复量；已满时为 0。兵力在半满时回复最快，越接近上限越慢。 */
export function troopRegen(s: State, world: World, id: string) {
  const cap = troopCap(s, world, id);
  const f = cap > 0 ? s.nations[id].troops / cap : 1;
  if (f >= 1) return 0;
  return cap * 0.0009 * (4 * f * (1 - f) + 0.15) * econMult(s, id) * aiBonus(s, id) * techMult(s, id, 'post') * traitOf(s, id).regen * (doctrineOn(s, id, 'rest') ? 1.3 : 1)
    * (1 + 0.08 * Math.min(3, featureCount(s, id, 'granary'))) * (1 + govBonus(s, id).regen);
}

export function step(s: State, world: World, hooks: Hooks = {}) {
  if (s.ended) return;
  if (s.events.length) return; // 等待玩家处理事件
  s.tick++;
  for (const id of s.order) {
    const n = s.nations[id];
    if (!n.alive) continue;
    const cap = troopCap(s, world, id);
    const f = cap > 0 ? n.troops / cap : 1;
    if (f < 1) {
      n.troops = Math.min(cap, n.troops + troopRegen(s, world, id));
    } else if (f > 1.05) {
      n.troops = Math.max(0, n.troops - (f - 1) * cap * 0.01);
    }
  }
  stepAttacks(s, world);
  if (s.tick % AUTO_DEFEND_TICKS === 0) autoDefend(s, world);
  if (s.tick % 10 === 0) dispatchGenerals(s, world);
  hooks.ai?.(s, world, 'tick');
  if (s.tick % TICKS_PER_MONTH === 0) {
    monthly(s, world);
    checkGoals(s, world);
    // 疆域每过一成记一笔
    const tenth = Math.floor(realmShare(s, world, s.player) * 10);
    if (s.annalShare === undefined) s.annalShare = tenth;
    else if (tenth > s.annalShare) { s.annalShare = tenth; if (tenth >= 2) annal(s, `疆域过天下${'一二三四五六七八九'[tenth - 1]}成`); }
    runHistory(s, world);
    runTimeline(s, world);
    hooks.ai?.(s, world, 'month');
  }
}

// ---------- 名将 ----------

/** 本剧本此刻能领兵的名将（本国健在、在其领兵年间）。 */
export function generalsOf(s: State, nation?: string): GeneralDef[] {
  return (SCENARIO.generals ?? []).filter((g) => (!nation || g.nation === nation) && s.nations[g.nation]?.alive
    && s.month >= (g.from ?? 0) && s.month < (g.until ?? Infinity));
}
/** 某国名下的全部名将（含尚未出仕、已不在的），按攻、守、内政排好。 */
export function rosterOf(nation: string): GeneralDef[] {
  const order = { atk: 0, def: 1, gov: 2 } as const;
  return (SCENARIO.generals ?? []).filter((g) => g.nation === nation).sort((a, b) => order[roleOf(a)] - order[roleOf(b)]);
}
/** 某路进攻、某城坐镇或某城派驻的名将。 */
export function generalOf(s: State, post: Post): GeneralDef | null {
  if (!s.posts) return null;
  for (const g of generalsOf(s)) {
    const p = s.posts[g.id];
    if (!p || p.kind !== post.kind) continue;
    if (p.kind === 'atk' ? p.id === (post as { id: number }).id : p.p === (post as { p: number }).p) return g;
  }
  return null;
}
export function generalAtkMult(g: GeneralDef | null) {
  if (!g || roleOf(g) === 'gov') return 1;
  return g.kind === 'def' ? 1 + g.v / 3 : 1 + g.v;
}
/** 名将的去处是否仍然成立：攻守之将督战或坐镇，内政官只派驻本国据有且未被占的城。 */
function postValid(s: State, g: GeneralDef, p: Post | null | undefined) {
  if (!p) return false;
  const gov = roleOf(g) === 'gov';
  if (p.kind === 'gov') return gov && s.provs[p.p]?.owner === g.nation && s.provs[p.p]?.controller === g.nation;
  if (gov) return false;
  if (p.kind === 'atk') return s.attacks.some((a) => a.id === p.id && a.by === g.nation);
  return s.provs[p.p]?.controller === g.nation;
}
/** 名将此刻的去处；进攻已结束、城已失守而还没重新调度时算待命。 */
export function postOf(s: State, g: GeneralDef): Post | null {
  const p = s.posts?.[g.id];
  return p && postValid(s, g, p) ? p : null;
}
/** 名将此刻所在的城（督战的算在所攻之城），待命为 -1。地图标记用。 */
export function generalCell(s: State, g: GeneralDef): number {
  const p = postOf(s, g);
  if (!p) return -1;
  if (p.kind === 'atk') return s.attacks.find((a) => a.id === p.id)?.target ?? -1;
  return p.p;
}
/** 玩家亲自安排名将；原在那里的名将让位，交还自动调度。post 为 null 即召回待命。分工不合的去处不接受。 */
export function assignGeneral(s: State, id: string, post: Post | null) {
  const g = generalsOf(s, s.player).find((x) => x.id === id);
  if (!g) return;
  if (post && (post.kind === 'gov') !== (roleOf(g) === 'gov')) return;
  s.posts ??= {}; s.pinned ??= {};
  if (post) for (const o of generalsOf(s, s.player)) if (o.id !== id && samePost(s.posts[o.id], post)) { s.posts[o.id] = null; delete s.pinned[o.id]; }
  s.posts[id] = post; s.pinned[id] = true;
  govCache.delete(s);
}
export function unpinGeneral(s: State, id: string) { if (s.pinned) delete s.pinned[id]; }
function samePost(a: Post | null | undefined, b: Post) {
  return !!a && a.kind === b.kind && (a.kind === 'atk' ? a.id === (b as { id: number }).id : a.p === (b as { p: number }).p);
}
const postKey = (q: Post) => (q.kind === 'atk' ? `a${q.id}` : q.kind === 'gov' ? `g${q.p}` : `p${q.p}`);

// ---------- 内政：派驻城邑，出金或加成当地特产 ----------

/** 内政官派驻某城的产出：金/月，以及马场、粮仓之地给全国的攻城、回兵加成。 */
export function govYield(s: State, g: GeneralDef, p: number): { gold: number; atk: number; regen: number } {
  const m = 1 + g.v;
  const f = featureOf(s, p);
  let gold = (0.8 + 0.25 * s.provs[p].dev) * m, atk = 0, regen = 0;
  if (f === 'salt') gold += 2 * m;
  else if (f === 'metro') gold += 1.5 * m;
  else if (f === 'horse') atk = 0.04 * m;
  else if (f === 'granary') regen = 0.08 * m;
  return { gold, atk, regen };
}
/** 一国全部内政官的产出合计。 */
const govCache = new WeakMap<State, { stamp: string; by: Map<string, { gold: number; atk: number; regen: number }> }>();
export function govBonus(s: State, id: string): { gold: number; atk: number; regen: number } {
  if (!s.posts) return { gold: 0, atk: 0, regen: 0 };
  const stamp = `${s.seed}:${s.tick}:${s.month}:${s.mapVersion}`;
  let c = govCache.get(s);
  if (!c || c.stamp !== stamp) govCache.set(s, (c = { stamp, by: new Map() }));
  const hit = c.by.get(id);
  if (hit) return hit;
  const r = govSum(s, id);
  c.by.set(id, r);
  return r;
}
function govSum(s: State, id: string) {
  const r = { gold: 0, atk: 0, regen: 0 };
  if (!s.posts) return r;
  for (const g of SCENARIO.generals ?? []) {
    if (g.nation !== id || g.kind !== 'gov') continue;
    const p = s.posts[g.id];
    if (!p || p.kind !== 'gov' || s.month < (g.from ?? 0) || s.month >= (g.until ?? Infinity) || !postValid(s, g, p)) continue;
    const y = govYield(s, g, p.p);
    r.gold += y.gold; r.atk += y.atk; r.regen += y.regen;
  }
  return r;
}
/** 派驻某城的好坏，自动调度比较用：一成攻城或回兵加成约抵 4 金。 */
function govScore(s: State, g: GeneralDef, p: number) {
  const y = govYield(s, g, p);
  return y.gold + y.atk * 40 + y.regen * 40 - (incomingAttacks(s, p).length ? 5 : 0);
}

// ---------- 攻将的进攻计划 ----------

/** 给玩家的攻将排进攻计划：眼下这路打下之后，依次攻打这些城。 */
export function setPlan(s: State, id: string, provs: number[]) {
  const g = generalsOf(s, s.player).find((x) => x.id === id);
  if (!g || roleOf(g) !== 'atk') return;
  s.plans ??= {};
  const list = provs.filter((p, i) => provs.indexOf(p) === i && s.provs[p]?.controller !== s.player);
  if (list.length) { s.plans[id] = list; s.pinned ??= {}; s.pinned[id] = true; } else delete s.plans[id];
}
/** 按计划出征：攻将正在督战时，计划排在这路之后；待命时，拿 troops 兵力去打计划里的第一座城。 */
export function startPlan(s: State, world: World, id: string, troops: number): { ok: boolean; why?: string } {
  const g = generalsOf(s, s.player).find((x) => x.id === id);
  const plan = s.plans?.[id];
  if (!g || !plan?.length) return { ok: false, why: '还没有排计划' };
  if (postOf(s, g)?.kind === 'atk') return { ok: true };
  while (plan.length && s.provs[plan[0]].controller === s.player) plan.shift();
  if (!plan.length) { delete s.plans![id]; return { ok: false, why: '计划里的城都已到手' }; }
  const ca = canAttack(s, world, s.player, plan[0]);
  if (!ca.ok) return { ok: false, why: `${provName(world, plan[0])}${ca.why}` };
  const a = launchAttack(s, world, s.player, plan[0], troops);
  if (!a) return { ok: false, why: '兵力不足' };
  plan.shift();
  if (!plan.length) delete s.plans![id];
  assignGeneral(s, id, { kind: 'atk', id: a.id });
  return { ok: true };
}
/** 攻将打下一城后，带着余部接着打计划里的下一座；打不了就回营待命，计划留着。 */
function continuePlan(s: State, world: World, g: GeneralDef, troops: number) {
  const plan = s.plans![g.id];
  const mine = g.nation === s.player;
  while (plan.length && s.provs[plan[0]].controller === g.nation) plan.shift();
  if (!plan.length) {
    delete s.plans![g.id];
    if (mine) log(s, `${g.nm}的进攻计划已全部完成。`, 'good');
    return;
  }
  const next = plan[0];
  const ca = canAttack(s, world, g.nation, next);
  const a = ca.ok ? launchAttack(s, world, g.nation, next, Math.min(troops, s.nations[g.nation].troops)) : null;
  if (!a) {
    if (mine) log(s, `${g.nm}的计划下一站${provName(world, next)}暂时打不了（${ca.ok ? '余部太少' : ca.why}），回营待命。`, 'info');
    return;
  }
  plan.shift();
  if (!plan.length) delete s.plans![g.id];
  s.posts ??= {};
  s.posts[g.id] = { kind: 'atk', id: a.id };
  if (mine) log(s, `${g.nm}按计划移师，进攻${provName(world, next)}。`, 'war');
}

/** 自动调度：攻将随兵最多的一路进攻，守将去推进最快的受攻城邑，内政官派驻产出最多的城；无事则待命。玩家亲自安排的不动。 */
function dispatchGenerals(s: State, world: World) {
  const gens = SCENARIO.generals;
  if (!gens?.length) return;
  s.posts ??= {}; s.pinned ??= {}; s.gensSeen ??= {};
  for (const g of gens) {
    const avail = s.nations[g.nation]?.alive && s.month >= (g.from ?? 0) && s.month < (g.until ?? Infinity);
    const seen = s.gensSeen[g.id] ?? 0;
    if (avail && seen === 0) { s.gensSeen[g.id] = 1; if (g.nation === s.player && (g.from ?? 0) > 0) log(s, `名将${g.nm}可以领兵了：${g.bio}。`, 'good'); }
    if (!avail && seen === 1) {
      s.gensSeen[g.id] = 2; s.posts[g.id] = null;
      if (s.plans) delete s.plans[g.id];
      if (g.nation === s.player) log(s, `${g.nm}不再${roleOf(g) === 'gov' ? '理事' : '领兵'}（${g.bio}）。`, 'info');
    }
  }
  const taken = new Set<string>();
  const avail = generalsOf(s);
  for (const g of avail) {
    const p = s.posts[g.id];
    if (!postValid(s, g, p)) { s.posts[g.id] = null; if (s.pinned[g.id] && p && !s.plans?.[g.id]) delete s.pinned[g.id]; }
    const q = s.posts[g.id];
    if (q) taken.add(postKey(q));
  }
  for (const g of avail) {
    if (s.pinned[g.id]) continue;
    const cur = s.posts[g.id];
    if (roleOf(g) === 'gov') {
      if (cur) continue; // 内政官派定了就不挪，城丢了才另派
      let best = -1, score = 0;
      for (let p = 0; p < s.provs.length; p++) {
        const pr = s.provs[p];
        if (pr.owner !== g.nation || pr.controller !== g.nation || taken.has(`g${p}`)) continue;
        const sc = govScore(s, g, p);
        if (sc > score) { score = sc; best = p; }
      }
      if (best >= 0) { s.posts[g.id] = { kind: 'gov', p: best }; taken.add(`g${best}`); }
      continue;
    }
    if (cur) taken.delete(postKey(cur));
    let best: Post | null = null, score = 0;
    const wantAtk = g.kind !== 'def';
    for (const a of s.attacks) {
      if (a.by !== g.nation || taken.has(`a${a.id}`)) continue;
      const sc = a.troops * (wantAtk ? 1 : 0.3) * (g.kind === 'naval' && crossingOf(s, world, a.by, a.target) ? 2 : 1);
      if (sc > score) { score = sc; best = { kind: 'atk', id: a.id }; }
    }
    for (const a of s.attacks) {
      const t = a.target;
      if (s.provs[t].controller !== g.nation || a.by === g.nation || taken.has(`p${t}`)) continue;
      const sc = (a.troops + 1) * (0.5 + a.progress) * (wantAtk ? 0.5 : 1.5);
      if (sc > score) { score = sc; best = { kind: 'prov', p: t }; }
    }
    s.posts[g.id] = best;
    if (best) taken.add(postKey(best));
  }  govCache.delete(s);
}

// ---------- 远征：离本土越远，推进越慢 ----------

/** 离本土（核心地）几程之内不受影响，之后每多一程推进慢 6%，至多慢三成。 */
export const SUPPLY_FREE = 2, SUPPLY_STEP = 0.06, SUPPLY_MIN = 0.7;
const supplyCache = new Map<string, { stamp: string; dist: Int16Array }>();
/** 一国核心地到各城的程数（相邻城邑算一程）。 */
export function supplyDist(s: State, world: World, by: string): Int16Array {
  const stamp = `${s.seed}:${s.month}:${s.mapVersion}`;
  const c = supplyCache.get(by);
  if (c && c.stamp === stamp && c.dist.length === s.provs.length) return c.dist;
  const dist = new Int16Array(s.provs.length).fill(999);
  const q: number[] = [];
  s.provs.forEach((p, i) => { if (p.owner === by && p.core && p.controller === by) { dist[i] = 0; q.push(i); } });
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    for (const n of world.provs[i].neighbors) if (dist[n] > dist[i] + 1) { dist[n] = dist[i] + 1; q.push(n); }
  }
  supplyCache.set(by, { stamp, dist });
  return dist;
}
export function supplyHops(s: State, world: World, by: string, p: number) { return supplyDist(s, world, by)[p]; }
export function supplyMult(s: State, world: World, by: string, p: number) {
  const h = supplyHops(s, world, by, p);
  if (h >= 999) return 1; // 没有本土（如开局全是新地）时不罚
  return Math.max(SUPPLY_MIN, 1 - SUPPLY_STEP * Math.max(0, h - SUPPLY_FREE));
}

// ---------- 剧本专属历史事件 ----------

/** 势力范围：电脑执掌的 who 此时是否该放过 target。 */
export function sphereBlocks(s: State, who: string, target: string) {
  if (who === s.player) return false;
  return (SCENARIO.spheres ?? []).some((x) => x.who === who && x.target === target && allied(s, who, x.whileAlly) && s.nations[x.whileAlly]?.alive);
}

/** 借荆州能借出的城：东吴手里、能与刘备连成一片的荆州城邑；以及仍在别人手里、刘备可宣称的荆州城邑。 */
export function lendJingTerms(s: State, world: World) {
  const jing = JING_PROVS.map((id) => world.byId.get(id)).filter((i): i is number => i !== undefined);
  const held = jing.filter((i) => s.provs[i].owner === 'wu' && s.provs[i].controller === 'wu');
  const provs = cessionPlan(s, world, ['shu'], ['wu'], held).take.filter((t) => held.includes(t.prov)).map((t) => t.prov);
  const claims = jing.filter((i) => !provs.includes(i) && s.provs[i].owner && s.provs[i].owner !== 'shu' && s.provs[i].owner !== 'wu' && !hasClaim(s, 'shu', i));
  return { provs, claims };
}

/** 孙权借荆州予刘备：东吴手里的荆州城邑交给刘备（记作借，日后可归还），其余荆州城邑刘备得宣称。 */
export function lendJing(s: State, world: World, provs: number[], claims: number[]) {
  const given = provs.filter((p) => s.provs[p].owner === 'wu');
  transferProvs(s, given, 'shu');
  s.lent = [...(s.lent ?? []), ...given];
  for (const p of claims) if (!hasClaim(s, 'shu', p)) s.claims.push({ by: 'shu', prov: p, ready: s.month });
  addOpinion(s, 'shu', 'wu', 25);
  const lent = provs.map((p) => provName(world, p)).join('、');
  log(s, `借荆州：孙权${lent ? `将${lent}借予刘备，` : ''}表刘备领荆州牧${claims.length ? `，刘备得以名正言顺取${claims.map((p) => provName(world, p)).join('、')}` : ''}。`, 'diplo');
  s.mapVersion++;
}

/** 你执掌东吴时拒绝借荆州：孙刘盟约破裂。 */
export function refuseLendJing(s: State) {
  s.alliances = s.alliances.filter(([a, b]) => !((a === 'wu' && b === 'shu') || (a === 'shu' && b === 'wu')));
  addOpinion(s, 'shu', 'wu', -45);
  log(s, '孙权拒借荆州，刘备大失所望，孙刘盟约破裂。', 'diplo');
}

/** 历史事件里的城邑易手：不打仗，直接交割（旧主记作 prev）。 */
export function transferProvs(s: State, provs: number[], to: string) {
  const losers = new Set<string>();
  for (const p of provs) {
    const pr = s.provs[p];
    if (!pr.owner || pr.owner === to) continue;
    losers.add(pr.owner);
    dropGuard(s, p, 1);
    pr.prev = pr.owner; pr.owner = to; pr.controller = to; pr.core = false; pr.ownedSince = s.month;
    s.attacks = s.attacks.filter((a) => a.target !== p);
  }
  // 交割完一寸土地也不剩的，灭国
  for (const l of losers) if (s.nations[l]?.alive && !s.provs.some((p) => p.owner === l || p.controller === l)) destroy(s, l, `${s.nations[l].full}已亡`);
  s.mapVersion++;
}
