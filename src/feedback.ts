// 玩家反馈：不需要后端，链到公开仓库的 GitHub 议题，预填版本与对局信息。
declare const __APP_VERSION__: string;

export const FEEDBACK_REPO = 'lv5accelerator-xy/ink-and-borders';
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

export interface FeedbackCtx {
  where: string;        // 从哪里点进来：开局画面、游戏菜单、结局
  scenario?: string;    // 剧本，如“三国 · 赤壁鏖兵”
  nation?: string;      // 所执势力
  difficulty?: string;  // 易 / 常 / 难
  historical?: boolean; // 史实模式
  date?: string;        // 游戏内日期
  ending?: string;      // 结局文字
  screen?: string;      // 窗口尺寸
  ua?: string;          // 浏览器
}

/** 附在反馈末尾的对局信息，每行一项；没有的项不写。 */
export function feedbackInfo(c: FeedbackCtx): string {
  const rows: [string, string | undefined][] = [
    ['版本', `v${APP_VERSION}`],
    ['入口', c.where],
    ['剧本', c.scenario],
    ['势力', c.nation],
    ['难度', c.difficulty && `${c.difficulty}${c.historical === undefined ? '' : ` · 史实模式${c.historical ? '开' : '关'}`}`],
    ['游戏日期', c.date],
    ['结局', c.ending],
    ['窗口', c.screen],
    ['浏览器', c.ua && c.ua.slice(0, 160)],
  ];
  return rows.filter(([, v]) => v).map(([k, v]) => `${k}：${v}`).join('\n');
}

export function feedbackTitle(c: FeedbackCtx): string {
  const tail = [c.scenario?.split(' · ').pop(), c.nation].filter(Boolean).join(' · ');
  return `试玩反馈 v${APP_VERSION}${tail ? `（${tail}）` : ''}：`;
}

export function feedbackBody(c: FeedbackCtx): string {
  return [
    '**想说的**（好玩的地方、别扭的地方、bug 都可以）：',
    '',
    '',
    '**如果是 bug，大概怎么出现的**：',
    '',
    '',
    '---',
    '<!-- 以下由游戏自动填写，不用改 -->',
    feedbackInfo(c),
  ].join('\n');
}

export function feedbackUrl(c: FeedbackCtx): string {
  const q = new URLSearchParams({ title: feedbackTitle(c), body: feedbackBody(c) });
  return `https://github.com/${FEEDBACK_REPO}/issues/new?${q.toString()}`;
}
