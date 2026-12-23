import { describe, expect, it } from 'vitest';
import { keepScroll } from '../src/scroll';

// 模拟 innerHTML 重建：每次 rebuild 都换一批新元素，新元素滚动位置为 0。
function fakeRoot(sels: string[]) {
  let els = new Map<string, { scrollTop: number }>();
  const rebuild = (keep = sels) => { els = new Map(keep.map((s) => [s, { scrollTop: 0 }])); };
  rebuild();
  return { root: { querySelector: (s: string) => els.get(s) ?? null }, rebuild, get: (s: string) => els.get(s) };
}

describe('keepScroll', () => {
  it('重建后滚动位置不变', () => {
    const f = fakeRoot(['aside.left', '.log ul']);
    f.get('aside.left')!.scrollTop = 420;
    f.get('.log ul')!.scrollTop = 35;
    keepScroll(f.root, ['aside.left', '.log ul'], () => f.rebuild());
    expect(f.get('aside.left')!.scrollTop).toBe(420);
    expect(f.get('.log ul')!.scrollTop).toBe(35);
  });

  it('不在名单里的栏位照旧回到顶部', () => {
    const f = fakeRoot(['aside.left', 'aside.right']);
    f.get('aside.left')!.scrollTop = 100;
    f.get('aside.right')!.scrollTop = 200;
    keepScroll(f.root, ['aside.left'], () => f.rebuild());
    expect(f.get('aside.left')!.scrollTop).toBe(100);
    expect(f.get('aside.right')!.scrollTop).toBe(0);
  });

  it('重建前后栏位不在时不出错', () => {
    const f = fakeRoot(['aside.left']);
    f.get('aside.left')!.scrollTop = 80;
    expect(() => keepScroll(f.root, ['aside.left'], () => f.rebuild([]))).not.toThrow();
    expect(() => keepScroll(f.root, ['aside.left'], () => f.rebuild(['aside.left']))).not.toThrow();
    expect(f.get('aside.left')!.scrollTop).toBe(0);
  });
});
