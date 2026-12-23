// 剧本登记处。每个剧本有自己的城邑、势力、战役与开局形势；地图地形各剧本共用。
// 坐标为近似今址，游戏化处理，不用于学术考证。
//
// 一局只用一个剧本：开局或读档时调用 setScenario()，下面这些 export let 会随之切换，
// 其余模块照常 import 即可读到当前剧本的数据。
import { WARRING } from './scenarios/warring';
import { CHUHAN } from './scenarios/chuhan';
import { SANGUO } from './scenarios/sanguo';
import { SUIMO } from './scenarios/suimo';

export type Personality = 'exp' | 'opp' | 'cau';

export interface NationDef {
  id: string;
  name: string; // 单字国名，地图大字
  full: string;
  color: string;
  capital: string; // province id
  ai: Personality;
  minor: boolean;
  blurb: string;
  strength?: number;  // 兵力系数（兵力上限与回复），默认 1，用来调剧本平衡
  stability?: number; // 开局稳定度，默认 60
  passive?: boolean;  // 电脑执掌时从不主动宣战（如分崩离析的隋室）
}

/** 国策：某国独有的长处。电脑执掌时效果减半。 */
export interface Trait {
  name: string;
  lines: string[];     // 开局与面板里给玩家看的说明
  attack: number;      // 攻城推进速度倍数
  infamy: number;      // 侵略扩张恶名倍数
  coreMonths: number;  // 新得之地化为本土所需月数
  allyWill: number;    // 被它攻打的国家，其盟友出兵援救的意愿修正（负数为更不愿来）
  defense: number;     // 守城倍数
  // 代价（取舍型国策）：默认 1
  income?: number;     // 收入倍数
  cap?: number;        // 兵力上限倍数
  regen?: number;      // 兵力回复倍数
  naval?: number;      // 水军：渡江、渡河、渡海进攻时的推进倍数（无此项则受隔水之苦）
}

// [id, 名称, 经度, 纬度, 归属（null 为蛮荒）, 发展度]
export type SeedRow = [string, string, number, number, string | null, number];

export interface ScenarioDef {
  id: string;
  name: string;      // 剧本名，如“秦灭六国”
  era: string;       // 朝代，如“战国”
  start: number;     // 开局年份，公元前记为负数
  end: number;       // 到这一年年底仍未一统，以疆域论高下
  intro: string;     // 开局画面上的一句介绍
  opening: string;   // 开局纪事
  nations: NationDef[];
  traits: Record<string, Trait>;
  seeds: SeedRow[];
  battles: Record<string, string>;
  opinions: [string, string, number][];
  infamy: Record<string, number>;
  wars: { att: string[]; def: string[]; name: string; start?: number }[]; // start：开战月份，负数表示开局前已打了几个月
  alliances: [string, string][];
  /** 势力范围：电脑执掌的 who 与 whileAlly 结盟期间，不对 target 用兵（如孙刘联盟时东吴不取荆南） */
  spheres?: { who: string; target: string; whileAlly: string }[];
  /** by 攻打 vs 诸国的推进打折，直到史事 until 发生（如赤壁之前北军不习水战）。 */
  /** 史实约束：by 攻打 vs 时推进打折。until：某史事发生前有效；after + months：某史事发生后若干月内有效。 */
  curbs?: { by: string; vs: string[]; mult: number; playerMult: number; until?: string; after?: string; months?: number }[];
  /** 新手推荐的势力，与一句理由。 */
  recommend?: { id: string; why: string };
  /** 天险关隘：城邑 id → 关名。守备另加三成。 */
  passes?: Record<string, string>;
  /** 君位更替：到 at 月（有 after 时须那件史事照史实发生）该国改换君主名号或国号。aiOnly：玩家执掌时不发生（篡位一类）。holds：须据有其中一城。 */
  successions?: Succession[];
  /** 地块特性：城邑 id → 特性。 */
  features?: Record<string, FeatureKind>;
  /** 名将：在 from 到 until 月之间可以领兵（缺省为全程）。 */
  generals?: GeneralDef[];
}

