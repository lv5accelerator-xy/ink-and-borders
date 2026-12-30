// 界面：开局、顶栏、城邑与外交面板、战争与议和、事件弹窗、结局。
import { keepScroll } from './scroll';
import { BATTLES, FEATURES, GENERAL_KIND, ROLE_NAME, roleOf, type GeneralDef, type GeneralRole, NATIONS, PLAYABLE, END_YEAR, START_YEAR, SCENARIOS, battleYear, playableOf, scenarioById, setScenario, spanLabel, yearLabel } from './scenario';
import {
  COST, RECRUIT_COST, graceLeft, remainingRivals, continueConquest, CLAIM_MONTHS, totalMonths, WIN_SHARE,
  type Building, type Difficulty, type PlayerEvent, type State, type War,
  achNote, allianceAcceptance, allied, alliesOf, applyPeace, atWar, breakAlliance, build, buildCost, canAttack, splitFromWar, agendaOf, DOCTRINES, type DoctrineKey, chooseDoctrine, coalitionResolve, bribeCost, bribeOut, BRIBE_RESOLVE_MAX, crossingOf, passOf, PASS_MULT, WATER_MULT,
  battleState, currentYear, cessionPlan, wouldSplit, claimPending, dateLabel, declareWar, inviteAlly, cedeProv, goalProgress, coalitionThreat, returnCity, COALITION_FORM, COALITION_STRIKE, COALITION_BREAK, INFAMY_DECAY, TECH, TECH_IDS, TECH_MAX, techCost, techLevel, upgradeTech, type TechId, defenseOf, fabricateClaim, hasClaim, joinWar, launchAttack, makeAlliance,
  monthlyIncome, nameOf, overextension, peaceAcceptable, peaceCost, provinceCost, realmShare, recruit, refuseCall,
  retreat, sendGift, sideOf, troopCap, troopRegen, momentumOf, traitOf, MOMENTUM_STEP, TICKS_PER_MONTH, truceUntil, warScore, warsOf, reinforce, recallGuard, incomingAttacks, rivalsOf, guardCap, guardTotal,
  featureOf,
  generalsOf, generalOf, postOf, assignGeneral, unpinGeneral, rosterOf, govYield, setPlan, startPlan, supplyHops, supplyMult, SUPPLY_FREE, type Attack,
} from './sim';
import { formatTroops } from './render';
import { GOALS, rewardText, type GoalDef } from './goals';
import { histDef, historySeen, historyTotal, resolveHistory } from './history';
import { histAnnals, verdict } from './annals';
import { ACHIEVEMENTS, ACH_CATS, achDef, trackAchievements, unlockedAch, type AchDef } from './achievements';
import { APP_VERSION, feedbackInfo, feedbackUrl, type FeedbackCtx } from './feedback';
import type { World } from './world';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const fmt = (n: number) => Math.round(n).toLocaleString('zh-CN');
/** 内政官派驻一城的产出，写成“+3.2 金/月 · 攻城 +5%”。 */
function govText(y: { gold: number; atk: number; regen: number }) {
  return [`+${y.gold.toFixed(1)} 金/月`, y.atk ? `攻城 +${(y.atk * 100).toFixed(1)}%` : '', y.regen ? `回兵 +${(y.regen * 100).toFixed(1)}%` : ''].filter(Boolean).join(' · ');
}

export interface UIHost {
  world: World;
  state(): State | null;
  selected: number;
  speed: number;
  ratio: number;
  setSpeed(v: number): void;
  setRatio(v: number): void;
  defendOn: boolean;
  defendRatio: number;
  setDefend(on: boolean, ratio: number): void;
  select(p: number): void;
  newGame(player: string, diff: Difficulty, scenario: string, historical?: boolean): void;
  continueGame(slot?: number): void;
  hasSave(): { player: string; month: number; scenario?: string } | null;
  save(slot?: number): boolean;
  saves(): { slot: number; meta: { player: string; month: number; savedAt: number; scenario?: string } | null }[];
  quitToMenu(): void;
  focusProv(p: number): void;
  /** 开局画面背景：把某剧本的开局形势画在地图上，镜头缓缓移到所选之国；pick 为空则看全图。 */
  preview(scenario: string, pick: string | null): State;
  /** 开局画面一路循环主题曲（bgm/menu.ogg），换剧本、换国都不重播。 */
  music(): void;
  unlockAudio(): void;
  audioPref(key: 'music' | 'effects', toggle?: boolean): boolean;
}

function terrainName(rough: number) {
  return rough > 0.55 ? '山地' : rough > 0.3 ? '丘陵' : rough > 0.15 ? '缓丘' : '平原';
}

const TEMPER: Record<string, [string, string]> = {
  exp: ['好战', '兵力占优就会动手，常常不等宣称就开战'],
  opp: ['逐利', '看准对手虚弱才出兵，先宣称再宣战'],
  cau: ['守成', '轻易不开战，敌人来犯时最肯增援守城'],
};
const HINT_KEY = 'ink-and-borders:hints:v1';
const TUT_KEY = 'ink-and-borders:tutorial:v1';
function tutPref(): { on: boolean; done: boolean } {
  try { const v = JSON.parse(localStorage.getItem(TUT_KEY) ?? '{}'); return { on: typeof v.on === 'boolean' ? v.on : !v.done, done: !!v.done }; } catch { return { on: true, done: false }; }
}
function storeTut(v: { on: boolean; done: boolean }) { try { localStorage.setItem(TUT_KEY, JSON.stringify(v)); } catch { /* 忽略 */ } }
const SLOW_KEY = 'ink-and-borders:autoslow';
/** 告急自动降速：默认开。 */
function slowPref(): boolean { try { return localStorage.getItem(SLOW_KEY) !== 'off'; } catch { return true; } }
function storeSlow(on: boolean) { try { localStorage.setItem(SLOW_KEY, on ? 'on' : 'off'); } catch { /* 忽略 */ } }
function hintPrefs(): { off: boolean; seen: string[] } {
  try { const v = JSON.parse(localStorage.getItem(HINT_KEY) ?? '{}'); return { off: !!v.off, seen: Array.isArray(v.seen) ? v.seen : [] }; } catch { return { off: false, seen: [] }; }
}
function storeHints(v: { off: boolean; seen: string[] }) { try { localStorage.setItem(HINT_KEY, JSON.stringify(v)); } catch { /* 忽略 */ } }
/** 可归还的城邑：议和割来、尚未化为本土、原主还在且未与你交战。 */
function returnable(s: State, w: World, p: number) {
  const pr = s.provs[p];
  return pr.owner === s.player && pr.controller === s.player && !pr.core && !!pr.prev && pr.prev !== s.player
    && s.nations[pr.prev].alive && !atWar(s, s.player, pr.prev) && s.nations[s.player].capital !== p
    && w.provs[p].neighbors.some((x) => s.provs[x].owner === pr.prev) && !wouldSplit(s, w, s.player, p);
}

function chip(color: string) { return `<i class="chip" style="background:${color}"></i>`; }
/** 某国国策的一行说明，可点开详情；无国策时为空。 */
function traitLine(s: State, id: string) {
  const t = traitOf(null, id);
  if (!t.name) return '';
  const note = id === s.player ? '' : '（电脑执掌，效果减半）';
  return `<p class="trait-line"><button class="btn ghost tiny" data-a="trait" data-id="${id}">国策「${esc(t.name)}」</button>${esc(t.lines.join('，'))}${note}</p>`;
}

/** 国名：交战国红字、盟国蓝字 */
function nm(s: State, id: string, full = false) {
  const n = s.nations[id];
  const cls = id !== s.player && atWar(s, s.player, id) ? 'foe' : id !== s.player && allied(s, s.player, id) ? 'ally' : '';
  return cls ? `<span class="nm ${cls}">${full ? n.full : n.name}</span>` : full ? n.full : n.name;
}

/** 按近来的推进速度估算还要多久破城。 */
export function etaText(a: Attack) {
  // rate 是从 0 起算的滑动平均（每刻权重 0.05），除以已累积的权重，开战头一个月才不会偏慢
  const r = (a.rate ?? 0) / (1 - Math.pow(0.95, Math.max(1, a.age ?? 1)));
  if (r <= 0.00002 || a.progress <= 0) return '';
  const m = (1 - a.progress) / r / TICKS_PER_MONTH;
  return m < 1 ? ' · 不足一月' : m > 24 ? '' : ` · 约${Math.round(m)}月`;
}

export class UI {
  private hud: HTMLElement;
  private modal: HTMLElement;
  private toastEl: HTMLElement;
  private sig = '';
  private eventShown = -1;
  private endShown = false;
  private fbBack: 'close' | 'menu' | 'end' = 'close';
  private peaceWar: number | null = null;
  private screen: 'menu' | 'game' = 'menu';
  private tut = -1; // 新手引导进行到第几步，-1 为不在引导中
  private tutBase = 0;
  private page: 'gate' | 'title' | 'scenario' | 'nation' | 'settings' | 'howto' | 'load' | 'ach' = 'gate';
  private achQueue: AchDef[] = [];
  private achEl: HTMLElement | null = null;
  private menuDiff: Difficulty = 'normal';
  private menuHist = false;
  private menuPick = 'qin';
  private menuScenario = 'warring';
  private panelOpen = true;
  private leftOpen = true;
  private resumeSpeed = 0;
  /** 上一帧有几座城正被攻打，用来判断告急是否刚刚升级。 */
  private lastHit = 0;
  /** 上次重建时选中的城邑；换了城，城邑面板就从顶部看起。 */
  private scrollSel = -1;

