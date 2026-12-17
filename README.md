# 山河争色

**简体中文**

[![CI](https://github.com/lv5accelerator-xy/ink-and-borders/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lv5accelerator-xy/ink-and-borders/actions/workflows/ci.yml)

英文名 Ink & Borders。以战国七雄为剧本的单机实时“填色”争霸网页游戏：选一国，在古代中国山河上募兵、进军、宣战、议和，从前 260 年长平之役打到前 221 年。浏览器本地运行，无需安装、无需联网服务。

![舆图：七雄疆域、进军箭头与沦陷区斜纹](docs/images/screenshot-map.webp)

## 玩法

- **七雄任选**：秦、赵、楚、齐、魏、韩、燕各有国力与电脑性格；东周、鲁、卫为小国。开局即长平之役，秦赵交兵。
- **实时填色**：按比例分出兵力点击邻省进攻，颜色在省内逐步铺开；兵力随时间回复，上限取决于疆域与城邑。可暂停，1 至 4 档速度。
- **营建**：筑城提高兵力上限，修关隘加固防守，开市集多收钱；兵不够时可花钱募兵。
- **宣称与宣战**：无宣称开战会损稳定、涨恶名；打赢积累战争分数，可索取城邑或赔款，也可求和让地。
- **合纵连横**：恶名过高的强国会招致周边合纵；可结盟、赠礼、拉盟友参战，背盟要付代价。
- **经典战役**：长平、邯郸、晋阳、阏与、即墨等十处古战场，占领时弹出战役纪事。
- **胜负**：一统六成以上疆土或灭尽六国即胜；国土尽失即败；到前 221 年未分胜负，疆域第一者胜。

## 当前版本

<!-- CURRENT_VERSION_START -->
**v0.1.0**
第一版可玩原型：战国剧本、七雄可选、三档难度、宣称宣战议和、结盟与合纵、三种营建、自动存档。
<!-- CURRENT_VERSION_END -->

## 本地运行

需要 Node.js 22 或更高版本。

```bash
npm install
npm run dev        # 开发服务器，打开终端显示的地址
npm run build      # 类型检查并输出到 dist/
npm run preview    # 预览 dist/
```

`dist/` 为纯静态文件，可放到任意静态服务器。游戏不调用任何 AI 或付费接口。

## 操作

| 操作 | 方式 |
| --- | --- |
| 选省 | 点击（手机轻点） |
| 进攻 | 选中敌省后点“进攻”，或右键、Shift+点击 |
| 平移、缩放 | 拖动、滚轮；手机双指 |
| 暂停、调速 | 空格；数字键 0–4 |
| 取消选择 | Esc |

## 存档

- 每过一年、回到开局画面和关闭页面时自动保存在浏览器 localStorage，开局画面可“继续上局”。
- 只保留一份存档；开新局会覆盖。清理网站数据会丢失存档。

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `index.html` | 入口页 |
| `src/sim.ts` | 规则核心：兵力、经济、进攻、宣称、战争分数、议和、恶名、合纵、胜负；不依赖画面 |
| `src/ai.ts` | 电脑国家的决策 |
| `src/scenario.ts` | 战国剧本：列国、城邑、初始关系与战役纪事 |
| `src/world.ts` | 由地图数据生成省份与邻接 |
| `src/render.ts`、`src/ui.ts`、`src/main.ts` | Canvas 舆图、界面与输入 |
| `src/save.ts` | 存档与设置 |
| `src/data/geo.json`、`public/terrain.webp` | 生成好的地图数据与地形底图 |
| `scripts/build_map.py` | 地图数据生成脚本 |
| `tests/` | Vitest 规则测试 |

## 开发与测试

```bash
npm run typecheck   # TypeScript 严格检查
npm test            # 规则测试：固定种子跑完整局，检查不变量与胜负
npm run build:map -- /path/to/xian-emperor-simulator   # 重建地图数据
```

推到 `main` 或开 PR 时，CI 会跑类型检查、规则测试和构建。

## 文档

- [素材与数据来源](CREDITS.md)

## 授权

- 授权尚未决定，暂未附许可证文件；在此之前保留全部权利。
- 地图数据来自 Natural Earth 公有领域数据，见 [CREDITS.md](CREDITS.md)。
