// 剧本历史事件：到了史实年份、形势也对得上时触发一次。
// 由 who 一方决定；你执掌 who 时会先问你，电脑执掌时照史实（或按 aiYes）办。
import type { World } from './world';
import { SCENARIO, SEEDS } from './scenario';
import {
  type State, allied, atWar, warBetween, sideOf, joinWar, makeAlliance, breakAlliance, addOpinion,
  hasClaim, log, provName, troopCap, cessionPlan, lendJing, lendJingTerms, refuseLendJing,
  techLevel, transferProvs, TECH_MAX, type TechId, declareWar, truceUntil, annal, achNote, breakAway,
} from './sim';

export interface HistData { provs: number[]; claims: number[] }

export interface HistDef {
  key: string;
  scenario: string;
  /** 触发窗口：开局后的第几个月（含）到第几个月（不含）。 */
  from: number; until: number;
  /** 拍板的一方。 */
  who: string;
  /** 结果会弹窗告知的势力（拍板一方之外）。 */
  notify: string[];
  /** 形势是否对得上（参与者是否健在等）。 */
  ready(s: State, w: World): boolean;
  /** 史实模式下只看这些势力是否健在，到期必发（默认只看拍板一方）。 */
  need?: string[];
  /** 史实模式下额外的条件。 */
  histOk?(s: State): boolean;
  /** 具体条款，算好后存进事件。 */
  terms?(s: State, w: World): HistData;
  title: string;
  /** 问你时的说明。 */
  ask: string;
  /** 结果说明（给其他势力看）。 */
  told: string;
  yesLabel: string; noLabel: string;
  /** 两个选项的后果提示。 */
  hint: string;
  /** 电脑拍板时是否照办，默认照办。 */
  aiYes?(s: State, w: World, d: HistData): boolean;
  yes(s: State, w: World, d: HistData): void;
  no?(s: State, w: World, d: HistData): void;
}

/** 西取关中一线：霍邑、河东到长安。 */
const GUANZHONG = ['huoyi', 'linfen', 'jiangjun', 'hedong', 'pingyi', 'daxing', 'fufeng'];
let idCache: { seeds: unknown; map: Map<string, number> } | null = null;
/** 按城邑 id 找序号（不依赖 World，存档里只有 State）。 */
const byIdOf = (_s: State, id: string) => {
  if (!idCache || idCache.seeds !== SEEDS) idCache = { seeds: SEEDS, map: new Map(SEEDS.map((r, i) => [r[0], i])) };
  return idCache.map.get(id) ?? -1;
};
const alive = (s: State, ...ids: string[]) => ids.every((id) => s.nations[id]?.alive);
const addTroops = (s: State, w: World, id: string, frac: number) => {
  const n = s.nations[id];
  n.troops = Math.max(0, Math.min(troopCap(s, w, id) * 1.2, n.troops + troopCap(s, w, id) * frac));
};
const addTech = (s: State, id: string, t: TechId) => {
  const n = s.nations[id];
  if (techLevel(s, id, t) < TECH_MAX) (n.tech ??= {})[t] = techLevel(s, id, t) + 1; else n.gold += 150;
};
/** 降附：接收方得到降方的兵马（含各城驻军），另收降卒若干（按接收方兵力上限的比例）。返回所得兵数。 */
const absorbTroops = (s: State, w: World, from: string, to: string, share: number, levy: number) => {
  const a = s.nations[from], b = s.nations[to];
  const guards = s.provs.reduce((t, p) => t + (p.owner === from ? p.guard : 0), 0);
  const got = (a.troops + guards) * share + troopCap(s, w, to) * levy;
  a.troops *= 1 - share;
  b.troops = Math.min(troopCap(s, w, to) * 1.5, b.troops + got);
  return Math.round(got);
};
const names = (w: World, xs: number[]) => xs.map((p) => provName(w, p)).join('、');
const none: HistData = { provs: [], claims: [] };
const owned = (s: State, id: string) => s.provs.map((p, i) => (p.owner === id ? i : -1)).filter((i) => i >= 0);
const claimAll = (s: State, by: string, provs: number[]) => {
  for (const p of provs) if (!hasClaim(s, by, p)) s.claims.push({ by, prov: p, ready: s.month });
};
/** 可以干净开战：都健在、没在打、不是盟友、没有停战约。 */
const canStrike = (s: State, a: string, b: string) => alive(s, a, b) && !atWar(s, a, b) && !allied(s, a, b) && truceUntil(s, a, b) === 0;

