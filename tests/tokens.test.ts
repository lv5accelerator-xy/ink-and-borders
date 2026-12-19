import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// 样式只能用 design tokens：色值、圆角、阴影都在 tokens.css 里定义，组件样式里不许写死
// 直接读文件：vitest 会把 import 进来的 CSS 换成空串
const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const tokens = read('tokens.css');
const css = read('style.css').replace(/\/\*[\s\S]*?\*\//g, '');

describe('design tokens', () => {
  it('读到了样式文件', () => {
    expect(css.length).toBeGreaterThan(5000);
    expect(tokens.length).toBeGreaterThan(500);
  });
  it('style.css 不写死色值', () => {
    expect(css.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(\s*\d/g) ?? []).toEqual([]);
  });
  it('圆角只用 --r-* 两档', () => {
    const radii = [...css.matchAll(/border-radius:\s*([^;}]+)/g)].map((m) => m[1].trim());
    expect(radii.filter((r) => !/^(var\(--r-(sm|md)\)|0|50%)$/.test(r))).toEqual([]);
  });
  it('阴影只用一种强度', () => {
    const shadows = [...css.matchAll(/box-shadow:\s*([^;}]+)/g)].map((m) => m[1].trim());
    expect(shadows.filter((s) => !/^(var\(--shadow\)|none)$/.test(s))).toEqual([]);
  });
  it('字号走 tokens', () => {
    const sizes = [...css.matchAll(/font-size:\s*([^;}]+)/g)].map((m) => m[1].trim());
    expect(sizes.filter((s) => /\d+px/.test(s) && !s.startsWith('clamp('))).toEqual([]);
  });
  it('标题字体用 WOFF2 并开 swap', () => {
    expect(tokens).toMatch(/title\.woff2'\) format\('woff2'\)/);
    expect(tokens).toMatch(/font-display:\s*swap/);
  });
});
