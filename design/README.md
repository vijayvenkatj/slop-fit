# Design

The live canvas: https://claude.ai/artifact/SJD4o1noB3tMTSyThEvZaZ (opens on the **v1 spec · Gauge** page).

`canvas/` is a copy of every file on that canvas. The `.dc.html` files are canvas artboards: they render inside the canvas, not as standalone pages. `canvas.json` holds the pages, board positions and notes (requirement → screen map, navigation flow).

## Pages

| Page | What | Files |
|---|---|---|
| Round 1 | First dark directions (rejected) | `Main`, `a-*`, `b-*`, `c-*` |
| Round 2 · Light | Three light directions. **Chosen: 2 "Gauge"**, keeping direction 1's number-pad log screen | `l1-*`, `l2-*`, `l3-*` |
| v1 spec · Gauge | The full spec | `s-*`, `Dock` |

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

- **Ember rule:** ember is only for calorie progress marks. Never for text.
- **Radii:** card 30, tile 26, key 22, field 16, pill full.
- **Gauge:** 29 ticks over 180°, inner radius 104, outer 138, stroke 8, in a 300×160 box.
- **Tick bars:** calories 44 ticks (ember); micronutrients 40 and days logged 30 (ink).
- **Dock:** black pill 358×64, inset 16. Centre "+" is a white circle; active tab is white with a dot.
- **Safe areas:** content starts at safe-area top + 16; dock bottom at safe-area bottom + 8; scroll content gets 96 bottom padding.
