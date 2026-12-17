import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { harness } from "./harness.mjs";

const KINDLER = "tel_torchflower:torchflower_kindler", FLOWER = "minecraft:torchflower", CROP = "minecraft:torchflower_crop", GLOW = "tel_torchflower:torchflower";
const use = (h, player, event = "onUse") => h.itemComponents.get("tel_torchflower:kindler")[event]({ source: player });
const at = (h, tick) => { h.system.currentTick = tick; };
const msgKeys = player => player.bars.map(m => m[0]);

// The item and its component: stack 1, hand equipped, cooldown 1 s, one component with both use callbacks.
{
    const item = JSON.parse(readFileSync(new URL("../torchlight_bp/items/torchflower_kindler.json", import.meta.url), "utf8"))["minecraft:item"];
    assert.equal(item.description.identifier, KINDLER);
    assert.equal(item.components["minecraft:max_stack_size"], 1);
    assert.equal(item.components["minecraft:hand_equipped"], true);
    assert.deepEqual(item.components["minecraft:cooldown"], { category: "tel_torchflower:kindler", duration: 1.0 });
    assert.ok("tel_torchflower:kindler" in item.components && !("minecraft:durability" in item.components));
    const h = await harness();
    assert.deepEqual(Object.keys(h.itemComponents.get("tel_torchflower:kindler")).sort(), ["onUse", "onUseOn"]);
    const recipe = JSON.parse(readFileSync(new URL("../torchlight_bp/recipes/torchflower_kindler.json", import.meta.url), "utf8"))["minecraft:recipe_shaped"];
    assert.deepEqual(recipe.pattern, ["F", "S"]); assert.deepEqual(recipe.tags, ["crafting_table"]);
    assert.deepEqual(recipe.unlock.map(u => u.item), [FLOWER, "minecraft:torchflower_seeds", KINDLER]);
}
console.log("PASS kindler definition: stack 1, cooldown, one component with onUse and onUseOn, recipe and unlocks");

// Sphere filter: a sphere of radius 16 around the feet block, not the 33 x 33 x 33 box.
{
    const h = await harness(), p = h.makePlayer("a", { at: { x: 0.7, y: 0, z: 0.2 } });
    const inside = [[16, 0, 0], [-16, 0, 0], [0, 16, 0], [0, -16, 0], [0, 0, 16], [11, 11, 0], [9, 9, 9]];   // 256 and 242 / 243
    const outside = [[12, 12, 0], [16, 16, 16], [17, 0, 0], [0, 0, -17], [10, 10, 10], [12, 0, 12]];       // box corners and beyond
    const put = ([x, y, z]) => h.put(x, FLOWER, y, z);
    const lit = inside.map(put), dark = outside.map(put);
    const crop = h.put(0, CROP, 15, 2), farCrop = h.put(13, CROP, 13, 0);
    use(h, p); h.finishJob();
    assert.ok(lit.every(b => b.typeId === GLOW), "edge at squared distance 256 and inside are lit");
    assert.ok(dark.every(b => b.typeId === FLOWER), "box corners and flowers beyond 16 stay unlit");
    assert.deepEqual(JSON.parse(h.props.get("tel_torchflower:pending_crops")), [{ x: 0, y: 15, z: 2, d: "overworld" }], "only the crop inside the sphere is enrolled");
    assert.equal(farCrop.typeId, CROP);
    assert.deepEqual(p.bars, [["kindler.lit", inside.length]]);
    assert.ok(h.volumeCalls.every(c => c.to.x - c.from.x <= 15 && c.to.z - c.from.z <= 15), "16 x 16 tiles");
    assert.ok(h.volumeCalls.every(c => c.from.y >= -16 && c.to.y <= 16), "Y range is the sphere's");
    // Y is clamped to the dimension's height range
    const low = await harness(), q = low.makePlayer("b", { at: { x: 0, y: -60, z: 0 } });
    low.put(0, FLOWER, -64, 0); low.put(1, FLOWER, 300, 0);
    use(low, q); low.finishJob();
    assert.ok(low.volumeCalls.every(c => c.from.y >= -64 && c.to.y <= 319));
    assert.equal(low.cells.get("0,-64,0").typeId, GLOW);
}
console.log("PASS sphere filter: edge at 16 included, box corners excluded, Y clamped");

