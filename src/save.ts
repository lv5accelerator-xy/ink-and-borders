// 存档：浏览器本地（localStorage），只存游戏状态，地图每次由数据重新生成。
import { SAVE_VERSION, type State } from './sim';

export const SAVE_KEY = 'ink-and-borders:save:v1';
export const SETTINGS_KEY = 'ink-and-borders:settings:v1';

export interface SaveMeta { player: string; month: number; savedAt: number; scenario?: string; }

export function saveGame(s: State): boolean {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ meta: { player: s.player, month: s.month, savedAt: Date.now(), scenario: s.scenario }, state: s }));
    return true;
  } catch {
    return false;
  }
}

export function loadGame(): State | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { state?: State };
    if (!data.state || data.state.version !== SAVE_VERSION) return null;
    for (const p of data.state.provs) p.guard ??= 0; // v0.1.0 存档没有驻军字段
    data.state.scenario ??= 'warring'; // v0.4.0 前只有战国剧本
    data.state.endless ??= false; // v0.3.1 前没有继续征战
    for (const n of Object.values(data.state.nations)) { n.momentum ??= 0; n.momentumUntil ??= 0; n.strength ??= 1; } // v0.3.0 前没有势如破竹
    return data.state;
  } catch {
    return null;
  }
}

export function saveMeta(): SaveMeta | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { meta?: SaveMeta; state?: State };
    if (!data.state || data.state.version !== SAVE_VERSION || data.state.ended) return null;
    return data.meta ? { ...data.meta, scenario: data.meta.scenario ?? data.state.scenario ?? 'warring' } : null;
  } catch {
    return null;
  }
}

export function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* 忽略 */ }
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
