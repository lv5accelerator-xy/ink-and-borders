// 键盘选城：按方向键时，从眼下选中的城邑挪到哪一座。只算地理，不依赖画面。
import type { World } from './world';

export type Dir = 'up' | 'down' | 'left' | 'right';

/** 键盘事件的 code → 方向；不是方向键返回 null。 */
export function arrowDir(code: string): Dir | null {
  return ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as Record<string, Dir>)[code] ?? null;
}

const VEC: Record<Dir, readonly [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/**
 * 从 from 往 dir 方向挪一座城，没有可去的就返回 from。
 * 先看接壤的城：正对这个方向（左右各 45° 以内）的优先，没有再放宽到约 70°；
 * 还没有就越过海湾、荒原，找这个方向上最近的城，免得有的城用方向键走不到。
 */
export function nextProv(world: World, from: number, dir: Dir): number {
  const [dx, dy] = VEC[dir];
  const a = world.provs[from];
  const pick = (list: Iterable<number>, spread: number) => {
    let best = -1, low = Infinity;
    for (const i of list) {
      if (i === from) continue;
      const b = world.provs[i];
      const vx = b.seedX - a.seedX, vy = b.seedY - a.seedY;
      const along = vx * dx + vy * dy, off = Math.abs(vx * dy - vy * dx);
      if (along <= 0 || off > along * spread) continue;
      const cost = along + off * 2; // 越偏离方向越吃亏
      if (cost < low) { low = cost; best = i; }
    }
    return best;
  };
  for (const [list, spread] of [[a.neighbors, 1], [a.neighbors, 2.75], [world.provs.keys(), 1]] as const) {
    const p = pick(list, spread);
    if (p >= 0) return p;
  }
  return from;
}