// Overlapping sweeps never double-swap or double-enroll (no lock; idempotent writes).
{
    const h = await harness(), a = h.makePlayer("a"), b = h.makePlayer("b", { at: { x: 3, y: 0, z: 3 } });
    for (let i = 0; i < 30; i++) h.put(i % 6, FLOWER, Math.floor(i / 6), 1);
    for (let i = 0; i < 5; i++) h.put(i, CROP, 0, 5);
    use(h, a); use(h, b);
    assert.equal(h.jobs.length, 2, "both sweeps run; nothing locks the second one out");
    h.finishInterleaved();
    assert.equal(h.counts.set, 30, "every flower is swapped exactly once");
    assert.equal(JSON.parse(h.props.get("tel_torchflower:pending_crops")).length, 5, "every crop is enrolled exactly once");
    const lit = [a, b].reduce((n, p) => n + p.bars.filter(m => m[0] === "kindler.lit").reduce((s, m) => s + m[1], 0), 0);
    assert.equal(lit, 30, "the two reports add up to the flowers, no flower is claimed twice");
    // crop enrollment race: no flowers, same crops, two sweeps
    const g = await harness(), c = g.makePlayer("c"), d = g.makePlayer("d");
    for (let i = 0; i < 5; i++) g.put(i, CROP, 0, 5);
    use(g, c); use(g, d); g.finishInterleaved();
    assert.equal(JSON.parse(g.props.get("tel_torchflower:pending_crops")).length, 5);
    const tracked = [c, d].flatMap(p => p.bars).filter(m => m[0] === "kindler.crops").reduce((s, m) => s + m[1], 0);
    assert.equal(tracked, 5, "newly tracked counts add up to the crops");
    // setup plus Kindler overlapping
    const s = await harness(), e = s.makePlayer("e");
    for (let i = 0; i < 20; i++) s.put(i, FLOWER, 0, 2);
    s.fire("playerSpawn", { initialSpawn: true, player: e }); use(s, e);
    assert.equal(s.jobs.length, 2); s.finishInterleaved();
    assert.equal(s.counts.set, 20);
    // command sweep plus Kindler
    const k = await harness(), f = k.makePlayer("f");
    for (let i = 0; i < 20; i++) k.put(i, FLOWER, 0, 2);
    k.fire("scriptEventReceive", { id: "tel_torchflower:sweep", sourceEntity: f }); use(k, f);
    k.finishInterleaved(); assert.equal(k.counts.set, 20);
    // the swap re-reads the block: a flower that changed after the column query is not touched
    const r = await harness(), g2 = r.makePlayer("g"), x = r.put(1, FLOWER), y = r.put(2, FLOWER);
    use(r, g2); r.stepJob(); x.typeId = "minecraft:stone"; y.typeId = GLOW;
    r.finishJob(); assert.equal(x.typeId, "minecraft:stone"); assert.equal(r.counts.set, 0, "only a vanilla flower is ever swapped");
}
console.log("PASS overlapping sweeps: one swap and one enrollment per target");

// Budget: at most one getBlocks and at most 16 writes per job step, whatever the sweep.
{
    const h = await harness(), p = h.makePlayer("a");
    for (let i = 0; i < 100; i++) h.put(i % 4, FLOWER, Math.floor(i / 4) % 10, Math.floor(i / 40));
    use(h, p);
    let worstWrites = 0, worstReads = 0, steps = 0;
    while (h.jobs.length) {
        const w = h.counts.set, q = h.volumeCalls.length;
        h.stepJob();
        worstWrites = Math.max(worstWrites, h.counts.set - w); worstReads = Math.max(worstReads, h.volumeCalls.length - q);
        assert.ok(++steps < 5000);
    }
    assert.ok(worstWrites <= 16, `worst step wrote ${worstWrites}`); assert.equal(worstWrites, 16);
    assert.ok(worstReads <= 1, `worst step ran ${worstReads} getBlocks`);
    assert.equal(h.counts.set, 100); assert.equal(h.volumeCalls.length, 9, "3 x 3 tiles of 16 x 16 for the sphere's box");
}
console.log("PASS kindler budget: <= 1 getBlocks and <= 16 writes per step");

