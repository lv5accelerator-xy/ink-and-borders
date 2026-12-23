// 界面整块重建（innerHTML）时保住滚动位置。

/** 能读写滚动位置、能按选择器查找子元素的最小接口，浏览器里就是 HTMLElement。 */
export interface ScrollRoot {
  querySelector(sel: string): { scrollTop: number } | null;
}

/**
 * 重建前记下这些滚动栏的位置，重建后放回原处，免得点一下按钮或过一个月左栏就跳回顶部。
 * 重建后找不到的栏位（比如左栏收起了）就不管。
 */
export function keepScroll(root: ScrollRoot, sels: string[], rebuild: () => void) {
  const pos = sels.map((q) => root.querySelector(q)?.scrollTop ?? 0);
  rebuild();
  sels.forEach((q, i) => {
    const el = root.querySelector(q);
    if (el && pos[i]) el.scrollTop = pos[i];
  });
}