/** 名将。atk 督战攻城快，def 守城更稳，naval 渡水进攻不受阻且更快（也算攻将），gov 内政：派驻城邑出金或加成当地特产。 */
export interface GeneralDef { id: string; nm: string; nation: string; kind: 'atk' | 'def' | 'naval' | 'gov'; v: number; from?: number; until?: number; bio: string }
export const GENERAL_KIND: Record<GeneralDef['kind'], string> = { atk: '攻', def: '守', naval: '水', gov: '政' };
/** 名将的分工：攻（含水将）、守、内政。 */
export type GeneralRole = 'atk' | 'def' | 'gov';
export function roleOf(g: GeneralDef): GeneralRole { return g.kind === 'naval' ? 'atk' : g.kind; }
export const ROLE_NAME: Record<GeneralRole, string> = { atk: '攻', def: '守', gov: '内政' };

export interface Succession { key: string; id: string; at: number; after?: string; full?: string; name?: string; text: string; aiOnly?: boolean; holds?: string[] }

export type FeatureKind = 'horse' | 'salt' | 'granary' | 'metro';
/** 地块特性的名字与效果。据有并控制该城时生效。 */
export const FEATURES: Record<FeatureKind, { name: string; what: string }> = {
  horse: { name: '马场', what: '产良马，本国攻城推进 +4%（多处可叠加，至多 +12%）' },
  salt: { name: '盐铁', what: '盐池或冶铁之利，每月收入 +2 金' },
  granary: { name: '粮仓', what: '天下巨仓，本国兵力回复 +8%（多处可叠加，至多 +24%）' },
  metro: { name: '名都', what: '名都大邑，每月收入 +1.5 金，守备 +15%' },
};

export const SCENARIOS: ScenarioDef[] = [WARRING, CHUHAN, SANGUO, SUIMO];

/** 剧本里可以执掌的势力（非小国）。 */
export function playableOf(sc: ScenarioDef) { return sc.nations.filter((n) => !n.minor); }

export let SCENARIO: ScenarioDef = WARRING;
export let NATIONS: NationDef[] = WARRING.nations;
export let PLAYABLE: string[] = [];
export let SEEDS: SeedRow[] = WARRING.seeds;
export let BATTLES: Record<string, string> = WARRING.battles;
export let OPINIONS: [string, string, number][] = WARRING.opinions;
export let INITIAL_INFAMY: Record<string, number> = WARRING.infamy;
export let INITIAL_WARS: ScenarioDef['wars'] = WARRING.wars;
export let INITIAL_ALLIANCES: [string, string][] = WARRING.alliances;
export let TRAITS: Record<string, Trait> = WARRING.traits;
export let START_YEAR = WARRING.start;
export let END_YEAR = WARRING.end;

export function scenarioById(id: string | undefined): ScenarioDef {
  return SCENARIOS.find((s) => s.id === id) ?? WARRING;
}

export function setScenario(id: string | undefined): ScenarioDef {
  const sc = scenarioById(id);
  SCENARIO = sc;
  NATIONS = sc.nations;
  PLAYABLE = sc.nations.filter((n) => !n.minor).map((n) => n.id);
  SEEDS = sc.seeds;
  BATTLES = sc.battles;
  OPINIONS = sc.opinions;
  INITIAL_INFAMY = sc.infamy;
  INITIAL_WARS = sc.wars;
  INITIAL_ALLIANCES = sc.alliances;
  TRAITS = sc.traits;
  START_YEAR = sc.start;
  END_YEAR = sc.end;
  return sc;
}
setScenario(WARRING.id);

/** 年份写法：公元前写“前260”，公元后写“208”。 */
export function yearLabel(y: number) { return y < 0 ? `前${-y}` : `${y}`; }

/** 剧本起讫，如“前260年—前221年”。 */
export function spanLabel(sc: ScenarioDef) { return `${yearLabel(sc.start)}年—${yearLabel(sc.end)}年`; }

/** 战役纪事里的年份：取第一个括号里的年份，“前260年”记为 -260。 */
export function battleYear(text: string): number | null {
  const m = /（(前)?(\d+)/.exec(text);
  if (!m) return null;
  return m[1] ? -Number(m[2]) : Number(m[2]);
}
