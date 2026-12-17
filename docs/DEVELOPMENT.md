# Glowing Torchflower: development

Design, owner decisions, limits, tools: [VANILLA_PARITY.md](VANILLA_PARITY.md); status: [TODO.md](TODO.md).

- Packs: `torchlight_bp/` (JSON plus Script API in `scripts/`; `@minecraft/server` 2.12.0, min engine 1.26.70, block and item format 1.26.70) and `torchlight_rp/`.
- Build, test, deploy, release: workspace `AGENTS.md` (`.\mods verify|deploy|package glowing_torchflower`); suites `crops`, `kindler`, `soils`, `support`.
- `scripts/message_helper.js` and `support_neighbor.js` are copies of `tools/shared/`: change them only there, then `.\mods sync-shared`.
- Unreleased player-facing changes wait in `changes/`.
