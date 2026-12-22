// 静态地理：由 geo.json 与剧本城邑推算出省份（区域）的格子、邻接与地形。
// 结果只取决于输入数据，每次载入都相同，所以存档里不必保存。
import geoJson from './data/geo.json';
import { SCENARIO, SEEDS, type SeedRow } from './scenario';
import { ANCHORS } from './scenarios/anchors';

export interface GeoData {
  w: number; h: number; lon0: number; lat1: number; cpd: number;
  land: string; rough: string;
  rivers: { name: string; rank: number; pts: [number, number][] }[];
  lakes: { name: string; pts: [number, number][] }[];
  ranges: { name: string; lon: number; lat: number }[];
}

export interface ProvGeo {
  index: number;
  id: string;
  name: string;
  seedX: number; seedY: number; // 城邑所在格子
  cells: Int32Array;
  rough: number; // 0..1 平均崎岖度
  neighbors: number[];
  cx: number; cy: number; // 质心
  wild: boolean;
}

export interface World {
  W: number; H: number; cpd: number; lon0: number; lat1: number;
  land: Uint8Array; rough: Float32Array; river: Uint8Array;
  /** 相邻两城之间隔着的水：0 无，1 大江大河（长江、黄河）或海，2 一般河流。键为 a*1000+b。 */
  waterEdge: Map<number, number>;
  cellProv: Int16Array; // -1 = 无省份（海、湖、荒原）
  provs: ProvGeo[];
  byId: Map<string, number>;
  geo: GeoData;
  realmCells: number; // 开局有主之地的格子数
}

function b64(s: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // Node（测试）
  return new Uint8Array((globalThis as any).Buffer.from(s, 'base64'));
}

export function lonLatToCell(geo: { lon0: number; lat1: number; cpd: number }, lon: number, lat: number) {
  return { x: (lon - geo.lon0) * geo.cpd, y: (geo.lat1 - lat) * geo.cpd };
}

function rasterLine(mask: Uint8Array, W: number, H: number, x0: number, y0: number, x1: number, y1: number) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2));
  for (let s = 0; s <= steps; s++) {
    const x = Math.floor(x0 + ((x1 - x0) * s) / steps);
    const y = Math.floor(y0 + ((y1 - y0) * s) / steps);
    if (x >= 0 && y >= 0 && x < W && y < H) mask[y * W + x] = 1;
  }
}

class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop(): [number, number] {
    const k = this.k, v = this.v;
    const rk = k[0], rv = v[0];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return [rk, rv];
  }
}

export const MAX_GROW_COST = 150;
/** 有主之城的地块最远只长到这里：高原、大漠不至于被内地郡县一路吞下。 */
export const REALM_GROW_COST = 95;
/** 跨过河流时的阻隔：大江大河最难，支流次之。郡界、国界因此多落在河上。 */
export const RIVER_COST: Record<number, number> = { 1: 10, 2: 4.5, 3: 2 };

