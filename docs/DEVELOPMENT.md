# Glowing Torchflower: development

Folder: `glowing_torchflower` (repository `mc_be_glowing_torchflower`); wiki and site id: `glowing-torchflower`. Pack folders, the namespace and the sweep command still use the old working name `torchlight`.

- Vanilla blocks are hardcoded and cannot be given light, so the placed flower is swapped for a
  visually identical custom block `torchlight:torchflower` (light 14). The item, loot, dye, stew,
  sniffer drops and trading stay vanilla by identity; breaking the glowing flower drops a normal
  torchflower.
- Players light unlit flowers with the Torchflower Kindler item (sphere of radius 16; gift on first spawn,
  craftable). The developer command `/scriptevent torchlight:sweep` (needs cheats, so it is in no player
  text) converts flowers and enrolls growing crops within 32 blocks, 16 up and down. The one-time setup
  sweep (48 / 24) runs on a player's first spawn in a world and does not rerun on update. All three use
  one job function, `sweepAround` in `scripts/main.js`; there is no lock, writes are idempotent.
- The Kindler's use effect is a world setting, a BP manifest toggle `torchlight:kindler_sphere` (off = ring,
  the default; on = sphere), read with `world.getPackSettings()` on every use. Any value other than `true` means
  ring. The BP manifest is format 3 (needed for `settings`; string versions, `metadata.authors`).
  Not yet verified in game (`TODO.md`); format notes: `bedrock-modding` reference 01, "Pack settings".
- First release: 0.9.0, `.\mods release glowing_torchflower --version 0.9.0` (the release tool writes the
  manifest versions, which stay 1.0.0 until then; `docs/changelog.md` in the workspace).
- Packs: `torchlight_bp/` (JSON plus Script API in `scripts/`) and `torchlight_rp/`. Pack format
  and Script API: `@minecraft/server` 2.8.0, min engine 1.21.130 (`torchlight_bp/manifest.json`).
- `tools/make_torchflower_texture.py` copies the 16x16 vanilla torchflower sprite into the RP. `tools/make_kindler_art.py` builds the Kindler icon (vanilla torchflower bloom on a piece of the vanilla stick) and the 8x8 `kindler_spark` particle texture; particles `kindler_sphere` and `kindler_ring` take `variable.radius` and `variable.duration` from script (`MolangVariableMap`).
- `tools/make_pack_icon.py` builds both 256x256 pack icons in the workspace house style (`tools/render/pack_icon.py`,
  `.claude/skills/bedrock-art/references/pack-icons.md`): the shipped crossed-plane model and texture, turned -22 degrees (yaw),
  unshaded like the block (`face_dimming` false), on the ember accent with the flame's halo (owner, 2026-12-03; it
  replaced a flat 128 px sprite).
- Deploy with `.\mods deploy glowing_torchflower` from the workspace; build the add-on locally with
  `.\mods package glowing_torchflower`. Tests: `node tests/run.mjs` (also run by `.\mods verify glowing_torchflower`).
- Unreleased player-facing changes wait in `changes/`; `CHANGELOG.md` is written by the first
  release.
- Design, support rules, limits and in-game checks: [VANILLA_PARITY.md](VANILLA_PARITY.md),
  [SUPPORT_AND_PISTONS.md](SUPPORT_AND_PISTONS.md), [WATER.md](WATER.md); open work in
  [TODO.md](TODO.md).
- Localization: nine locales use a mod-scoped contextual catalog. Read
  [LOCALIZATION.md](LOCALIZATION.md) before adding or changing player-facing text.

## PBR (Vibrant Visuals)

`torchflower.texture_set.json` and `torchflower_mers.tga` (in `torchlight_rp/textures/blocks/`) are generated from
`tools/pbr_spec.json`: the plant like vanilla torchflower, the flame-coloured petals also emissive like `torch_on`
(the block gives light 14). Rebuild after any change to the colour texture:
`python -I .claude/skills/bedrock-art/scripts/pbr_mers.py build mods/glowing_torchflower/tools/pbr_spec.json`
(from the workspace root); check with the same command plus `--check`.