// Gift: once per player, independent of the setup, dropped at the feet when the inventory is full.
{
    const h = await harness(); h.props.set("tel_torchflower:migrated_v1", true);
    const a = h.makePlayer("a"), full = h.makePlayer("full", { slots: 0, at: { x: 5, y: 6, z: 7 } });
    h.fire("playerSpawn", { initialSpawn: false, player: a });
    assert.equal(a.items.length, 0, "a respawn is not a first spawn");
    h.fire("playerSpawn", { initialSpawn: true, player: a }); h.fire("playerSpawn", { initialSpawn: true, player: a });
    assert.deepEqual(a.items.map(i => [i.typeId, i.amount]), [[KINDLER, 1]], "one Kindler, once");
    assert.equal(h.droppedItems.length, 0); assert.equal(h.jobs.length, 0, "the gift does not need the setup");
    h.fire("playerSpawn", { initialSpawn: true, player: full }); h.fire("playerSpawn", { initialSpawn: true, player: full });
    assert.equal(full.items.length, 0);
    assert.equal(h.droppedItems.length, 1, "full inventory: dropped once");
    assert.deepEqual([h.droppedItems[0].stack.typeId, h.droppedItems[0].location], [KINDLER, { x: 5, y: 6, z: 7 }]);
    const later = h.makePlayer("later"); h.fire("playerSpawn", { initialSpawn: true, player: later });
    assert.equal(later.items.length, 1, "a player joining later gets one too");
    // first world setup and gift together
    const s = await harness(), n = s.makePlayer("n"); s.fire("playerSpawn", { initialSpawn: true, player: n });
    assert.equal(n.items.length, 1); assert.equal(s.jobs.length, 1, "setup still starts");
}
console.log("PASS gift: once per player, dropped when the inventory is full, independent of the setup");

// Debounce: onUse and onUseOn together, and a held button, start at most one sweep per 20 ticks per player.
{
    const h = await harness(), a = h.makePlayer("a"), b = h.makePlayer("b");
    at(h, 100); use(h, a, "onUse"); use(h, a, "onUseOn");
    assert.equal(h.jobsStarted, 1, "onUse and onUseOn in the same tick start one sweep");
    for (let t = 101; t < 120; t++) { at(h, t); use(h, a); }
    assert.equal(h.jobsStarted, 1, "a held button inside 20 ticks starts nothing");
    use(h, b); assert.equal(h.jobsStarted, 2, "another player is not debounced");
    at(h, 120); use(h, a); assert.equal(h.jobsStarted, 3, "after 20 ticks the next use runs");
    for (let t = 121; t <= 219; t++) { at(h, t); use(h, a); }
    assert.equal(h.jobsStarted, 3 + 4, "held for 100 more ticks: one sweep per second");
    assert.equal(a.cooldowns.length, 6, "the hotbar cooldown starts with each accepted use (ticks 100, 120, 140, 160, 180, 200)");
    assert.ok(a.cooldowns.every(c => c.category === "tel_torchflower:kindler" && c.ticks === 20));
    assert.deepEqual(a.swings, Array(6).fill("animation.tel_torchflower.swing"), "one arm swing per accepted use, none for a debounced one");
    const swing = JSON.parse(readFileSync(new URL("../torchlight_rp/animations/swing.animation.json", import.meta.url), "utf8"));
    assert.ok(a.swings[0] in swing.animations, "the resource pack has the swing");
    // No component of the item swings on its own, so the scripted swing is the only one (bedrock-scripting arm-swing.md).
    const { components } = JSON.parse(readFileSync(new URL("../torchlight_bp/items/torchflower_kindler.json", import.meta.url), "utf8"))["minecraft:item"];
    for (const native of ["throwable", "projectile", "entity_placer", "block_placer"]) assert.ok(!(`minecraft:${native}` in components), native);
    h.fire("playerLeave", { playerId: "a" }); at(h, 220); use(h, a);
    assert.equal(h.jobsStarted, 8, "tick 220 is due again; the leave handler only drops the stored tick");
}
console.log("PASS debounce: one sweep per 20 ticks per player, both triggers share it");

