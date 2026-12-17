import assert from "node:assert/strict";
import { harness } from "./harness.mjs";

{
    const h=await harness();
    assert.equal(h.timers.size,0,"empty world has no crop checker");
    const crop=h.put(0,"minecraft:torchflower_crop");
    h.fire("playerPlaceBlock",{block:crop}); h.fire("playerPlaceBlock",{block:crop});
    assert.equal(h.timers.size,1); assert.equal(h.writes,1,"duplicate crop is not persisted twice");
    const writes=h.writes;
    h.check(); assert.equal(h.writes,writes,"unchanged growing crop causes no property write");
    h.cells.clear(); h.check();
    assert.equal(h.timers.size,1,"unloaded crop remains pending");
    const mature=h.put(0,"minecraft:torchflower"); h.check();
    assert.equal(mature.typeId,"tel_torchflower:torchflower"); assert.equal(h.timers.size,0);
    h.fire("playerPlaceBlock",{block:h.put(1,"minecraft:torchflower_crop")});
    assert.equal(h.timers.size,1,"later placement restarts checker");
    h.put(1,"minecraft:air"); h.check(); assert.equal(h.timers.size,0,"destroyed last crop stops checker");
}
{
    const h=await harness([{x:7,y:0,z:0,d:"overworld"}]);
    assert.equal(h.timers.size,1,"persisted crops restart checker at worldLoad");
    h.check(); assert.equal(h.timers.size,1);
    h.put(7,"minecraft:torchflower"); h.check(); assert.equal(h.timers.size,0);
    assert.deepEqual(JSON.parse(h.props.get("tel_torchflower:pending_crops")),[]);
}
console.log("PASS production crop timer: idle, deduplication, maturity, unloaded retention and restart");

{
    const h=await harness();
    const crop=h.put(0,"minecraft:torchflower_crop");
    h.put(1,"minecraft:wheat");
    h.sweep(); h.finishJob();
    assert.equal(h.timers.size,1,"manual sweep enrolls native growing crops without a player placement");
    assert.deepEqual(JSON.parse(h.props.get("tel_torchflower:pending_crops")),[{x:0,y:0,z:0,d:"overworld"}]);
    assert.ok(h.messages.some(m=>m[0]==="crops.tracked" && m[1]===1));
    assert.ok(!h.messages.some(m=>m[0]==="sweep.empty"),"finding crops must not report an empty sweep");
    const writes=h.writes;
    h.messages.length=0;
    h.sweep(); h.finishJob(); assert.equal(h.writes,writes,"repeat sweep deduplicates growing crops");
    assert.ok(!h.messages.some(m=>m[0]==="crops.tracked"),"repeat sweep reports only newly tracked crops");
    crop.typeId="minecraft:torchflower"; h.check();
    assert.equal(crop.typeId,"tel_torchflower:torchflower"); assert.equal(h.timers.size,0);
    assert.equal(h.cells.get("1,0,0").typeId,"minecraft:wheat","other crops remain native and untracked");
    const first=h.volumeCalls[0];
    assert.deepEqual(first.filter,{includeTypes:["minecraft:torchflower","minecraft:torchflower_crop"]});
    assert.ok(h.volumeCalls.every(c=>c.to.x-c.from.x<=15 && c.to.z-c.from.z<=15),"queries are at most 16 x 16 columns");
    assert.ok(h.volumeCalls.every(c=>c.from.y>=-64 && c.to.y<=319),"Y is clamped to the dimension height range");
}
{
    const h=await harness(); h.put(0,"minecraft:torchflower"); const far=h.put(500,"minecraft:torchflower");
    h.sweep(); h.finishJob();
    assert.equal(h.cells.get("0,0,0").typeId,"tel_torchflower:torchflower","flower in range is converted");
    assert.equal(far.typeId,"minecraft:torchflower","flower outside the sweep radius is untouched");
    assert.ok(h.messages.some(m=>m[0]==="sweep.complete" && m[1]===1));
}
{
    const h=await harness(); h.put(0,"minecraft:torchflower_crop");
    const spawned=h.makePlayer("p1");
    h.fire("playerSpawn",{initialSpawn:true,player:spawned}); h.finishJob();
    assert.equal(h.props.get("tel_torchflower:migrated_v1"),true);
    assert.equal(h.timers.size,1,"one-time migration enrolls immature pre-existing crops");
    h.fire("playerSpawn",{initialSpawn:true,player:h.makePlayer("p2")}); assert.equal(h.jobs.length,0);
    h.put(0,"minecraft:torchflower"); h.check(); assert.equal(h.timers.size,0);
}
{
    const h=await harness();
    assert.equal(h.callbacks.has("playerBreakBlock"),false,"no world-wide break handler");
    assert.equal(h.callbacks.has("blockExplode"),false,"no world-wide explosion handler");
    assert.deepEqual(h.subscribeOptions.get("playerPlaceBlock"),{blockTypes:["minecraft:torchflower","minecraft:torchflower_crop"]});
}
console.log("PASS native crop discovery: manual/migration enrollment, deduplication and maturity");

