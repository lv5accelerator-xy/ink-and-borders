// 静态地理：由 geo.json 与剧本城邑推算出省份（区域）的格子、邻接与地形。
// 结果只取决于输入数据，每次载入都相同，所以存档里不必保存。
import geoJson from './data/geo.json';
import { SEEDS, type SeedRow } from './scenario';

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

export const MAX_GROW_COST = 80;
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
  for (const r of geo.rivers) {
    if (r.rank > 2) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const [x0, y0] = r.pts[i - 1];
      const [x1, y1] = r.pts[i];
      rasterLine(river, W, H, x0, y0, x1, y1);
    }
  }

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
  seeds.forEach((s, i) => {
    const c = s.y * W + s.x;
    if (dist[c] === 0) return; // 两城落在同一格（不应发生）
    dist[c] = 0; cellProv[c] = i;
    heap.push(0, c);
  });
  while (heap.size) {
    const [d, c] = heap.pop();
    if (d > dist[c]) continue;
    const x = c % W, y = (c / W) | 0;
    const p = cellProv[c];
    for (let k = 0; k < 4; k++) {
      const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x;
      const ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const n = ny * W + nx;
      if (!land[n]) continue;
      const step = 1 + rough[n] * 2 + (river[n] && !river[c] ? 2.5 : 0);
      const nd = d + step;
      if (nd > MAX_GROW_COST) continue;
      if (nd < dist[n] - 1e-6 || (Math.abs(nd - dist[n]) <= 1e-6 && p < cellProv[n])) {
        dist[n] = nd; cellProv[n] = p;
        heap.push(nd, n);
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

  // 隔海相望的城邑：没有陆路相连，但可渡海进军
  for (const [x, y] of SEA_LINKS) {
    const a = seedRows.findIndex((r) => r[0] === x), b = seedRows.findIndex((r) => r[0] === y);
    if (a >= 0 && b >= 0) { neigh[a].add(b); neigh[b].add(a); }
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
  return { W, H, cpd: geo.cpd, lon0: geo.lon0, lat1: geo.lat1, land, rough, river, cellProv, provs, byId, geo, realmCells };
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
