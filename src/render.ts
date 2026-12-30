// 画面：地形底图 + 按格子着色的疆域层 + 河流、城邑、国名与进攻箭头。
import { BATTLES, GENERAL_KIND, SCENARIO, type FeatureKind, type GeneralDef } from './scenario';

/** 地图上城名后的特性小字。 */
const FEAT_GLYPH: Record<FeatureKind, string> = { horse: '·马', salt: '·盐', granary: '·仓', metro: '·都' };
import { type State, allied, atWar, generalCell, generalOf, generalsOf, postOf, rivalsOf, warsOf } from './sim';
import { type World, fillOrder } from './world';

export const S = 3; // 每格像素（疆域层）

export interface Camera { x: number; y: number; zoom: number; }

function hexRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function formatTroops(n: number) {
  n = Math.max(0, Math.round(n));
  return n >= 10000 ? `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万` : String(n);
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private layer: HTMLCanvasElement;
  private lctx: CanvasRenderingContext2D;
  private img: ImageData;
  private px: Uint32Array;
  private terrain: CanvasImageSource | null = null;
  private painted = { version: -1, sel: -2, at: 0, attacks: '' };
  private orders = new Map<number, { key: string; order: Int32Array }>();
  private labels: { id: string; x: number; y: number; size: number }[] = [];
  private labelVersion = -1;
  private front: { key: string; pts: Float32Array } = { key: '', pts: new Float32Array(0) };
  private frontRaw: { key: string; pts: number[] } = { key: '', pts: [] };
  cam: Camera = { x: 0, y: 0, zoom: 1 };
  dpr = 1;

  constructor(canvas: HTMLCanvasElement, public world: World, terrainUrl: string) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.layer = document.createElement('canvas');
    this.layer.width = world.W * S; this.layer.height = world.H * S;
    this.lctx = this.layer.getContext('2d')!;
    this.img = this.lctx.createImageData(this.layer.width, this.layer.height);
    this.px = new Uint32Array(this.img.data.buffer);
    const im = new Image();
    im.onload = () => { this.terrain = warmTerrain(im); };
    im.src = terrainUrl;
    this.bg = cssToken('--c-night', '#1d1611');
    // 标题字体是网页字体，画布不会自己去加载；载入后下一帧的国名就换成它
    document.fonts?.load(`400 32px ${NAME_FONT}`).catch(() => {});
  }
  private bg: string;

  /** 换剧本：地形相同，城邑分区不同，清掉按旧分区算好的缓存。 */
  setWorld(world: World) {
    if (world === this.world) return;
    this.world = world;
    this.painted = { version: -1, sel: -2, at: 0, attacks: '' };
    this.orders.clear();
    this.labels = [];
    this.labelVersion = -1;
  }

  get mapW() { return this.world.W * S; }
  get mapH() { return this.world.H * S; }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
  }

  /** 铺满屏幕（不留黑边）所需的缩放，相对 fitZoom 的倍数。 */
  coverFactor() {
    const r = this.canvas.getBoundingClientRect();
    return Math.max(r.width / this.mapW, r.height / this.mapH) / Math.max(1e-6, this.fitZoom());
  }

  fitZoom() {
    const r = this.canvas.getBoundingClientRect();
    return Math.min(r.width / this.mapW, r.height / this.mapH);
  }

  focus(cellX: number, cellY: number, zoomFactor = 1.8) {
    const r = this.canvas.getBoundingClientRect();
    this.cam.zoom = this.fitZoom() * zoomFactor;
    this.cam.x = cellX * S - r.width / 2 / this.cam.zoom;
    this.cam.y = cellY * S - r.height / 2 / this.cam.zoom;
    this.clamp();
  }

  clamp() {
    const r = this.canvas.getBoundingClientRect();
    const minZ = this.fitZoom() * 0.9, maxZ = this.fitZoom() * 8;
    this.cam.zoom = Math.max(minZ, Math.min(maxZ, this.cam.zoom));
    const vw = r.width / this.cam.zoom, vh = r.height / this.cam.zoom;
    const mx = Math.max(0, this.mapW - vw), my = Math.max(0, this.mapH - vh);
    this.cam.x = vw > this.mapW ? (this.mapW - vw) / 2 : Math.max(0, Math.min(mx, this.cam.x));
    this.cam.y = vh > this.mapH ? (this.mapH - vh) / 2 : Math.max(0, Math.min(my, this.cam.y));
  }

  /** 平移到让某格露出来：已在四边留白以内就不动，免得画面跟着每次选城乱跳。留白为 CSS 像素。 */
  reveal(cellX: number, cellY: number, pad: { left: number; right: number; top: number; bottom: number }) {
    const r = this.canvas.getBoundingClientRect();
    const z = this.cam.zoom;
    const x = (cellX * S - this.cam.x) * z, y = (cellY * S - this.cam.y) * z;
    const shift = (v: number, lo: number, hi: number) => (lo > hi ? v - (lo + hi) / 2 : v < lo ? v - lo : v > hi ? v - hi : 0);
    this.cam.x += shift(x, pad.left, r.width - pad.right) / z;
    this.cam.y += shift(y, pad.top, r.height - pad.bottom) / z;
    this.clamp();
  }

  zoomAt(sx: number, sy: number, factor: number) {
    const wx = this.cam.x + sx / this.cam.zoom, wy = this.cam.y + sy / this.cam.zoom;
    this.cam.zoom *= factor;
    this.clamp();
    this.cam.x = wx - sx / this.cam.zoom; this.cam.y = wy - sy / this.cam.zoom;
    this.clamp();
  }

  /** 屏幕坐标（CSS 像素）→ 省份序号，-1 为无。 */
  provAt(sx: number, sy: number): number {
    const cx = Math.floor((this.cam.x + sx / this.cam.zoom) / S);
    const cy = Math.floor((this.cam.y + sy / this.cam.zoom) / S);
    if (cx < 0 || cy < 0 || cx >= this.world.W || cy >= this.world.H) return -1;
    return this.world.cellProv[cy * this.world.W + cx];
  }

  private orderFor(s: State, attackId: number, target: number, by: string): Int32Array {
    const key = `${target}:${by}:${s.mapVersion}`;
    const cached = this.orders.get(attackId);
    if (cached && cached.key.startsWith(`${target}:${by}:`)) {
      // 只在疆域变化时重算推进方向
      if (cached.key === key) return cached.order;
    }
    const { cellProv } = this.world;
    const order = fillOrder(this.world, target, (c) => {
      const p = cellProv[c];
      return p >= 0 && s.provs[p].controller === by;
    });
    this.orders.set(attackId, { key, order });
    return order;
  }

  private paint(s: State, selected: number) {
    const { W, H, cellProv, land } = this.world;
    const N = W * H;
    // 每格显示的国家（受进攻推进影响）
    const shown = new Int16Array(N).fill(-1);
    const ownerIdx = new Int16Array(N).fill(-1);
    const idx = new Map(s.order.map((id, i) => [id, i]));
    for (let c = 0; c < N; c++) {
      const p = cellProv[c];
      if (p < 0) continue;
      const pr = s.provs[p];
      shown[c] = pr.controller ? idx.get(pr.controller)! : -1;
      ownerIdx[c] = pr.owner ? idx.get(pr.owner)! : -1;
    }
    const live = new Set<number>();
    for (const a of s.attacks) {
      live.add(a.id);
      const order = this.orderFor(s, a.id, a.target, a.by);
      const k = Math.floor(order.length * Math.min(1, a.progress));
      const ai = idx.get(a.by)!;
      for (let i = 0; i < k; i++) shown[order[i]] = ai;
    }
    for (const id of this.orders.keys()) if (!live.has(id)) this.orders.delete(id);

    const cols = s.order.map((id) => hexRgb(s.nations[id].color));
    const A = 140; // 疆域透明度
    const pack = (r: number, g: number, b: number, a: number) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
    const fill = cols.map(([r, g, b]) => pack(r, g, b, A));
    const fillSel = cols.map(([r, g, b]) => pack(Math.min(255, r + 60), Math.min(255, g + 60), Math.min(255, b + 60), 175));
    const wildSel = pack(255, 255, 255, 70);
    const outside = pack(30, 26, 20, 90);
    const natBorder = pack(25, 20, 15, 230);
    const provBorder = pack(25, 20, 15, 70);
    const px = this.px;
    const LW = W * S;
    for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
      const c = cy * W + cx;
      const p = cellProv[c];
      const sh = shown[c];
      const sel = p >= 0 && p === selected;
      let base = 0;
      if (p < 0) base = land[c] ? outside : 0;
      else if (sh >= 0) base = sel ? fillSel[sh] : fill[sh];
      else if (sel) base = wildSel;
      const ow = ownerIdx[c];
      const striped = sh >= 0 && ow >= 0 && ow !== sh;
      const right = cx + 1 < W ? c + 1 : -1, down = cy + 1 < H ? c + W : -1;
      const rb = right >= 0 && cellProv[right] !== p ? (shown[right] !== sh || cellProv[right] < 0 || p < 0 ? 2 : 1) : 0;
      const db = down >= 0 && cellProv[down] !== p ? (shown[down] !== sh || cellProv[down] < 0 || p < 0 ? 2 : 1) : 0;
      const ox = cx * S, oy = cy * S;
      for (let dy = 0; dy < S; dy++) {
        let o = (oy + dy) * LW + ox;
        for (let dx = 0; dx < S; dx++, o++) {
          let v = base;
          if (striped && ((ox + dx + oy + dy) % 6) < 3) v = sel ? fillSel[ow] : fill[ow];
          if (dx === S - 1 && rb) v = rb === 2 && (p >= 0 || cellProv[right] >= 0) ? natBorder : provBorder;
          else if (dy === S - 1 && db) v = db === 2 && (p >= 0 || cellProv[down] >= 0) ? natBorder : provBorder;
          px[o] = v;
        }
      }
    }
    this.lctx.putImageData(this.img, 0, 0);
  }

  private computeLabels(s: State) {
    const { W, cellProv } = this.world;
    const acc = new Map<string, { sx: number; sy: number; n: number }>();
    for (let c = 0; c < cellProv.length; c++) {
      const p = cellProv[c];
      if (p < 0) continue;
      const o = s.provs[p].owner;
      if (!o) continue;
      let a = acc.get(o);
      if (!a) acc.set(o, (a = { sx: 0, sy: 0, n: 0 }));
      a.sx += c % W; a.sy += (c / W) | 0; a.n++;
    }
    this.labels = [];
    for (const [id, a] of acc) {
      let x = a.sx / a.n, y = a.sy / a.n;
      // 质心落在别国时，改用离质心最近的本国城邑
      const c = Math.floor(y) * W + Math.floor(x);
      if (cellProv[c] < 0 || s.provs[cellProv[c]].owner !== id) {
        let best = Infinity;
        s.provs.forEach((p, i) => {
          if (p.owner !== id) return;
          const g = this.world.provs[i];
          const d = (g.cx - x) ** 2 + (g.cy - y) ** 2;
          if (d < best) { best = d; x = g.cx; y = g.cy; }
        });
      }
      this.labels.push({ id, x, y, size: Math.sqrt(a.n) * 0.55 });
    }
  }

  draw(s: State | null, selected: number, now: number, planning: { gen: string; draft: number[] } | null = null) {
    const ctx = this.ctx;
    const z = this.cam.zoom * this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(z, 0, 0, z, -this.cam.x * z, -this.cam.y * z);
    ctx.imageSmoothingEnabled = true;
    if (this.terrain) ctx.drawImage(this.terrain, 0, 0, this.mapW, this.mapH);
    if (!s) return;

    const attackKey = s.attacks.map((a) => `${a.id}:${Math.floor(a.progress * 60)}`).join(',');
    if (this.painted.version !== s.mapVersion || this.painted.sel !== selected || (attackKey !== this.painted.attacks && now - this.painted.at > 120)) {
      this.paint(s, selected);
      this.painted = { version: s.mapVersion, sel: selected, at: now, attacks: attackKey };
    }
    ctx.imageSmoothingEnabled = this.cam.zoom < 1.2;
    ctx.drawImage(this.layer, 0, 0);
    ctx.imageSmoothingEnabled = true;

    this.drawRivers(ctx);
    this.drawFront(ctx, s);
    if (this.labelVersion !== s.mapVersion) { this.computeLabels(s); this.labelVersion = s.mapVersion; }
    this.drawNationLabels(ctx, s);
    this.drawCities(ctx, s);
    this.drawAttacks(ctx, s, now);
    this.drawPlans(ctx, s, planning);
    this.drawGenerals(ctx, s, now);
  }

  private cellXY(p: number) { const g = this.world.provs[p]; return [(g.seedX + 0.5) * S, (g.seedY + 0.5) * S] as const; }

  /** 攻将的进攻计划：从眼下所攻之城起，一站站连线、标号。正在排的计划画得更醒目。 */
  private drawPlans(ctx: CanvasRenderingContext2D, s: State, planning: { gen: string; draft: number[] } | null) {
    const z = this.cam.zoom;
    const red = cssToken('--c-cinnabar', '#a8352a');
    const routes: { from: number; list: number[]; live: boolean }[] = [];
    for (const g of generalsOf(s, s.player)) {
      const editing = planning?.gen === g.id;
      const list = editing ? planning!.draft : s.plans?.[g.id];
      if (!list?.length && !editing) continue;
      const p = postOf(s, g);
      const from = p?.kind === 'atk' ? s.attacks.find((a) => a.id === p.id)?.target ?? -1 : -1;
      routes.push({ from, list: list ?? [], live: editing });
    }
    const fs = Math.max(4, 10 / z);
    for (const r of routes) {
      const pts = [...(r.from >= 0 ? [r.from] : []), ...r.list].map((p) => this.cellXY(p));
      ctx.lineWidth = (r.live ? 2.6 : 1.6) / Math.max(0.8, z * 0.6);
      ctx.strokeStyle = r.live ? red : 'rgba(168,53,42,0.75)';
      ctx.setLineDash([5 / z, 4 / z]);
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `700 ${fs}px "PingFang SC","Microsoft YaHei",sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      r.list.forEach((p, i) => {
        const [x, y] = this.cellXY(p);
        const rad = fs * 0.75;
        ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fillStyle = r.live ? red : 'rgba(168,53,42,0.85)'; ctx.fill();
        ctx.lineWidth = fs * 0.15; ctx.strokeStyle = '#fff3dc'; ctx.stroke();
        ctx.fillStyle = '#fff8e8'; ctx.fillText(String(i + 1), x, y + fs * 0.03);
      });
    }
    ctx.textAlign = 'left';
  }

  /** 名将所在之城上盖一枚印：你的名将是朱印、写全名，他国名将用本国颜色，放大后才写全名。 */
  private drawGenerals(ctx: CanvasRenderingContext2D, s: State, now: number) {
    const z = this.cam.zoom;
    const at = new Map<number, GeneralDef[]>();
    for (const g of generalsOf(s)) {
      const c = generalCell(s, g);
      if (c < 0) continue;
      // 他国名将：缩小看全图时只标与你相干的（来攻你的城、守你在攻的城）
      if (g.nation !== s.player && z < 2 && s.provs[c].controller !== s.player && !s.attacks.some((a) => a.target === c && a.by === s.player)) continue;
      (at.get(c) ?? at.set(c, []).get(c)!).push(g);
    }
    const red = cssToken('--c-cinnabar', '#a8352a');
    const fs = Math.max(4.5, 11 / z);
    ctx.font = `700 ${fs}px "PingFang SC","Microsoft YaHei",sans-serif`;
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    const pulse = 0.55 + 0.45 * Math.sin(now / 260);
    for (const [c, gs] of at) {
      const [x, y] = this.cellXY(c);
      gs.sort((a, b) => Number(b.nation === s.player) - Number(a.nation === s.player));
      if (gs.some((g) => g.nation === s.player)) {
        // 你的名将所在：城外一圈朱色光环
        ctx.beginPath(); ctx.arc(x, y, fs * 1.1, 0, Math.PI * 2);
        ctx.lineWidth = fs * 0.22; ctx.strokeStyle = `rgba(168,53,42,${0.35 + 0.4 * pulse})`; ctx.stroke();
      }
      gs.forEach((g, i) => {
        const mine = g.nation === s.player;
        const text = mine || z > 2.6 ? `${GENERAL_KIND[g.kind]}·${g.nm}` : g.nm.slice(0, 1);
        ctx.font = `700 ${mine ? fs : fs * 0.85}px "PingFang SC","Microsoft YaHei",sans-serif`;
        const w = ctx.measureText(text).width + fs * 0.6, h = fs * 1.35;
        const bx = x, by = y - fs * 1.9 - i * (h + fs * 0.2);
        ctx.fillStyle = mine ? red : s.nations[g.nation].color;
        ctx.strokeStyle = mine ? '#fff3dc' : 'rgba(20,14,8,0.9)';
        ctx.lineWidth = fs * 0.14;
        ctx.beginPath();
        const r = fs * 0.2;
        ctx.roundRect ? ctx.roundRect(bx - w / 2, by - h / 2, w, h, r) : ctx.rect(bx - w / 2, by - h / 2, w, h);
        ctx.fill(); ctx.stroke();
        ctx.lineWidth = fs * 0.22; ctx.strokeStyle = 'rgba(20,14,8,0.55)';
        ctx.fillStyle = '#fff8e8';
        if (!mine) ctx.strokeText(text, bx, by + fs * 0.04);
        ctx.fillText(text, bx, by + fs * 0.04);
      });
    }
    ctx.textAlign = 'left';
  }

  /** 前线：玩家与交战国接壤的边界，按格子边算出，再等距取点。 */
  private frontPoints(s: State) {
    const enemies = new Set(warsOf(s, s.player).flatMap((w) => (w.att.includes(s.player) ? w.def : w.att)));
    const rawKey = `${s.mapVersion}:${s.player}:${[...enemies].sort().join(',')}`;
    // 屏幕上大约每 14 像素一个 ✕：按缩放分档重取点，放大缩小都连成一条线
    const bucket = Math.round(Math.log(this.cam.zoom) / Math.log(1.4));
    const key = `${rawKey}:${bucket}`;
    if (this.front.key === key) return this.front.pts;
    if (this.frontRaw.key !== rawKey) this.frontRaw = { key: rawKey, pts: this.frontEdges(s, enemies) };
    const raw = this.frontRaw.pts;
    const GAP = Math.max(3, 14 / Math.pow(1.4, bucket)), cell = GAP, grid = new Map<number, number[]>();
    const out: number[] = [];
    for (let i = 0; i < raw.length; i += 2) {
      const x = raw[i], y = raw[i + 1], gx = Math.floor(x / cell), gy = Math.floor(y / cell);
      let ok = true;
      for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1 && ok; dx++) {
        const b = grid.get((gy + dy) * 100000 + gx + dx);
        if (b) for (let j = 0; j < b.length; j += 2) if ((b[j] - x) ** 2 + (b[j + 1] - y) ** 2 < GAP * GAP) { ok = false; break; }
      }
      if (!ok) continue;
      out.push(x, y);
      const k = gy * 100000 + gx;
      (grid.get(k) ?? grid.set(k, []).get(k)!).push(x, y);
    }
    this.front = { key, pts: new Float32Array(out) };
    return this.front.pts;
  }

  /** 玩家与交战国之间的格子边中点。 */
  private frontEdges(s: State, enemies: Set<string>) {
    const { W, H, cellProv } = this.world;
    const ctrl = (c: number) => { const p = cellProv[c]; return p < 0 ? null : s.provs[p].controller; };
    const raw: number[] = [];
    if (enemies.size) {
      const mine = (c: number) => ctrl(c) === s.player;
      const foe = (c: number) => { const o = ctrl(c); return !!o && enemies.has(o); };
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = y * W + x;
        if (x + 1 < W && ((mine(c) && foe(c + 1)) || (foe(c) && mine(c + 1)))) raw.push((x + 1) * S, (y + 0.5) * S);
        if (y + 1 < H && ((mine(c) && foe(c + W)) || (foe(c) && mine(c + W)))) raw.push((x + 0.5) * S, (y + 1) * S);
      }
    }
    return raw;
  }

  private drawFront(ctx: CanvasRenderingContext2D, s: State) {
    const pts = this.frontPoints(s);
    if (!pts.length) return;
    const z = this.cam.zoom;
    const h = 4.5 / z; // ✕ 的半边长，屏幕上约 4.5 像素
    ctx.lineCap = 'round';
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass ? 'rgba(214, 38, 30, 0.95)' : 'rgba(40, 8, 4, 0.75)';
      ctx.lineWidth = (pass ? 1.6 : 3) / Math.max(0.6, z * 0.75);
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        const x = pts[i], y = pts[i + 1];
        ctx.moveTo(x - h, y - h); ctx.lineTo(x + h, y + h);
        ctx.moveTo(x + h, y - h); ctx.lineTo(x - h, y + h);
      }
      ctx.stroke();
    }
  }

  private drawRivers(ctx: CanvasRenderingContext2D) {
    const geo = this.world.geo;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.fillStyle = 'rgba(70,115,160,0.85)';
    for (const lk of geo.lakes) {
      ctx.beginPath();
      lk.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * S, y * S) : ctx.moveTo(x * S, y * S)));
      ctx.closePath(); ctx.fill();
    }
    for (const r of geo.rivers) {
      if (r.rank > 3) continue;
      ctx.strokeStyle = 'rgba(62,108,155,0.9)';
      ctx.lineWidth = (r.rank === 1 ? 2.2 : r.rank === 2 ? 1.4 : 0.9) / Math.max(1, this.cam.zoom * 0.6);
      ctx.beginPath();
      r.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * S, y * S) : ctx.moveTo(x * S, y * S)));
      ctx.stroke();
    }
  }

  private drawNationLabels(ctx: CanvasRenderingContext2D, s: State) {
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const l of this.labels) {
      const n = s.nations[l.id];
      if (!n?.alive) continue;
      // 字号随疆域大小，但屏幕上限制在 14–64 像素，放大时不至于盖住城邑
      const screen = Math.max(14, Math.min(64, l.size * S * 1.4 * this.cam.zoom * 0.55));
      const size = screen / this.cam.zoom;
      ctx.font = `400 ${size}px ${NAME_FONT},"STKaiti","KaiTi","Kaiti SC","Noto Serif SC",serif`;
      ctx.lineWidth = size * 0.06;
      // 交战国红字、盟国蓝字，其余米白
      const foe = l.id !== s.player && atWar(s, s.player, l.id);
      const ally = l.id !== s.player && allied(s, s.player, l.id);
      ctx.strokeStyle = foe || ally ? 'rgba(255,246,228,0.8)' : 'rgba(30,22,14,0.45)';
      ctx.lineWidth = size * (foe || ally ? 0.09 : 0.06);
      ctx.fillStyle = foe ? 'rgba(190,28,28,0.92)' : ally ? 'rgba(30,86,190,0.92)' : 'rgba(255,248,232,0.72)';
      ctx.strokeText(n.name, l.x * S, l.y * S);
      ctx.fillText(n.name, l.x * S, l.y * S);
    }
  }

  private drawCities(ctx: CanvasRenderingContext2D, s: State) {
    const z = this.cam.zoom;
    const show = (dev: number, cap: boolean) => cap || z > 2.2 || (z > 1.4 && dev >= 4) || dev >= 7;
    const fs = Math.max(4.2, 11 / z);
    ctx.font = `600 ${fs}px "PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    s.provs.forEach((p, i) => {
      const g = this.world.provs[i];
      const owner = p.owner ? s.nations[p.owner] : null;
      const isCap = !!owner && owner.capital === i;
      const x = (g.seedX + 0.5) * S, y = (g.seedY + 0.5) * S;
      const r = (isCap ? 3.2 : p.city ? 2.4 : 1.6) / Math.max(1, z * 0.7);
      ctx.beginPath();
      ctx.arc(x, y, r * 1.6, 0, Math.PI * 2);
      ctx.fillStyle = p.owner ? 'rgba(25,18,10,0.85)' : 'rgba(80,70,60,0.7)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = isCap ? '#ffd76a' : p.fort ? '#e9e2d0' : '#f6efe0';
      ctx.fill();
      if (p.fort) {
        ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = r * 0.5;
        ctx.strokeRect(x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
      }
      if (p.guard >= 50 && p.controller) {
        // 驻军：城下一枚小盾牌标出人数
        const t = '盾' + formatTroops(p.guard);
        const gy = y + fs * 1.15;
        ctx.textAlign = 'center';
        ctx.lineWidth = fs * 0.3;
        ctx.strokeStyle = 'rgba(20,14,8,0.85)';
        ctx.fillStyle = s.nations[p.controller].id === s.player ? '#ffe9a8' : '#f3d6cf';
        ctx.strokeText(t, x, gy);
        ctx.fillText(t, x, gy);
        ctx.textAlign = 'left';
      }
      if (!show(p.dev, isCap) && !g.wild) return;
      if (g.wild && z < 1.6) return;
      const ft = SCENARIO.features?.[g.id];
      const label = (BATTLES[g.id] ? '⚔' : '') + g.name + (ft && !g.name.endsWith(FEAT_GLYPH[ft].slice(-1)) ? FEAT_GLYPH[ft] : '');
      const lx = x + r * 2 + 1.5 / z;
      ctx.lineWidth = fs * 0.28;
      ctx.strokeStyle = 'rgba(20,14,8,0.8)';
      ctx.fillStyle = g.wild ? 'rgba(235,225,205,0.85)' : '#fff8e8';
      ctx.strokeText(label, lx, y);
      ctx.fillText(label, lx, y);
    });
  }

  private drawAttacks(ctx: CanvasRenderingContext2D, s: State, now: number) {
    const z = this.cam.zoom;
    for (const a of s.attacks) {
      const tg = this.world.provs[a.target];
      // 出发地：相邻、由攻方控制、离目标最近的城邑
      let src = -1, best = Infinity;
      for (const n of tg.neighbors) {
        if (s.provs[n].controller !== a.by) continue;
        const g = this.world.provs[n];
        const d = (g.seedX - tg.seedX) ** 2 + (g.seedY - tg.seedY) ** 2;
        if (d < best) { best = d; src = n; }
      }
      if (src < 0) continue;
      const g = this.world.provs[src];
      const x0 = (g.seedX + 0.5) * S, y0 = (g.seedY + 0.5) * S;
      const x1 = (tg.seedX + 0.5) * S, y1 = (tg.seedY + 0.5) * S;
      const mx = (x0 + x1) / 2 - (y1 - y0) * 0.18, my = (y0 + y1) / 2 + (x1 - x0) * 0.18;
      const col = s.nations[a.by].color;
      const isPlayer = a.by === s.player;
      ctx.lineWidth = (isPlayer ? 3 : 2) / Math.max(0.8, z * 0.6);
      ctx.strokeStyle = 'rgba(20,14,8,0.75)';
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(mx, my, x1, y1); ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth *= 0.6;
      ctx.setLineDash([6 / z, 4 / z]);
      ctx.lineDashOffset = -((now / 40) % 1000) / z;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(mx, my, x1, y1); ctx.stroke();
      ctx.setLineDash([]);
      // 箭头
      const ang = Math.atan2(y1 - my, x1 - mx);
      const h = 7 / Math.max(0.8, z * 0.6);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - h * Math.cos(ang - 0.45), y1 - h * Math.sin(ang - 0.45));
      ctx.lineTo(x1 - h * Math.cos(ang + 0.45), y1 - h * Math.sin(ang + 0.45));
      ctx.closePath(); ctx.fill();
      if (isPlayer || z > 1.8) {
        const fs = Math.max(4, 10 / z);
        ctx.font = `700 ${fs}px "PingFang SC","Microsoft YaHei",sans-serif`;
        ctx.textAlign = 'center';
        const gn = generalOf(s, { kind: 'atk', id: a.id });
        const t = `${gn ? gn.nm + ' ' : ''}${formatTroops(a.troops)} · ${Math.floor(a.progress * 100)}%`;
        ctx.lineWidth = fs * 0.3; ctx.strokeStyle = 'rgba(20,14,8,0.85)'; ctx.fillStyle = '#fff';
        ctx.strokeText(t, mx, my); ctx.fillText(t, mx, my);
      }
    }
    // 争地交锋处画一对交叉的刀
    const done = new Set<number>();
    for (const a of s.attacks) {
      if (done.has(a.target) || !rivalsOf(s, a).length) continue;
      done.add(a.target);
      const tg = this.world.provs[a.target];
      const fs = Math.max(6, 16 / z);
      ctx.font = `700 ${fs}px "PingFang SC","Microsoft YaHei",sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const pulse = 0.6 + 0.4 * Math.sin(now / 180);
      ctx.globalAlpha = pulse;
      ctx.lineWidth = fs * 0.25; ctx.strokeStyle = 'rgba(20,14,8,0.9)'; ctx.fillStyle = '#ffd36b';
      const x = (tg.seedX + 0.5) * S, y = (tg.seedY + 0.5) * S - fs * 0.9;
      ctx.strokeText('⚔', x, y); ctx.fillText('⚔', x, y);
      ctx.globalAlpha = 1;
    }
    void warsOf;
  }
}

/** 地图国名用的仿宋，名字与 tokens.css 里的 @font-face 一致。 */
const NAME_FONT = '"山河仿宋"';

/** 从 design tokens 取颜色，画布也不写死色值。 */
function cssToken(name: string, fallback: string) {
  if (typeof getComputedStyle !== 'function') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/**
 * 地形图原本偏青蓝，这里一次性把它调成暖纸色调：
 * 混入四成棕褐，海面由青转为深墨褐，陆地更像旧舆图。
 */
function warmTerrain(im: HTMLImageElement): CanvasImageSource {
  try {
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const x = c.getContext('2d');
    if (!x) return im;
    x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height);
    const a = d.data, k = 0.42;
    for (let i = 0; i < a.length; i += 4) {
      const r = a[i], g = a[i + 1], b = a[i + 2];
      const sr = 0.393 * r + 0.769 * g + 0.189 * b;
      const sg = 0.349 * r + 0.686 * g + 0.168 * b;
      const sb = 0.272 * r + 0.534 * g + 0.131 * b;
      a[i] = Math.min(255, r + (sr * 0.86 - r) * k);
      a[i + 1] = Math.min(255, g + (sg * 0.86 - g) * k);
      a[i + 2] = Math.min(255, b + (sb * 0.86 - b) * k);
    }
    x.putImageData(d, 0, 0);
    return c;
  } catch {
    return im;
  }
}