// Budget: one checker call reads at most 32 crops however many are tracked; the list is parsed once and written only on change.
{
    const N = 500, initial = [];
    for (let x = 0; x < N; x++) initial.push({ x, y: 0, z: 0, d: "overworld" });
    const h = await harness(initial);
    for (let x = 0; x < N; x++) h.put(x, "minecraft:torchflower_crop");
    const parse = JSON.parse; let parses = 0; JSON.parse = (...a) => { parses++; return parse(...a); };
    try {
        let worst = 0, worstLoaded = 0;
        const writes = h.writes;
        for (let i = 0; i < 40; i++) {
            const before = { ...h.counts }; h.check();
            worst = Math.max(worst, h.counts.getBlock - before.getBlock); worstLoaded = Math.max(worstLoaded, h.counts.loaded - before.loaded);
        }
        assert.ok(worst <= 32 && worstLoaded <= 32, `worst call read ${worst} blocks / ${worstLoaded} chunk checks`);
        assert.equal(worst, 32, "a big farm uses the full slice per call");
        assert.equal(parses, 0, "no JSON.parse per interval");
        assert.equal(h.writes, writes, "no property write while nothing changes");
        // rotation: 40 calls x 32 = 1280 reads cover every crop at least twice
        const h2 = await harness(initial);
        for (let x = 0; x < N; x++) h2.put(x, "minecraft:torchflower_crop");
        h2.cells.get("499,0,0").typeId = "minecraft:torchflower";
        for (let i = 0; i < Math.ceil(N / 32); i++) h2.check();
        assert.equal(h2.cells.get("499,0,0").typeId, "tel_torchflower:torchflower", "rotation reaches the last crop within ceil(N/32) calls");
        assert.equal(JSON.parse(h2.props.get("tel_torchflower:pending_crops")).length, N - 1, "matured crop leaves the list");
        assert.equal(h2.timers.size, 1);
    } finally { JSON.parse = parse; }
}
{
    // unloaded crops cost one chunk check, no block read; they stay tracked; the cursor never gets stuck on them
    const initial = []; for (let x = 0; x < 100; x++) initial.push({ x, y: 0, z: 0, d: "overworld" });
    const h = await harness(initial);
    h.put(99, "minecraft:torchflower"); // only the last one is loaded
    for (let i = 0; i < 4; i++) h.check();
    assert.equal(h.cells.get("99,0,0").typeId, "tel_torchflower:torchflower");
    assert.equal(h.counts.getBlock, 1, "unloaded crops are never read");
    assert.equal(JSON.parse(h.props.get("tel_torchflower:pending_crops")).length, 99, "unloaded crops stay tracked");
    assert.equal(h.timers.size, 1);
}
{
    // dropping entries keeps the rotation fair: removed crops do not make later ones skipped
    const initial = []; for (let x = 0; x < 100; x++) initial.push({ x, y: 0, z: 0, d: "overworld" });
    const h = await harness(initial);
    for (let x = 0; x < 100; x++) h.put(x, x < 10 ? "minecraft:air" : "minecraft:torchflower_crop");
    h.cells.get("95,0,0").typeId = "minecraft:torchflower";
    for (let i = 0; i < 4; i++) h.check();
    assert.equal(h.cells.get("95,0,0").typeId, "tel_torchflower:torchflower");
    assert.equal(JSON.parse(h.props.get("tel_torchflower:pending_crops")).length, 89);
}
console.log("PASS crop checker budget: <= 32 reads per call, no parse, write on change, fair rotation");

// Sweep budget: a column full of flowers yields every 16 glow swaps.
{
    const h = await harness();
    for (let i = 0; i < 40; i++) { const x = i % 4, y = Math.floor(i / 4); h.cells.set(`${x},${y},0`, { location: { x, y, z: 0 }, typeId: "minecraft:torchflower", dimension: null,
        setPermutation(p) { h.counts.set++; this.typeId = p.typeId; } }); }
    h.sweep();
    let worst = 0, steps = 0;
    while (h.jobs.length) { const before = h.counts.set; h.stepJob(); worst = Math.max(worst, h.counts.set - before); assert.ok(++steps < 5000); }
    assert.ok(worst <= 16, `worst sweep step wrote ${worst} blocks`);
    assert.equal(h.counts.set, 40, "all flowers still converted");
    assert.ok(h.messages.some(m => m[0] === "sweep.complete" && m[1] === 40));
}
console.log("PASS sweep budget: <= 16 glow writes per job step");
