import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = (name) => readFileSync(new URL(`../torchlight_bp/scripts/${name}`, import.meta.url), "utf8");
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const helperUrl = dataUrl(script("support_neighbor.js"));
const { createTorchflowerSupport, FLOWER, SOILS } = await import(dataUrl(
    script("support.js").replace('"./support_neighbor.js"', JSON.stringify(helperUrl)),
));
const definition = JSON.parse(readFileSync(new URL("../torchlight_bp/blocks/torchflower.json", import.meta.url)))
    ["minecraft:block"].components;
const loot = JSON.parse(readFileSync(new URL("../torchlight_bp/loot_tables/teliendan/glowing_torchflower/blocks/torchflower.json", import.meta.url)));
const mainSource = script("main.js");

function harness() {
    const cells = new Map(), drops = [];
    const key = ({ x, y, z }) => `${x},${y},${z}`;
    const dimension = {
        id: "overworld",
        getBlock(position) {
            const typeId = cells.get(key(position));
            if (typeId === "unloaded") return undefined;
            return { typeId: typeId || "minecraft:air", location: { ...position }, dimension };
        },
        runCommand(command) {
            const match = /^setblock (-?\d+) (-?\d+) (-?\d+) air destroy$/.exec(command);
            assert.ok(match, command);
            const [, x, y, z] = match.map(Number);
            const position = { x, y, z };
            assert.equal(cells.get(key(position)), FLOWER, "drop only a real flower");
            cells.delete(key(position));
            drops.push({ position, item: loot.pools[0].entries[0].name });
        },
    };
    // The job runs to the end at once: the module's own step budget is tested in the workspace.
    const system = { runJob(generator) { for (const _ of generator); } };
    const support = createTorchflowerSupport(system);
    const put = (position, type) => cells.set(key(position), type);
    const flower = { x: 1, y: 1, z: 0 }, soil = { x: 1, y: 0, z: 0 };
    put(soil, "minecraft:dirt"); put(flower, FLOWER);
    // The engine's event: the neighbour below changed from `before` to `after` (the live world already shows `after`).
    const event = (before, after, direction = "Down") => ({
        block: dimension.getBlock(flower), dimension,
        getChanges: () => [{ direction, previousPermutation: { type: { id: before } }, blockPermutation: { type: { id: after } } }],
    });
    return { support, dimension, drops, put, flower, soil, event };
}

const tests = [];
function test(name, run) { tests.push({ name, run }); }

test("native own pop, floor filter, neighbour direction and vanilla loot match the adapter", () => {
    assert.equal(definition["minecraft:movable"].movement_type, "popped");
    assert.deepEqual(definition["minecraft:placement_filter"].conditions[0].allowed_faces, ["up"]);
    assert.deepEqual(new Set(definition["minecraft:placement_filter"].conditions[0].block_filter), SOILS);
    assert.equal(definition["minecraft:tick"], undefined, "flowers never schedule support polling");
    assert.deepEqual(definition["minecraft:neighbor_change"], { neighbor_directions: ["down"] });
    assert.ok(definition["tel_torchflower:support"]);
    assert.equal(loot.pools.length, 1); assert.equal(loot.pools[0].rolls, 1);
    assert.equal(loot.pools[0].entries.length, 1);
    assert.equal(loot.pools[0].entries[0].name, "minecraft:torchflower");
});
test("the component listens to neighbour changes only: no random tick, no piston event, no break hook", () => {
    const registration = /registerCustomComponent\("tel_torchflower:support", \{([\s\S]*?)\n    \}\);/.exec(mainSource);
    assert.ok(registration, "support component registration");
    assert.match(registration[1], /onNeighborChanged/);
    assert.match(registration[1], /onPlace/);
    assert.doesNotMatch(registration[1], /onRandomTick|onBreak/);
    assert.doesNotMatch(mainSource, /pistonActivate|observePiston/);
});
test("piston departure of the soil breaks the flower once, even when a valid soil replaces it", () => {
    const h = harness();
    h.put(h.soil, "minecraft:moving_block");
    h.support.onNeighborChanged(h.event("minecraft:dirt", "minecraft:moving_block"));
    h.put(h.soil, "minecraft:grass_block");
    assert.equal(h.drops.length, 1); assert.equal(h.drops[0].item, "minecraft:torchflower");
});
test("the same event twice drops once", () => {
    const h = harness();
    h.put(h.soil, "minecraft:moving_block");
    h.support.onNeighborChanged(h.event("minecraft:dirt", "minecraft:moving_block"));
    h.support.onNeighborChanged(h.event("minecraft:dirt", "minecraft:moving_block"));
    assert.equal(h.drops.length, 1);
});
test("soil turning into another valid soil keeps the flower", () => {
    const h = harness();
    h.put(h.soil, "minecraft:grass_block");
    h.support.onNeighborChanged(h.event("minecraft:dirt", "minecraft:grass_block"));
    assert.equal(h.drops.length, 0); assert.equal(h.dimension.getBlock(h.flower).typeId, FLOWER);
});
test("soil replaced by air or stone breaks the flower", () => {
    for (const after of ["minecraft:air", "minecraft:stone"]) {
        const h = harness();
        h.put(h.soil, after);
        h.support.onNeighborChanged(h.event("minecraft:dirt", after));
        assert.equal(h.drops.length, 1, after);
    }
});
test("a change on another side is ignored", () => {
    const h = harness();
    h.put(h.soil, "minecraft:air");
    h.support.onNeighborChanged(h.event("minecraft:dirt", "minecraft:air", "North"));
    assert.equal(h.drops.length, 0);
});
test("unloaded or moving soil stays unknown", () => {
    const h = harness();
    h.put(h.soil, "unloaded");
    h.support.onNeighborChanged(h.event("minecraft:dirt", "minecraft:stone"));
    assert.equal(h.drops.length, 0);
});
test("a flower already replaced by another block is not removed", () => {
    const h = harness();
    h.put(h.soil, "minecraft:air");
    const event = h.event("minecraft:dirt", "minecraft:air");
    h.put(h.flower, "minecraft:stone");
    h.support.onNeighborChanged(event);
    assert.equal(h.drops.length, 0);
});
test("placement on an invalid support pops at once", () => {
    const h = harness();
    h.put(h.soil, "minecraft:stone");
    h.support.check(h.dimension.getBlock(h.flower));
    assert.equal(h.drops.length, 1);
});

for (const { name, run } of tests) { run(); console.log(`PASS ${name}`); }
console.log(`${tests.length} Glowing Torchflower support regressions passed.`);
