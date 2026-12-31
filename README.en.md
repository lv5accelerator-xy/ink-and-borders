# Ink & Borders (山河争色)

[简体中文](README.md) | **English**

[![CI](https://github.com/lv5accelerator-xy/ink-and-borders/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/lv5accelerator-xy/ink-and-borders/actions/workflows/ci.yml)

A single-player, real-time map-painting strategy game set in classic campaigns of ancient China. Pick a scenario and a power, then raise troops, advance, declare war and make peace. It runs locally in the browser, with nothing to install and no online service. The game itself is in Chinese only.

**[▶ Play online](https://lv5accelerator-xy.github.io/ink-and-borders/)** · **[▶ Mirror for mainland China](https://ink-and-borders.netlify.app/)** · **[✎ Feedback](https://github.com/lv5accelerator-xy/ink-and-borders/issues/new?template=feedback.md)**

![Playing as Qin: attack arrows, hatched occupied land, generals' seals and the alert list](docs/images/map-war.webp)

| Choose a power | Watch your color spread | Generals and city panel |
| --- | --- | --- |
| ![Faction screen: powers on the left, policy and historical goals on the right](docs/images/choose-faction.webp) | ![Animation: Qin attacks a province and its color fills in](docs/images/painting.gif) | ![Generals listed by role on the left, a city's orders and buildings on the right](docs/images/generals.webp) |

## Gameplay

- **Four scenarios**: Warring States (260–221 BC), Chu–Han (206–190 BC), Three Kingdoms from Red Cliffs (AD 208–240) and the fall of Sui (AD 617–640), each with its own cities, powers, national policies and battle notes.
- **Real-time expansion**: send a share of your troops into a neighboring province and watch your color spread. You can pause, or play at five speeds.
- **Defense**: automatic garrisons answer attacks up to a limit you set, and an alert list shows cities under attack.
- **Terrain and supply**: mountains, passes and great rivers slow attackers, and campaigns far from your core land advance more slowly.
- **Generals and city traits**: 231 historical figures serve in the years they were active, most playable powers having three attack generals, three defenders and three civil officials. Civil officials posted to a city bring gold, more in cities with horses, salt and iron, granaries or famous capitals (51 cities have such traits). An attack general can be given a plan: click towns in order and he takes them one after another. Seals on the map show where each general is.
- **Diplomacy**: claims, war score, separate peace, alliances, and coalitions that form against powers with a bad reputation.
- **History**: scripted historical events, changes of ruler, and an optional historical mode in which computer powers follow the real timeline.
- **Goals**: five to seven historical objectives per playable power, 26 achievements, and an ending that compares your chronicle with real history.
- **Winning**: hold at least 60% of the land or eliminate every rival. When the scenario's years run out, the largest power wins.

## Current version

**v0.22.0**. Version notes are written in Chinese only: see [当前版本](README.md#当前版本) and the [changelog](CHANGELOG.md).

## Running locally

Use Node.js 22.12+ (22.x, the same major version as CI) or Node.js 24 LTS.

```bash
npm ci
npm run dev        # development server
npm run build      # type check and build to dist/
npm run preview    # preview dist/
```

`dist/` is fully static. The game calls no AI or paid services.

## Controls

| Action | How |
| --- | --- |
| Select a province | Click or tap, or use the arrow keys to move to the neighbor in that direction |
| Attack | Select an enemy province and press the attack button or Enter, or right-click / Shift+click it |
| Reinforce | Use the alert list, or select your own city and press Enter, or right-click / Shift+click it |
| Pan and zoom | Drag and scroll; two fingers on a phone |
| Pause and speed | Space; number keys 0–5 |
| Jump to a city under attack | Q |
| Cancel selection | Esc |

## Saves

The game autosaves to the browser's localStorage every in-game year, on returning to the title screen and on closing the page. There are also three manual slots. Clearing site data deletes every save.

## Development and testing

```bash
npm run typecheck
npm test
```

CI runs the type check, rules tests and build on every pull request and on pushes to `main`; `main` is then published to GitHub Pages. See the [contributing guide](CONTRIBUTING.md) to get started; AI agents also follow [AGENTS.md](AGENTS.md) (both in Chinese).

## License

No license has been chosen yet, so all rights are reserved. Map data comes from Natural Earth (public domain) and the title fonts are under SIL OFL 1.1. See [CREDITS.md](CREDITS.md).
