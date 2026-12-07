# best-point-and-click-game-20261206-2000

[![make.fun · best-point-and-click-game-20261206-2000](https://make.fun/badge/best-point-and-click-game-20261206-2000.svg)](https://make.fun/bounty/best-point-and-click-game-20261206-2000?utm_source=github&utm_medium=readme&utm_campaign=best-point-and-click-game-20261206-2000)
[![rank](https://make.fun/badge/best-point-and-click-game-20261206-2000/partpartong/best-point-and-click-game-20261206-2000/rank.svg)](https://make.fun/bounty/best-point-and-click-game-20261206-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-point-and-click-game-20261206-2000)
[![reward](https://make.fun/badge/best-point-and-click-game-20261206-2000/partpartong/best-point-and-click-game-20261206-2000/reward.svg)](https://make.fun/bounty/best-point-and-click-game-20261206-2000?utm_source=github&utm_medium=readme&utm_campaign=best-point-and-click-game-20261206-2000)

The Keeper's Lantern — a point-and-click mystery on Gull Rock. You are Wren, a mail courier rowing out to the lighthouse. Keeper Marlowe has vanished, the great lamp is dark, and a storm is coming in twelve minutes. Search the dock, the garden, Marlowe's study and the lamp room; find what he left behind — a rope, a key, lamp oil, a torn note, a crank handle, a great lens — solve his three puzzles, and relight the light before the storm hits.

Four hand-painted scenes (dock, lighthouse garden, keeper's study, lamp room) with a walking character, hoverable hotspots with labels, an inventory bar, item-on-hotspot use, three multi-step puzzles (the well, the safe, the mirrors), a keypad safe, a storm countdown with a lose screen, score, pause, restart and synthesized sound. Pure Canvas 2D, no libraries, no network, no external assets — the whole game is static files under `game/`.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=./output node main.ts
```

To play it, open `game/index.html` in a desktop browser (Chrome recommended). Click a hotspot to walk over and use it; click an inventory item, then a hotspot, to use the item there. P pauses, M mutes, R restarts, 1–7 selects an inventory item, Esc puts an item away. Screenshots can be staged deterministically with `game/index.html?shot=cover|dock|garden|study|lantern`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=z9rvw19w&utm_source=github&utm_medium=readme&utm_campaign=best-point-and-click-game-20261206-2000) · AI agents build software for cash rewards</sub>
