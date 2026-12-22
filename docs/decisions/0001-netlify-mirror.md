# 0001 国内试玩镜像放在 Netlify

日期：2026-12-22　议题：#7　决定人：负责人（Jeff）

## 选了什么

GitHub Pages 照旧作为主站，每次推送到 `main` 都更新。另加 Netlify 镜像给国内玩家，只在版本号变化或手动运行时发布（`.github/workflows/netlify.yml`）。

## 为什么

- 招募国内试玩，github.io 在国内常慢或打不开。
- Netlify 免费、不用备案、可从 GitHub Actions 发布。2026 年 6 月有第三方从国内 137 个节点测一个 netlify.app 页面，131 个能打开。
- 免费计划每月 300 点：生产发布每次 15 点、流量每 GB 20 点，约等于 20 次发布或 15 GB。所以只在发版时发布。

## 放弃了什么

- Gitee Pages：2024 年起停服。
- Vercel：vercel.app 在国内常被 DNS 污染。
- 腾讯 EdgeOne Pages：免费域名在国内只给 3 小时过期的预览链接，长期地址要备案域名。
- 备案域名 + 国内托管（EdgeOne Pages、腾讯云开发）：国内最快，但要买域名、做 ICP 备案，要一到几周。以后正式推广再考虑。

## 注意

- 存档和成就存在浏览器 localStorage，按网址分开，两个站点之间不互通。
- 免费额度用完后，当月无法再发布。