/** 某势力在一场战争里与 enemy 敌对时，ally 加入它这一边。 */
function joinAgainst(s: State, ally: string, friend: string, enemy: string) {
  const war = warBetween(s, friend, enemy);
  if (!war || atWar(s, ally, friend)) return;
  const side = sideOf(war, friend);
  if (side && !war.att.includes(ally) && !war.def.includes(ally)) joinWar(s, war, ally, side);
}

export const HISTORY: HistDef[] = [
  // ---------- 战国 · 长平之役（前260年起） ----------
  {
    key: 'zhaoKuo', scenario: 'warring', from: 3, until: 12, who: 'zhao', notify: ['qin'], need: ['zhao', 'qin'],
    ready: (s) => alive(s, 'qin', 'zhao') && atWar(s, 'qin', 'zhao'),
    title: '长平换将',
    ask: '廉颇坚壁不出，秦人散布流言：“秦之所恶，独畏马服君之子赵括为将耳。”赵王欲以赵括代廉颇。',
    told: '赵王中秦反间之计，以赵括代廉颇；秦暗以白起为上将军。',
    yesLabel: '以赵括为将', noLabel: '仍用廉颇',
    hint: '换将：赵军士气大振，兵力回满一成半，但秦以白起为将，秦兵力也大增。不换：赵王疑廉颇，稳定 -8。',
    yes: (s, w) => {
      addTroops(s, w, 'zhao', 0.15); addTroops(s, w, 'qin', 0.25);
      log(s, '长平换将：赵括代廉颇为将，秦暗以白起为上将军。', 'war');
    },
    no: (s) => { s.nations.zhao.stability -= 8; log(s, '赵王仍用廉颇，坚壁固守，朝中流言不息。', 'war'); },
  },
  {
    key: 'xinling', scenario: 'warring', from: 36, until: 60, who: 'wei', notify: ['zhao', 'qin'], need: ['wei', 'zhao', 'qin'],
    ready: (s) => alive(s, 'qin', 'zhao', 'wei') && atWar(s, 'qin', 'zhao') && !atWar(s, 'wei', 'zhao') && !allied(s, 'wei', 'qin'),
    title: '窃符救赵',
    ask: '秦军围邯郸，赵求救于魏。魏王畏秦，令晋鄙驻军观望。信陵君欲窃虎符、夺晋鄙之军救赵。',
    told: '信陵君窃虎符、椎杀晋鄙，率魏军救赵。',
    yesLabel: '发兵救赵', noLabel: '按兵不动',
    hint: '救赵：魏与赵结盟并加入对秦之战，赵对魏好感大增；魏王忌信陵君，稳定 -5。不救：赵对魏好感 -25。',
    yes: (s) => {
      s.nations.wei.stability -= 5;
      makeAlliance(s, 'wei', 'zhao'); addOpinion(s, 'zhao', 'wei', 25);
      joinAgainst(s, 'wei', 'zhao', 'qin');
      log(s, '窃符救赵：信陵君夺晋鄙之军，魏师北上救赵。', 'war');
    },
    no: (s) => { addOpinion(s, 'zhao', 'wei', -25); log(s, '魏王畏秦，按兵不救赵。', 'diplo'); },
  },
  {
    key: 'zhengguo', scenario: 'warring', from: 168, until: 216, who: 'qin', notify: [],
    ready: (s) => alive(s, 'qin') && s.nations.qin.gold >= 120,
    title: '郑国渠',
    ask: '韩国水工郑国来秦，劝开渠引泾水灌关中。有人疑其为韩国疲秦之计。',
    told: '秦开郑国渠，关中为沃野。',
    yesLabel: '开渠（120 金）', noLabel: '不开',
    hint: '开渠：花 120 金，屯田升一级（已满则返 150 金），稳定 +5。不开：无事。',
    aiYes: (s) => s.nations.qin.gold >= 120 || !!s.historical,
    yes: (s) => {
      const n = s.nations.qin;
      n.gold = Math.max(0, n.gold - 120); n.stability += 5; addTech(s, 'qin', 'farm');
      log(s, '郑国渠成，溉泽卤之地四万余顷，关中为沃野。', 'info');
    },
    no: (s) => log(s, '秦王疑郑国为韩国间谍，罢修渠之议。', 'info'),
  },
  // ---------- 楚汉争霸（前206年起） ----------
  {
    key: 'hanXin', scenario: 'chuhan', from: 3, until: 10, who: 'han', notify: [],
    ready: (s) => alive(s, 'han'),
    title: '萧何月下追韩信',
    ask: '治粟都尉韩信不得重用，夜里亡去。萧何不及禀报，连夜追回，力荐拜为大将。',
    told: '汉王设坛拜韩信为大将。',
    yesLabel: '拜为大将', noLabel: '',
    hint: '兵力回满两成，军械升一级。',
    yes: (s, w) => { addTroops(s, w, 'han', 0.2); addTech(s, 'han', 'arms'); log(s, '汉王斋戒设坛，拜韩信为大将。', 'war'); },
  },
  {
    key: 'yingBu', scenario: 'chuhan', from: 20, until: 32, who: 'jiujiang', notify: ['han', 'chu'], need: ['jiujiang', 'han', 'chu'],
    ready: (s) => alive(s, 'jiujiang', 'han', 'chu') && !atWar(s, 'jiujiang', 'han') && !allied(s, 'jiujiang', 'han'),
    title: '英布归汉',
    ask: '汉王遣随何说九江王英布：项王屡召不至，已生嫌隙，不如背楚归汉。',
    told: '九江王英布背楚归汉。',
    yesLabel: '归汉', noLabel: '仍附楚',
    hint: '归汉：与楚绝盟，与汉结盟，汉楚交战时加入汉方；汉得英布旧部（汉兵力上限一成），九江兵力 +1 成。仍附楚：汉对九江好感 -20。',
    yes: (s, w) => {
      addTroops(s, w, 'han', 0.1); addTroops(s, w, 'jiujiang', 0.1);
      if (allied(s, 'jiujiang', 'chu')) breakAlliance(s, 'jiujiang', 'chu');
      addOpinion(s, 'chu', 'jiujiang', -40);
      makeAlliance(s, 'jiujiang', 'han');
      joinAgainst(s, 'jiujiang', 'han', 'chu');
      log(s, '随何说英布，九江王背楚归汉。', 'diplo');
    },
    no: (s) => { addOpinion(s, 'han', 'jiujiang', -20); log(s, '九江王斩汉使，仍附项王。', 'diplo'); },
  },
  {
    key: 'yiDi', scenario: 'chuhan', from: 14, until: 30, who: 'han', notify: ['chu'], need: ['han', 'chu'],
    ready: (s) => canStrike(s, 'han', 'chu'),
    terms: (s, w) => ({ provs: [], claims: [w.byId.get('pengcheng')!].filter((p) => p !== undefined && s.provs[p].owner === 'chu') }),
    title: '为义帝发丧',
    ask: '项羽使人弑义帝于江中。董公遮说汉王：“兵出无名，事故不成。”劝汉王为义帝发丧，告诸侯共击楚。',
    told: '汉王为义帝发丧，告诸侯共击项羽。',
    yesLabel: '东出击楚', noLabel: '暂不东出',
    hint: '东出：得彭城宣称并向西楚宣战，师出有名，诸侯对你好感 +10。不出：无事。',
    yes: (s, _w, d) => {
      claimAll(s, 'han', d.claims);
      for (const o of s.order) if (o !== 'chu') addOpinion(s, o, 'han', 10);
      log(s, '汉王为义帝发丧，袒而大哭，告诸侯共击楚。', 'war');
      declareWar(s, _w, 'han', 'chu');
    },
    no: (s) => log(s, '汉王闻义帝之死，按兵未发。', 'info'),
  },
  {
    key: 'chenPing', scenario: 'chuhan', from: 26, until: 48, who: 'han', notify: ['chu'], need: ['han', 'chu'],
    ready: (s) => alive(s, 'han', 'chu') && atWar(s, 'han', 'chu') && s.nations.han.gold >= 100,
    title: '陈平反间',
    ask: '陈平请以黄金行反间于楚军，离间项王与范增、钟离眛。',
    told: '陈平行反间，项王疑范增，范增愤而辞归。',
    yesLabel: '行反间（100 金）', noLabel: '不必',
    hint: '行反间：花 100 金，西楚稳定 -15、兵力 -1 成。不行：无事。',
    aiYes: (s) => s.nations.han.gold >= 100 || !!s.historical,
    yes: (s, w) => {
      s.nations.han.gold = Math.max(0, s.nations.han.gold - 100); s.nations.chu.stability -= 15; addTroops(s, w, 'chu', -0.1);
      log(s, '陈平反间：项王疑范增，范增怒而辞归，道死彭城。', 'diplo');
    },
    no: (s) => log(s, '汉王不纳陈平反间之策。', 'diplo'),
  },
  // ---------- 三国 · 赤壁（208年起） ----------
  {
    key: 'lendJing', scenario: 'sanguo', from: 24, until: 48, who: 'wu', notify: ['shu'], need: ['wu', 'shu'],
    ready: (s) => alive(s, 'wu', 'shu') && allied(s, 'wu', 'shu') && !atWar(s, 'wu', 'shu'),
    terms: (s, w) => lendJingTerms(s, w),
    title: '借荆州',
    ask: '刘备求借荆州。鲁肃劝你借荆州予刘备，使其北拒曹操、为东吴屏障。',
    told: '孙权纳鲁肃之议，表刘备领荆州牧。',
    yesLabel: '借荆州', noLabel: '不借',
    hint: '借：刘备好感大增，孙刘同盟更稳。不借：孙刘盟约破裂，刘备好感 -45。',
    yes: (s, w, d) => lendJing(s, w, d.provs, d.claims),
    no: (s) => refuseLendJing(s),
  },
  {
    key: 'chibi', scenario: 'sanguo', from: 10, until: 16, who: 'wu', notify: ['wei', 'shu'], need: ['wei'],
    ready: (s) => alive(s, 'wei') && (atWar(s, 'wei', 'wu') || atWar(s, 'wei', 'shu')),
    title: '火烧赤壁',
    ask: '',
    told: '周瑜、黄盖以火船破曹军于赤壁，曹操北还。',
    yesLabel: '', noLabel: '',
    hint: '曹操兵力 -4 成、稳定 -15，攻打孙刘的攻势全部撤回，占去的孙刘城邑归还原主；此前曹军攻孙刘推进大减，从此恢复。孙权、刘备稳定 +5，刘备兵力回满一成半。',
    yes: (s, w) => {
      addTroops(s, w, 'wei', -0.4); s.nations.wei.stability -= 15;
      const allies = ['wu', 'shu'];
      s.attacks = s.attacks.filter((a) => !(a.by === 'wei' && allies.includes(s.provs[a.target].owner ?? '')));
      const back = s.provs.flatMap((p, i) => (p.controller === 'wei' && allies.includes(p.owner ?? '') ? [i] : []));
      for (const i of back) { const p = s.provs[i]; p.controller = p.owner; p.heldSince = s.month; }
      for (const id of allies) if (alive(s, id)) s.nations[id].stability += 5;
      if (alive(s, 'shu')) addTroops(s, w, 'shu', 0.15);
      s.mapVersion++;
      log(s, `孙刘联军火攻赤壁，曹军大败北还${back.length ? `，${names(w, back)}复归孙刘` : ''}。`, 'war');
    },
  },
  {
    key: 'southFour', scenario: 'sanguo', from: 11, until: 36, who: 'shu', notify: [], need: ['shu', 'jingnan'],
    // 赤壁之战打完（曹军北还）才南征
    ready: (s) => canStrike(s, 'shu', 'jingnan') && ((s.scripted?.chibi ?? -1) >= 0 || !atWar(s, 'shu', 'wei')),
    terms: (s) => ({ provs: [], claims: owned(s, 'jingnan') }),
    title: '南征四郡',
    ask: '赤壁战后，诸葛亮劝你南征武陵、长沙、桂阳、零陵四郡。四郡太守势单力孤，多有降意。',
    told: '刘备南征四郡，四郡太守多有降意。',
    yesLabel: '南征四郡', noLabel: '暂缓',
    hint: '南征：与刘备相邻的一郡太守当即举城来降，降卒归刘备（刘备兵力上限一成）；得其余城邑的宣称并向荆南宣战；四郡离心，荆南兵力 -4 成、稳定 -15。暂缓：无事。',
    yes: (s, w, d) => {
      claimAll(s, 'shu', d.claims);
      const first = cessionPlan(s, w, ['shu'], ['jingnan'], d.claims).take.filter((t) => t.to === 'shu').map((t) => t.prov).slice(0, 1);
      if (first.length) {
        addTroops(s, w, 'shu', 0.1);
        transferProvs(s, first, 'shu');
        log(s, `${names(w, first)}太守举城降刘备。`, 'good');
      }
      s.nations.jingnan.stability -= 15; addTroops(s, w, 'jingnan', -0.4);
      log(s, '刘备表刘琦为荆州刺史，引兵南征四郡。', 'war');
      declareWar(s, w, 'shu', 'jingnan');
    },
    no: (s) => log(s, '刘备暂缓南征四郡。', 'info'),
  },
  {
    key: 'intoShu', scenario: 'sanguo', from: 36, until: 72, who: 'yi', notify: ['shu'], need: ['yi', 'shu'],
    ready: (s) => alive(s, 'yi', 'shu') && !atWar(s, 'yi', 'shu'),
    terms: (s) => ({ provs: [], claims: owned(s, 'yi') }),
    title: '刘备入蜀',
    ask: '张鲁欲取益州，张松、法正劝刘璋迎刘备入蜀以拒张鲁。黄权谏曰：“若以部曲遇之，则不满其心；欲以宾客礼待，则一国不容二君。”',
    told: '刘璋迎刘备入蜀，刘备由此得窥益州。',
    yesLabel: '迎刘备入蜀', noLabel: '闭关不纳',
    hint: '迎：刘备得到益州全部城邑的宣称，并得刘璋资给的兵马（刘备兵力上限两成）和 100 金，你兵力 -1 成；与你好感 +15，你稳定 -5。不迎：刘备好感 -15，你稳定 +5。',
    yes: (s, w, d) => {
      claimAll(s, 'shu', d.claims);
      addTroops(s, w, 'shu', 0.2); s.nations.shu.gold += 100; addTroops(s, w, 'yi', -0.1);
      addOpinion(s, 'shu', 'yi', 15); addOpinion(s, 'yi', 'shu', 15); s.nations.yi.stability -= 5;
      log(s, '刘璋迎刘备入蜀，张松、法正暗为内应。', 'diplo');
    },
    no: (s) => { addOpinion(s, 'shu', 'yi', -15); s.nations.yi.stability += 5; log(s, '刘璋纳黄权之谏，闭关不纳刘备。', 'diplo'); },
  },
  {
    key: 'xiangShui', scenario: 'sanguo', from: 84, until: 120, who: 'shu', notify: ['wu'], need: ['shu', 'wu'],
    ready: (s) => alive(s, 'wu', 'shu') && !atWar(s, 'wu', 'shu') && (s.lent ?? []).some((p) => s.provs[p].owner === 'shu'),
    terms: (s, w) => {
      const lent = (s.lent ?? []).filter((p) => s.provs[p].owner === 'shu');
      const back = cessionPlan(s, w, ['wu'], ['shu'], lent).take.filter((t) => t.to === 'wu' && lent.includes(t.prov)).map((t) => t.prov);
      return { provs: back, claims: lent };
    },
    title: '湘水划界',
    ask: '刘备已得益州，孙权遣诸葛瑾来讨还荆州。吕蒙已在长沙一带厉兵秣马。',
    told: '孙权遣使讨还荆州。',
    yesLabel: '归还借地', noLabel: '不还',
    hint: '归还：把借来的城还给东吴，孙刘好感 +20。不还：孙刘盟约破裂，东吴得到这些城的宣称。',
    yes: (s, w, d) => {
      transferProvs(s, d.provs, 'wu');
      addOpinion(s, 'wu', 'shu', 20); addOpinion(s, 'shu', 'wu', 10);
      log(s, `湘水划界：刘备${d.provs.length ? `归还${names(w, d.provs)}` : '许以分荆州'}，孙刘重归于好。`, 'diplo');
    },
    no: (s, w, d) => {
      if (allied(s, 'wu', 'shu')) breakAlliance(s, 'shu', 'wu');
      addOpinion(s, 'wu', 'shu', -40);
      for (const p of d.claims) if (s.provs[p].owner === 'shu' && !hasClaim(s, 'wu', p)) s.claims.push({ by: 'wu', prov: p, ready: s.month });
      log(s, `刘备不还荆州，孙权怒而图${names(w, d.claims)}。`, 'diplo');
    },
  },
  // ---------- 隋末群雄（617年起） ----------
  {
    key: 'guanzhong', scenario: 'suimo', from: 3, until: 12, who: 'tang', notify: ['sui'], need: ['tang', 'sui'],
    ready: (s) => alive(s, 'tang', 'sui') && GUANZHONG.some((id) => s.provs[byIdOf(s, id)]?.owner === 'sui'),
    terms: (s) => ({ provs: [], claims: GUANZHONG.map((id) => byIdOf(s, id)).filter((p) => p >= 0 && s.provs[p].owner === 'sui') }),
    title: '西取关中',
    ask: '李渊起兵晋阳，裴寂、刘文静劝你西取关中：长安空虚，关中群盗与平阳公主的娘子军都愿来会，据长安便可号令天下。',
    told: '李渊挥师西进，关中豪杰纷纷来投，直指长安。',
    yesLabel: '西取关中', noLabel: '固守太原',
    hint: '西取：得霍邑、河东到长安一线隋室州郡的宣称；关中豪杰来投，兵力回满三成半；隋室稳定 -10。固守：稳定 +5。',
    yes: (s, w, d) => {
      claimAll(s, 'tang', d.claims);
      addTroops(s, w, 'tang', 0.35); s.nations.sui.stability -= 10;
      if (!atWar(s, 'tang', 'sui') && canStrike(s, 'tang', 'sui')) declareWar(s, w, 'tang', 'sui');
      log(s, '李渊西取关中，关中群盗、娘子军纷纷来会。', 'war');
    },
    no: (s) => { s.nations.tang.stability += 5; log(s, '李渊固守太原，暂不西进。', 'info'); },
  },
  {
    key: 'jiangdu', scenario: 'suimo', from: 14, until: 24, who: 'sui', notify: ['tang', 'wagang', 'xia'],
    ready: (s) => alive(s, 'sui'),
    title: '江都之变',
    ask: '炀帝困居江都，骁果军思归。宇文化及等人密谋作乱。',
    told: '宇文化及弑炀帝于江都，隋室分崩。',
    yesLabel: '', noLabel: '',
    hint: '隋室稳定 -30，兵力 -3 成半；离东都三程以外、或与东都不相连的隋室州郡各自为政，脱离隋室成为无主之地（史实模式下州郡去向照史实进程）。',
    yes: (s, w) => {
      s.nations.sui.stability -= 30; addTroops(s, w, 'sui', -0.35);
      let lost: number[] = [];
      if (!s.historical) {
        const own = owned(s, 'sui');
        const cap = s.nations.sui.capital;
        const start = s.provs[cap].owner === 'sui' ? cap : own[0];
        const dist = new Map<number, number>([[start, 0]]);
        for (let q = [start]; q.length;) {
          const next: number[] = [];
          for (const p of q) for (const nb of w.provs[p].neighbors) if (s.provs[nb].owner === 'sui' && !dist.has(nb)) { dist.set(nb, dist.get(p)! + 1); next.push(nb); }
          q = next;
        }
        lost = own.filter((p) => p !== start && (dist.get(p) ?? 99) > 3);
        for (const p of lost) breakAway(s, w, p);
      }
      log(s, `江都之变：宇文化及弑炀帝，隋室群龙无首${lost.length ? `，${lost.length} 座州郡各自为政` : ''}。`, 'war');
    },
  },
  {
    key: 'liMi', scenario: 'suimo', from: 21, until: 48, who: 'wagang', notify: ['tang'], need: ['wagang', 'tang'], histOk: (s) => s.player !== 'wagang',
    ready: (s) => s.player !== 'wagang' && alive(s, 'wagang', 'tang') && !atWar(s, 'wagang', 'tang')
      && (s.provs.filter((p) => p.owner === 'wagang').length <= 4 || s.provs[s.nations.wagang.capital]?.controller !== 'wagang'),
    terms: (s, w) => {
      const own = owned(s, 'wagang');
      return { provs: cessionPlan(s, w, ['tang'], ['wagang'], own).take.filter((t) => t.to === 'tang').map((t) => t.prov), claims: [] };
    },
    title: '李密降唐',
    ask: '',
    told: '李密兵败邙山，率残部降唐。',
    yesLabel: '', noLabel: '',
    hint: '唐得到瓦岗连得上的全部城邑、瓦岗全部兵马，另收降卒（唐兵力上限一成半），稳定 +5、金 +80。',
    yes: (s, w, d) => {
      const got = absorbTroops(s, w, 'wagang', 'tang', 1, 0.15);
      s.nations.tang.stability += 5; s.nations.tang.gold += 80;
      transferProvs(s, d.provs, 'tang');
      log(s, `李密率众降唐，唐得兵约 ${got}${d.provs.length ? `，${names(w, d.provs)}归唐` : ''}。`, 'diplo');
    },
  },
  {
    key: 'xuanwu', scenario: 'suimo', from: 113, until: 132, who: 'tang', notify: [],
    ready: (s) => alive(s, 'tang'),
    title: '玄武门之变',
    ask: '太子建成、齐王元吉与秦王世民势同水火。秦王伏兵玄武门。',
    told: '秦王李世民发动玄武门之变，旋即登基。',
    yesLabel: '', noLabel: '',
    hint: '唐稳定 +10，屯田升一级，得 100 金。',
    yes: (s) => {
      const n = s.nations.tang;
      n.stability += 10; n.gold += 100; addTech(s, 'tang', 'farm');
      log(s, '玄武门之变：秦王即位，改元贞观。', 'info');
    },
  },
];

