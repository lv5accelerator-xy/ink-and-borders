// 存档：浏览器本地（localStorage），只存游戏状态，地图每次由数据重新生成。
import { SAVE_VERSION, type State } from './sim';
import { scenarioById } from './scenario';
import { GOALS } from './goals';

/** 各版本新增的城邑（按先后，最近的在前）。旧存档没有记城邑名时，靠它推回当时的城邑表。 */
const ADDED: Record<string, string[][]> = {
  warring: [['minnan', 'yizhou']],
  chuhan: [['minnan', 'yizhou']],
  sanguo: [['juyan'], ['minnan', 'yizhou']],
  suimo: [['juyan'], ['minnan', 'yizhou']],
};

/** 存档当时的城邑名单：新存档直接记着；旧存档按城邑数目推回去，推不出来就是 null。 */
function savedIds(st: State, provIds?: string[]): string[] | null {
  const sc = scenarioById(st.scenario ?? 'warring');
  if (!sc || !Array.isArray(st.provs)) return null;
  if (provIds) return provIds.length === st.provs.length ? provIds : null; // 新存档记着城邑名单，对不上就是坏档
  const cur = sc.seeds.map((r) => r[0]);
  if (cur.length === st.provs.length) return cur;
  let gone: string[] = [];
  for (const step of ADDED[sc.id] ?? []) {
    gone = gone.concat(step);
    const ids = cur.filter((id) => !gone.includes(id));
    if (ids.length === st.provs.length) return ids;
  }
  return null;
}

/** 存档能不能对上现在的地图（城邑按名字对，增删了城邑也能读）。 */
function fitsMap(st: State, provIds?: string[]): boolean {
  return savedIds(st, provIds) !== null;
}

/** 把旧存档按城邑名搬到现在的地图上：新添的城是无主之地，删掉的城连同指向它的东西一并去掉。 */
export function migrateMap(st: State, provIds?: string[]): State {
  const sc = scenarioById(st.scenario ?? 'warring')!;
  const ids = savedIds(st, provIds);
  if (!ids) return st;
  const cur = sc.seeds.map((r) => r[0]);
  if (ids.length === cur.length && ids.every((id, i) => id === cur[i])) return st;
  const to = ids.map((id) => cur.indexOf(id)); // 旧序号 → 新序号，-1 为已删
  const map = (i: number) => (i >= 0 && i < to.length ? to[i] : -1);
  st.provs = sc.seeds.map((row, j) => {
    const o = ids.indexOf(row[0]);
    if (o >= 0) return st.provs[o];
    return { owner: null, controller: null, core: false, ownedSince: -24, dev: row[5], city: false, fort: false, market: false, garrison: Math.round(500 * row[5]), guard: 0 };
  });
  for (const n of Object.values(st.nations)) n.capital = map(n.capital);
  st.attacks = st.attacks.filter((a) => (a.target = map(a.target)) >= 0);
  st.claims = st.claims.filter((c) => (c.prov = map(c.prov)) >= 0);
  st.battlesSeen = st.battlesSeen.map(map).filter((i) => i >= 0);
  if (st.lent) st.lent = st.lent.map(map).filter((i) => i >= 0);
  if (st.chronicle) st.chronicle = st.chronicle.filter((c) => (c.prov = map(c.prov)) >= 0);
  if (st.ach) st.ach.siege = null;
  if (st.ach?.coal) for (const k of Object.keys(st.ach.coal)) st.ach.coal[k] = st.ach.coal[k].map(map).filter((i) => i >= 0);
  st.events = []; // 待处理的事件里也有城邑序号，搬家时一并放下
  st.posts = {}; st.pinned = {}; st.plans = {}; // 名将的去处、进攻计划也按序号记着，重新调度
  st.mapVersion = (st.mapVersion ?? 1) + 1;
  return st;
}

