# Torchflower vanilla parity

Target Bedrock 1.26.52 / Script API 2.8.0. History: see git (inspection narratives, deploy logs, seed-override probe).

## Design
- Vanilla `minecraft:torchflower` is hardcoded and cannot emit light, so the mature placed flower is swapped for
  `torchlight:torchflower` (light 14). Item, loot (one vanilla torchflower), dye, stew, compost and bee-feed routes stay vanilla by identity.
- The growing `minecraft:torchflower_crop` stays fully native (growth, bone meal, trampling). Mature vanilla flowers do not
  reproduce with bone meal, so no handler is added (see VERIFIER_WARNINGS.md).
- Player-planted crops are tracked by position (persisted) and re-checked every 20 ticks (1 s; 100 until 2026-11-17, owner saw a several-second delay in game; the 1 s value is not re-tested yet) only while the list is non-empty. Since 2026-11-21 each check reads at most 32 crops in rotation (owner decision, tablet budget): on a farm of <= 32 crops a grown crop still glows within ~1 s, on a bigger farm it may take N/32 seconds (e.g. 200 crops: up to ~7 s).
  No world scanning. Setup sweep (once per world), the Torchflower Kindler and the developer command `/scriptevent torchlight:sweep` also enroll growing crops they find; one save at the end of the job.
- **Torchflower Kindler** (`torchlight:torchflower_kindler`, since 2026-11-29): the survival fix for flowers that stay unlit. Use it (`onUse` and `onUseOn` go to one handler, per-player debounce of 20 ticks) and a job lights every unlit vanilla flower in a sphere of radius 16 around the feet block (squared distance <= 256), through glass and walls, and enrolls growing crops. One job function (`sweepAround`) serves the setup sweep (48/24 box), the command (32/16 box) and the Kindler (sphere 16); results go to the action bar. Every player gets one on first spawn (`torchlight:kindler_given`, dropped at the feet if the inventory is full); the recipe is a torchflower above a stick, unlocked by a torchflower, its seeds or owning the Kindler (a script-given item fires the unlock; `bedrock-items` reference).
- **No sweep lock.** Correctness comes from idempotent writes: the swap re-reads the block just before writing and swaps only a vanilla `minecraft:torchflower`, and `enrollCrops` dedupes by position key. Overlapping sweeps (two players, setup plus Kindler) never double-swap or double-enroll (`tests/kindler.mjs`). The old `sweepRunning` flag and the `sweep.busy` message are removed.
- The `/scriptevent` command needs cheats (turning cheats on disables achievements), so it is developer-only and is in no player text.
- Soils: eleven soils in both the block `placement_filter` and `support.js` SOILS (includes mycelium, muddy mangrove roots;
  pale moss block added 2026-11-21 after the owner saw it hold vanilla flowers).
- Support given: none, like vanilla `minecraft:torchflower` (engine sweep, game 1.26.70, 2026-12-13: vanilla refuses
  torch, lantern, button, leaf litter and rail on every face). A custom block without `minecraft:support` gives full
  support, so the flower declares `"minecraft:support": {"shape": "stair"}` with no stair states (owner 2026-12-13;
  verified in game by the owner the same day, 8ba19cf).
- Fire: catch 30 / destroy 100 (Bedrock one-block-flower row). Water pops it (WATER.md). Pistons and soil motion: SUPPORT_AND_PISTONS.md.

## Owner decisions
- 2026-10-21: restore the two missing soils, correct fire values, enroll sweep-found crops.
- 2026-10-23: farmer-planted torchflowers stay unlit until a sweep runs nearby (README line); no new code.
- 2026-10-23: rejected, a persistent farmland watcher (point checks on every farm to catch a rare cosmetic case; contradicts the no-polling goal).
- 2026-10-23: rejected, the `minecraft:torchflower_seeds` legacy override and a player-only custom crop swap (global override, new crop content, loses exact vanilla growth). Probe pack removed.
- 2026-11-29 (owner): the Torchflower Kindler item lights unlit flowers so survival players need no command. Sphere of radius 16 around the player, through glass and walls. One free gift per player on first spawn, craftable (torchflower above stick), recipe unlocked by a torchflower, its seeds or the Kindler. Idempotent writes replace the sweep lock (see above). The flower swap stays. Rejected: a light block in a neighbouring cell (confusing: a block placed there turns the light off); overriding the vanilla bee file (bees stay a known issue). Held-item glow dropped; the use sound (`chime.amethyst_block`) stays.
- 2026-11-29 (owner): the use effect is a world setting, ring (default, more readable) or sphere (shows the up/down reach). Both particles ship (`kindler_ring.json`, `kindler_sphere.json`). Implemented as a BP manifest toggle "sphere effect" (default off = ring) read with `world.getPackSettings()` on every use; an absent or non-`true` value gives the ring. A toggle, not a dropdown: the toggle form is the one already verified in game (Lothlorien RP); dropdowns are documented but untried by us.
- Owner game results, Bedrock 1.26.65, 2026-11-29: passed: use while aiming at glass, a block and air; a flower behind glass lights; held use triggers once per second and the cooldown overlay shows; the recipe unlocks (also from the first-join gift); the gift on first join and at the feet when the inventory is full; the sound fits; the particles reach into the distance (16 blocks not measured exactly). Not tested: a touch device. Not yet tested: the pack setting itself.
- 2026-11-21: pale moss block is a soil. The crop checker budget and the sweep job slicing ship without a game check.
  Unlit farmer-planted and far-away flowers were revisited on 2026-11-29: the Torchflower Kindler.
