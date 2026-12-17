import { createNeighborSupport } from "./support_neighbor.js";

export const FLOWER = "tel_torchflower:torchflower";
export const SOILS = new Set([
    "minecraft:grass_block", "minecraft:dirt", "minecraft:coarse_dirt",
    "minecraft:podzol", "minecraft:dirt_with_roots", "minecraft:moss_block",
    "minecraft:pale_moss_block",
    "minecraft:mud", "minecraft:farmland",
    "minecraft:mycelium", "minecraft:muddy_mangrove_roots",
]);

export function createTorchflowerSupport(system) {
    return createNeighborSupport({
        runJob: (job) => system.runJob(job),
        read(dimension, position) {
            try { return dimension.getBlock(position); } catch { return undefined; }
        },
        describe(block) {
            if (block.typeId !== FLOWER) return undefined;
            return {
                identity: FLOWER,
                supports: [{
                    position: { ...block.location, y: block.location.y - 1 },
                    valid: (support) => SOILS.has(support.typeId),
                }],
            };
        },
        remove(block) {
            const { x, y, z } = block.location;
            // Native destruction uses the block's existing vanilla-flower loot.
            block.dimension.runCommand(`setblock ${x} ${y} ${z} air destroy`);
        },
    });
}