// Effects: always play, also when nothing is found; the pack setting picks ring (default) or sphere; spark counts are capped.
{
    const h = await harness(), p = h.makePlayer("a", { at: { x: 2, y: 3, z: 4 } });
    at(h, 1000); use(h, p); h.finishJob();
    assert.deepEqual(p.bars, [["kindler.empty"]]);
    assert.equal(h.particles.length, 1); assert.equal(h.particles[0].id, "tel_torchflower:kindler_ring", "default effect is the ring");
    assert.equal(h.particles[0].vars.floats["variable.radius"], 16); assert.ok(h.particles[0].vars.floats["variable.duration"] > 0);
    assert.equal(h.sounds.length, 1); assert.equal(h.sounds[0].id, "chime.amethyst_block");
    // the pack setting is read on every use: sphere only for exactly true; absent, other types and a failing read give the ring
    const effect = async (setting) => {
        const e = await harness(), q = e.makePlayer("q");
        if (setting !== undefined) e.packSettings["tel_torchflower:kindler_sphere"] = setting;
        use(e, q); e.finishJob(); return e.particles[0].id;
    };
    assert.equal(await effect(false), "tel_torchflower:kindler_ring"); assert.equal(await effect(true), "tel_torchflower:kindler_sphere");
    assert.equal(await effect(undefined), "tel_torchflower:kindler_ring", "missing value");
    for (const odd of ["sphere", "true", 1, null, "ring"]) assert.equal(await effect(odd), "tel_torchflower:kindler_ring", `unknown value ${odd}`);
    h.packSettings["tel_torchflower:kindler_sphere"] = true; at(h, 1100); use(h, p); h.finishJob();
    assert.equal(h.particles.at(-1).id, "tel_torchflower:kindler_sphere", "changed setting applies on the next use");
    h.packSettings["tel_torchflower:kindler_sphere"] = false; at(h, 1200); use(h, p); h.finishJob();
    assert.equal(h.particles.at(-1).id, "tel_torchflower:kindler_ring");
    // the setting is declared in the BP manifest as a toggle, off by default (ring), with a localized text key
    const manifest = JSON.parse(readFileSync(new URL("../torchlight_bp/manifest.json", import.meta.url), "utf8"));
    assert.equal(manifest.format_version, 3);
    assert.deepEqual(manifest.settings, [{ type: "toggle", text: "tel_torchflower.settings.kindler_sphere", name: "tel_torchflower:kindler_sphere", default: false }]);
    // no leftover developer switch
    const src = readFileSync(new URL("../torchlight_bp/scripts/main.js", import.meta.url), "utf8");
    assert.ok(!/kindler_effect|TEMPORARY/.test(src), "no temporary switch in main.js");
    // counts: 40 flowers and 40 crops give at most 32 of each spark
    const big = await harness(), q = big.makePlayer("q");
    for (let i = 0; i < 40; i++) { big.put(i % 8, FLOWER, Math.floor(i / 8), 0); big.put(i % 8, CROP, Math.floor(i / 8), 3); }
    use(big, q); big.finishJob();
    const count = id => big.particles.filter(x => x.id === id).length;
    assert.equal(count("minecraft:basic_flame_particle"), 32); assert.equal(count("minecraft:crop_growth_emitter"), 32);
    // a failing effect never stops the sweep
    const bad = await harness(), r = bad.makePlayer("r"); bad.put(1, FLOWER);
    bad.player.dimension.spawnParticle = () => { throw new Error("particle failed"); };
    use(bad, r); bad.finishJob();
    assert.equal(bad.cells.get("1,0,0").typeId, GLOW); assert.deepEqual(r.bars, [["kindler.lit", 1]]);
    // crops only
    const c = await harness(), s = c.makePlayer("s"); c.put(1, CROP); use(c, s); c.finishJob();
    assert.deepEqual(s.bars, [["kindler.crops", 1]]);
}
console.log("PASS kindler effects and messages: always play, pack setting, spark caps, action bar outcomes");

// The lock is gone: no variable, no message, no catalog or lang entry.
{
    const main = readFileSync(new URL("../torchlight_bp/scripts/main.js", import.meta.url), "utf8");
    assert.ok(!/sweepRunning|sweep\.busy/.test(main), "main.js has no sweep lock");
    const files = [new URL("../localization/catalog.json", import.meta.url)];
    for (const pack of ["torchlight_bp", "torchlight_rp"]) for (const f of readdirSync(new URL(`../${pack}/texts/`, import.meta.url))) files.push(new URL(`../${pack}/texts/${f}`, import.meta.url));
    for (const f of files) assert.ok(!readFileSync(f, "utf8").includes("sweep.busy"), `${f.pathname} still has sweep.busy`);
    const h = await harness(), p = h.makePlayer("a"); h.put(1, FLOWER);
    h.fire("scriptEventReceive", { id: "tel_torchflower:sweep", sourceEntity: p }); h.fire("scriptEventReceive", { id: "tel_torchflower:sweep", sourceEntity: p });
    assert.equal(h.jobs.length, 2, "a second command sweep starts while the first runs"); h.finishInterleaved();
    assert.ok(!h.messages.some(m => m[0] === "sweep.busy"));
}
console.log("PASS no sweep lock: no variable, no busy message, concurrent sweeps start");
