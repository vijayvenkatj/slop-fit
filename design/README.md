# Design

The live canvas: https://claude.ai/artifact/SJD4o1noB3tMTSyThEvZaZ (opens on the **v2 coach · Gauge** page).

Behaviour: `requirements.md` (v1) and `v2-coach.md` (v2 weight coach).

`canvas/` is a copy of every file on that canvas. The `.dc.html` files are canvas artboards: they render inside the canvas, not as standalone pages. `canvas.json` holds the pages, board positions and notes (requirement → screen map, navigation flow).

## Pages

| Page | What | Files |
|---|---|---|
| Round 1 | First dark directions (rejected) | `Main`, `a-*`, `b-*`, `c-*` |
| Round 2 · Light | Three light directions. **Chosen: 2 "Gauge"**, keeping direction 1's number-pad log screen | `l1-*`, `l2-*`, `l3-*` |
| v1 spec · Gauge | The full spec | `s-*`, `Dock` |
| v2 coach · Gauge | Weight coach: spec board and 9 screens | `v2-*` |

### Spec boards

- `s-foundations`: colour, type, spacing, gauge and tick-bar specs, accent rule, safe areas, motion
- `s-components`: buttons, segmented controls, chips, toast, fields, tiles, list rows, unit pills, gauge states, number pad, dock
- `Dock`: floating tab bar component, prop `active` = today | foods | progress | me
- Screens: `s-firstrun`, `s-today`, `s-nutrition`, `s-search`, `s-log`, `s-foods`, `s-newfood`, `s-recipe`, `s-import`, `s-progress`, `s-weight`, `s-body`, `s-targets`, `s-settings`

## Design system (Gauge)

Light theme only. Font: **Inter Tight**, weight 300 for big numerals.

| Token | Value |
|---|---|
| bg.canvas | `#F2F2F0` |
| bg.card | `#FFFFFF` |
| bg.sunken | `#F2F2F0` |
| bg.track | `#E6E6E2` |
| line | `#ECECE8` |
| ink.1 | `#111111` |
| ink.2 | `#6E6E69` |
| ink.inverse | `#FFFFFF` |
| dock.idle | `#B5B5B0` |
| accent.ember | `#F25C05` |
| danger | `#B42318` |
| accent.ember.soft | `#FDEBDD` (v2: only behind an ember icon) |
| quiet | `#D9D9D4` (v2: bars below goal, switch off) |

- **Ember rule:** ember means progress. Every lit tick is ember (calories, macros, micronutrients, days logged, steps, goal and phase progress), plus steps bars that reached the goal. Never text, buttons or trend lines. Ink is for actions and selections.
- **Radii:** card 30, tile 26, key 22, field 16, pill full.
- **Gauge:** 29 ticks over 180°, inner radius 104, outer 138, stroke 8, in a 300×160 box.
- **Tick bars:** calories 44 ticks, micronutrients 40, days logged 30. Lit ticks ember, unlit `#ECECE8`.
- **Dock:** black pill 358×64, inset 16. Centre "+" is a white circle; active tab is white with a dot.
- **Safe areas:** content starts at safe-area top + 16; dock bottom at safe-area bottom + 8; scroll content gets 96 bottom padding.

### v2 coach boards

- `v2-spec`: four rules, Words table (maths term → on-screen words), colour meanings, new pieces (How sure pill, result card, old → new row, choice chips), edge states, haptics H11–H14
- Every day: `v2-today`, `v2-checkin`, `v2-progress`, `v2-burn`
- Setting up: `v2-goal`, `v2-plan`, `v2-phase`, `v2-psmf` (only with Advanced diets on), `v2-settings`
- Sample numbers are one consistent timeline: Maintain from 26 Oct, Lose from 2 Nov, Diet break 30 Nov, Lose from 7 Dec; trend 86.0 → 82.6 kg, goal 78.0, daily burn 2,640, target 2,050 → 2,090.