  constructor(private host: UIHost) {
    this.hud = document.getElementById('hud')!;
    this.modal = document.getElementById('modal-root')!;
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast';
    document.body.appendChild(this.toastEl);
    this.hud.addEventListener('click', (e) => this.onClick(e));
    this.modal.addEventListener('click', (e) => this.onClick(e));
    // 第一屏按任意键也能进
    window.addEventListener('keydown', () => {
      if (this.screen === 'menu' && this.page === 'gate') { this.host.unlockAudio(); this.page = 'title'; this.renderFront(); }
    });
    this.hud.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.id === 'ratio') { this.host.setRatio(Number(t.value) / 100); this.live(); }
      if (t.id === 'defr') { this.host.setDefend(this.host.defendOn, Number(t.value) / 100); this.live(); }
    });
  }

  toast(text: string, kind: 'ok' | 'bad' = 'ok') {
    this.toastEl.textContent = text;
    this.toastEl.className = `toast show ${kind}`;
    clearTimeout((this.toastEl as unknown as { _t: number })._t);
    (this.toastEl as unknown as { _t: number })._t = window.setTimeout(() => (this.toastEl.className = 'toast'), 2600);
  }

  // ---------- 开局 ----------

  /** 开局画面入口（回到开局画面也走这里）。第一次打开先停在“点击开始”，好让浏览器允许播放主题曲。 */
  showMenu() {
    this.screen = 'menu';
    this.endShown = false;
    this.eventShown = -1;
    this.peaceWar = null;
    this.hud.innerHTML = '';
    this.sig = '';
    if (this.page !== 'gate') this.page = 'title';
    this.renderFront();
  }

  private renderFront() {
    const page = this.page;
    if (page === 'gate' || page === 'title' || page === 'settings' || page === 'howto' || page === 'load' || page === 'ach') {
      this.host.preview(this.menuScenario, null);
    } else {
      this.host.preview(this.menuScenario, page === 'nation' ? this.menuPick : null);
    }
    this.host.music();
    const body = page === 'scenario' ? this.scenarioPage() : page === 'nation' ? this.nationPage()
      : page === 'settings' ? this.settingsPage() : page === 'howto' ? this.howtoPage() : page === 'load' ? this.loadPage() : page === 'ach' ? this.achPage() : this.titlePage(page === 'gate');
    document.body.classList.add('on-front');
    document.body.classList.toggle('front-blur', page !== 'nation');
    this.modal.className = 'show front';
    this.modal.innerHTML = `<div class="front-screen ${page}" ${page === 'gate' ? 'data-a="gate"' : ''}>${body}</div>`;
  }

  private titlePage(gate: boolean) {
    const save = this.host.hasSave();
    const saveSc = save ? scenarioById(save.scenario) : null;
    const saveNation = saveSc?.nations.find((n) => n.id === save!.player);
    const saveDate = save && saveSc ? `${yearLabel(saveSc.start + Math.floor(save.month / 12))}年` : '';
    const items = gate ? `<button class="press" data-a="gate">— 点击任意处开始 —</button>` : `<nav class="title-menu">
        ${save && saveSc ? `<button data-a="continue"><b>继续征程</b><small>${esc(saveSc.era)} · ${esc(saveNation?.full ?? '')} · ${saveDate}</small></button>` : ''}
        ${this.host.saves().some((x) => x.slot > 0 && x.meta) ? `<button data-a="front" data-id="load"><b>读取存档</b><small>手动存档位</small></button>` : ''}
        <button data-a="front" data-id="scenario"><b>新的征程</b><small>${SCENARIOS.length} 个剧本，自 ${esc(SCENARIOS[0].era)} 至 ${esc(SCENARIOS[SCENARIOS.length - 1].era)}</small></button>
        <button data-a="front" data-id="howto"><b>兵法要略</b><small>怎么玩</small></button>
        <button data-a="front" data-id="ach"><b>成就</b><small>已得 ${Object.keys(unlockedAch()).filter((k) => achDef(k)).length} / ${ACHIEVEMENTS.length}</small></button>
        <button data-a="front" data-id="settings"><b>设置</b><small>音乐与音效</small></button>
        <button data-a="feedback" data-id="title"><b>意见反馈</b><small>好玩、别扭、出 bug，都可以说</small></button>
      </nav>`;
    return `<div class="ink-veil"></div>
      <div class="title-block">
        <div class="stamp">争</div>
        <h1 class="logo">山河争色</h1>
        <p class="en">INK &amp; BORDERS</p>
        <p class="tagline">执一国之印　染万里山河</p>
      </div>
      ${items}
      <footer class="front-foot">单机大战略 · 战国 · 楚汉 · 三国 · 隋唐 · v${APP_VERSION}</footer>`;
  }

  private backBar(title: string, to: string, sub = '') {
    return `<header class="front-bar"><button class="back" data-a="front" data-id="${to}">‹ 返回</button><h2>${title}</h2><span class="sub">${sub}</span></header>`;
  }

  private scenarioPage() {
    const glyph: Record<string, string> = { warring: '战', chuhan: '楚', sanguo: '三', suimo: '隋' };
    const cards = SCENARIOS.map((x) => `<button class="scroll ${x.id === this.menuScenario ? 'on' : ''}" data-a="scen-go" data-id="${x.id}" data-hover="scen" style="--tint:${playableOf(x)[0]?.color ?? 'var(--c-cinnabar)'}">
        <span class="glyph">${glyph[x.id] ?? esc(x.era.slice(0, 1))}</span>
        <span class="era">${esc(x.era)}</span>
        <b class="name">${esc(x.name)}</b>
        <span class="years">${spanLabel(x)}</span>
        <span class="intro">${esc(x.intro)}</span>
        <span class="fights">${Object.values(x.battles).map((b) => b.split('（')[0]).slice(0, 6).map((b) => `<em>${esc(b)}</em>`).join('')}</span>
        <span class="meta">可选势力 ${playableOf(x).length} · 经典战役 ${Object.keys(x.battles).length}${x.recommend ? ` · 新手推荐${esc(x.nations.find((n) => n.id === x.recommend!.id)?.full ?? '')}` : ''}</span>
        <span class="seals">${playableOf(x).map((d) => `<i style="background:${d.color}" title="${esc(d.full)}">${esc(d.name)}</i>`).join('')}</span>
      </button>`).join('');
    return `<div class="ink-veil light"></div>${this.backBar('选择剧本', 'title', '指尖所向，即是天下')}<div class="scrolls">${cards}</div>`;
  }

  private nationPage() {
    const sc = setScenario(this.menuScenario);
    if (!PLAYABLE.includes(this.menuPick)) this.menuPick = sc.recommend && PLAYABLE.includes(sc.recommend.id) ? sc.recommend.id : PLAYABLE[0];
    const s = this.host.preview(this.menuScenario, this.menuPick);
    const w = this.host.world;
    const id = this.menuPick;
    const d = NATIONS.find((n) => n.id === id)!;
    const t = traitOf(null, id);
    const cities = s.provs.filter((p) => p.owner === id).length;
    const share = realmShare(s, w, id);
    const wars = s.wars.filter((x) => x.att.includes(id) || x.def.includes(id));
    const foes = [...new Set(wars.flatMap((x) => (x.att.includes(id) ? x.def : x.att)))];
    const pals = alliesOf(s, id);
    const ranked = PLAYABLE.slice().sort((a, b) => realmShare(s, w, b) - realmShare(s, w, a));
    const rank = ranked.indexOf(id) / Math.max(1, ranked.length - 1);
    const hard = Math.min(4, Math.round(rank * 3) + (foes.length ? 1 : 0)) + 1;
    const hardWord = ['从容', '平稳', '吃力', '艰险', '九死一生'][hard - 1];
    const rail = PLAYABLE.map((x) => { const n = NATIONS.find((y) => y.id === x)!; return `<button class="seal-btn ${x === id ? 'on' : ''}" data-a="pick" data-id="${x}" title="${esc(n.full)}"><i style="background:${n.color}">${esc(n.name)}</i><small>${esc(n.full)}${sc.recommend?.id === x ? '<em class="rec">荐</em>' : ''}</small></button>`; }).join('');
    const diffs: [Difficulty, string, string][] = [['easy', '易', '你兵力收入多两成半，电脑偏弱'], ['normal', '常', '你兵力收入多一成'], ['hard', '难', '电脑兵力与收入加成']];
    return `${this.backBar(`${esc(sc.era)} · ${esc(sc.name)}`, 'scenario', `${spanLabel(sc)}　择一国而执之`)}
      <div class="rail">${rail}</div>
      <aside class="dossier" style="--tint:${d.color}">
        <div class="head"><span class="big-seal" style="background:${d.color}">${esc(d.name)}</span><div><h3>${esc(d.full)}</h3><p class="hard">开局形势 <b>${'◆'.repeat(hard)}${'◇'.repeat(5 - hard)}</b> ${hardWord}</p></div></div>
        ${sc.recommend?.id === id ? `<p class="rec-line"><b>新手推荐</b>${esc(sc.recommend.why)}</p>` : ''}
        <p class="blurb">${esc(d.blurb)}</p>
        ${t.name ? `<div class="policy"><h4>国策「${esc(t.name)}」</h4><ul>${t.lines.map((l) => `<li class="${l.startsWith('代价') ? 'cost' : ''}">${esc(l)}</li>`).join('')}</ul></div>` : '<div class="policy none"><h4>无国策</h4><p>没有国策加成，全凭运筹。</p></div>'}
        ${(GOALS[`${sc.id}:${id}`] ?? []).length ? `<div class="goals"><h4>历史目标</h4><ul>${(GOALS[`${sc.id}:${id}`] ?? []).map((g) => this.goalLine(g)).join('')}</ul></div>` : ''}
        <dl class="facts"><dt>城邑</dt><dd>${cities} 座</dd><dt>疆域</dt><dd>${(share * 100).toFixed(1)}%</dd><dt>兵力</dt><dd>约 ${formatTroops(s.nations[id].troops)}</dd><dt>国库</dt><dd>${Math.round(s.nations[id].gold)} 金</dd>
          <dt>盟友</dt><dd>${pals.map((x) => esc(s.nations[x].name)).join('、') || '无'}</dd><dt>交战</dt><dd class="${foes.length ? 'down' : ''}">${foes.map((x) => esc(s.nations[x].name)).join('、') || '无'}</dd></dl>
        <div class="diff"><span>难度</span><div class="seg">${diffs.map(([k, tt, tip]) => `<button class="${k === this.menuDiff ? 'on' : ''}" data-a="diff" data-id="${k}" title="${tip}">${tt}</button>`).join('')}</div></div>
        <p class="muted small">${diffs.find(([k]) => k === this.menuDiff)![2]}</p>
        <label class="tut-toggle"><input type="checkbox" data-a="tut-toggle" ${tutPref().on ? 'checked' : ''}/> 新手引导<small>开局后一步步教你出兵、守城、宣称</small></label>
        <label class="tut-toggle"><input type="checkbox" data-a="hist-toggle" ${this.menuHist ? 'checked' : ''}/> 史实模式<small>电脑各国不自行开战，照史实年月扩张、灭国，史事到期必发；你执掌的一方不受约束</small></label>
        <button class="go" data-a="start">执掌${esc(d.full)} · 开局</button>
      </aside>`;
  }

  private achGrid() {
    const have = unlockedAch();
    const n = ACHIEVEMENTS.filter((a) => have[a.id]).length;
    const when = (t: number) => { const d = new Date(t); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };
    return `<p class="ach-sum">已得 <b>${n}</b> / ${ACHIEVEMENTS.length}</p>` + ACH_CATS.map((c) => `<section class="ach-cat"><h3>${c}</h3><ul class="ach-grid">${ACHIEVEMENTS.filter((a) => a.cat === c).map((a) => {
      const on = !!have[a.id];
      const veiled = !on && a.hidden;
      return `<li class="ach-item ${on ? 'on' : ''}"><span class="seal">${on ? esc(a.name.slice(0, 1)) : '？'}</span><b>${veiled ? '隐藏成就' : esc(a.name)}</b><small>${veiled ? '达成后揭晓' : esc(a.desc)}</small>${on ? `<em>${when(have[a.id])}</em>` : ''}</li>`;
    }).join('')}</ul></section>`).join('') + '<p class="muted small">成就存在本机浏览器里，跟存档分开；换浏览器或清除浏览器数据会丢。</p>';
  }

  private achPage() {
    return `<div class="ink-veil"></div>${this.backBar('成就', 'title', '六类 · 已达成的盖朱砂印')}<div class="sheet ach-sheet">${this.achGrid()}</div>`;
  }

  private achPop(a: AchDef) {
    this.achQueue.push(a);
    if (this.achEl) return;
    const next = () => {
      const x = this.achQueue.shift();
      if (!x) { this.achEl?.remove(); this.achEl = null; return; }
      if (!this.achEl) { this.achEl = document.createElement('div'); this.achEl.className = 'ach-pop'; document.body.appendChild(this.achEl); }
      this.achEl.innerHTML = `<span class="seal">${esc(x.name.slice(0, 1))}</span><div><small>成就达成</small><b>${esc(x.name)}</b><p>${esc(x.desc)}</p></div>`;
      this.achEl.classList.remove('show'); void this.achEl.offsetWidth; this.achEl.classList.add('show');
      window.setTimeout(next, 3600);
    };
    next();
  }

  private settingsPage() {
    const row = (key: 'music' | 'effects', label: string, tip: string) => {
      const on = this.host.audioPref(key);
      return `<div class="set-row"><div><b>${label}</b><small>${tip}</small></div><button class="toggle ${on ? 'on' : ''}" data-a="audio-pref" data-id="${key}">${on ? '开' : '关'}</button></div>`;
    };
    return `<div class="ink-veil"></div>${this.backBar('设置', 'title')}<div class="sheet">
      ${row('music', '音乐', '开局画面的主题曲与各剧本配乐')}
      ${row('effects', '音效', '宣战、告急、破城、胜败')}
      <div class="set-row"><div><b>告急自动降速</b><small>两座以上城同时被攻打时，速度自动降到 1×</small></div><button class="toggle ${slowPref() ? 'on' : ''}" data-a="slow-pref">${slowPref() ? '开' : '关'}</button></div>
      <div class="set-row"><div><b>提示</b><small>按局势给一句建议，可以逐条关掉</small></div><button class="toggle ${hintPrefs().off ? '' : 'on'}" data-a="hint-pref">${hintPrefs().off ? '关' : '开'}</button></div>
      <p class="muted small">设置存在本机浏览器里。</p></div>`;
  }

  private loadPage() {
    const list = this.host.saves();
    return `<div class="ink-veil"></div>${this.backBar('读取存档', 'title')}<div class="sheet">${list.map(({ slot, meta }) => `<div class="set-row"><div><b>${slot ? `存档${'一二三'[slot - 1]}` : '自动存档'}</b><small>${this.metaLine(meta)}</small></div>${meta ? `<button class="toggle on" data-a="load-slot" data-id="${slot}">读取</button>` : ''}</div>`).join('')}</div>`;
  }

  private howtoPage() {
    return `<div class="ink-veil"></div>${this.backBar('兵法要略', 'title', '怎么玩')}<div class="sheet howto">${this.howto()}</div>`;
  }

  /** 开局后的序幕：剧本、年月与开场形势，点一下进入。 */
  private showPrologue(s: State) {
    const sc = scenarioById(s.scenario);
    const me = s.nations[s.player];
    document.body.classList.add('on-front', 'front-blur', 'in-prologue');
    this.modal.className = 'show front';
    this.modal.innerHTML = `<div class="front-screen prologue" data-a="prologue-go">
      <div class="ink-veil"></div>
      <div class="pro-card">
        <p class="era">${esc(sc.era)} · ${esc(sc.name)}</p>
        <h2>${dateLabel(0)}</h2>
        <p class="open">${esc(sc.opening)}</p>
        <p class="you"><i style="background:${me.color}">${esc(me.name)}</i>你执掌${esc(me.full)}</p>
        ${traitOf(s, s.player).name ? `<p class="pol">国策「${esc(traitOf(s, s.player).name)}」</p>` : ''}
        ${s.goals?.length ? `<p class="pro-goals">${s.goals.map((g) => `<span>${esc(g.title)}</span>`).join('')}</p>` : ''}
        <button class="go">运筹帷幄</button>
      </div></div>`;
  }

  private howto() {
    return `<ul>
      <li><b>开疆：</b>点选与你接壤的城邑，按「进攻」或在地图上<b>右键</b>（手机点「进攻」）出兵。滑杆决定每次投入多少兵力。无主的蛮荒之地随时可以开拓。</li>
      <li><b>防守：</b>敌军攻打你的城邑时，左栏会出现「告急」。点「增援」或<b>右键自己的城邑</b>，按出兵比例派兵驻守；驻军守城比分散在全国更顶用，兵力远胜来敌时还能把攻势压回去。驻军不占兵力上限，平时每城最多驻全国上限的四成（有关隘多五成）；城被攻打时不设单城上限，可把全国兵力调来死守。全国驻军合计不超过兵力上限。驻军可随时撤回。开局头几个月（简单 18 月、普通 9 月）敌军攻打你的城邑推进较慢，可趁机布防。</li>
      <li><b>破城有赏：</b>攻破敌国城邑（蛮荒不算）会缴获钱粮、收编降卒；两个月内接连破城叫「势如破竹」，每层攻城快 15%，最多三层，顶栏会显示。兵力优势越大，城邑下得越快。</li>
      <li><b>自动守土：</b>出兵比例下面可以开「自动守土」并设守土上限（占总兵力的比例）。城邑被攻打时自动派兵驻守，推进最快的先救；敌军加兵时跟着加派，敌军撤走后自动收回驻军。哪座城快守不住时，会突破守土上限动用机动兵力，但总留一成在手。几国同时来犯时不用一个个点增援。</li>
      <li><b>进攻受挫：</b>兵力远逊守军、毫无进展的攻势约两个月后自行撤回，保留六成兵力，不会白白耗光。</li>
      <li><b>界面：</b>左右两栏都能收起（◀ / ▶），把地图让出来。</li>
      <li><b>兵与钱：</b>兵力随时间自动回复，兵力旁会显示回复速度，到上限显示「已满」就不再增长。上限取决于疆域与城池，开拓、攻城、筑城都能提高；钱每月结算，可建城、关隘、市集，也可募兵。养兵越多，开支越大，但养兵开支最多占收入的七成，兵满也不会亏空。</li>
      <li><b>宣战：</b>先对邻国城邑「宣称」（${COST.claim} 金，${CLAIM_MONTHS} 个月），再宣战；师出无名会让国内不稳、诸侯侧目。</li>
      <li><b>和谈：</b>占领敌城会累积战争分数，用分数换割地或赔款；不必灭国。随盟友参战时由盟主主持议和；盟主迟迟不和，可点「单独议和」自己与敌方谈。盟主与敌方议和后，你的战事照旧，议和改由你主持。</li>
      <li><b>恶名与合纵：</b>扩张越快恶名越高，邻国会合纵来伐。点顶栏「恶名」看离合纵还差多少、谁会加入、合纵兵力够不够来伐；合纵之师来伐前会先有风声。归还议和割来、尚未化为本土的城邑可以退回恶名。新得之地 24 个月后才化为本土，吞得太快会生乱。</li>
      <li><b>前线：</b>你与交战国接壤的边界会画成红色 ✕ 连成的战线。</li>
      <li><b>议程：</b>点别国城邑，外交面板会写出它的议程和盯着的城，电脑会优先照议程进攻。</li>
      <li><b>方针：</b>每灭一国可选一年为期的方针：休养生息（兵力回复快三成）、厉兵秣马（攻城快一成半）、怀柔远人（恶名降得快一倍，新地化为本土快半年）。</li>
      <li><b>劝退合纵：</b>恶名面板里列出合纵各国的参战意愿，意愿不高的可以花钱劝退。</li>
      <li><b>地块特性：</b>地图上城名后标·马、·盐、·仓、·都。马场每处攻城 +4%，盐铁每月 +2 金，粮仓每处兵力回复 +8%，名都每月 +1.5 金、守备 +15%；须据有且未被占。</li>
      <li><b>名将：</b>每国有攻、守、内政三类名将，左栏“名将”全数列出。攻将督战攻城更快，水将渡水不受阻；守将坐镇守备更强；内政官派驻城邑每月出金，派到马场、盐铁、粮仓、名都另有加成。默认自动调度，点城邑可亲自派遣。攻将点“排计划”后在地图上依次点城，打下一城就带余部接着打下一城。地图上的朱印标出各将所在。</li>
      <li><b>远征：</b>离本土两程之外，每多一程攻城慢 6%，至多三成。</li>
      <li><b>快捷：</b>按 Q 依次跳到告急城邑；鼠标停在受攻的城邑上可看攻守兵力和预计破城时间。</li>
      <li><b>君位更替：</b>到了史实年份，诸国会换君主或国号，如曹操薨后曹丕嗣位、玄武门之变后李世民即位。</li>
      <li><b>告急降速：</b>两座以上城同时被攻打时自动降到 1×，设置里可以关。</li>
      <li><b>最后通牒：</b>电脑要打你之前，会先要你割一座边城。割了换两年停战，不割就立即开战。</li>
      <li><b>历史目标：</b>每个势力有三条历史目标，左栏「目标」看进度，达成有金钱、稳定、援兵、国力或降恶名的奖励。</li>
      <li><b>国策代价：</b>国策有好处也有代价，比如商鞅变法收入少一成，开局选国时看清楚。</li>
      <li><b>存档与史册：</b>☰ 菜单里有三个手动存档位，开局画面可以读取；史册记下本局触发过的经典战役和史事。</li>
      <li><b>史事：</b>到了史实年份、形势也对得上时，会发生借荆州、窃符救赵这类历史事件。轮到你执掌的一方拍板时，会先问你。</li>
      <li><b>史实模式：</b>选国时可勾选。电脑各国不再自行开战，而是照史实年月扩张、灭国（比如前230年秦灭韩、219年吕蒙取荆州），史事到期必发。你执掌的一方不受约束；史实上要灭你的那一国，会照时间向你宣战，城要它真打下来。</li>
      <li><b>剧本：</b>开局画面可选战国、楚汉、三国、隋末四个剧本，城邑、势力和经典战役各不相同。</li>
      <li><b>胜利：</b>据有天下六成之地，或尽灭其余群雄。到${yearLabel(END_YEAR)}年仍未一统，则以疆域论高下。获胜后可以选「继续征战」，不再计年限，一直打到灭尽所有国家（连同小国）为止。</li>
      <li><b>快捷键：</b>空格暂停，1–5 调速度，方向键选城，回车进攻或增援，Q 跳到告急城邑，Esc 取消选择，滚轮缩放，拖动平移。</li>
    </ul>`;
  }

  // ---------- 主界面 ----------

  enterGame(prologue = false) {
    this.screen = 'game';
    this.clearFront();
    this.modal.className = '';
    this.modal.innerHTML = '';
    this.sig = '';
    this.endShown = false;
    this.eventShown = -1;
    const s = this.host.state();
    if (prologue && s) this.showPrologue(s);
    else if (s && s.month > 0 && !s.ended) this.showRecap(s);
  }

  /** 读档后的前情提要：几行局势摘要，看完再回到棋盘。 */
  private showRecap(s: State) {
    const w = this.host.world;
    const sc = scenarioById(s.scenario);
    const me = s.nations[s.player];
    const share = realmShare(s, w, s.player);
    const cities = s.provs.filter((p) => p.controller === s.player).length;
    const fallen = (s.annals ?? []).filter((a) => a.text.startsWith('灭')).map((a) => a.text.slice(1));
    const foes = [...new Set(warsOf(s, s.player).flatMap((x) => (sideOf(x, s.player) === 'att' ? x.def : x.att)))];
    const th = coalitionThreat(s, s.player);
    const inc = s.attacks.filter((a) => s.provs[a.target].controller === s.player && a.by !== s.player).length;
    const goalsDone = (s.goals ?? []).filter((g) => g.done).length;
    const lines: string[] = [];
    lines.push(`据城 ${cities} 座，疆域 ${(share * 100).toFixed(1)}%，兵力约 ${formatTroops(me.troops)}，国库 ${Math.round(me.gold)} 金。`);
    if (fallen.length) lines.push(`已灭${fallen.length}国：${fallen.join('、')}。`);
    lines.push(foes.length ? `正与${foes.map((x) => s.nations[x].name).join('、')}交战${inc ? `，${inc} 座城正被攻打` : ''}。` : '眼下没有战事。');
    lines.push(`恶名 ${Math.round(me.infamy)}${th.members.length ? `，${th.members.map((x) => s.nations[x].name).join('、')}合纵抗你${th.strong ? '，兵力足以来伐' : ''}` : th.likely.length >= 2 ? '，有国家心怀怨恨，再涨要防合纵' : ''}。`);
    if (s.goals?.length) lines.push(`历史目标完成 ${goalsDone} / ${s.goals.length}${s.goals.find((g) => !g.done) ? `，下一个：${s.goals.find((g) => !g.done)!.title}` : ''}。`);
    if (s.doctrine && s.month < s.doctrine.until) lines.push(`方针「${DOCTRINES[s.doctrine.key].name}」到${dateLabel(s.doctrine.until)}。`);
    document.body.classList.add('on-front', 'front-blur', 'in-prologue');
    this.modal.className = 'show front';
    this.modal.innerHTML = `<div class="front-screen prologue" data-a="prologue-go">
      <div class="ink-veil"></div>
      <div class="pro-card">
        <p class="era">${esc(sc.era)} · ${esc(sc.name)} · 前情</p>
        <h2>${dateLabel(s.month)}</h2>
        <p class="you"><i style="background:${me.color}">${esc(me.name)}</i>你执掌${esc(me.full)}</p>
        <ul class="recap">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <button class="go">接着运筹</button>
      </div></div>`;
  }

  /** 每帧调用：数值类文字直接更新，面板结构只在关键状态变化时重建。 */
  frame() {
    const s = this.host.state();
    if (!s || this.screen !== 'game') return;
    const me = s.nations[s.player];
    const sel = this.host.selected;
    this.tutTick(s);
    {
      const hit = new Set(s.attacks.filter((a) => a.by !== s.player && s.provs[a.target].controller === s.player).map((a) => a.target)).size;
      if (hit >= 2 && this.lastHit < 2 && this.host.speed > 1 && slowPref()) { this.host.setSpeed(1); this.toast(`${hit} 座城同时告急，已降到 1×。`); }
      this.lastHit = hit;
    }
    const sig = [this.tut, s.goals?.filter((g) => g.done).length ?? 0, sel, s.mapVersion, s.month, s.events.length, s.attacks.filter((a) => a.by === s.player).length, s.wars.length,
      s.claims.length, s.alliances.length, Math.floor(me.gold / 5), this.host.speed, this.peaceWar, this.panelOpen, this.leftOpen, s.ended ? 1 : 0,
      this.threats(s).map((a) => a.id).join(','), sel >= 0 ? Math.round(s.provs[sel].guard / 100) : 0, JSON.stringify(s.posts ?? {}), JSON.stringify(s.pinned ?? {}), JSON.stringify(s.plans ?? {}), JSON.stringify(this.planning)].join('|');
    if (sig !== this.sig) { this.sig = sig; this.render(s); }
    this.live();
    for (const a of trackAchievements(s, this.host.world)) this.achPop(a);
    // 读档前情、开局序幕盖着时先不弹事件，等玩家点开再弹，免得把前情页顶掉、留下模糊的地图（#15）
    if (s.events.length && s.events[0].id !== this.eventShown && !this.peaceWar && !this.frontCardUp) this.showEvent(s, s.events[0]);
    if (s.ended && !this.endShown) this.showEnd(s);
  }

  private live() {
    const s = this.host.state();
    if (!s) return;
    const me = s.nations[s.player];
    const cap = troopCap(s, this.host.world, s.player);
    const set = (id: string, v: string) => { const el = document.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
    set('v-troops', `${formatTroops(me.troops)} / ${formatTroops(cap)}`);
    const rg = troopRegen(s, this.host.world, s.player) * TICKS_PER_MONTH;
    set('v-regen', rg > 0 ? `+${formatTroops(Math.max(1, rg))}/月` : '已满');
    document.getElementById('v-regen')?.classList.toggle('full', rg <= 0);
    const bar = document.getElementById('troop-bar');
    if (bar) bar.style.width = `${Math.min(100, (me.troops / Math.max(1, cap)) * 100)}%`;
    const send = Math.floor(me.troops * this.host.ratio);
    set('v-send', formatTroops(send));
    set('v-send2', formatTroops(send));
    set('v-send3', formatTroops(send));
    set('v-ratio', `${Math.round(this.host.ratio * 100)}%`);
    set('v-defr', `${Math.round(this.host.defendRatio * 100)}%`);
    set('v-guards', formatTroops(guardTotal(s, s.player)));
    for (const a of s.attacks) if (a.by === s.player) {
      const rv = rivalsOf(s, a);
      const gn = generalOf(s, { kind: 'atk', id: a.id });
      set(`atk-${a.id}`, `${gn ? `${gn.nm}督战 · ` : ''}${formatTroops(a.troops)} · ${Math.floor(a.progress * 100)}%${etaText(a)}${rv.length ? ` · 与${rv.map((o) => s.nations[o.by].name).join('、')}交锋` : (a.stall ?? 0) > 15 ? ' · 受挫，将撤回' : a.troops < defenseOf(s, this.host.world, a.target) * 0.5 ? ' · 敌军势大，正被压回' : ''}`);
    }
    for (const a of this.threats(s)) {
      const g = s.provs[a.target].guard;
      const auto = (s.defendRatio ?? 0) > 0;
      const gn = generalOf(s, { kind: 'prov', p: a.target });
      const text = `${formatTroops(a.troops)} · ${Math.floor(a.progress * 100)}%${etaText(a)}${gn ? ` · ${gn.nm}坐镇` : ''}${g > 0 ? ` · ${auto ? '守土已派' : '驻'} ${formatTroops(g)}` : auto ? ' · 守土待派' : ''}`;
      set(`thr-${a.id}`, text); set(`inc-${a.id}`, text); // 左栏告急与城邑面板各一处
    }
    const sel = this.host.selected;
    if (sel >= 0) { set('v-guard', s.provs[sel].controller === s.player ? `${formatTroops(s.provs[sel].guard)} / ${formatTroops(guardCap(s, this.host.world, sel))}` : formatTroops(s.provs[sel].guard)); set('v-def', `约 ${formatTroops(defenseOf(s, this.host.world, sel))}`); }
  }

  private render(s: State) {
    const w = this.host.world;
    const me = s.nations[s.player];
    const income = monthlyIncome(s, s.player);
    const share = realmShare(s, w, s.player);
    const speeds = ['⏸', '1×', '2×', '3×', '4×', '5×'];
    const top = `<div class="topbar">
      <div class="me">${chip(me.color)}<b>${me.full}</b></div>
      <div class="stat troops" title="兵力 / 上限。兵力随时间自动回复，旁边是每月回复量，半满时最快，越接近上限越慢，满了就停。开拓疆土、攻占城邑、筑城都能提高上限。派去驻守的兵不占这个上限。"><span>兵</span><b id="v-troops"></b><small id="v-regen" class="up"></small><i class="bar"><i id="troop-bar"></i></i></div>
      <div class="stat" title="国库与每月收支（含养兵开支；养兵最多占收入七成）"><span>金</span><b>${fmt(me.gold)}</b><small class="${income >= 0 ? 'up' : 'down'}">${income >= 0 ? '+' : ''}${income.toFixed(1)}/月</small></div>
      ${momentumOf(s, s.player) ? `<div class="stat good" title="两个月内接连攻破敌城：攻城推进加快。${Math.max(0, me.momentumUntil - s.month)} 个月内不再破城就会散去。"><span>势如破竹</span><b>+${Math.round(momentumOf(s, s.player) * MOMENTUM_STEP * 100)}%</b></div>` : ''}
      ${traitOf(s, s.player).name ? `<button class="stat link" data-a="trait" data-id="${s.player}" title="点击查看国策「${esc(traitOf(s, s.player).name)}」"><span>国策</span><b>${esc(traitOf(s, s.player).name)}</b></button>` : ''}
      <div class="stat ${me.stability < 35 ? 'warn' : ''}" title="稳定度影响收入与兵力回复；过低会生叛乱。扩张过度（${Math.round(overextension(s, s.player))}%）会拉低稳定。"><span>稳</span><b>${Math.round(me.stability)}</b></div>
      <button class="stat link ${me.infamy >= COALITION_FORM ? 'warn' : ''}" data-a="infamy" title="点击查看恶名与合纵形势"><span>恶名</span><b>${Math.round(me.infamy)}</b>${coalitionThreat(s, s.player).members.length ? `<small class="down">合纵 ${coalitionThreat(s, s.player).members.length} 国</small>` : me.infamy < COALITION_FORM ? `<small>距合纵 ${Math.ceil(COALITION_FORM - me.infamy)}</small>` : ''}</button>
      ${s.endless
        ? `<div class="stat" title="继续征战中：灭尽其余各国方告终局"><span>疆域</span><b>${(share * 100).toFixed(1)}%</b></div><div class="stat warn" title="${remainingRivals(s).map((id) => esc(s.nations[id].full)).join('、')}"><span>余国</span><b>${remainingRivals(s).length}</b></div>`
        : `<div class="stat" title="据有天下 ${Math.round(WIN_SHARE * 100)}% 之地即一统"><span>疆域</span><b>${(share * 100).toFixed(1)}%</b><i class="bar"><i style="width:${Math.min(100, (share / WIN_SHARE) * 100)}%"></i></i></div>`}
      ${s.ended ? `<button class="stat link good" data-a="end-review" title="重新打开结局：本局年表与史实对照"><span>结局</span><b>回顾</b></button>` : ''}
      <div class="date"${s.historical ? ' title="史实模式：电脑各国照史实进程扩张"' : ''}><b>${dateLabel(s.endless ? s.month : Math.min(s.month, totalMonths() - 1))}</b>${s.historical ? '<small class="hist-tag">史实</small>' : ''}</div>
      <div class="speed">${speeds.map((t, i) => `<button class="${this.host.speed === i ? 'on' : ''}" data-a="speed" data-id="${i}">${t}</button>`).join('')}</div>
      <button class="btn ghost" data-a="menu" title="存档与菜单">☰</button>
    </div>`;

    const army = `<div class="army card">
      <label>出兵比例 <b id="v-ratio"></b> · 每次出兵 <b id="v-send"></b></label>
      <input id="ratio" type="range" min="5" max="100" step="5" value="${Math.round(this.host.ratio * 100)}" />
      <button class="btn" data-a="recruit" ${me.gold < RECRUIT_COST ? 'disabled' : ''} title="花 ${RECRUIT_COST} 金立即补充兵力">募兵 · ${RECRUIT_COST} 金</button>
      <div class="autodef ${this.host.defendOn ? 'on' : ''}">
        <label title="开启后，城邑被攻打时自动派兵驻守，推进最快的先救；敌军加兵时跟着加派，敌军撤走后自动收回驻军。全国驻军平时不超过总兵力（机动兵力加驻军）的这个比例；哪座城快守不住时会突破这个比例，但机动兵力总留一成。">
          <button class="btn tiny ${this.host.defendOn ? 'primary' : ''}" data-a="auto-def">自动守土 · ${this.host.defendOn ? '开' : '关'}</button>
          守土上限 <b id="v-defr"></b> · 现驻 <b id="v-guards"></b></label>
        <input id="defr" type="range" min="10" max="90" step="5" value="${Math.round(this.host.defendRatio * 100)}" ${this.host.defendOn ? '' : 'disabled'} />
      </div>
    </div>`;

    const goals = s.goals?.length ? `<div class="card goals"><h3 title="这个剧本的历史目标，达成后一次性奖励">目标 <small class="muted">${s.goals.filter((g) => g.done).length}/${s.goals.length}</small></h3><ul>${s.goals.map((g) => this.goalLine(g, goalProgress(s, w, g), g.done)).join('')}</ul></div>` : '';
    const tech = `<div class="card tech"><h3 title="花金钱升级本国国力，每项最多 ${TECH_MAX} 级，越往上越贵。">国力</h3>${TECH_IDS.map((t) => {
      const lv = techLevel(s, s.player, t), full = lv >= TECH_MAX, cost = techCost(s, s.player, t);
      return `<div class="row"><b>${TECH[t].name}</b><small class="lv">${lv}/${TECH_MAX}</small><small class="muted">${TECH[t].what} +${Math.round(TECH[t].step * lv * 100)}%</small>
        <button class="btn tiny" data-a="tech" data-id="${t}" ${full || me.gold < cost ? 'disabled' : ''} title="${full ? '已满级' : `升到 ${lv + 1} 级：${TECH[t].what} +${Math.round(TECH[t].step * (lv + 1) * 100)}%`}">${full ? '满级' : `升级 · ${cost} 金`}</button></div>`;
    }).join('')}</div>`;

    const gensHtml = this.gensCard(s);

    const myAttacks = s.attacks.filter((a) => a.by === s.player);
    const attacks = myAttacks.length ? `<div class="card"><h3>进军中</h3>${myAttacks.map((a) => `<div class="row">
      <button class="link" data-a="goto" data-id="${a.target}">${esc(w.provs[a.target].name)}</button><span class="mono" id="atk-${a.id}"></span>
      <button class="btn tiny" data-a="retreat" data-id="${a.id}" title="撤回，保留七成半兵力">撤军</button></div>`).join('')}</div>` : '';

    const wars = warsOf(s, s.player);
    const warsHtml = wars.length ? `<div class="card"><h3>战事</h3>${wars.map((war) => {
      const side = sideOf(war, s.player)!;
      const other = side === 'att' ? 'def' : 'att';
      const score = warScore(s, war, side);
      const lead = war[side][0] === s.player;
      return `<div class="war"><div class="row"><b>${esc(war.name)}</b><span class="score ${score > 0 ? 'up' : score < 0 ? 'down' : ''}">${score > 0 ? '+' : ''}${score}</span></div>
        <div class="sides">${war[side].map((id) => chip(s.nations[id].color) + nm(s, id)).join(' ')} <span class="vs">对</span> ${war[other].map((id) => chip(s.nations[id].color) + nm(s, id)).join(' ')}</div>
        ${this.inviteRow(s, war)}
        ${lead ? `<button class="btn tiny" data-a="peace" data-id="${war.id}">议和</button>` : `<small class="muted">由${nameOf(s, war[side][0])}主持议和</small> <button class="btn tiny" data-a="peace-split" data-id="${war.id}" title="不等盟主，自己与敌方谈和；盟主那边照旧开战">单独议和</button>`}</div>`;
    }).join('')}</div>` : '';

    const threats = this.threats(s);
    const threatHtml = threats.length ? `<div class="card alarm"><h3>告急 · 敌军来犯</h3>${threats.map((a) => `<div class="row">
      <button class="link" data-a="goto" data-id="${a.target}">${esc(w.provs[a.target].name)}</button>${chip(s.nations[a.by].color)}<span class="mono" id="thr-${a.id}"></span>
      <button class="btn tiny primary" data-a="reinforce" data-id="${a.target}" title="按出兵比例派兵驻守此城">增援</button></div>`).join('')}
      <small class="muted">增援的兵会留下驻守；右键自己的城邑也能增援。${graceLeft(s) ? `开局头几个月敌军攻势较缓（还剩 ${graceLeft(s)} 月），趁早布防。` : ''}</small></div>` : '';

    const recent = s.log.slice(-6).reverse().map((l) => `<li class="k-${l.kind}"><span>${dateLabel(l.month).replace(/年.*/, '年')}</span>${esc(l.text)}</li>`).join('');

    const keep = ['aside.left', '.log ul'];
    if (this.host.selected === this.scrollSel) keep.push('aside.right');
    this.scrollSel = this.host.selected;
    keepScroll(this.hud, keep, () => this.hud.innerHTML = `${top}${this.hintBar(s)}
      ${this.leftOpen
        ? `<aside class="left"><button class="fold" data-a="fold-left" title="收起左栏">◀ 收起</button>${threatHtml}${army}${attacks}${gensHtml}${warsHtml}${goals}${tech}<div class="card log"><h3>纪事</h3><ul>${recent}</ul></div></aside>`
        : `<button class="tab left ${threats.length ? 'alarm' : ''}" data-a="fold-left" title="展开左栏">${threats.length ? `告急 ${threats.length}` : '军务'} ▶</button>`}
      ${this.host.selected >= 0 && this.panelOpen ? `<aside class="right">${this.provPanel(s, this.host.selected)}</aside>` : ''}
      ${this.host.selected >= 0 && !this.panelOpen ? `<button class="tab right" data-a="fold-right" title="展开城邑面板">◀ ${esc(w.provs[this.host.selected].name)}</button>` : ''}
      ${this.host.selected < 0 ? '<div class="hint">点选城邑查看详情；右键邻近城邑出兵，右键自己的城邑增援；也可用方向键选城、回车出兵</div>' : ''}`);
    if (this.peaceWar !== null) this.renderPeace(s);
  }

  private provPanel(s: State, p: number) {
    const w = this.host.world;
    const g = w.provs[p];
    const pr = s.provs[p];
    const owner = pr.owner ? s.nations[pr.owner] : null;
    const ctrl = pr.controller ? s.nations[pr.controller] : null;
    const isMine = pr.owner === s.player;
    const occupied = pr.owner && pr.controller !== pr.owner;
    const parts: string[] = [];
    parts.push(`<div class="phead">${owner ? chip(owner.color) : chip('var(--c-wild)')}<h2>${esc(g.name)}</h2>
      <button class="btn ghost tiny close" data-a="fold-right" title="收起面板，保持选中">▶</button><button class="btn ghost tiny close" data-a="close" title="取消选择">✕</button></div>
      <div class="ptags"><span>${owner ? owner.full : '蛮荒之地'}${owner && owner.capital === p ? ' · 都城' : ''}</span>
      ${occupied ? `<span class="tag bad">为${ctrl ? ctrl.full : '?'}所占</span>` : ''}
      ${pr.owner && !pr.core ? '<span class="tag">新附</span>' : ''}
      ${passOf(w, p) ? `<span class="tag" title="天险关隘：守备另加${Math.round((PASS_MULT - 1) * 10)}成">天险 · ${esc(passOf(w, p)!)}</span>` : ''}</div>`);
    if (featureOf(s, p)) parts.push(`<p class="feat-line"><b>${esc(FEATURES[featureOf(s, p)!].name)}</b>${esc(FEATURES[featureOf(s, p)!].what)}（据有且未被占时生效）</p>`);
    if (pr.owner === s.player) parts.push(traitLine(s, s.player));
    const blds = (['city', 'fort', 'market'] as Building[]).filter((b) => pr[b]).map((b) => ({ city: '城池', fort: '关隘', market: '市集' })[b]);
    parts.push(`<dl class="facts"><dt>发展</dt><dd>${pr.dev}</dd><dt>地形</dt><dd>${terrainName(g.rough)}</dd>
      <dt>守备</dt><dd id="v-def">约 ${formatTroops(defenseOf(s, w, p))}</dd><dt>建筑</dt><dd>${blds.join('、') || '无'}</dd>
      ${pr.guard > 0 || pr.controller === s.player ? `<dt>驻军</dt><dd id="v-guard" title="驻军 / 此城可驻上限。驻军不占兵力上限，但全国驻军合计不超过兵力上限。">${pr.controller === s.player ? `${formatTroops(pr.guard)} / ${formatTroops(guardCap(s, w, p))}` : formatTroops(pr.guard)}</dd>` : ''}</dl>`);
    const battle = BATTLES[g.id];
    if (battle) {
      const bs = battleState(s, g.id);
      const tag = bs === 'past' ? '<b>古战场</b> ' : bs === 'future' ? `<small class="muted">（此战发生在${yearLabel(battleYear(battle)!)}年，届时在此交战才会重演）</small><br>` : '';
      parts.push(`<blockquote class="battle ${bs}">⚔ ${tag}${esc(battle)}</blockquote>`);
    }

    // 军事
    const ca = canAttack(s, w, s.player, p);
    const mine = s.attacks.find((a) => a.by === s.player && a.target === p);
    if (ca.ok) {
      const cw = crossingOf(s, w, s.player, p);
      if (cw) {
        const nv = traitOf(s, s.player).naval;
        const what = cw === 1 ? '渡大江大河' : '渡河';
        const eff = nv ? (nv > 1 ? `水军渡水，推进快${Math.round((nv - 1) * 10)}成` : '水军渡水，不受阻隔') : `推进慢${Math.round((1 - WATER_MULT[cw]) * 10)}成`;
        parts.push(`<p class="muted small">${what}进攻：${eff}</p>`);
      }
      const hops = supplyHops(s, w, s.player, p);
      if (hops < 999 && hops > SUPPLY_FREE) parts.push(`<p class="muted small">远征：离本土 ${hops} 程，推进慢${Math.round((1 - supplyMult(s, w, s.player, p)) * 100)}%</p>`);
      parts.push(`<button class="btn primary wide" data-a="attack" data-id="${p}">进攻 · 出兵 <span id="v-send2">${formatTroops(s.nations[s.player].troops * this.host.ratio)}</span></button>`);
    }
    else if (!isMine || occupied) parts.push(`<p class="muted small">无法进攻：${ca.why}</p>`);
    if (mine) parts.push(`<button class="btn wide" data-a="retreat" data-id="${mine.id}">撤军</button>`);
    const myGens = generalsOf(s, s.player).filter((x) => roleOf(x) !== 'gov');
    if (myGens.length && (mine || pr.controller === s.player)) {
      const post = mine ? { kind: 'atk' as const, id: mine.id } : { kind: 'prov' as const, p };
      const here = generalOf(s, post);
      parts.push(`<div class="gen-pick"><small class="muted">${here ? `${esc(here.nm)}${mine ? '督战' : '坐镇'}于此` : mine ? '派将督战：' : '派将坐镇：'}</small>${myGens.filter((g) => g.id !== here?.id).map((g) =>
        `<button class="btn tiny" data-a="gen-post" data-id="${g.id}|${mine ? `a${mine.id}` : `p${p}`}" title="${esc(g.bio)}">${esc(g.nm)} · ${GENERAL_KIND[g.kind]}</button>`).join('')}${here ? `<button class="btn tiny" data-a="gen-recall" data-id="${here.id}">召回${esc(here.nm)}</button>` : ''}</div>`);
    }
    const myGov = generalsOf(s, s.player).filter((x) => roleOf(x) === 'gov');
    if (myGov.length && pr.owner === s.player && pr.controller === s.player) {
      const here = generalOf(s, { kind: 'gov', p });
      parts.push(`<div class="gen-pick gov"><small class="muted">${here ? `${esc(here.nm)}派驻于此：${govText(govYield(s, here, p))}` : '派内政官：'}</small>${myGov.filter((g) => g.id !== here?.id).map((g) =>
        `<button class="btn tiny" data-a="gen-post" data-id="${g.id}|g${p}" title="${esc(g.bio)}：在此${govText(govYield(s, g, p))}">${esc(g.nm)} · ${govText(govYield(s, g, p)).replace(' 金/月', '金')}</button>`).join('')}${here ? `<button class="btn tiny" data-a="gen-recall" data-id="${here.id}">召回${esc(here.nm)}</button>` : ''}</div>`);
    }
    if (this.planning && pr.controller !== s.player) {
      const d = this.planning.draft, i = d.indexOf(p);
      parts.push(`<button class="btn wide" data-a="plan-tap" data-id="${p}">${i >= 0 ? `从计划中去掉（第 ${i + 1} 站）` : `加入计划（第 ${d.length + 1} 站）`}</button>`);
    }
    if (pr.controller === s.player) {
      const inc = incomingAttacks(s, p);
      if (inc.length) parts.push(`<div class="alarm-box"><b>敌军来犯</b>${inc.map((a) => `<div class="row">${chip(s.nations[a.by].color)}${nm(s, a.by)}<span class="mono" id="inc-${a.id}"></span></div>`).join('')}</div>`);
      parts.push(`<button class="btn ${inc.length ? 'primary' : ''} wide" data-a="reinforce" data-id="${p}" title="把兵派到这座城驻守；驻军守城比分散在全国更顶用">增援 · 派兵 <span id="v-send3">${formatTroops(s.nations[s.player].troops * this.host.ratio)}</span></button>`);
      if (pr.guard > 0) parts.push(`<button class="btn wide" data-a="recall" data-id="${p}" title="${inc.length ? '受攻时撤出折损两成' : '全数撤回'}">撤回驻军</button>`);
      if (returnable(s, this.host.world, p)) parts.push(`<button class="btn wide" data-a="return-city" data-id="${p}" title="归还议和割来、尚未化为本土的城邑：退回当初所涨的恶名，原主好感大增">归还${nm(s, pr.prev!)} · 恶名 -${Math.round(Math.min(s.nations[s.player].infamy, pr.dev * 3))}</button>`);
    }

    // 建设
    if (isMine && pr.controller === s.player) {
      const me = s.nations[s.player];
      const opts: [Building, string, string][] = [['city', '筑城', '兵力上限 +500，发展 +1'], ['fort', '修关隘', '此城守备 ×1.75'], ['market', '开市集', '每月收入增加']];
      parts.push(`<h3>营建</h3><div class="build">${opts.map(([b, t, tip]) => {
        const cost = buildCost(s, s.player, b);
        return pr[b] ? `<button class="btn" disabled>${t} · 已建</button>` : `<button class="btn" data-a="build" data-id="${b}" title="${tip}" ${me.gold < cost ? 'disabled' : ''}>${t} · ${cost} 金<small>${tip}</small></button>`;
      }).join('')}</div>`);
    }

    // 外交
    if (owner && owner.id !== s.player && owner.alive) parts.push(this.diploBlock(s, owner.id, p));
    return parts.join('');
  }

  /** 历史目标的一行：标题、要取的城邑或疆域进度、奖励。 */
  private goalLine(g: GoalDef, prog?: { have: number; need: number; done: boolean }, done = false) {
    const w = this.host.world;
    const what = g.take ? `取${g.take.map((id) => { const i = w.byId.get(id); return i === undefined ? id : w.provs[i].name; }).join('、')}` : `疆域达 ${Math.round((g.share ?? 0) * 100)}%`;
    const pr = prog && !done ? (g.take ? ` <small class="muted">${prog.have}/${prog.need}</small>` : ` <small class="muted">${(prog.have * 100).toFixed(1)}%</small>`) : '';
    return `<li class="${done ? 'done' : ''}"><b>${done ? '✓ ' : ''}${esc(g.title)}</b><span>${esc(what)}${pr}</span><small class="reward">奖励：${esc(rewardText(g.reward))}</small></li>`;
  }

  /** 情境提示：根据眼下局势给一句建议，可以逐条关掉，也可以在设置里全关。 */
  private hintFor(s: State): { id: string; text: string } | null {
    const pref = hintPrefs();
    if (pref.off) return null;
    const me = s.nations[s.player];
    const mine = s.attacks.some((a) => a.by === s.player);
    const wars = warsOf(s, s.player);
    const list: [string, boolean, string][] = [
      ['expand', s.month < 6 && !mine && !wars.length, '点选与你接壤的城邑，按「进攻」或在地图上右键出兵。无主的蛮荒之地随时可以开拓。'],
      ['threat', this.threats(s).length > 0 && !this.host.defendOn, '敌军来犯。打开左栏的「自动守土」，被攻的城邑会自动派兵驻守。'],
      ['ally', wars.some((w) => alliesOf(s, s.player).some((a) => !w.att.includes(a) && !w.def.includes(a) && !(w.invited ?? []).includes(a))), '你的盟友不会自行参战，可以在左栏「战事」里请他们出兵。'],
      ['claim', !wars.length && s.month >= 4 && !s.claims.some((c) => c.by === s.player), '想打邻国，先对它的城邑「宣称」，几个月后宣战就名正言顺，不涨恶名，也不掉稳定。'],
      ['infamy', me.infamy >= 40, `恶名已到 ${Math.round(me.infamy)}，到 ${COALITION_FORM} 邻国会结成合纵。点顶栏「恶名」看形势，归还新得的城邑可以降恶名。`],
      ['stab', me.stability < 35, '稳定太低会生民变。少打师出无名的仗，扩张慢一点，稳定会回升。'],
      ['tech', me.gold >= 250 && TECH_IDS.every((t) => techLevel(s, s.player, t) === 0), '国库有余，可以在左栏「国力」里升级军械、屯田等。'],
    ];
    const hit = list.find(([id, on]) => on && !pref.seen.includes(id));
    return hit ? { id: hit[0], text: hit[2] } : null;
  }

  /** 新手引导：一步步教，做到了自动进下一步；说明性的步骤点“下一步”。 */
  private tutSteps(s: State): { text: string; done?: () => boolean }[] {
    const me = s.player;
    const owned = () => s.provs.filter((p) => p.owner === me).length;
    const sel = this.host.selected;
    return [
      { text: '这是你的国家。先点选一座与你接壤的城邑，最好是无主的蛮荒之地，好打。', done: () => sel >= 0 && s.provs[sel].controller !== me && canAttack(s, this.host.world, me, sel).ok },
      { text: '按右边的「进攻」出兵（电脑上也可以右键，或选中后按回车）。左栏的出兵比例决定每次投入几成兵力。', done: () => s.attacks.some((a) => a.by === me) },
      { text: '开局是暂停的。按数字键 1–5，或点顶栏的速度，让时间走起来。', done: () => this.host.speed > 0 },
      { text: '进军条走满就攻下这座城，疆域和兵力上限都会跟着涨。等它拿下来。', done: () => owned() > this.tutBase },
      { text: '敌军来犯时左栏会出现「告急」。「自动守土」已经开着，会自动派兵去守被攻的城。' },
      { text: '想打邻国，先选它的一座城按「宣称」，几个月后再宣战，就不涨恶名、不掉稳定。试着宣称一座。', done: () => s.claims.some((c) => c.by === me) },
      { text: '钱可以在城邑面板里营建城池、市集，也可以在左栏「国力」里升级。左栏「目标」是这个剧本的历史目标，达成有奖励。' },
      { text: '顶栏「恶名」点开能看合纵形势，☰ 菜单里有存档和史册。引导到此结束，祝你一统天下。' },
    ];
  }

  private tutBar(s: State) {
    const steps = this.tutSteps(s);
    const st = steps[this.tut];
    if (!st) return '';
    const last = this.tut === steps.length - 1;
    return `<div class="hintbar tut"><b>引导 ${this.tut + 1}/${steps.length}</b><span>${esc(st.text)}</span>${st.done ? '' : `<button class="btn tiny primary" data-a="tut-next">${last ? '完成' : '下一步'}</button>`}<button class="btn tiny ghost" data-a="tut-skip">${last ? '' : '跳过引导'}</button></div>`.replace('<button class="btn tiny ghost" data-a="tut-skip"></button>', '');
  }

  /** 每帧检查引导当前一步是否已做到。 */
  private tutTick(s: State) {
    if (this.tut < 0) return;
    const st = this.tutSteps(s)[this.tut];
    if (st?.done?.()) this.tutAdvance(s);
  }

  private tutAdvance(s: State) {
    this.tut++;
    if (this.tut === 3) this.tutBase = s.provs.filter((p) => p.owner === s.player).length;
    if (this.tut >= this.tutSteps(s).length) { this.tut = -1; storeTut({ on: false, done: true }); }
    this.sig = '';
  }

  private hintBar(s: State) {
    if (this.planning) return this.planBar(s);
    if (this.tut >= 0) return this.tutBar(s);
    const h = this.hintFor(s);
    if (!h) return '';
    return `<div class="hintbar"><b>提示</b><span>${esc(h.text)}</span><button class="btn tiny" data-a="hint-ok" data-id="${h.id}">知道了</button><button class="btn tiny ghost" data-a="hint-off">不再提示</button></div>`;
  }

  /** 恶名与合纵：数值、门槛、谁会合纵、怎么降。 */
  private showInfamy(s: State) {
    const me = s.nations[s.player];
    const inf = me.infamy;
    const th = coalitionThreat(s, s.player);
    const months = (to: number) => Math.max(0, Math.ceil((inf - to) / INFAMY_DECAY));
    const people = (ids: string[]) => ids.map((m) => `${chip(s.nations[m].color)}${nm(s, m)}`).join('、');
    const ret = s.provs.map((_, i) => i).filter((i) => returnable(s, this.host.world, i));
    const w = this.host.world;
    const buy = th.members.length ? `<div class="bribes"><h3>逐个劝退</h3>${th.members.map((m) => {
      const r = coalitionResolve(s, w, s.player, m);
      const cost = bribeCost(s, w, s.player, m);
      const can = r <= BRIBE_RESOLVE_MAX;
      return `<div class="row">${chip(s.nations[m].color)}${nm(s, m)}<small class="muted">参战意愿 ${r}${can ? '' : '，恨你入骨'}</small>${can ? `<button class="btn tiny" data-a="bribe" data-id="${m}" ${me.gold < cost ? 'disabled' : ''} title="退出合纵，两年内不再加入；正交战的就此罢兵">劝退 · ${cost} 金</button>` : ''}</div>`;
    }).join('')}<p class="muted small">意愿 ${BRIBE_RESOLVE_MAX} 以下的可以花钱劝退：退出合纵、两年内不再加入，正与你交战的就此罢兵停战。越恨你、兵越多、与你接壤的越坚决。</p></div>` : '';
    const situation = th.members.length
      ? `<p><b>合纵抗你：</b>${people(th.members)}。</p><p>合纵兵力约 ${formatTroops(th.ours)}，你方（盟友算一半）约 ${formatTroops(th.theirs)}。${th.strong ? `<b class="down">兵力足以来伐</b>，恶名到 ${COALITION_STRIKE} 就会动手。` : `兵力不及你方九成，眼下不敢来伐。`}恶名降到 ${COALITION_BREAK} 以下合纵自散，约需 ${months(COALITION_BREAK)} 个月。</p>`
      : th.likely.length >= 2 ? `<p>恶名到 ${COALITION_FORM} 时，这些对你心怀怨恨的国家会结成合纵：${people(th.likely)}。</p>`
      : `<p>眼下没有足够多的国家恨你到要合纵（要两国以上对你好感在 -25 以下）。</p>`;
    this.modal.className = 'show';
    keepScroll(this.modal, ['.dialog.infamy'], () => this.modal.innerHTML = `<div class="dialog infamy"><h2>恶名与合纵</h2>
      <div class="meter"><i style="width:${Math.min(100, inf)}%"></i><em style="left:${COALITION_BREAK}%">${COALITION_BREAK} 合纵散</em><em style="left:${COALITION_FORM}%">${COALITION_FORM} 结合纵</em><em style="left:${COALITION_STRIKE}%">${COALITION_STRIKE} 来伐</em></div>
      <p>恶名 <b>${Math.round(inf)}</b>，每月自然降 ${INFAMY_DECAY}。攻城夺地会涨恶名，有宣称的减半；国策也会影响。</p>
      ${situation}
      ${buy}
      <h3>怎么降恶名</h3>
      <ul><li>不急着扩张，等它自然下降。</li><li>先宣称再开战，夺城所涨恶名减半。</li><li>给怨恨你的国家赠礼，好感回到 -25 以上就不会加入合纵。</li><li>归还议和割来、尚未化为本土的城邑，退回当初所涨的恶名。</li></ul>
      ${ret.length ? `<div class="returns">${ret.map((i) => `<div class="row">${esc(w.provs[i].name)}<small class="muted">归还${nm(s, s.provs[i].prev!)} · 恶名 -${Math.round(Math.min(inf, s.provs[i].dev * 3))}</small><button class="btn tiny" data-a="return-city" data-id="${i}">归还</button></div>`).join('')}</div>` : '<p class="muted small">眼下没有可以归还的城邑。</p>'}
      <div class="actions"><button class="btn primary" data-a="close-modal">好</button></div></div>`);
  }

  /** 史册：触发过的经典战役，按时间先后。 */
  /** 经典战役：本局的实际结果与史实分开写。 */
  private battleLines(s: State, prov: number, month: number, by: string, from: string | null) {
    const g = this.host.world.provs[prov];
    const who = by && s.nations[by] ? s.nations[by].full : '';
    const was = from && s.nations[from] && from !== by ? `从${s.nations[from].full}手中` : '';
    const mine = who ? `${month >= 0 ? `${dateLabel(month)}，` : ''}${who}${was}攻占${g.name}。` : `${g.name}易手。`;
    return `<p class="game-line"><b>本局</b>${esc(mine)}</p><blockquote class="battle"><b>史实</b>${esc(BATTLES[g.id] ?? '')}</blockquote>`;
  }

  private showChronicle(s: State) {
    const w = this.host.world;
    const rows: { prov: number; month: number; by: string; from?: string | null }[] = (s.chronicle ?? s.battlesSeen.map((p) => ({ prov: p, month: -1, by: s.provs[p].controller ?? '' })));
    const items = rows.map((r) => {
      const g = w.provs[r.prov];
      const text = BATTLES[g.id] ?? '';
      const [title] = text.split('（');
      return `<li><div class="row"><b>${esc(title)}</b><small class="muted">${esc(g.name)}</small></div>${this.battleLines(s, r.prov, r.month, r.by, r.from ?? null)}</li>`;
    }).join('');
    const total = Object.keys(BATTLES).length;
    const hist = historySeen(s);
    this.modal.className = 'show';
    this.modal.innerHTML = `<div class="dialog chronicle"><h2>史册</h2><p class="muted small">本局已见 ${rows.length} / ${total} 处经典战役。攻下古战场所在城邑，或到了战役年份在那里交战易手，就会记入史册。</p>
      ${items ? `<ol>${items}</ol>` : '<p>还没有记入史册的战役。</p>'}
      <h3>史事</h3><p class="muted small">本局已发生 ${hist.length} / ${historyTotal(s.scenario)} 件史事。到了史实年份、形势也对得上时才会发生。</p>
      ${hist.length ? `<ol>${hist.map((h) => `<li><div class="row"><b>${esc(h.def.title)}</b><small class="muted">${dateLabel(h.month)}${h.declined ? ' · 未照史实' : ''}</small></div><p class="hist-line"><b>史实</b>${esc(h.def.told)}</p>${h.declined ? `<p class="game-line"><b>本局</b>没有照史实办${h.def.noLabel ? `，选了“${esc(h.def.noLabel)}”` : ''}。</p>` : ''}</li>`).join('')}</ol>` : '<p>还没有发生史事。</p>'}
      <div class="actions"><button class="btn" data-a="menu-back">返回菜单</button><button class="btn primary" data-a="close-modal">好</button></div></div>`;
  }

  /** 手动存档位。 */
  private showSaveSlots() {
    const list = this.host.saves().filter((x) => x.slot > 0);
    this.modal.className = 'show';
    this.modal.innerHTML = `<div class="dialog slots"><h2>存档</h2>${list.map(({ slot, meta }) => `<div class="row slot"><b>存档${'一二三'[slot - 1]}</b><small class="muted">${this.metaLine(meta)}</small><button class="btn tiny primary" data-a="save-slot" data-id="${slot}">${meta ? '覆盖' : '存入'}</button></div>`).join('')}
      <p class="muted small">另有自动存档：每年年初、回到开局画面、关掉页面时自动存。都存在本机浏览器里。</p>
      <div class="actions"><button class="btn" data-a="menu-back">返回菜单</button></div></div>`;
  }

  private metaLine(meta: { player: string; month: number; savedAt: number; scenario?: string } | null) {
    if (!meta) return '空';
    const sc = scenarioById(meta.scenario);
    const who = sc.nations.find((n) => n.id === meta.player)?.full ?? '';
    const d = new Date(meta.savedAt);
    return `${esc(sc.era)} · ${esc(who)} · ${yearLabel(sc.start + Math.floor(meta.month / 12))}年 · 存于 ${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /** 战事栏里的“请盟友参战”。盟友不会自行加入你的战争。 */
  private inviteRow(s: State, war: War) {
    const mine = alliesOf(s, s.player).filter((a) => !war.att.includes(a) && !war.def.includes(a));
    if (!mine.length) return '';
    const asked = war.invited ?? [];
    return `<div class="invite">${mine.map((a) => asked.includes(a)
      ? `<small class="muted">${esc(s.nations[a].name)}已婉拒</small>`
      : `<button class="btn tiny" data-a="invite" data-id="${war.id}:${a}" title="盟友不会自行参战，要你来请">请${esc(s.nations[a].name)}参战</button>`).join(' ')}</div>`;
  }

  private diploBlock(s: State, id: string, p: number) {
    const w = this.host.world;
    const n = s.nations[id];
    const me = s.player;
    const op = Math.round(s.opinion[id][me] ?? 0);
    const war = atWar(s, me, id);
    const ally = allied(s, me, id);
    const truce = truceUntil(s, me, id);
    const claimed = hasClaim(s, me, p), pending = claimPending(s, me, p);
    const anyClaim = s.provs.some((x, i) => x.owner === id && hasClaim(s, me, i));
    const status = war ? '<span class="tag bad">交战中</span>' : ally ? '<span class="tag good">盟国</span>' : truce ? `<span class="tag">停战至${dateLabel(truce)}</span>` : '<span class="tag">和平</span>';
    const coal = (s.coalitions[me] ?? []).includes(id) ? '<span class="tag bad">合纵抗你</span>' : '';
    const btn = (a: string, t: string, dis = false, tip = '') => `<button class="btn" data-a="${a}" data-id="${id}" ${dis ? 'disabled' : ''} title="${esc(tip)}">${t}</button>`;
    const rows: string[] = [];
    if (!war) {
      const adjacent = w.provs[p].neighbors.some((x) => s.provs[x].owner === me || s.provs[x].controller === me);
      if (!claimed && !pending && adjacent) rows.push(`<button class="btn" data-a="claim" data-id="${p}" ${s.nations[me].gold < COST.claim ? 'disabled' : ''} title="${CLAIM_MONTHS} 个月后可名正言顺地宣战">宣称此城 · ${COST.claim} 金</button>`);
      rows.push(btn('war', `宣战${anyClaim ? '' : '（师出无名）'}`, false, anyClaim ? '已有宣称，名正言顺' : '没有宣称：稳定 -12，恶名 +5'));
      if (!ally) rows.push(btn('ally', '求结盟'));
      else rows.push(btn('unally', '解除盟约'));
    }
    rows.push(btn('gift', `赠礼 · ${COST.gift} 金`, s.nations[me].gold < COST.gift));
    return `<h3>${chip(n.color)}${nm(s, id, true)}</h3>
      <div class="ptags">${status}${coal}${claimed ? '<span class="tag good">已宣称此城</span>' : pending ? '<span class="tag">宣称筹备中</span>' : ''}</div>
      <dl class="facts"><dt>对你好感</dt><dd class="${op < 0 ? 'down' : 'up'}">${op > 0 ? '+' : ''}${op}</dd><dt>兵力</dt><dd>约 ${formatTroops(n.troops)}</dd>
      <dt>疆域</dt><dd>${(realmShare(s, w, id) * 100).toFixed(1)}%</dd><dt>盟友</dt><dd>${alliesOf(s, id).map((a) => nm(s, a)).join('、') || '无'}</dd>
      <dt>性格</dt><dd title="${TEMPER[n.ai]?.[1] ?? ''}">${TEMPER[n.ai]?.[0] ?? '—'}<small class="muted"> ${TEMPER[n.ai]?.[1] ?? ''}</small></dd></dl>
      ${(() => { const ag = agendaOf(s, w, id); return ag ? `<p class="agenda"><b>议程</b>${esc(ag.title)}<small class="muted">（盯着${ag.provs.map((x) => esc(w.provs[x].name)).join('、')}）</small></p>` : ''; })()}
      ${traitLine(s, id)}
      <div class="build">${rows.join('')}</div>`;
  }

  // ---------- 议和 ----------

  private renderPeace(s: State) {
    const war = s.wars.find((x) => x.id === this.peaceWar);
    if (!war) { this.peaceWar = null; this.closeModal(); return; }
    const w = this.host.world;
    const side = sideOf(war, s.player)!;
    const other = side === 'att' ? 'def' : 'att';
    const score = warScore(s, war, side);
    const form = this.modal.querySelector('form');
    const picked = new Set<number>(form ? [...form.querySelectorAll<HTMLInputElement>('input[name=p]:checked')].map((x) => Number(x.value)) : []);
    const rep = form ? (form.querySelector<HTMLInputElement>('input[name=rep]')?.checked ?? false) : false;
    const concede = form ? (form.querySelector<HTMLInputElement>('input[name=mode][value=give]')?.checked ?? false) : score < 0;

    const demandable = s.provs.map((p, i) => [p, i] as const).filter(([p]) => p.owner && war[other].includes(p.owner) && p.controller && war[side].includes(p.controller));
    const givable = s.provs.map((p, i) => [p, i] as const).filter(([p]) => p.owner && war[side].includes(p.owner) && p.controller && war[other].includes(p.controller));
    const list = concede ? givable : demandable;
    const loser = concede ? side : other;
    const asked = list.filter(([, i]) => picked.has(i)).map(([, i]) => i);
    // 割地要连成片：与胜方不接壤的城割不成，败方剩下的零碎飞地一并划给胜方
    const plan = cessionPlan(s, w, war[loser === side ? other : side], war[loser], asked);
    const chosen = asked.filter((i) => !plan.skipped.includes(i));
    const cost = peaceCost(s, war, chosen, rep, loser);
    let ok: boolean;
    if (concede) {
      const theirs = warScore(s, war, other);
      const exhaustion = Math.min(20, (s.month - war.start) / 2);
      ok = theirs <= 0 ? true : cost >= theirs - exhaustion * 0.5;
    } else ok = peaceAcceptable(s, war, side, chosen, rep);
    const white = !chosen.length && !rep;
    const items = list.map(([p, i]) => `<label class="pick"><input type="checkbox" name="p" value="${i}" ${picked.has(i) ? 'checked' : ''}/>
      ${chip(s.nations[p.owner!].color)}${esc(w.provs[i].name)}<small>${plan.skipped.includes(i) ? '与胜方不接壤，割不成' : `发展 ${p.dev}`}</small><b>${provinceCost(s, war, i, loser)}</b></label>`).join('');
    const swept = plan.swept.length ? `<p class="muted">附带划归：${plan.swept.map((i) => esc(w.provs[i].name)).join('、')}（割后成了孤悬的飞地）</p>` : '';
    this.modal.className = 'show';
    keepScroll(this.modal, ['.dialog.peace', '.dialog.peace .picks'], () => this.modal.innerHTML = `<div class="dialog peace"><h2>${esc(war.name)} · 议和</h2>
      <p>战争分数 <b class="${score >= 0 ? 'up' : 'down'}">${score > 0 ? '+' : ''}${score}</b>　交战 ${s.month - war.start} 个月</p>
      <form>
        <div class="seg"><label><input type="radio" name="mode" value="take" ${concede ? '' : 'checked'}/>索取</label><label><input type="radio" name="mode" value="give" ${concede ? 'checked' : ''}/>求和（让出）</label></div>
        <div class="picks">${items || `<p class="muted">${concede ? '敌方没有占领你的城邑。' : '你还没有占领敌方城邑。占领越多，能索取的越多。'}</p>`}</div>
        ${swept}
        <label class="pick"><input type="checkbox" name="rep" ${rep ? 'checked' : ''}/>${concede ? '支付赔款' : '索要赔款'}<small>国库三成，最多 400 金</small><b>10</b></label>
      </form>
      <p class="verdict ${ok ? 'up' : 'down'}">${white ? '白和：各守疆界。' : `条件合计 ${cost} 分。`}${ok ? '对方会接受。' : concede ? '对方嫌不够。' : '对方不会接受，战果还不够。'}</p>
      <div class="actions"><button class="btn" data-a="peace-cancel">再打一阵</button><button class="btn primary" data-a="peace-send" ${ok ? '' : 'disabled'}>遣使议和</button></div></div>`);
    this.modal.querySelector('form')!.addEventListener('change', () => this.renderPeace(s), { once: true });
  }

  private sendPeace(s: State) {
    const war = s.wars.find((x) => x.id === this.peaceWar);
    if (!war) return;
    const side = sideOf(war, s.player)!;
    const other = side === 'att' ? 'def' : 'att';
    const form = this.modal.querySelector('form')!;
    const picked = [...form.querySelectorAll<HTMLInputElement>('input[name=p]:checked')].map((x) => Number(x.value));
    const rep = form.querySelector<HTMLInputElement>('input[name=rep]')!.checked;
    const concede = form.querySelector<HTMLInputElement>('input[name=mode][value=give]')!.checked;
    applyPeace(s, this.host.world, war, concede ? other : side, picked, rep);
    this.peaceWar = null;
    this.closeModal();
    this.toast('和约已成。');
  }

  // ---------- 事件 ----------

  private showEvent(s: State, e: PlayerEvent) {
    this.eventShown = e.id;
    const w = this.host.world;
    const war = 'warId' in e ? s.wars.find((x) => x.id === e.warId) : undefined;
    if ('warId' in e && !war) { s.events.shift(); this.eventShown = -1; return; }
    const from = 'from' in e ? s.nations[e.from] : null;
    const head = from ? `${chip(from.color)}${from.full}` : '';
    const terms = (provs: number[], rep: boolean) => [provs.map((p) => w.provs[p].name).join('、'), rep ? '赔款' : ''].filter(Boolean).join('，') || '无';
    let body = '', actions = '';
    switch (e.kind) {
      case 'peaceDemand':
        body = `<h2>${head}提出和约</h2><p>${esc(war!.name)}战况不利。对方要求：<b>${esc(terms(e.provs, e.reparations))}</b>。</p><p class="muted">拒绝则继续交战，对方之后还会再提。</p>`;
        actions = `<button class="btn" data-a="ev-no">拒绝</button><button class="btn primary" data-a="ev-yes">接受</button>`; break;
      case 'peaceOffer':
        body = `<h2>${head}遣使求和</h2><p>对方愿以 <b>${esc(terms(e.provs, e.reparations))}</b> 求和。</p>`;
        actions = `<button class="btn" data-a="ev-no">继续进攻</button><button class="btn primary" data-a="ev-yes">准和</button>`; break;
      case 'whitePeace':
        body = `<h2>${head}提议罢兵</h2><p>${esc(war!.name)}久战不决，对方提议白和，各守疆界。</p>`;
        actions = `<button class="btn" data-a="ev-no">拒绝</button><button class="btn primary" data-a="ev-yes">罢兵</button>`; break;
      case 'allianceOffer':
        body = `<h2>${head}请求结盟</h2><p>结盟后，对方遇敌时会请你出兵，拒绝会断盟并伤好感。你开战或被攻打时，盟友不会自行参战，要你在战事栏邀请。</p>`;
        actions = `<button class="btn" data-a="ev-no">婉拒</button><button class="btn primary" data-a="ev-yes">结盟</button>`; break;
      case 'callToArms': {
        const enemy = e.side === 'att' ? war!.def[0] : war!.att[0];
        body = `<h2>${head}请你出兵</h2><p>${esc(war!.name)}：${from!.full}请求你一同对抗${nameOf(s, enemy)}。拒绝则盟约破裂，稳定 -5。</p>`;
        actions = `<button class="btn" data-a="ev-no">拒绝</button><button class="btn primary" data-a="ev-yes">出兵</button>`; break;
      }
      case 'battle': {
        const g = w.provs[e.prov];
        const pr = s.provs[e.prov];
        const rec = [...(s.chronicle ?? [])].reverse().find((r) => r.prov === e.prov);
        body = `<h2>⚔ ${battleState(s, g.id) === 'past' ? '古战场 · ' : ''}${esc(g.name)}易手</h2>${this.battleLines(s, e.prov, rec?.month ?? s.month, pr.controller ?? '', rec?.from ?? null)}`;
        actions = `<button class="btn" data-a="ev-goto" data-id="${e.prov}">看看</button><button class="btn primary" data-a="ev-ok">知道了</button>`; break;
      }
      case 'goal': {
        const g = s.goals?.[e.index];
        body = `<h2>历史目标达成</h2><p class="goal-title">「${esc(g?.title ?? '')}」</p><p>奖励：<b>${esc(g ? rewardText(g.reward) : '')}</b></p>`;
        actions = `<button class="btn primary" data-a="ev-ok">好</button>`; break;
      }
      case 'ultimatum': {
        const g = w.provs[e.prov];
        body = `<h2>${head}下最后通牒</h2><p>要你割让<b>${esc(g.name)}</b>，否则即刻宣战。</p><p class="muted">割让可换两年停战，稳定 -4；拒绝则对方立即宣战。对方兵力约 ${formatTroops(from!.troops)}，你约 ${formatTroops(s.nations[s.player].troops)}。</p>`;
        actions = `<button class="btn danger" data-a="ev-no">拒绝</button><button class="btn primary" data-a="ev-yes">割让</button>`; break;
      }
      case 'history': {
        const def = histDef(e.key);
        if (!def) { body = '<h2>史事</h2>'; actions = `<button class="btn primary" data-a="ev-ok">好</button>`; break; }
        const list = (xs: number[]) => xs.map((p) => esc(w.provs[p].name)).join('、');
        const extra = e.key === 'lendJing'
          ? `${e.data.provs.length ? `<p>借出：<b>${list(e.data.provs)}</b>（记作借，日后可归还东吴）。</p>` : ''}${e.data.claims.length ? `<p>刘备得以名正言顺取：${list(e.data.claims)}（立即有宣称）。</p>` : ''}`
          : e.key === 'xiangShui' && e.data.claims.length ? `<p>借来的城：${list(e.data.claims)}${e.data.provs.length < e.data.claims.length ? `（能连成一片还回的：${list(e.data.provs) || '无'}）` : ''}。</p>` : '';
        const when = `<p class="muted">${esc(dateLabel(s.month))} · 史事</p>`;
        if (e.ask) {
          body = `<h2>${esc(def.title)}</h2>${when}<p>${esc(def.ask)}</p>${extra}<p class="muted">${esc(def.hint)}</p>`;
          actions = `<button class="btn" data-a="ev-no">${esc(def.noLabel)}</button><button class="btn primary" data-a="ev-yes">${esc(def.yesLabel)}</button>`;
        } else {
          body = `<h2>${esc(def.title)}</h2>${when}<p class="hist-line"><b>史实</b>${esc(def.told)}</p><p class="game-line"><b>本局</b>${esc(def.hint)}</p>${extra}`;
          actions = `<button class="btn primary" data-a="ev-ok">好</button>`;
        }
        break;
      }
      case 'succession': {
        const n = s.nations[e.nation];
        body = `<h2>君位更替 · ${esc(n.full)}</h2><p class="muted">${esc(dateLabel(s.month))} · 史事</p><p>${esc(e.text)}</p><p class="muted">此后你执掌的是${esc(n.full)}${n.name ? `（${esc(n.name)}）` : ''}，国策与疆土照旧。</p>`;
        actions = `<button class="btn primary" data-a="ev-ok">好</button>`; break;
      }
      case 'doctrine': {
        const f = s.nations[e.fallen];
        body = `<h2>${esc(f.full)}已亡 · 定下一步方针</h2><p>灭国之后，选一个方向作为接下来一年的重心。一年后可在下次灭国时再选。</p>
          <div class="doctrines">${(Object.keys(DOCTRINES) as DoctrineKey[]).map((k) => `<button class="btn wide" data-a="doctrine" data-id="${k}"><b>${DOCTRINES[k].name}</b><small>${DOCTRINES[k].what}</small></button>`).join('')}</div>`;
        actions = `<button class="btn ghost" data-a="ev-ok">暂不定方针</button>`; break;
      }
      case 'coalitionWarn':
        body = `<h2>合纵之师厉兵秣马</h2><p>${e.members.map((m) => chip(s.nations[m].color) + nm(s, m)).join('、')}兵力已足，恶名再涨到 ${COALITION_STRIKE} 便要共伐你。</p><p class="muted">现在恶名 ${Math.round(s.nations[s.player].infamy)}。可以暂缓扩张、给他们赠礼，或归还新得的城邑。</p>`;
        actions = `<button class="btn" data-a="infamy">看恶名形势</button><button class="btn primary" data-a="ev-ok">知道了</button>`; break;
      case 'coalition': {
        const t = s.nations[e.target];
        const isMe = e.target === s.player;
        body = `<h2>合纵${isMe ? '抗你' : `抗${t.name}`}</h2><p>${e.members.map((m) => chip(s.nations[m].color) + nm(s, m)).join('、')}${isMe ? '畏你扩张太快，结成合纵。恶名过 70 时合纵之师会来伐；恶名降到 30 以下合纵自散。' : `结成合纵，共抗${t.full}。`}</p>`;
        actions = `<button class="btn primary" data-a="ev-ok">知道了</button>`; break;
      }
    }
    this.modal.className = 'show';
    this.modal.innerHTML = `<div class="dialog event">${body}<div class="actions">${actions}</div></div>`;
  }

  private resolveEvent(s: State, yes: boolean) {
    const e = s.events.shift();
    this.eventShown = -1;
    this.closeModal();
    if (!e) return;
    const w = this.host.world;
    const war = 'warId' in e ? s.wars.find((x) => x.id === e.warId) : undefined;
    if (!yes) {
      if (e.kind === 'callToArms' && war) refuseCall(s, war, s.player, e.from);
      if (e.kind === 'ultimatum' && s.nations[e.from].alive && !atWar(s, e.from, s.player)) { declareWar(s, w, e.from, s.player); this.sig = ''; }
      if (e.kind === 'history' && e.ask) { resolveHistory(s, w, e.key, e.data, false); this.sig = ''; }
      return;
    }
    switch (e.kind) {
      case 'peaceDemand': if (war) applyPeace(s, w, war, sideOf(war, e.from)!, e.provs, e.reparations); break;
      case 'peaceOffer': if (war) applyPeace(s, w, war, sideOf(war, e.from) === 'att' ? 'def' : 'att', e.provs, e.reparations); break;
      case 'whitePeace': if (war) applyPeace(s, w, war, sideOf(war, e.from)!, [], false); break;
      case 'allianceOffer': makeAlliance(s, s.player, e.from); break;
      case 'callToArms': if (war) joinWar(s, war, s.player, e.side); break;
      case 'ultimatum': cedeProv(s, w, e.from, e.prov); break;
      case 'history': if (e.ask) resolveHistory(s, w, e.key, e.data, true); break;
    }
    this.sig = '';
  }

  // ---------- 结局 ----------

  private showEnd(s: State) {
    this.endShown = true;
    const w = this.host.world;
    const rank = s.order.filter((id) => !s.nations[id].minor).sort((a, b) => realmShare(s, w, b) - realmShare(s, w, a));
    const canGoOn = !!s.ended!.win && remainingRivals(s).length > 0;
    const h = histAnnals(s.scenario, s.player);
    const endMonth = s.endless ? s.month : Math.min(s.month, totalMonths() - 1);
    const say = verdict(h, { unified: /一统|四海归一/.test(s.ended!.text), dead: !s.nations[s.player].alive, year: currentYear({ ...s, month: endMonth }), share: realmShare(s, w, s.player) }, yearLabel);
    const mine = (s.annals ?? []).map((a) => `<li><small>${esc(dateLabel(a.month))}</small>${esc(a.text)}</li>`).join('');
    const theirs = (h?.rows ?? []).map(([y, t]) => `<li><small>${esc(yearLabel(y))}年</small>${esc(t)}</li>`).join('');
    this.modal.className = 'show';
    this.modal.innerHTML = `<div class="dialog end ${s.ended!.win ? 'win' : 'lose'}"><h2>${s.ended!.win ? '天下一统' : '霸业未竟'}</h2>
      <p>${esc(s.ended!.text)}</p><p class="muted">${dateLabel(endMonth)}</p>
      ${say ? `<p class="verdict">${esc(say)}</p>` : ''}
      ${h ? `<div class="annals"><section><h3>本局 · ${esc(s.nations[s.player].full)}</h3><ol>${mine || '<li>无大事可记</li>'}</ol></section><section><h3>史实</h3><ol>${theirs}</ol></section></div>` : ''}
      <ol class="rank">${rank.map((id) => `<li>${chip(s.nations[id].color)}${nm(s, id, true)}<b>${s.nations[id].alive ? (realmShare(s, w, id) * 100).toFixed(1) + '%' : '已亡'}</b></li>`).join('')}</ol>
      ${s.ach?.got?.length ? `<div class="ach-new"><h3>本局新得成就</h3><p>${s.ach.got.map((id) => achDef(id)).filter(Boolean).map((a) => `<span title="${esc(a!.desc)}"><i>${esc(a!.name.slice(0, 1))}</i>${esc(a!.name)}</span>`).join('')}</p></div>` : ''}
      ${canGoOn ? `<p class="muted small">还有${remainingRivals(s).map((id) => esc(s.nations[id].name)).join('、')}未灭。可以继续征战，不再计年限，灭尽诸国方告终局。</p>` : ''}
      <div class="actions"><button class="btn ghost" data-a="feedback" data-id="end">意见反馈</button><button class="btn" data-a="end-stay">看看地图</button>${canGoOn ? '<button class="btn primary" data-a="end-continue">继续征战</button><button class="btn" data-a="quit">再来一局</button>' : '<button class="btn primary" data-a="quit">再来一局</button>'}</div></div>`;
  }

  /** 国策说明：玩家之国效果全额，电脑之国减半。 */
  private showTrait(s: State, id: string) {
    const t = traitOf(null, id);
    if (!t.name) return;
    const mine = id === s.player;
    this.resumeSpeed = this.host.speed;
    this.host.setSpeed(0);
    this.modal.className = 'show';
    this.modal.innerHTML = `<div class="dialog trait"><h2>${esc(s.nations[id].full)} · 国策「${esc(t.name)}」</h2>
      <ul>${t.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <p class="muted small">${mine ? '你执掌此国，以上效果全额生效；电脑执掌时各项减半。' : '此国由电脑执掌，以上效果减半。'}</p>
      <div class="actions"><button class="btn primary" data-a="resume">好</button></div></div>`;
  }

  private feedbackCtx(s: State | null, from: string): FeedbackCtx {
    const where = from === 'menu' ? '游戏菜单' : from === 'end' ? '结局' : '开局画面';
    const env = { screen: `${window.innerWidth}×${window.innerHeight}`, ua: navigator.userAgent };
    if (!s || from === 'title') return { where, ...env };
    const sc = scenarioById(s.scenario);
    return {
      where, ...env,
      scenario: sc ? `${sc.era} · ${sc.name}` : s.scenario,
      nation: s.nations[s.player]?.full,
      difficulty: ({ easy: '易', normal: '常', hard: '难' } as const)[s.difficulty],
      historical: !!s.historical,
      date: dateLabel(s.month),
      ending: s.ended ? s.ended.text : undefined,
    };
  }

  private showFeedback(s: State | null, from: string) {
    const c = this.feedbackCtx(s, from);
    this.modal.className = 'show';
    this.modal.innerHTML = `<div class="dialog feedback"><h2>意见反馈</h2>
      <p>哪里好玩、哪里别扭、遇到什么 bug，都欢迎说。意见会留在游戏的 GitHub 仓库里，版本和对局信息已经替你填好。</p>
      <pre class="fb-info">${esc(feedbackInfo(c))}</pre>
      <p class="muted small">在 GitHub 留言要先登录，注册免费。没有账号的话，点“复制游戏信息”，连同你的意见一起发给把试玩页分享给你的人就行。</p>
      <div class="actions"><button class="btn" data-a="fb-back">返回</button><button class="btn" data-a="fb-copy" data-where="${esc(from)}">复制游戏信息</button><a class="btn primary" href="${esc(feedbackUrl(c))}" target="_blank" rel="noopener noreferrer">去 GitHub 留言</a></div></div>`;
  }

  private copyFeedback(s: State | null, from: string) {
    const text = `山河争色 试玩反馈\n${feedbackInfo(this.feedbackCtx(s, from))}`;
    const done = () => this.toast('游戏信息已复制。', 'ok');
    const fail = () => this.toast('浏览器不让复制，可以长按或拖选上面的信息手动复制。', 'bad');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fail); else fail();
  }

  private showMenuDialog() {
    this.modal.className = 'show';
    const ended = !!this.host.state()?.ended;
    this.modal.innerHTML = `<div class="dialog"><h2>菜单</h2>
      <div class="col">${ended ? '<button class="btn" data-a="end-review">结局回顾</button>' : ''}<button class="btn" data-a="save">快速存档</button><button class="btn" data-a="slots">存档位…</button><button class="btn" data-a="chronicle">史册</button><button class="btn" data-a="ach-dlg">成就</button><button class="btn" data-a="help">怎么玩</button>
      <button class="btn" data-a="feedback" data-id="menu">意见反馈</button>
      <button class="btn" data-a="quit">回到开局画面</button><button class="btn primary" data-a="resume">继续</button></div>
      <p class="muted small">快速存档存在自动存档位；每年年初也会自动存。都存在本机浏览器里。</p></div>`;
  }

  private closeModal() {
    this.modal.className = '';
    this.modal.innerHTML = '';
    // 对局里关掉任何弹窗，都把前情页、序幕留下的模糊和隐藏一并撤掉（#15）
    if (this.screen === 'game') this.clearFront();
  }

  /** 撤掉开局画面、序幕、读档前情加在 body 上的模糊与隐藏。 */
  private clearFront() {
    document.body.classList.remove('on-front', 'front-blur', 'in-prologue');
  }

  /** 对局中读档前情或开局序幕正盖在棋盘上。 */
  private get frontCardUp() {
    return this.screen === 'game' && this.modal.classList.contains('front');
  }

  // ---------- 点击 ----------

  private onClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!el || (el as HTMLButtonElement).disabled) return;
    const a = el.dataset.a!, id = el.dataset.id ?? '';
    const s = this.host.state();
    const w = this.host.world;
    switch (a) {
      case 'gate': this.host.unlockAudio(); this.page = 'title'; this.renderFront(); return;
      case 'front': this.page = id as typeof this.page; this.renderFront(); return;
      case 'scen-go': this.menuScenario = id; setScenario(id); if (!PLAYABLE.includes(this.menuPick)) this.menuPick = PLAYABLE[0]; this.page = 'nation'; this.renderFront(); return;
      case 'audio-pref': this.host.audioPref(id as 'music' | 'effects', true); this.renderFront(); return;
      case 'hint-pref': { const pr = hintPrefs(); pr.off = !pr.off; if (!pr.off) pr.seen = []; storeHints(pr); this.renderFront(); return; }
      case 'slow-pref': storeSlow(!slowPref()); this.renderFront(); return;
      case 'load-slot': this.host.continueGame(Number(id)); return;
      case 'prologue-go': {
        this.clearFront(); this.closeModal();
        if (tutPref().on && this.host.state()) { this.tut = 0; this.sig = ''; } else if (!this.host.speed) this.toast('已暂停。看清局势后按 1 或点 1× 开始。');
        return;
      }
      case 'tut-toggle': { const t = tutPref(); t.on = !t.on; storeTut(t); return; }
      case 'pick': this.menuPick = id; this.renderFront(); return;
      case 'diff': this.menuDiff = id as Difficulty; this.renderFront(); return;
      case 'start': this.host.newGame(this.menuPick, this.menuDiff, this.menuScenario, this.menuHist); return;
      case 'hist-toggle': this.menuHist = !this.menuHist; return;
      case 'continue': this.host.continueGame(); return;
      case 'feedback': this.fbBack = id === 'menu' ? 'menu' : id === 'end' ? 'end' : 'close'; this.showFeedback(s, id); return;
      case 'fb-copy': this.copyFeedback(s, el.dataset.where ?? ''); return;
      case 'fb-back': if (this.fbBack === 'menu' && s) this.showMenuDialog(); else if (this.fbBack === 'end' && s?.ended) this.showEnd(s); else if (document.body.classList.contains('on-front')) this.renderFront(); else this.closeModal(); return;
    }
    if (!s) return;
    const me = s.player;
    switch (a) {
      case 'speed': this.host.setSpeed(Number(id)); break;
      case 'menu': this.resumeSpeed = this.host.speed; this.host.setSpeed(0); this.showMenuDialog(); break;
      case 'resume': this.closeModal(); this.host.setSpeed(this.resumeSpeed); break;
      case 'save': this.toast(this.host.save() ? '已存档。' : '存档失败：浏览器不允许本地存储。', 'ok'); this.closeModal(); break;
      case 'help': this.modal.innerHTML = `<div class="dialog"><h2>怎么玩</h2>${this.howto()}<div class="actions"><button class="btn primary" data-a="close-modal">好</button></div></div>`; break;
      case 'quit': this.closeModal(); this.host.quitToMenu(); break;
      case 'close-modal': this.closeModal(); break;
      case 'close': this.host.select(-1); break;
      case 'goto': this.host.focusProv(Number(id)); this.host.select(Number(id)); break;
      case 'gen-post': { const [gid, ps] = id.split('|'); const n = Number(ps.slice(1)); assignGeneral(s, gid, ps[0] === 'a' ? { kind: 'atk', id: n } : ps[0] === 'g' ? { kind: 'gov', p: n } : { kind: 'prov', p: n }); this.render(s); break; }
      case 'gen-plan': { this.planning = { gen: id, draft: [...(s.plans?.[id] ?? [])] }; this.render(s); break; }
      case 'plan-tap': this.planTap(Number(id)); break;
      case 'plan-clear': if (this.planning) { this.planning.draft = []; this.render(s); } break;
      case 'plan-cancel': this.planning = null; this.render(s); break;
      case 'plan-go': this.planGo(); break;
      case 'gen-go': { const r = startPlan(s, w, id, Math.floor(s.nations[me].troops * this.host.ratio)); this.toast(r.ok ? '按计划出征。' : r.why!, r.ok ? 'ok' : 'bad'); this.render(s); break; }
      case 'gen-recall': assignGeneral(s, id, null); this.render(s); break;
      case 'gen-auto': unpinGeneral(s, id); if (s.plans) delete s.plans[id]; this.render(s); break;
      case 'trait': this.showTrait(s, id); break;
      case 'auto-def': this.host.setDefend(!this.host.defendOn, this.host.defendRatio); this.toast(this.host.defendOn ? '自动守土已开：城邑被攻时自动派兵，敌退收兵。' : '自动守土已关。'); this.sig = ''; break;
      case 'recruit': { const r = recruit(s, w, me); this.toast(r.ok ? `募得 ${formatTroops(r.added!)} 兵。` : r.why!, r.ok ? 'ok' : 'bad'); break; }
      case 'attack': this.attack(Number(id)); break;
      case 'retreat': retreat(s, Number(id)); s.mapVersion++; break;
      case 'reinforce': this.reinforce(Number(id)); break;
      case 'recall': { const n = recallGuard(s, me, Number(id)); this.toast(`撤回 ${formatTroops(n)} 兵。`); this.sig = ''; break; }
      case 'fold-left': this.leftOpen = !this.leftOpen; this.storeLayout(); break;
      case 'fold-right': this.panelOpen = !this.panelOpen; this.storeLayout(); break;
      case 'build': { const r = build(s, me, this.host.selected, id as Building); this.toast(r.ok ? '营建完成。' : r.why!, r.ok ? 'ok' : 'bad'); break; }
      case 'claim': { const r = fabricateClaim(s, w, me, Number(id)); this.toast(r.ok ? `宣称筹备中，${CLAIM_MONTHS} 个月后可用。` : r.why!, r.ok ? 'ok' : 'bad'); this.sig = ''; break; }
      case 'war': this.confirmWar(s, id); break;
      case 'war-yes': { const r = declareWar(s, w, me, id); this.closeModal(); this.toast(r.ok ? `已向${nameOf(s, id)}宣战。` : r.why!, r.ok ? 'ok' : 'bad'); this.sig = ''; break; }
      case 'ally': {
        const r = allianceAcceptance(s, w, me, id);
        if (r.ok) { makeAlliance(s, me, id); this.toast(`${nameOf(s, id)}愿结盟好。`); } else this.toast(r.why, 'bad');
        this.sig = ''; break;
      }
      case 'unally': breakAlliance(s, me, id); achNote(s, 'betray'); this.sig = ''; break;
      case 'gift': this.toast(sendGift(s, me, id) ? `${nameOf(s, id)}对你的好感上升。` : '金钱不足。', 'ok'); this.sig = ''; break;
      case 'peace': this.peaceWar = Number(id); this.host.setSpeed(0); this.renderPeace(s); break;
      case 'peace-split': {
        const war = s.wars.find((x) => x.id === Number(id));
        const own = war ? splitFromWar(s, war, me) : null;
        if (own) { this.peaceWar = own.id; this.host.setSpeed(0); this.sig = ''; this.renderPeace(s); }
        break;
      }
      case 'infamy': if (s.events[0]?.kind === 'coalitionWarn') { s.events.shift(); this.eventShown = -1; } this.showInfamy(s); break;
      case 'return-city': { const r = returnCity(s, w, me, Number(id)); this.toast(r.ok ? `已归还，恶名 -${Math.round(r.infamy!)}。` : r.why!, r.ok ? 'ok' : 'bad'); if (r.ok && this.modal.querySelector('.infamy')) this.showInfamy(s); this.sig = ''; break; }
      case 'chronicle': this.showChronicle(s); break;
      case 'menu-back': this.showMenuDialog(); break;
      case 'ach-dlg': this.modal.innerHTML = `<div class="dialog ach-dialog"><h2>成就</h2>${this.achGrid()}<div class="actions"><button class="btn primary" data-a="menu-back">返回</button></div></div>`; break;
      case 'slots': this.showSaveSlots(); break;
      case 'save-slot': { const ok = this.host.save(Number(id)); this.toast(ok ? `已存入存档${'一二三'[Number(id) - 1]}。` : '存档失败：浏览器不允许本地存储。', ok ? 'ok' : 'bad'); this.showSaveSlots(); break; }
      case 'tut-next': this.tutAdvance(s); break;
      case 'tut-skip': this.tut = -1; storeTut({ on: false, done: true }); this.sig = ''; this.toast('已跳过引导，可在选国画面重新勾选。'); break;
      case 'hint-ok': { const pr = hintPrefs(); pr.seen.push(id); storeHints(pr); this.sig = ''; break; }
      case 'hint-off': { const pr = hintPrefs(); pr.off = true; storeHints(pr); this.sig = ''; this.toast('提示已关，可在开局画面的设置里重新打开。'); break; }
      case 'tech': { const r = upgradeTech(s, me, id as TechId); if (!r.ok) this.toast(r.why!, 'bad'); this.sig = ''; break; }
      case 'invite': {
        const [wid, ally] = String(id).split(':');
        const war = s.wars.find((x) => x.id === Number(wid));
        if (war) { const r = inviteAlly(s, war, ally); this.toast(r.why, r.ok ? 'ok' : 'bad'); }
        this.sig = '';
        break;
      }
      case 'peace-cancel': this.peaceWar = null; this.closeModal(); break;
      case 'peace-send': this.sendPeace(s); this.sig = ''; break;
      case 'ev-yes': this.resolveEvent(s, true); break;
      case 'ev-no': this.resolveEvent(s, false); break;
      case 'ev-ok': this.resolveEvent(s, true); break;
      case 'doctrine': chooseDoctrine(s, id as DoctrineKey); this.resolveEvent(s, true); this.toast(`方针「${DOCTRINES[id as DoctrineKey].name}」，一年为期。`, 'ok'); break;
      case 'bribe': { const r = bribeOut(s, w, id); this.toast(r.ok ? `已劝退${s.nations[id].name}，花去 ${r.cost} 金。` : r.why!, r.ok ? 'ok' : 'bad'); this.sig = ''; if (this.modal.querySelector('.infamy')) this.showInfamy(s); break; }
      case 'ev-goto': { const p = Number(id); this.resolveEvent(s, true); this.host.focusProv(p); this.host.select(p); break; }
      case 'end-stay': this.closeModal(); this.sig = ''; this.toast('结局年表可随时从顶栏“结局 · 回顾”或菜单（☰）重新打开。'); break;
      case 'end-review': if (s.ended) this.showEnd(s); break;
      case 'end-continue':
        if (continueConquest(s)) { this.endShown = false; this.closeModal(); this.sig = ''; this.host.save(); this.toast('继续征战：灭尽诸国方休。', 'ok'); }
        break;
    }
  }

  private confirmWar(s: State, id: string) {
    const me = s.player;
    const anyClaim = s.provs.some((x, i) => x.owner === id && hasClaim(s, me, i));
    const ally = allied(s, me, id);
    const truce = truceUntil(s, me, id) > 0;
    const helpers = alliesOf(s, id).filter((x) => x !== me);
    const warns = [
      !anyClaim && '没有宣称：稳定 -12，恶名 +5。',
      ally && '对方是你的盟国：背盟稳定 -20，天下诸侯好感大降。',
      truce && '停战期内毁约：稳定 -15，诸侯好感下降。',
      helpers.length && `对方盟友${helpers.map((x) => s.nations[x].name).join('、')}可能参战。`,
      alliesOf(s, me).filter((x) => x !== id).length && '你的盟友不会自行参战，开战后可在战事栏邀请。',
    ].filter(Boolean);
    this.modal.className = 'show';
    this.modal.innerHTML = `<div class="dialog"><h2>向${nameOf(s, id)}宣战？</h2>
      ${warns.length ? `<ul class="warns">${warns.map((t) => `<li>${t}</li>`).join('')}</ul>` : '<p>师出有名。</p>'}
      <div class="actions"><button class="btn" data-a="close-modal">再想想</button><button class="btn danger" data-a="war-yes" data-id="${id}">宣战</button></div></div>`;
  }

  attack(p: number) {
    const s = this.host.state();
    if (!s || s.ended) return;
    const ca = canAttack(s, this.host.world, s.player, p);
    if (!ca.ok) { this.toast(ca.why!, 'bad'); return; }
    const troops = Math.floor(s.nations[s.player].troops * this.host.ratio);
    const a = launchAttack(s, this.host.world, s.player, p, troops);
    if (!a) this.toast('兵力不足，至少要 50 人。', 'bad');
    this.sig = '';
  }

  // ---------- 名将 ----------

  /** 正在给某攻将排进攻计划：draft 是依次要攻的城。 */
  planning: { gen: string; draft: number[] } | null = null;

  /** 左栏名将：攻、守、内政三栏，本国全部名将都列出，未出仕、已不在的灰显。 */
  private gensCard(s: State) {
    const w = this.host.world;
    const roster = rosterOf(s.player);
    if (!roster.length) return '';
    const live = new Set(generalsOf(s, s.player).map((g) => g.id));
    const yearOf = (m: number) => yearLabel(START_YEAR + Math.floor(m / 12));
    const row = (g: GeneralDef) => {
      const tag = `<small class="lv">${GENERAL_KIND[g.kind]} +${Math.round(g.v * 100)}%</small>`;
      if (!live.has(g.id)) {
        const when = s.month < (g.from ?? 0) ? `${yearOf(g.from!)}年起` : '已不在';
        return `<div class="row off" title="${esc(g.bio)}"><b>${esc(g.nm)}</b>${tag}<small class="muted">${when}</small></div>`;
      }
      const p = postOf(s, g);
      const where = !p ? '待命'
        : p.kind === 'atk' ? `督战 · ${esc(w.provs[s.attacks.find((a) => a.id === p.id)?.target ?? 0].name)}`
        : p.kind === 'gov' ? `派驻 · ${esc(w.provs[p.p].name)} ${govText(govYield(s, g, p.p))}`
        : `坐镇 · ${esc(w.provs[p.p].name)}`;
      const plan = s.plans?.[g.id];
      const goto = p ? (p.kind === 'atk' ? s.attacks.find((a) => a.id === p.id)?.target : p.p) : undefined;
      const btns = [
        goto !== undefined ? `<button class="btn tiny ghost" data-a="goto" data-id="${goto}" title="在地图上找到${esc(g.nm)}">看</button>` : '',
        roleOf(g) === 'atk' ? `<button class="btn tiny" data-a="gen-plan" data-id="${g.id}" title="在地图上依次点城，${esc(g.nm)}打下一城就带余部接着打下一城">${plan ? '改计划' : '排计划'}</button>` : '',
        plan && !p ? `<button class="btn tiny primary" data-a="gen-go" data-id="${g.id}" title="按出兵比例出兵，去打计划里的第一座城">出征</button>` : '',
        s.pinned?.[g.id] ? `<button class="btn tiny" data-a="gen-auto" data-id="${g.id}" title="交还自动调度${plan ? '，计划作废' : ''}">自动</button>` : '',
      ].join('');
      const planLine = plan?.length ? `<small class="plan-line">计划：${plan.map((x) => esc(w.provs[x].name)).join(' → ')}</small>` : '';
      return `<div class="row" title="${esc(g.bio)}"><b>${esc(g.nm)}</b>${tag}<small class="muted">${where}</small>${btns}${planLine}</div>`;
    };
    const sect = (r: GeneralRole) => {
      const gs = roster.filter((g) => roleOf(g) === r);
      return gs.length ? `<div class="gen-sect"><h4>${ROLE_NAME[r]}</h4>${gs.map(row).join('')}</div>` : '';
    };
    return `<div class="card gens"><h3 title="名将自动调度；点城邑可亲自派遣，攻将可以排进攻计划">名将 <small class="muted">${live.size}/${roster.length}</small></h3>${sect('atk')}${sect('def')}${sect('gov')}
      <small class="muted">攻将督战攻城更快，可排计划依次攻城；守将坐镇守备更强；内政官派驻城邑出金，派到马场、盐铁、粮仓、名都另有特产之利。地图上的朱印标出各将所在。</small></div>`;
  }

  private planBar(s: State) {
    const pl = this.planning!;
    const g = generalsOf(s, s.player).find((x) => x.id === pl.gen);
    if (!g) { this.planning = null; return ''; }
    const w = this.host.world;
    const route = pl.draft.length ? pl.draft.map((p, i) => `${i + 1}.${esc(w.provs[p].name)}`).join(' → ') : '在地图上依次点要攻的城，再点一次去掉';
    const busy = postOf(s, g)?.kind === 'atk';
    return `<div class="hintbar plan"><b>${esc(g.nm)} · 进攻计划</b><span>${route}</span>
      <button class="btn tiny primary" data-a="plan-go" ${pl.draft.length ? '' : 'disabled'} title="${busy ? '打完眼下这路，接着按计划打' : '按左栏出兵比例出兵，先打第一站'}">${busy ? '定下计划' : '出征'}</button>
      <button class="btn tiny" data-a="plan-clear">清空</button><button class="btn tiny ghost" data-a="plan-cancel">取消</button></div>`;
  }

  /** 排计划时点地图：加入或去掉一座城。 */
  planTap(p: number) {
    const s = this.host.state();
    if (!s || !this.planning || p < 0) return;
    if (s.provs[p].controller === s.player) { this.toast('这座城已在你手里。', 'bad'); return; }
    const d = this.planning.draft, i = d.indexOf(p);
    if (i >= 0) d.splice(i, 1); else d.push(p);
    this.host.select(p);
    this.render(s);
  }

  private planGo() {
    const s = this.host.state();
    if (!s || !this.planning) return;
    const { gen, draft } = this.planning;
    setPlan(s, gen, draft);
    this.planning = null;
    const g = generalsOf(s, s.player).find((x) => x.id === gen);
    if (g && postOf(s, g)?.kind !== 'atk' && draft.length) {
      const r = startPlan(s, this.host.world, gen, Math.floor(s.nations[s.player].troops * this.host.ratio));
      this.toast(r.ok ? `${g.nm}按计划出征。` : `计划已定，暂未出征：${r.why}`, r.ok ? 'ok' : 'bad');
    } else if (g) this.toast(`${g.nm}打完眼下这路，接着按计划进攻。`);
    this.sig = '';
    this.render(s);
  }

  /** 右键、Shift+点击或回车：自己的城邑增援，别处进攻。 */
  order(p: number) {
    const s = this.host.state();
    if (!s) return;
    if (s.provs[p].controller === s.player) this.reinforce(p); else this.attack(p);
  }

  /** 我方被攻打的城邑。 */
  threats(s: State) { return s.attacks.filter((a) => a.by !== s.player && s.provs[a.target].controller === s.player); }

  reinforce(p: number) {
    const s = this.host.state();
    if (!s || s.ended) return;
    const r = reinforce(s, this.host.world, s.player, p, Math.floor(s.nations[s.player].troops * this.host.ratio));
    this.toast(r.ok ? `${this.host.world.provs[p].name}增援 ${formatTroops(r.sent!)} 兵。` : r.why!, r.ok ? 'ok' : 'bad');
    this.sig = '';
  }

  private storeLayout() {
    try { localStorage.setItem('ink-and-borders:layout:v1', JSON.stringify({ left: this.leftOpen, right: this.panelOpen })); } catch { /* 忽略 */ }
  }

  loadLayout() {
    try {
      const v = JSON.parse(localStorage.getItem('ink-and-borders:layout:v1') ?? '{}') as { left?: boolean; right?: boolean };
      if (typeof v.left === 'boolean') this.leftOpen = v.left;
      if (typeof v.right === 'boolean') this.panelOpen = v.right;
    } catch { /* 忽略 */ }
  }

  togglePanel(open: boolean) { this.panelOpen = open; }
  get inGame() { return this.screen === 'game'; }
  /** 有弹窗时棋盘暂停；读档前情、开局序幕盖着时也算（#15）。 */
  get modalOpen() { return this.modal.classList.contains('show'); }
}
