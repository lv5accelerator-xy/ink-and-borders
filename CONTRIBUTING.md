# 贡献指南

欢迎反馈问题、提建议和改代码。

## 反馈

- 遇到 bug：填 [Bug 报告](https://github.com/lv5accelerator-xy/ink-and-borders/issues/new?template=bug.yml)，写清浏览器、剧本和能否复现。
- 试玩感想和建议：填[试玩反馈](https://github.com/lv5accelerator-xy/ink-and-borders/issues/new?template=feedback.md)，或在游戏里点“意见反馈”，版本和对局信息会自动带上。

## 把项目跑起来

需要 Node.js 22.12+（22.x）或 24 LTS。

```bash
npm ci
npm run dev
```

打开终端显示的地址就能玩。各文件的用途见 README 的[仓库结构](README.md#仓库结构)。

## 改代码

1. 先开议题说明想改什么，避免和正在做的事撞车。改错字这类小改动可以直接提 PR。
2. 从最新的 `main` 开分支，一条分支只做一件事。
3. `src/sim.ts` 是规则核心，不依赖画面。改规则时补上或更新 `tests/` 里的测试。
4. 新素材要写明来源和授权，登记到 [CREDITS.md](CREDITS.md)。
5. 提 PR 前跑一遍：

   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

6. PR 按模板填写，没跑的测试写「未跑」。自己手写的代码，「执行者」填「人工」。

PR 由负责人审核合并，合并到 `main` 后试玩页会自动更新。用 AI 写代码的，另外遵守 [AGENTS.md](AGENTS.md)。

## 授权

项目还没有选定许可证，目前保留全部权利。打算复用代码或提交较大的改动，请先在议题里问一声。