/** 旧存档补上后来新加的历史目标（按标题对，已有的不动）。 */
export function addNewGoals(st: State) {
  const all = GOALS[`${st.scenario}:${st.player}`];
  if (!all || !st.goals) return;
  for (const g of all) if (!st.goals.some((x) => x.title === g.title)) st.goals.push({ ...g, done: false });
}

export const SAVE_KEY = 'ink-and-borders:save:v1';
export const SETTINGS_KEY = 'ink-and-borders:settings:v1';

export interface SaveMeta { player: string; month: number; savedAt: number; scenario?: string; }

/** 存档位：0 是自动存档（每年年初、回开局画面、关页面时），1–3 是手动存档位。 */
export const SLOTS = [1, 2, 3];
const keyOf = (slot = 0) => (slot ? `${SAVE_KEY}:slot${slot}` : SAVE_KEY);

export function saveGame(s: State, slot = 0): boolean {
  try {
    const provIds = scenarioById(s.scenario)?.seeds.map((r) => r[0]);
    localStorage.setItem(keyOf(slot), JSON.stringify({ meta: { player: s.player, month: s.month, savedAt: Date.now(), scenario: s.scenario }, state: s, provIds }));
    return true;
  } catch {
    return false;
  }
}

export function loadGame(slot = 0): State | null {
  try {
    const raw = localStorage.getItem(keyOf(slot));
    if (!raw) return null;
    const data = JSON.parse(raw) as { state?: State; provIds?: string[] };
    if (!data.state || data.state.version !== SAVE_VERSION) return null;
    data.state.scenario ??= 'warring';
    if (!fitsMap(data.state, data.provIds)) return null;
    migrateMap(data.state, data.provIds);
    for (const p of data.state.provs) p.guard ??= 0; // v0.1.0 存档没有驻军字段
    data.state.scenario ??= 'warring'; // v0.4.0 前只有战国剧本
    data.state.endless ??= false; // v0.3.1 前没有继续征战
    for (const n of Object.values(data.state.nations)) { n.momentum ??= 0; n.momentumUntil ??= 0; n.strength ??= 1; } // v0.3.0 前没有势如破竹
    addNewGoals(data.state); // v0.21.0 各势力多了几条历史目标
    return data.state;
  } catch {
    return null;
  }
}

export function saveMeta(slot = 0): SaveMeta | null {
  try {
    const raw = localStorage.getItem(keyOf(slot));
    if (!raw) return null;
    const data = JSON.parse(raw) as { meta?: SaveMeta; state?: State; provIds?: string[] };
    if (!data.state || data.state.version !== SAVE_VERSION || data.state.ended) return null;
    data.state.scenario ??= 'warring';
    if (!fitsMap(data.state, data.provIds)) return null;
    return data.meta ? { ...data.meta, scenario: data.meta.scenario ?? data.state.scenario ?? 'warring' } : null;
  } catch {
    return null;
  }
}

export function clearSave(slot = 0) {
  try { localStorage.removeItem(keyOf(slot)); } catch { /* 忽略 */ }
}

/** 自动存档与各手动存档位的概要，空位为 null。 */
export function listSaves(): { slot: number; meta: SaveMeta | null }[] {
  return [0, ...SLOTS].map((slot) => ({ slot, meta: saveMeta(slot) }));
}

export interface Settings { ratio: number; defendOn: boolean; defendRatio: number; }
export function loadSettings(): Settings {
  try {
    const v = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    return {
      ratio: typeof v.ratio === 'number' ? Math.min(1, Math.max(0.05, v.ratio)) : 0.3,
      defendOn: typeof v.defendOn === 'boolean' ? v.defendOn : true,
      defendRatio: typeof v.defendRatio === 'number' ? Math.min(0.9, Math.max(0.1, v.defendRatio)) : 0.4,
    };
  } catch {
    return { ratio: 0.3, defendOn: true, defendRatio: 0.4 };
  }
}
export function storeSettings(v: Settings) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(v)); } catch { /* 忽略 */ }
}
