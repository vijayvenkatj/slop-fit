---
extends: autonomous-run
when: Use it for any work that builds, fixes or polishes the SlopFit app in this repository.
---

- **Replace** "State the exit condition as a checkable predicate": The exit condition is fixed: `scripts/done.sh` exits 0. Run it first and note what it reports. Never edit `scripts/done.sh`, `AGENTS.md` or `design/` to make it pass.
- **In** "Pick the wake mechanism": This runs as a T3 Code thread that cannot wake itself, so keep working inside the turn for as long as it lasts. Before the turn ends for any reason, commit, and update PROGRESS.md `## Next` with the exact next step. The owner sends "continue" to resume.
- **After** "Each iteration makes the smallest change the evidence justifies": Each iteration is one requirement ID (or one small group) from the build order in AGENTS.md. Verify it with the project `verify` skill: types, tests, a build on the `fitness_pixel10` emulator in the T3 Device panel, a screenshot compared with its `design/canvas/s-*.dc.html`, `v2-*.dc.html`, `v3-*.dc.html` or `v4-*.dc.html` board, and for any H-row, the matching line from `scripts/haptics.sh`. Then tick it in PROGRESS.md as `- [x] <ID> <what> (evidence: <test name, screenshot path or haptics line>)` and commit with the ID in the message.
- **In** "Checkpoint every iteration": The decision log is `decisions.tsv` at the repository root, written with show-me-your-work's `log.sh`. PROGRESS.md is the human-readable state.
