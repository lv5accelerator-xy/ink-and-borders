# 山河争色 · 剧本配乐及战局音效

四首 BGM 各自按剧本启动；菜单离场淡出，进入另一剧本淡入，调速与暂停不重新开播。浏览器需一次用户操作才能启动音频。音乐、音效开关分开保存，不改变存档格式。战事持续一段时间才轻抬原曲音量，不频繁切歌；本版没有额外鼓层。

| 资源 ID | Suno 原曲 |
| --- | --- |
| warring | [原始选版](https://suno.com/song/5d622ecd-6d28-4141-adf8-5782a376910e) |
| chuhan | [原始选版](https://suno.com/song/92ffc7d2-d761-41ce-9bf7-96b982da1803) |
| sanguo | [原始选版](https://suno.com/song/982dd60b-f165-4a9e-b14c-155c463dc895) |
| suimo | [原始选版](https://suno.com/song/6e0d351d-2ed0-41dc-9825-d77926e6a0af) |
| war | [原始选版](https://suno.com/song/c7e23991-53d5-4ac9-978e-c8b9ffc4189d) |
| alert | [原始选版](https://suno.com/song/0ae394c2-8cf9-4844-8752-924cdffc323d) |
| capture | [原始选版](https://suno.com/song/4ca2f057-96df-4bb1-9be0-654e5033dbf5) |
| loss | [原始选版](https://suno.com/song/14fc674e-b1ce-4c4c-b19d-35d0340ea96f) |
| victory | [原始选版](https://suno.com/song/d23b107d-2739-4444-8112-f0c9522f57c0) |
| defeat | [原始选版](https://suno.com/song/59ef5eec-be96-4295-afb4-63ce38a62384) |

敌袭使用失城 A 的前两次干木击；失城使用 B 版低锣。脚本将浏览器用资源与 WAV 母带分开，四首发行用 Ogg 已在候选曲片段内部以 1.7–2.2 秒交叠淡化处理；母带不进入本仓。六个短音效包含少量尾部淡出；只对玩家的状态变化触发。没有浏览器解码支持时保持静音并可继续游玩。

## Main theme: Shanhe Ruju

- Source (A): https://suno.com/song/dcebadd9-fa39-45c3-adea-2cdf7b243e5b
- Menu asset: 22.827 s, eight bars (source 28.93462 to 51.76194 s), 0.7135 s overlap into the opening beat and an 8 ms boundary taper; the WAV master stays outside Git.
- One loop for the entire setup menu. First browser click unlocks playback; changing scenario, faction or difficulty does not restart it. Starting or resuming a game crossfades into that scenario's music. The existing music toggle covers both.

## Ending: 终章

- Plays once after the victory/defeat cue when a game ends, fading in over 2.5 s; leaving the ending (continue conquest, new game, menu) fades it out. Asset id `bgm/ending`; the game stays silent there if the file is missing.
- Candidates (Suno, instrumental, 2026-12-20): [A](https://suno.com/song/aefc0d1b-fd3f-4d93-b97c-fcc1526e3007), [B](https://suno.com/song/6fb7f488-0670-4c94-8b10-8ab4c7bdc63b). B picked: fuller arc and a natural decay; A clips at the peak. Shipped asset: B as Ogg Vorbis q4, 48 kHz, -0.6 dB to sit with the scenario tracks, 3.5 s tail fade; the downloaded MP3 stays outside Git.
