# Glowing Torchflower: status

Released 0.9.1 on Bedrock 1.26.70; no release blocker. Unreleased: `changes/` (coloured light, Kindler swing, map colour).

## Open in-game checks

| Check | How | Why still open |
|---|---|---|
| Kindler arm swing | use it while a second player watches, and in F5 | unreleased, offline only |
| Kindler on a touch device | tap to use | never tested |
| Crop checker budget | a farm of 100+ crops: grown ones light up within seconds, no hitch | counted with a mock, never seen in game |
| Flowing lava | let flowing lava reach the flower cell and compare with a vanilla flower | `liquid_detection` is water only |

## Later

- A generator registry (`tools/generators.json`) for the three art tools and the PBR build, so `.\mods regen` can check them.
