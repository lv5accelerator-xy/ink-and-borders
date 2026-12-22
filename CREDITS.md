# 素材与数据来源

| 内容 | 来源 | 授权 |
| --- | --- | --- |
| 陆地、海岸、河流、湖泊、地形底图 | [Natural Earth](https://www.naturalearthdata.com/)，经 [xian-emperor-simulator](https://github.com/lv5accelerator-xy/xian-emperor-simulator) 处理后由 `scripts/build_map.py` 重采样 | Natural Earth 为公有领域；xian-emperor-simulator 代码为 MIT（同一作者） |
| 城邑坐标 | 按史籍记载的今地位置手工标注 | 本仓库 |
| 列国、城邑、战役说明文字 | 本仓库原创撰写 | 本仓库 |
| 国策名等标题字（`src/title.woff2`） | 霞鹜文楷，只含用到的字 | SIL OFL 1.1，见 `public/licenses/LXGWWenKai-OFL.txt` |
| 势力名、剧本标题（`src/title-song.woff2`） | 朱雀仿宋，只含用到的字 | SIL OFL 1.1，见 `public/licenses/ZhuqueFangsong-OFL.txt` |
| 配乐与音效（`public/audio/`） | 用 Suno 生成后剪辑，逐首链接见 [docs/audio.md](docs/audio.md) | 按生成时所用 Suno 账号的条款，未另行核对 |

- 游戏中没有使用任何第三方游戏（含 OpenFront、Paradox 系列）的名称、美术、地图数据、界面或代码，只借鉴了“实时扩张”“宣称、战争分数、议和”等类型玩法。
- 战国疆界为按城邑推算的近似，不是精确历史地图。
- 正文和界面用玩家系统自带的中文字体，只有标题字使用上表的字体子集。
