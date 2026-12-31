// 入口：生成地图、游戏循环、地图上的鼠标与触摸操作。
import { runAI } from './ai';
import { AudioEvents, GameAudio } from './audio';
import { arrowDir, nextProv, type Dir } from './keynav';
import { Renderer, formatTroops } from './render';
import { clearSave, listSaves, loadGame, loadSettings, saveGame, saveMeta, storeSettings } from './save';
import { TPS, step, defenseOf, generalOf, generalsOf, generalCell, postOf, type Difficulty, type State } from './sim';
import { newGame as createGame } from './sim';
import { UI, etaText, type UIHost } from './ui';
import { buildWorld, type World } from './world';
import { setScenario } from './scenario';

// 各剧本城邑不同，地理分区按剧本分别生成并缓存
const worlds = new Map<string, World>();
function worldFor(id: string) {
  const sc = setScenario(id);
  let w = worlds.get(sc.id);
  if (!w) { w = buildWorld(); worlds.set(sc.id, w); }
  return w;
}
let world = worldFor('warring');
const canvas = document.getElementById('map') as HTMLCanvasElement;
const renderer = new Renderer(canvas, world, `${import.meta.env.BASE_URL}terrain.webp`);
const settings = loadSettings();
const gameAudio = new GameAudio();
const audioEvents = new AudioEvents();

let state: State | null = null;
// 开局画面背景：剧本开局形势，镜头缓缓移动
let preview: State | null = null;
let previewKey = '';
let camGoal: { x: number; y: number; zoom: number } | null = null;
let drift = true;
function goalFor(cx: number, cy: number, zf: number, side = false) {
  const keep = { ...renderer.cam };
  renderer.focus(cx, cy, zf);
  if (side) {
    // 选国时右侧（窄屏是下方）有档案栏，把所选之国挪到露出来的那块地图中间
    const r = renderer.canvas.getBoundingClientRect();
    if (r.width > 640) renderer.cam.x += (Math.min(400, r.width * 0.42) + 22) / 2 / renderer.cam.zoom;
    else renderer.cam.y += (r.height * 0.28) / renderer.cam.zoom;
    renderer.clamp();
  }
  const g = { ...renderer.cam };
  Object.assign(renderer.cam, keep);
  return g;
}
let lastSpeed = 1;
let lastSavedYear = -1;
// 档位 1–5：3× 相当于原来的 1×（每秒 TPS 刻），1× 为其三分之一
const SPEED_MULT = [0, 1 / 3, 2 / 3, 1, 4 / 3, 5 / 3];

const host: UIHost = {
  world,
  state: () => state,
  selected: -1,
  speed: 0,
  ratio: settings.ratio,
  setSpeed(v) {
    if (v > 0) lastSpeed = v;
    host.speed = v;
  },
  setRatio(v) { host.ratio = v; settings.ratio = v; storeSettings(settings); },
  defendOn: settings.defendOn,
  defendRatio: settings.defendRatio,
  setDefend(on, ratio) {
    host.defendOn = on; host.defendRatio = ratio;
    settings.defendOn = on; settings.defendRatio = ratio;
    storeSettings(settings);
    if (state) state.defendRatio = on ? ratio : 0;
  },
  select(p) { host.selected = p; },
  newGame(player: string, diff: Difficulty, scenario: string, historical = false) {
    useWorld(scenario);
    state = createGame(world, player, diff, undefined, historical);
    state.defendRatio = host.defendOn ? host.defendRatio : 0;
    host.selected = state.nations[player].capital;
    lastSavedYear = 0;
    saveGame(state);
    start(true);
  },
  continueGame(slot = 0) {
    state = loadGame(slot);
    if (!state) { ui.toast('存档读取失败。', 'bad'); if (!slot) clearSave(); ui.showMenu(); return; }
    useWorld(state.scenario);
    state.defendRatio = host.defendOn ? host.defendRatio : 0;
    host.selected = state.nations[state.player].capital;
    lastSavedYear = Math.floor(state.month / 12);
    start();
  },
  hasSave: () => saveMeta(),
  save: (slot = 0) => (state ? saveGame(state, slot) : false),
  saves: () => listSaves(),
  quitToMenu() {
    if (state && !state.ended) saveGame(state);
    state = null; host.selected = -1; host.speed = 0; gameAudio.showMenu(); audioEvents.reset();
    renderer.cam.zoom = renderer.fitZoom();
    renderer.clamp();
    ui.showMenu();
  },
  preview(scenario, pick) {
    const key = `${scenario}:${pick ?? ''}`;
    if (!preview || previewKey !== key) {
      const first = previewKey.split(':')[0] !== scenario;
      useWorld(scenario);
      const sc = setScenario(scenario);
      const who = pick ?? sc.nations.find((n) => !n.minor)!.id;
      preview = createGame(world, who, 'normal', 1);
      previewKey = key;
      drift = !pick;
      const cap = world.provs[preview.nations[who].capital];
      camGoal = pick ? goalFor(cap.cx, cap.cy, 1.8, true) : goalFor(world.W / 2, world.H / 2, renderer.coverFactor() * 1.12);
      if (first) Object.assign(renderer.cam, camGoal);
    }
    return preview;
  },
  music() { gameAudio.showMenu(); },
  unlockAudio() { void gameAudio.unlock(); },
  audioPref(key, toggle) { return gameAudio.pref(key, toggle); },
  focusProv(p) {
    const g = world.provs[p];
    renderer.focus(g.cx, g.cy, Math.max(2, renderer.cam.zoom / renderer.fitZoom()));
  },
};