/** 君位更替：到了年份，该国改换君主名号或国号。 */
export function runSuccessions(s: State) {
  s.scripted ??= {};
  for (const d of SCENARIO.successions ?? []) {
    const k = 'succ:' + d.key;
    if (s.scripted[k] !== undefined || s.month < d.at) continue;
    const n = s.nations[d.id];
    if (!n?.alive || (d.aiOnly && d.id === s.player)) { s.scripted[k] = -1; continue; }
    if (d.after) {
      const at = s.scripted[d.after];
      if (at === undefined) continue; // 那件史事还没到
      if (at < 0 || s.histNo?.includes(d.after)) { s.scripted[k] = -1; continue; }
    }
    if (d.holds && !d.holds.some((id) => { const i = SEEDS.findIndex((r) => r[0] === id); return i >= 0 && s.provs[i].owner === d.id; })) {
      if (s.month >= d.at + 36) s.scripted[k] = -1;
      continue;
    }
    s.scripted[k] = s.month;
    const was = n.full;
    if (d.full) n.full = d.full;
    if (d.name) n.name = d.name;
    log(s, `君位更替：${d.text}`, 'info');
    if (d.id === s.player) {
      annal(s, d.full ? `${was}之后，${n.full}继位${d.name ? `，国号${d.name}` : ''}` : `${n.full}改国号为${d.name}`);
      s.events.push({ id: s.nextId++, kind: 'succession', nation: d.id, was, text: d.text });
    }
  }
}