- 2026-11-22: glowing torchflowers use vanilla flower offsets (owner): `minecraft:random_offset` x/z range -4..4, steps 16, no y, so the swapped flower sits in a random corner like a vanilla one. Not yet verified in game: does the offset equal vanilla's per-position hash (no jump on placement/maturing)? Check: place a poppy, note the spot, break it, place a torchflower there. Owner game check 2026-11-22: placement still jumps (corner to corner), so the component's offset is not vanilla's hash; maturing looks better. Selection box stays 12x14x12 (owner: same size as before; a shrink to 8x14x8 in 3591229 was reverted).

## Known limits
- Farmers can plant torchflower seeds only if a player gives or drops them; the mature flower then stays unlit until a Kindler is used nearby. Stable 2.8 has no crop-growth or villager-planting event (and none in 2.11.0 or 2.12.0-beta: d.ts grep, 2026-11-29). Vanilla `villager_v2` (1.26.20 file in `reference/vanilla/current`) lists `minecraft:torchflower_seeds` with `pickup_only` and `stored_in_inventory`, so villagers do pick the seeds up (documented, 2026-11-29, Bedrock 1.26.65).
- Crops in chunks that never reload stay in the tracked list; the checker skips them with `isChunkLoaded` (no block read) and drops an entry only when its chunk is loaded and the block is no longer a growing crop.
- Bees: the custom placed block is not recognised for nectar or tree nests. `bee.json` (1.26.30 file) uses a fixed block-id list that names `minecraft:torchflower`, so the custom id cannot join it without overriding the bee file; the owner rejected that override on 2026-11-29 (documented, Bedrock 1.26.65). Bees stay a known issue. Normal potting uses the vanilla item and leaves a native, unlit pot.

## In-game results (owner, Bedrock 1.26.63, 2026-11-21)
- Pistons, including rapid pushes: correct (one pop, one drop).
- Lava burns the glowing flower.
- Flint and steel on the flower: the flower disappears and a short-lived flame appears in the next block, the same as
  vanilla flowers.
- Pale moss block holds vanilla flowers, so it is now a torchflower soil (placement in game not re-checked after the change).
- Earlier passes: crop to flower after reload, bone meal on a mature flower, water pop, pick-block
  (`TEST_FEEDBACK_2026-10-25.md`).

## Bedrock 26.60 impact (2026-10-27, documented only)

Source review against the 26.60 changelog and API 2.11.0 / 2.12.0-beta declarations; nothing tested in game.

- Verdict at the time: no change required (history; the support service and its `onBreak` hook were replaced on 1.26.70, see the final design below).
- Unaffected: `collision_box: false` and the format 1.21.120 block (the single-object `collision_box` rejection starts at format 1.26.60; whether `false` and `selection_box` stay valid there is unknown, re-check before any bump); loot table has no format_version or functions; no lighting change for custom `light_emission`.
- Final design (1.26.70, 2026-12-10, tested game 1.26.70; documented, not yet checked in game): the released `minecraft:neighbor_change` (`["down"]`) and `onNeighborChanged` replace the scripted support service. See `SUPPORT_AND_PISTONS.md`. Flowing lava next to the flower stays open (`liquid_detection` is water only).
- `liquid_detection` is still water only, so the flowing-lava item is unchanged. No crop-growth event in 2.11.0; the crop poll stays (20 ticks).
- Owner checks on 26.60: break the soil under a placed flower (exactly one drop, no content-log warning); two rapid piston pushes of the soil (one pop, one drop); piston replacing the soil with another valid soil pops the flower; light 14, water pop, crop-to-flower after reload.

## Performance (2026-11-21, Bedrock 1.26.63; budget tests in `tests/crop_lifecycle.mjs`)

- Crop list: kept in memory (loaded once at worldLoad, written to the dynamic property only when it changes). Checker call: <= 32 chunk checks + <= 32 `getBlock`, no JSON parse (was: parse + one read per tracked crop, every second).
- Sweep / setup migration: a job step is one filtered column query plus at most 16 glow swaps, then it yields (was: every hit of the column in one step, up to 256 writes).
- Not measured in game (no DIAG build); the counts come from the counting mock. Tracking many crops at once (sweep end) is one dedupe pass plus one property write.

## Gaps found in the vanilla audit (2026-12-16, game 1.26.70; offline tests only, not seen in game)

- **Kindler arm swing:** every accepted use plays `animation.torchlight.swing` (RP `animations/swing.animation.json`, written by
  `.claude/skills/bedrock-scripting/scripts/gen_swing_animation.py`), also when no flower is found, like the ring and the sound. Other
  players and F5 see it, the own first-person view does not. The item has no component that swings natively.
- **Creative pick-block: no change.** The owner's check T3 ("Pick-block on the flower -> vanilla torchflower item", Bedrock 1.26.52) was
  reported OK on 2026-10-25. Both items are named "Torchflower", so a raw block item could have been missed there (a dyed Starstone letter
  gave one on 1.26.65); the raw item would not fit into a flower pot. If it turns up: the `registerPickFix` pattern in Starstone's `neonLetters.js`.
