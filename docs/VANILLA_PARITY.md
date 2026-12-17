# Torchflower design and vanilla parity

Folder `glowing_torchflower` (repo `mc_be_glowing_torchflower`; wiki and site id `glowing-torchflower`). The pack folders
keep the old working name `torchlight`. Namespace `tel_torchflower` (was `torchlight` up to 0.9.1; saved worlds: `tools/migrate_world.py`).

## Design
- Vanilla `minecraft:torchflower` is hardcoded and cannot emit light, so the mature placed flower is swapped for
  `tel_torchflower:torchflower` (light 14). Item, loot (one vanilla torchflower), dye, stew, compost, sniffer and trade routes stay vanilla by identity.
- The growing `minecraft:torchflower_crop` stays native (growth, bone meal, trampling). Mature vanilla flowers do not take bone meal, so no
  handler is added (the verifier exception in `torchlight_bp/verification_exceptions.json`; fact in `bedrock-block-families` `flora-crop-interactions.md`).
- **Crop tracking:** player-planted crops are tracked by position (dynamic property, list kept in memory, written only on change) and checked
  every 20 ticks, only while the list is non-empty; each check reads at most 32 crops in rotation (tablet budget, owner), so 200 crops light up in
  up to ~7 s. No world scanning. Crops in never-loaded chunks stay in the list (`isChunkLoaded` skip, no block read).
- **Sweeps:** one job function `sweepAround` for all: setup (box 48 wide, 24 up/down, once per world on first spawn, never again on update),
  `/scriptevent tel_torchflower:sweep` (32/16; needs cheats, developer and recovery tool only, in no player text) and the Kindler. A step is one
  column query and at most 16 swaps. They also enroll growing crops. The setup flag is set only after the start message and job begin, so a failed
  message cannot skip setup.
- **No sweep lock** (owner): writes are idempotent (the swap re-reads and swaps only a vanilla flower; enroll dedupes by position), so overlapping sweeps never double-swap.
- **Torchflower Kindler** (`tel_torchflower:torchflower_kindler`): the survival fix for unlit flowers. Use lights every unlit vanilla flower in a sphere of
  radius 16 around the feet (through glass and walls) and enrolls crops; 20-tick debounce per player, cooldown 1 s, never used up, results on the action bar.
  One gift per player on first spawn (`tel_torchflower:kindler_given`; at the feet if the inventory is full). Recipe: torchflower above a stick, unlocked by a
  torchflower, its seeds or the Kindler (a script-given item fires the unlock). Use sound `chime.amethyst_block`.
- **Effect setting:** BP manifest toggle `tel_torchflower:kindler_sphere` (default off = ring; on = sphere, shows the vertical reach), read with
  `world.getPackSettings()` per use; any value but `true` gives the ring. A toggle, not a dropdown: the toggle form is the one seen in game. [in game]
- **Arm swing:** every accepted use plays `animation.tel_torchflower.swing` (also with no flower found); other players and F5 see it, the own first-person view does not (the item has no native swing component). Offline only.
- **Soils:** eleven, identical in the block `placement_filter` and `support.js` SOILS (`tests/flower_soils.mjs`); pale moss block is one (owner saw it hold vanilla flowers).
- **Support and pistons:** block gets `minecraft:neighbor_change` `["down"]`; component `tel_torchflower:support` = `onPlace` + `onNeighborChanged`, removal by
  `setblock ... air destroy` (native loot). Support cell turning into `moving_block` or a piston head is a departure and removes the flower even if a valid soil replaces it. The
  logic is the shared `scripts/support_neighbor.js` (canonical copy `tools/shared/`, `.\mods sync-shared`); removals go through one deduplicated queue, at most 16 per step.
  Engine limit: 100 neighbour changes per chunk per tick, no fallback. [in game] clean log, piston pops once, sticky piston pull pops at once, hand/TNT/water/placement drop one flower.
  Owner rule: no looping per-block timers (the old `[2,2]` timer caused lag).
- **Support given:** none, like vanilla (torch, lantern, button, leaf litter, rail are refused on every face). A custom block gives full support unless it declares `"minecraft:support": {"shape": "stair"}` without stair states. [in game]
- **Water:** `liquid_detection` water `popped`, no waterlogging (owner). [in game] Lava burns the flower; flint and steel gives a short flame in the next block like vanilla flowers. [in game]
  `liquid_detection` is water only, so flowing lava reaching the flower cell is open (no periodic scan, no global lava interception).
- **Materials:** `block_materials.json`: profile `torchflower`, fire catch 30 / destroy 100 (Bedrock one-block-flower row, not seen in game), no adjacent-lava ignition. No note-block instrument on purpose: vanilla flowers play the default harp.
- **Tags:** none on purpose: an instant-break, script-managed replacement; a flower tag would not enable bees, pots or composting.
- **Placement offset** (owner): `random_offset` x/z -4..4 in 16 steps, no y. The component's hash is not vanilla's, so a placed flower still jumps corner to corner [in game]; maturing looks better. Selection box stays 12x14x12 (owner; 8x14x8 was reverted).
- **Names:** Kindler wording avoids lighter words: cs "Zapalovač" is a cigarette lighter (owner rejected), cs "Rozsvěcovač květin" owner-fixed. Eight target locales are AI drafts, not natively reviewed.

## Rejected (owner)
- Persistent farmland watcher: polling every farm for a rare cosmetic case.
- `minecraft:torchflower_seeds` legacy override or a player-only custom crop: global override, loses vanilla growth.
- A light block in a neighbouring cell: a block placed there turns the light off.
- Overriding vanilla bee.json: bees stay a known issue.
- A dropdown setting; held-item glow.

## Known limits
- **Pot:** a flower in a flower pot is the vanilla item in a native, unlit pot (potting uses the vanilla item; no pot handling).
- **Farmers and commands:** villagers pick torchflower seeds up (`villager_v2` lists them `pickup_only`) and plant them, but there is no crop-growth or villager-planting event (none in `reference/server-2.12.0.d.ts`), so such flowers, flowers placed by commands or structures, and flowers beyond the setup box stay unlit until a Kindler is used within 16 blocks.
- **Bees:** vanilla bee.json has a fixed block-id list naming `minecraft:torchflower`; the custom id cannot join it without overriding the bee file (rejected). No nectar, no tree nests. The vanilla item still feeds bees.
- **Pick-block:** both items are named "Torchflower", so a raw block item could appear (a dyed Starstone letter gave one); it would not fit a pot. Fallback if it turns up: `registerPickFix` in Starstone neonLetters.

## Tools and tests
- `tools/make_torchflower_texture.py` (block texture from the vanilla sprite), `make_kindler_art.py` (Kindler icon, `kindler_spark` particle; particles `kindler_ring`/`kindler_sphere` take `variable.radius` and `variable.duration` from script), `make_pack_icon.py` (both 256 px icons, shipped model turned -22°, unshaded, `bedrock-art` `pack-icons.md`). No `generators.json`, so `.\mods regen` exits 1.
- PBR: `torchflower.texture_set.json` and `torchflower_mers.tga` come from `tools/pbr_spec.json` (emissive petals like `torch_on`). Rebuild after any colour texture change: `python -I .claude/skills/bedrock-art/scripts/pbr_mers.py build mods/glowing_torchflower/tools/pbr_spec.json` (`--check` to verify).
- Suites: `crops`, `kindler`, `soils`, `support`. BP manifest is format 3 (needed for `settings`).
- Never in a RawMessage: an empty `with` container (the game rejects it).