/** 确定的低频噪声（0..1），让地块边界不至于呈菱形、直线。 */
function noiseField(W: number, H: number, step: number, salt: number) {
  const gw = Math.ceil(W / step) + 2, gh = Math.ceil(H / step) + 2;
  const g = new Float32Array(gw * gh);
  for (let i = 0; i < g.length; i++) {
    let h = (i * 374761393 + salt * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    g[i] = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fx = x / step, fy = y / step, ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = g[iy * gw + ix], b = g[iy * gw + ix + 1], c = g[(iy + 1) * gw + ix], d = g[(iy + 1) * gw + ix + 1];
    out[y * W + x] = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }
  return out;
}
/** 渡海相连的城邑（台湾海峡）。 */
export const SEA_LINKS: [string, string][] = [['yizhou', 'minnan'], ['yizhou', 'minyue'], ['yizhou', 'jianan']];

export function buildWorld(geo: GeoData = geoJson as unknown as GeoData, seedRows: SeedRow[] = SEEDS): World {
  const { w: W, h: H } = geo;
  const N = W * H;
  const packed = b64(geo.land);
  const land = new Uint8Array(N);
  for (let i = 0; i < N; i++) land[i] = (packed[i >> 3] >> (7 - (i & 7))) & 1;
  const rb = b64(geo.rough);
  const rough = new Float32Array(N);
  for (let i = 0; i < N; i++) rough[i] = rb[i] / 255;

  const river = new Uint8Array(N);
  // 河流等级：1 长江、黄河，2 主要支流，3 小河（只作郡界参考，不画、不算渡河）
  const rank = new Uint8Array(N);
  for (const r of [...geo.rivers].sort((a, b) => b.rank - a.rank)) {
    if (r.rank > 3) continue;
    const m = new Uint8Array(N);
    for (let i = 1; i < r.pts.length; i++) {
      const [x0, y0] = r.pts[i - 1];
      const [x1, y1] = r.pts[i];
      rasterLine(m, W, H, x0, y0, x1, y1);
    }
    for (let i = 0; i < N; i++) if (m[i]) { rank[i] = r.rank; if (r.rank <= 2) river[i] = 1; }
  }
  const noise = noiseField(W, H, 7, 11);

  // 城邑落到最近的陆地格子
  const seeds = seedRows.map((row) => {
    const c = lonLatToCell(geo, row[2], row[3]);
    let bx = Math.floor(c.x), by = Math.floor(c.y);
    if (!land[by * W + bx]) {
      let best = Infinity;
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = Math.floor(c.x) + dx, y = Math.floor(c.y) + dy;
        if (x < 0 || y < 0 || x >= W || y >= H || !land[y * W + x]) continue;
        const d = dx * dx + dy * dy;
        if (d < best) { best = d; bx = x; by = y; }
      }
    }
    return { x: bx, y: by };
  });

  const cellProv = new Int16Array(N).fill(-1);
  const dist = new Float64Array(N).fill(Infinity);
  const heap = new Heap();
  const start = (c: number, i: number, d0: number) => {
    if (d0 >= dist[c] - 1e-6) return;
    dist[c] = d0; cellProv[c] = i;
    heap.push(d0, c);
  };
  seeds.forEach((s, i) => start(s.y * W + s.x, i, 0));
  // 锚点：狭长或跨山的郡沿史载范围生长，起步比治所稍晚，不抢邻郡的核心
  seedRows.forEach((row, i) => {
    for (const [lon, lat] of ANCHORS[`${SCENARIO.id}:${row[0]}`] ?? ANCHORS[row[0]] ?? []) {
      const c = lonLatToCell(geo, lon, lat);
      const x = Math.floor(c.x), y = Math.floor(c.y);
      if (x < 0 || y < 0 || x >= W || y >= H || !land[y * W + x]) continue;
      start(y * W + x, i, 14);
    }
  });
  const wildRow = seedRows.map((r) => r[4] === null);
  const plateauX = lonLatToCell(geo, 103.3, 30).x;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const crossCost = (from: number, to: number) => {
    // 进入河道或跨过河道（斜穿也算）的代价
    const rf = rank[from], rt = rank[to];
    if (!rt || rf) return 0;
    return RIVER_COST[rt] ?? 0;
  };
  while (heap.size) {
    const [d, c] = heap.pop();
    if (d > dist[c]) continue;
    const x = c % W, y = (c / W) | 0;
    const p = cellProv[c];
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (!land[n]) continue;
      const diag = dx !== 0 && dy !== 0;
      if (diag && (!land[y * W + nx] || !land[ny * W + x])) continue;
      const len = diag ? Math.SQRT2 : 1;
      const r = rough[n];
      let step = len * (1 + 3.2 * Math.pow(r, 1.4)) * (0.65 + 0.7 * noise[n]);
      // 青藏高原（约东经 103 度以西的极崎岖之地）：内地郡县难以越过，留给羌、氐等部族
      if (r > 0.85 && !wildRow[p] && nx < plateauX) step *= 3;
      step += crossCost(c, n);
      if (diag) {
        // 斜着穿过一格宽的河道：两侧之一是河而起止都不是河
        const a = y * W + nx, b = ny * W + x;
        if (!rank[c] && !rank[n] && (rank[a] || rank[b])) step += RIVER_COST[Math.min(rank[a] || 9, rank[b] || 9)] ?? 0;
      }
      const nd = d + step;
      if (nd > (wildRow[p] ? MAX_GROW_COST : REALM_GROW_COST)) continue;
      if (nd < dist[n] - 1e-6 || (Math.abs(nd - dist[n]) <= 1e-6 && p < cellProv[n])) {
        dist[n] = nd; cellProv[n] = p;
        heap.push(nd, n);
      }
    }
  }
  // 地块必须连成一片：锚点或噪声长出的孤块交还给相邻、已连通的地块
  for (let pass = 0; pass < 4; pass++) {
    const seen = new Uint8Array(N);
    seeds.forEach((sd, i) => {
      const st = [sd.y * W + sd.x];
      if (cellProv[st[0]] !== i) return;
      seen[st[0]] = 1;
      while (st.length) {
        const c = st.pop()!, x = c % W, y = (c / W) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x, ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = ny * W + nx;
          if (!seen[n] && cellProv[n] === i) { seen[n] = 1; st.push(n); }
        }
      }
    });
    let changed = 0;
    for (let c = 0; c < N; c++) {
      if (cellProv[c] < 0 || seen[c]) continue;
      const x = c % W, y = (c / W) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x, ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (cellProv[n] >= 0 && cellProv[n] !== cellProv[c] && seen[n]) { cellProv[c] = cellProv[n]; changed++; break; }
      }
    }
    if (!changed) break;
  }
  // 内地的空隙（四面都是有主之地）补给相邻地块，免得版图里出现荒地小洞
  {
    const lab = new Int32Array(N).fill(-1);
    let nlab = 0;
    for (let c0 = 0; c0 < N; c0++) {
      if (!land[c0] || cellProv[c0] >= 0 || lab[c0] >= 0) continue;
      const comp: number[] = [c0]; lab[c0] = nlab;
      let open = false, edgeWild = false;
      const touch = new Set<number>();
      for (let qi = 0; qi < comp.length; qi++) {
        const c = comp[qi], x = c % W, y = (c / W) | 0;
        if (x === 0 || y === 0 || x === W - 1 || y === H - 1) open = true;
        for (let k = 0; k < 4; k++) {
          const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x, ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = ny * W + nx;
          if (!land[n]) continue;
          if (cellProv[n] >= 0) { touch.add(cellProv[n]); if (wildRow[cellProv[n]]) edgeWild = true; continue; }
          if (lab[n] < 0) { lab[n] = nlab; comp.push(n); }
        }
      }
      nlab++;
      if (open || edgeWild || comp.length > 3000 || !touch.size) continue;
      // 由外向内一圈圈分给相邻地块
      const todo = new Set(comp);
      while (todo.size) {
        const assign: [number, number][] = [];
        for (const c of todo) {
          const x = c % W, y = (c / W) | 0;
          for (let k = 0; k < 4; k++) {
            const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x, ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const pv = cellProv[ny * W + nx];
            if (pv >= 0) { assign.push([c, pv]); break; }
          }
        }
        if (!assign.length) break;
        for (const [c, pv] of assign) { cellProv[c] = pv; todo.delete(c); }
      }
    }
  }

  const lists: number[][] = seedRows.map(() => []);
  for (let i = 0; i < N; i++) if (cellProv[i] >= 0) lists[cellProv[i]].push(i);
  const neigh: Set<number>[] = seedRows.map(() => new Set());
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = cellProv[y * W + x];
    if (a < 0) continue;
    if (x + 1 < W) { const b = cellProv[y * W + x + 1]; if (b >= 0 && b !== a) { neigh[a].add(b); neigh[b].add(a); } }
    if (y + 1 < H) { const b = cellProv[(y + 1) * W + x]; if (b >= 0 && b !== a) { neigh[a].add(b); neigh[b].add(a); } }
  }

  // 两城交界处有多少落在河上：过半就算隔水
  const edgeAll = new Map<number, number>(), edgeWet = new Map<number, number[]>();
  const bump = (a: number, b: number, c1: number, c2: number) => {
    const k = Math.min(a, b) * 1000 + Math.max(a, b);
    edgeAll.set(k, (edgeAll.get(k) ?? 0) + 1);
    const rk = Math.min(rank[c1] || 9, rank[c2] || 9);
    if (rk <= 2) { const w = edgeWet.get(k) ?? [0, 0]; w[rk - 1]++; edgeWet.set(k, w); }
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = y * W + x, a = cellProv[c];
    if (a < 0) continue;
    if (x + 1 < W) { const b = cellProv[c + 1]; if (b >= 0 && b !== a) bump(a, b, c, c + 1); }
    if (y + 1 < H) { const b = cellProv[c + W]; if (b >= 0 && b !== a) bump(a, b, c, c + W); }
  }
  const waterEdge = new Map<number, number>();
  for (const [k, n] of edgeAll) {
    const w = edgeWet.get(k);
    if (!w) continue;
    if (w[0] >= n * 0.4) waterEdge.set(k, 1);
    else if (w[0] + w[1] >= n * 0.4) waterEdge.set(k, 2);
  }

  // 隔海相望的城邑：没有陆路相连，但可渡海进军
  for (const [x, y] of SEA_LINKS) {
    const a = seedRows.findIndex((r) => r[0] === x), b = seedRows.findIndex((r) => r[0] === y);
    if (a >= 0 && b >= 0) { neigh[a].add(b); neigh[b].add(a); waterEdge.set(Math.min(a, b) * 1000 + Math.max(a, b), 1); }
  }

  let realmCells = 0;
  const provs: ProvGeo[] = seedRows.map((row, i) => {
    const cells = Int32Array.from(lists[i]);
    let sx = 0, sy = 0, sr = 0;
    for (const c of cells) { sx += c % W; sy += (c / W) | 0; sr += rough[c]; }
    const n = Math.max(1, cells.length);
    if (row[4]) realmCells += cells.length;
    return {
      index: i, id: row[0], name: row[1], seedX: seeds[i].x, seedY: seeds[i].y,
      cells, rough: sr / n, neighbors: [...neigh[i]].sort((a, b) => a - b),
      cx: sx / n + 0.5, cy: sy / n + 0.5, wild: row[4] === null,
    };
  });
  const byId = new Map(provs.map((p) => [p.id, p.index]));
  return { W, H, cpd: geo.cpd, lon0: geo.lon0, lat1: geo.lat1, land, rough, river, waterEdge, cellProv, provs, byId, geo, realmCells };
}