function useWorld(scenario: string) {
  world = worldFor(scenario);
  host.world = world;
  renderer.setWorld(world);
}

const ui = new UI(host);
ui.loadLayout();
gameAudio.mount(document.getElementById('audio-controls')!);
gameAudio.showMenu();
// 第一次点击开局画面（“点击任意处开始”）时才解锁浏览器音频，见 ui 的 gate。

function start(fresh = false) {
  preview = null; previewKey = ''; camGoal = null;
  if (state) { audioEvents.reset(state); gameAudio.enter(state.scenario); void gameAudio.unlock(); }
  ui.enterGame(fresh);
  const cap = world.provs[state!.nations[state!.player].capital];
  renderer.focus(cap.cx, cap.cy, 2.2);
  host.setSpeed(0); // 开局先暂停，看清局势
  if (!fresh) ui.toast('已暂停。看清局势后按 1 或点 1× 开始。');
}

// ---------- 循环 ----------

let acc = 0;
let last = performance.now();
function loop(now: number) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (state && !state.ended && !ui.modalOpen) {
    acc += dt * TPS * SPEED_MULT[host.speed];
    let n = 0;
    while (acc >= 1 && n < 40) {
      step(state, world, { ai: runAI });
      acc -= 1; n++;
      if (state.events.length || state.ended) { acc = 0; break; }
    }
    const year = Math.floor(state.month / 12);
    if (year !== lastSavedYear) { lastSavedYear = year; saveGame(state); }
  } else acc = 0;
  if (state) {
    const { ended, pressured, cue } = audioEvents.update(state);
    gameAudio.update(ended, pressured, cue);
  }
  if (!state && camGoal) {
    // 开局画面：镜头滑向目标，看全图时缓缓漂移
    const k = 1 - Math.exp(-dt * 2.2);
    const t = now / 1000;
    const gx = camGoal.x + (drift ? Math.sin(t * 0.07) * 40 : 0), gy = camGoal.y + (drift ? Math.cos(t * 0.05) * 22 : 0);
    renderer.cam.x += (gx - renderer.cam.x) * k;
    renderer.cam.y += (gy - renderer.cam.y) * k;
    renderer.cam.zoom += (camGoal.zoom - renderer.cam.zoom) * k;
  }
  renderer.draw(state ?? preview, state ? host.selected : -1, now, state ? ui.planning : null);
  ui.frame();
  requestAnimationFrame(loop);
}

// ---------- 地图操作 ----------

const pointers = new Map<number, { x: number; y: number }>();
let dragFrom: { x: number; y: number; camX: number; camY: number } | null = null;
let moved = 0;
let pinch: { d: number; zoom: number } | null = null;
const tooltip = document.getElementById('tooltip')!;

function local(e: { clientX: number; clientY: number }) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const p = local(e);
  pointers.set(e.pointerId, p);
  if (pointers.size === 1) { dragFrom = { ...p, camX: renderer.cam.x, camY: renderer.cam.y }; moved = 0; }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: renderer.cam.zoom };
    dragFrom = null;
  }
});