/** 每月检查一次本剧本的历史事件。 */
export function runHistory(s: State, w: World) {
  runSuccessions(s);
  s.scripted ??= {};
  for (const def of HISTORY) {
    if (def.scenario !== s.scenario || s.scripted[def.key] !== undefined) continue;
    if (s.month < def.from) continue;
    if (s.month >= def.until) { s.scripted[def.key] = -1; continue; }
    const ok = s.historical ? (def.need ?? [def.who]).every((id) => s.nations[id]?.alive) && (def.histOk?.(s) ?? true) : def.ready(s, w);
    if (!ok) continue;
    const d = def.terms?.(s, w) ?? none;
    s.scripted[def.key] = s.month;
    const asks = s.player === def.who && !!def.no;
    if (asks) { s.events.push({ id: s.nextId++, kind: 'history', key: def.key, ask: true, data: d }); continue; }
    const yes = def.aiYes ? def.aiYes(s, w, d) : true;
    if (yes) def.yes(s, w, d); else { def.no?.(s, w, d); (s.histNo ??= []).push(def.key); }
    if (def.notify.includes(s.player) || def.who === s.player) annal(s, `史事：${def.title}${yes ? '' : '（未照史实）'}`);
    if (yes && (s.player === def.who || def.notify.includes(s.player))) s.events.push({ id: s.nextId++, kind: 'history', key: def.key, ask: false, data: d });
  }
}

export function histDef(key: string) { return HISTORY.find((h) => h.key === key); }

/** 你拍板后执行。 */
export function resolveHistory(s: State, w: World, key: string, d: HistData, yes: boolean) {
  const def = histDef(key);
  if (!def) return;
  if (yes) def.yes(s, w, d); else { def.no?.(s, w, d); (s.histNo ??= []).push(key); achNote(s, 'rewrite'); }
  annal(s, `史事：${def.title}${yes ? '' : '（未照史实）'}`);
}

/** 本局已发生的历史事件，按时间先后。 */
export function historySeen(s: State) {
  return HISTORY.filter((h) => h.scenario === s.scenario && (s.scripted?.[h.key] ?? -1) >= 0)
    .map((h) => ({ def: h, month: s.scripted![h.key], declined: (s.histNo ?? []).includes(h.key) }))
    .sort((a, b) => a.month - b.month);
}
export function historyTotal(scenario: string) { return HISTORY.filter((h) => h.scenario === scenario).length; }