/** 攻方从 sources（已控制的相邻格子）向目标省份推进时，各格被占的先后次序。 */
export function fillOrder(world: World, prov: number, fromCell: (c: number) => boolean): Int32Array {
  const { W, H, cellProv } = world;
  const cells = world.provs[prov].cells;
  const order: number[] = [];
  const seen = new Set<number>();
  const queue: number[] = [];
  for (const c of cells) {
    const x = c % W, y = (c / W) | 0;
    const nb = [x + 1 < W ? c + 1 : -1, x > 0 ? c - 1 : -1, y + 1 < H ? c + W : -1, y > 0 ? c - W : -1];
    if (nb.some((n) => n >= 0 && cellProv[n] !== prov && cellProv[n] >= 0 && fromCell(n))) {
      queue.push(c); seen.add(c);
    }
  }
  if (!queue.length) { queue.push(cells[0]); seen.add(cells[0]); }
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi];
    order.push(c);
    const x = c % W, y = (c / W) | 0;
    const nb = [x + 1 < W ? c + 1 : -1, x > 0 ? c - 1 : -1, y + 1 < H ? c + W : -1, y > 0 ? c - W : -1];
    for (const n of nb) if (n >= 0 && cellProv[n] === prov && !seen.has(n)) { seen.add(n); queue.push(n); }
  }
  return Int32Array.from(order);
}

/** 两城之间隔着的水：0 无，1 大江大河或海，2 一般河流。 */
export function waterBetween(world: World, a: number, b: number) {
  return world.waterEdge.get(Math.min(a, b) * 1000 + Math.max(a, b)) ?? 0;
}