canvas.addEventListener('pointermove', (e) => {
  const p = local(e);
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const target = pinch.zoom * (d / pinch.d);
    renderer.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, target / renderer.cam.zoom);
    moved = 99;
    return;
  }
  if (dragFrom && pointers.size === 1) {
    const dx = p.x - dragFrom.x, dy = p.y - dragFrom.y;
    moved = Math.max(moved, Math.hypot(dx, dy));
    if (moved > 4) {
      renderer.cam.x = dragFrom.camX - dx / renderer.cam.zoom;
      renderer.cam.y = dragFrom.camY - dy / renderer.cam.zoom;
      renderer.clamp();
    }
  }
  // 悬停提示（仅鼠标）
  if (e.pointerType === 'mouse' && state && !pointers.size) {
    const prov = renderer.provAt(p.x, p.y);
    if (prov >= 0) {
      const pr = state.provs[prov];
      const owner = pr.owner ? state.nations[pr.owner].full : '蛮荒';
      const occ = pr.controller && pr.controller !== pr.owner ? `（${state.nations[pr.controller].name}占）` : '';
      const lines = [`${world.provs[prov].name} · ${owner}${occ}`];
      for (const a of state.attacks) if (a.target === prov) {
        const def = defenseOf(state, world, prov);
        const gn = generalOf(state, { kind: 'atk', id: a.id });
        lines.push(`${state.nations[a.by].name}军 ${formatTroops(a.troops)}${gn ? `（${gn.nm}）` : ''} 对 守约 ${formatTroops(def)} · ${Math.floor(a.progress * 100)}%${etaText(a)}`);
      }
      for (const g of generalsOf(state)) {
        if (generalCell(state, g) !== prov) continue;
        const k = postOf(state, g)!.kind;
        lines.push(`${state.nations[g.nation].name} · ${g.nm}（${k === 'atk' ? '督战' : k === 'gov' ? '派驻' : '坐镇'}）`);
      }
      for (const [gid, plan] of Object.entries(state.plans ?? {})) {
        const i = plan.indexOf(prov);
        const g = generalsOf(state, state.player).find((x) => x.id === gid);
        if (i >= 0 && g) lines.push(`${g.nm}的进攻计划第 ${i + 1} 站`);
      }
      tooltip.textContent = lines.join('\n');
      tooltip.hidden = false;
      tooltip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 12}px)`;
    } else tooltip.hidden = true;
  }
});

function endPointer(e: PointerEvent) {
  const wasTap = pointers.size === 1 && moved <= 4 && dragFrom;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (wasTap && e.button === 0 && state) {
    const p = local(e);
    const prov = renderer.provAt(p.x, p.y);
    if (ui.planning && prov >= 0) ui.planTap(prov);
    else if (e.shiftKey && prov >= 0) ui.order(prov);
    else host.select(prov);
  }
  if (!pointers.size) dragFrom = null;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinch = null; dragFrom = null; });
canvas.addEventListener('pointerleave', () => { tooltip.hidden = true; });

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (!state) return;
  const p = local(e);
  const prov = renderer.provAt(p.x, p.y);
  if (prov >= 0) { host.select(prov); ui.order(prov); }
});

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = local(e);
  renderer.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
}, { passive: false });

/** 方向键：选中这个方向上的下一座城；还没选城就从都城开始。选中的城跑到画面边上或被左右栏挡住时，地图跟着平移。 */
function moveSelection(dir: Dir) {
  if (!state) return;
  const from = host.selected;
  const p = from >= 0 ? nextProv(world, from, dir) : state.nations[state.player].capital;
  host.select(p);
  const r = canvas.getBoundingClientRect();
  const wide = r.width > 760; // 窄屏上左右栏铺在下方（见 style.css），不按两侧留白
  const left = wide ? document.querySelector('aside.left')?.getBoundingClientRect().right ?? 0 : 0;
  // 原先没选城时城邑面板还没出来，先按它的宽度留出来
  const right = wide ? r.right - (document.querySelector('aside.right')?.getBoundingClientRect().left ?? (from < 0 ? r.right - 280 : r.right)) : 0;
  const g = world.provs[p];
  renderer.reveal(g.seedX + 0.5, g.seedY + 0.5, { left: left + 60, right: right + 60, top: 110, bottom: 80 });
}

window.addEventListener('keydown', (e) => {
  if (!state || !ui.inGame || (e.target as HTMLElement).tagName === 'INPUT') return;
  const dir = arrowDir(e.code);
  if (dir || e.code === 'Enter' || e.code === 'NumpadEnter') {
    // 弹窗开着时不动棋盘；带修饰键的留给浏览器（如 Alt+← 后退）
    if (ui.modalOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    if (dir) { e.preventDefault(); moveSelection(dir); return; }
    // 焦点在按钮、链接上时，回车归它；按住不放也只算一次，免得连着派兵
    if (e.repeat || (e.target as HTMLElement).closest('button, a, [role="button"]') || host.selected < 0) return;
    if (ui.planning) ui.planTap(host.selected); else ui.order(host.selected);
    return;
  }
  if (e.code === 'Space') { e.preventDefault(); host.setSpeed(host.speed ? 0 : lastSpeed); }
  else if (/^Digit[0-5]$/.test(e.code)) host.setSpeed(Number(e.code.slice(5)));
  else if (e.code === 'Escape') { if (ui.planning) ui.planning = null; else host.select(-1); }
  else if (e.code === 'KeyQ') {
    // 依次跳到受攻的本国城邑
    const hit = [...new Set(state.attacks.filter((a) => a.by !== state!.player && state!.provs[a.target].controller === state!.player).map((a) => a.target))];
    if (!hit.length) { ui.toast('眼下没有城邑告急。'); return; }
    const i = hit.indexOf(host.selected);
    const p = hit[(i + 1) % hit.length];
    host.focusProv(p); host.select(p);
  }
});

// 用鼠标拖完出兵比例等滑杆就放开焦点，否则接着按方向键改的是滑杆，空格、数字键也不灵
window.addEventListener('pointerup', (e) => {
  const t = e.target as HTMLElement;
  if (t instanceof HTMLInputElement && t.type === 'range') t.blur();
});

window.addEventListener('resize', () => { renderer.resize(); renderer.clamp(); });
window.addEventListener('beforeunload', () => { if (state && !state.ended) saveGame(state); });

renderer.resize();
renderer.cam.zoom = renderer.fitZoom();
renderer.clamp();
ui.showMenu();
requestAnimationFrame(loop);
