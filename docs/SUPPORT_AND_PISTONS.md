# Torchflower support and pistons

Owner accepted the feature on 2026-10-09 (Bedrock 1.26.52, script service). Redesigned 2026-12-10 for Bedrock 1.26.70
(`@minecraft/server` 2.12.0): the release of `minecraft:neighbor_change` replaced the script service. Verified in game
by the owner (1.26.70, 2026-12-10): clean Content Log; a piston pushing a second grass under the flower pops it once;
a sticky piston pulling the soil pops it at once; a piston moving a neighbouring block leaves it; hand, TNT, water and
stone/sand placement as before.

Flowers pop when pushed by a piston or when their original soil moves, even if another valid soil replaces it. Native
floor support accepts grass, dirt, coarse dirt, podzol, rooted dirt (`dirt_with_roots`), moss, mud, farmland, mycelium
and muddy mangrove roots and pale moss block. Native destruction drops one vanilla torchflower.

## Design

- `blocks/torchflower.json`: `minecraft:neighbor_change` with `neighbor_directions: ["down"]`. A custom component
  with `onNeighborChanged` on a block without that component would hear all six directions, so it is declared.
- `scripts/main.js`: component `torchlight:support` = `onPlace` (stateless check, pops at once on a bad support) and
  `onNeighborChanged`. No random tick, no `onBreak`, no `pistonActivate`.
- `scripts/support.js` supplies the flower's support rule (the soil list) and the removal (`setblock ... air destroy`,
  so loot is the native vanilla flower). `scripts/support_neighbor.js` is the shared module (canonical copy
  `tools/shared/support_neighbor.js` in the workspace, `.\mods sync-shared`): a change of the support cell to
  `moving_block` or a piston head is a departure and removes the flower even when a valid soil replaces it; any other
  change is a live read of the soil. Removals go through one deduplicated queue and a job (at most 16 removals per step).
- Unavailable chunks and moving blocks read as unknown (nothing happens).
- Limit (Mojang 26.60 notes, not lifted): at most 100 neighbour changes per chunk per tick are delivered; no fallback.

## Tests

`tests/support_neighbor.mjs` (suite `support`): block configuration, component registration (no random tick, no piston
event), departure with a valid replacement, duplicate events, soil to another valid soil, air/stone, other sides,
unknown soil, an already replaced flower, placement on a bad support. `tests/flower_soils.mjs`: the eleven-soil check
that rejects stone/sand. Run `.\mods verify glowing_torchflower`. Pale moss block: the owner saw it hold vanilla
flowers (1.26.63, 2026-11-21).

## History (script service, 1.26.52 to 1.26.65)

Design rule (owner, 2026-10-11): no looping per-block timers; removing the old [2,2] timer removed the reported game
lag. TL-01 verified in game (owner, 1.26.63, 2026-11-17): breaking the soil by hand or TNT beside the flower drops
exactly one torchflower (T-1/T-2); a placed flower glows at once and a piston swapping the soil for another valid soil,
or pulling it away, pops the flower once (T-3/T-4). Rapid pistons verified in game (owner, 1.26.63, 2026-11-21).
Reusable guidance: workspace `.claude/skills/bedrock-blocks/references/support-and-pistons.md`.
