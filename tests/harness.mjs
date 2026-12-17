// Shared counting mock of the Script API for main.js (crop_lifecycle.mjs and kindler.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

let serial = 0;
export async function harness(initial = []) {
    const callbacks = new Map(), subscribeOptions = new Map(), timers = new Map(), cells = new Map(), props = new Map(), jobs = [];
    const startupCallbacks = [], itemComponents = new Map(), packSettings = {};
    props.set("tel_torchflower:pending_crops", JSON.stringify(initial));
    let ready = false, writes = 0, nextTimer = 0, jobsStarted = 0;
    const events = new Proxy({}, { get: (_, name) => ({ subscribe(fn, options) {
        subscribeOptions.set(name, options);
        if (!callbacks.has(name)) callbacks.set(name, []);
        callbacks.get(name).push(fn);
    } }) });
    const fire = (name, event = {}) => { for (const fn of callbacks.get(name) || []) fn(event); };
    const key = p => `${p.x},${p.y},${p.z}`;
    const volumeCalls = [], counts = { getBlock: 0, loaded: 0, set: 0 };
    const particles = [], sounds = [], droppedItems = [];
    const dimension = { id: "overworld", heightRange: { min: -64, max: 320 }, getBlock: p => { counts.getBlock++; return cells.get(key(p)); },
        isChunkLoaded: p => { counts.loaded++; return cells.has(key(p)); },
        spawnParticle(id, location, vars) { particles.push({ id, location, vars }); },
        playSound(id, location, options) { sounds.push({ id, location, options }); },
        spawnItem(stack, location) { droppedItems.push({ stack, location }); },
        getBlocks(volume, filter, allowUnloaded) {
            assert.equal(allowUnloaded, true, "sweep tolerates unloaded chunks");
            const { from, to } = volume;
            volumeCalls.push({ from, to, filter });
            const lo = (a, b) => Math.min(a, b), hi = (a, b) => Math.max(a, b), locations = [];
            for (const b of cells.values()) {
                const l = b.location;
                if (l.x >= lo(from.x, to.x) && l.x <= hi(from.x, to.x) && l.y >= lo(from.y, to.y) && l.y <= hi(from.y, to.y)
                    && l.z >= lo(from.z, to.z) && l.z <= hi(from.z, to.z) && filter.includeTypes.includes(b.typeId)) locations.push({ ...l });
            }
            return { getBlockLocationIterator: () => locations[Symbol.iterator]() };
        } };
    const world = { afterEvents: events, getDimension: () => dimension,
        getDynamicProperty(name) { assert.ok(ready,"world reads deferred until worldLoad"); return props.get(name); },
        setDynamicProperty(name,value) { writes++; props.set(name,value); },
        getPackSettings: () => packSettings };
    const system = { beforeEvents: { startup: { subscribe(fn) { startupCallbacks.push(fn); } } }, afterEvents: events, currentTick: 0,
        runJob(generator) { jobsStarted++; jobs.push(generator); },
        runInterval(fn,ticks) { const id=++nextTimer; timers.set(id,{fn,ticks}); return id; },
        clearRun: id => timers.delete(id) };
    class ItemStack { constructor(typeId, amount = 1) { this.typeId = typeId; this.amount = amount; } }
    class MolangVariableMap { constructor() { this.floats = {}; } setFloat(name, value) { this.floats[name] = value; } }
    globalThis.__cropLifecycle = { world, system, message: (...args) => args,
        createTorchflowerSupport: () => ({ check() {}, onNeighborChanged() {} }),
        BlockPermutation: { resolve: typeId => ({ typeId }) }, ItemStack, MolangVariableMap,
        BlockVolume: class { constructor(from, to) { this.from = from; this.to = to; } } };
    const source = readFileSync(new URL("../torchlight_bp/scripts/main.js", import.meta.url), "utf8")
        .replace(/^import \{([^}]+)\} from "[^"]+";/gm,"const {$1} = globalThis.__cropLifecycle;");
    await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}#${serial++}`);
    delete globalThis.__cropLifecycle;
    for (const fn of startupCallbacks) fn({ blockComponentRegistry: { registerCustomComponent() {} },
        itemComponentRegistry: { registerCustomComponent: (id, component) => itemComponents.set(id, component) } });
    assert.equal(timers.size,0,"no pre-world interval");
    ready=true; fire("worldLoad");
    const put = (x,typeId,y=0,z=0) => {
        const block={location:{x,y,z},typeId,dimension,setPermutation(p) { counts.set++; this.typeId=p.typeId; }};
        cells.set(key(block.location),block); return block;
    };
    const messages = [];
    const player = {dimension, location:{x:0,y:0,z:0},sendMessage(m){messages.push(m);}};
    // A player with an inventory (full when `slots` items are in it), a property bag, an action bar and a cooldown log.
    const makePlayer = (id, { slots = 36, at = { x: 0, y: 0, z: 0 } } = {}) => {
        const own = new Map(), items = [], bars = [], cooldowns = [], swings = [];
        const container = { addItem(stack) { if (items.length >= slots) return stack; items.push(stack); } };
        return { id, dimension, location: at, items, bars, cooldowns, swings, sendMessage(m) { messages.push(m); },
            onScreenDisplay: { setActionBar(m) { bars.push(m); } },
            playAnimation(name) { swings.push(name); },
            startItemCooldown(category, ticks) { cooldowns.push({ category, ticks }); },
            getDynamicProperty: name => own.get(name), setDynamicProperty: (name, value) => own.set(name, value),
            getComponent: name => name === "inventory" ? { container } : undefined };
    };
    return { counts, timers, fire, callbacks, subscribeOptions, put, props, cells, jobs, volumeCalls, messages, player, makePlayer,
        particles, sounds, droppedItems, itemComponents, packSettings, system, get jobsStarted() { return jobsStarted; }, get writes() { return writes; },
        sweep() { fire("scriptEventReceive",{id:"tel_torchflower:sweep",sourceEntity:player}); },
        stepJob() { if(jobs[0]?.next().done) jobs.shift(); },
        finishJob() { let steps=0; while(jobs.length) { assert.ok(++steps < 5000); this.stepJob(); } },
        // One step of every running job per round: sweeps that overlap in time.
        finishInterleaved() { let rounds=0; while(jobs.length) { assert.ok(++rounds < 5000);
            for (const job of [...jobs]) if (job.next().done) jobs.splice(jobs.indexOf(job),1); } },
        check() { for (const {fn,ticks} of [...timers.values()]) { assert.equal(ticks,20); fn(); } } };
}
