import { message } from "./messages.js";
import { world, system, BlockPermutation, BlockVolume, ItemStack, MolangVariableMap } from "@minecraft/server";
import { createTorchflowerSupport } from "./support.js";

// ---------------------------------------------------------------------------
// Glowing Torchflower
//
// Vanilla blocks are hardcoded and cannot be given a light_emission component,
// so we swap `minecraft:torchflower` for a visually identical custom block
// `tel_torchflower:torchflower` that emits light 14.
//
// Design goal: NO continuous world scanning. We only ever look at positions we
// already know contain something interesting:
//   1. Flower placed by a player      -> playerPlaceBlock event (free)
//   2. Crop planted by a player       -> remember that ONE position, re-check it
//                                        on a slow timer until it matures
//   3. Other flowers/growing crops   -> existing migration or manual sweep;
//                                      discovered crops join the same registry
// ---------------------------------------------------------------------------

const VANILLA_FLOWER = "minecraft:torchflower";
const VANILLA_CROP   = "minecraft:torchflower_crop";
const GLOWING_FLOWER = "tel_torchflower:torchflower";
const flowerSupport = createTorchflowerSupport(system);

system.beforeEvents.startup.subscribe(({ blockComponentRegistry, itemComponentRegistry }) => {
    // The Torchflower Kindler: both callbacks go to one debounced handler (see the Kindler section).
    itemComponentRegistry.registerCustomComponent("tel_torchflower:kindler", {
        onUse({ source }) { useKindler(source); },
        onUseOn({ source }) { useKindler(source); },
    });
    blockComponentRegistry.registerCustomComponent("tel_torchflower:support", {
        onPlace({ block }) { flowerSupport.check(block); },
        onNeighborChanged(event) { flowerSupport.onNeighborChanged(event); },
    });
});

const CROPS_PROP     = "tel_torchflower:pending_crops";  // persisted across reloads
const MIGRATED_PROP  = "tel_torchflower:migrated_v1";    // one-time first-run migration flag
const CROP_CHECK_INTERVAL = 20;                     // ticks (1s); a mature flower lights up within 1 s
const CROPS_PER_CHECK = 32;                         // crops read per interval (rotation); bounds the cost of one call
const SWEEP_WRITES_PER_STEP = 16;                   // glow swaps per job step
let cropTimer;

function syncCropTimer(list) {
    if (list.length && cropTimer === undefined) cropTimer = system.runInterval(checkPendingCrops, CROP_CHECK_INTERVAL);
    else if (!list.length && cropTimer !== undefined) { system.clearRun(cropTimer); cropTimer = undefined; }
}

// Sweep shapes. Setup is wider than the command, since it only happens once per world:
// 97 x 49 x 97 ~= 460k blocks, walked incrementally by system.runJob over several
// seconds in the background. The player can keep playing while it runs.
// `/scriptevent tel_torchflower:sweep` needs cheats, so it is a developer tool; players use the Kindler.
const SETUP_SWEEP   = { shape: "box", radius: 48, height: 24, report: chatReport("setup") };
const COMMAND_SWEEP = { shape: "box", radius: 32, height: 16, report: chatReport("sweep") };
const KINDLER_RADIUS = 16;
const KINDLER_SWEEP = { shape: "sphere", radius: KINDLER_RADIUS, height: KINDLER_RADIUS, effects: true, report: kindlerReport };
const SPARK_LIMIT = 32;                             // flame and crop particles per Kindler use

// --- pending-crop bookkeeping ----------------------------------------------
// The list lives in memory (loaded once after worldLoad, the only writer) and is written to the
// dynamic property only when it changes. Never parse or stringify it per interval.

let crops;            // Array<{x,y,z,d}>, undefined until first use
let cropKeys;         // Set of "d|x,y,z"
let cropCursor = 0;   // rotation position of the checker

const cropKey = (d, x, y, z) => `${d}|${x},${y},${z}`;

function getCrops() {
    if (crops) return crops;
    crops = [];
    const raw = world.getDynamicProperty(CROPS_PROP);
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) crops = parsed;
        } catch { /* corrupt property: start empty */ }
    }
    cropKeys = new Set(crops.map((c) => cropKey(c.d, c.x, c.y, c.z)));
    return crops;
}

function savePendingCrops() {
    world.setDynamicProperty(CROPS_PROP, JSON.stringify(crops));
}

function trackCrop(loc, dimensionId) {
    trackCrops([loc], dimensionId);
}

/** Adds positions not yet tracked; returns how many were new. */
function trackCrops(positions, dimensionId) {
    return enrollCrops(positions, dimensionId).length;
}

/** Adds positions not yet tracked (deduped by key, so overlapping sweeps never enroll twice); returns the new ones. */
function enrollCrops(positions, dimensionId) {
    if (!positions.length) return [];
    const list = getCrops();
    const added = [];
    for (const loc of positions) {
        const key = cropKey(dimensionId, loc.x, loc.y, loc.z);
        if (cropKeys.has(key)) continue;
        cropKeys.add(key);
        list.push({ x: loc.x, y: loc.y, z: loc.z, d: dimensionId });
        added.push(loc);
    }
    if (added.length) savePendingCrops();
    syncCropTimer(list);
    return added;
}

// --- the swap ---------------------------------------------------------------

function makeGlowing(block) {
    block.setPermutation(BlockPermutation.resolve(GLOWING_FLOWER));
}

// 1) Player places a torchflower -> swap immediately. Soil loss is native (placement
//    filter); a departing or replaced soil is handled by minecraft:neighbor_change (support.js).
world.afterEvents.playerPlaceBlock.subscribe((e) => {
    const block = e.block;
    if (block.typeId === VANILLA_FLOWER) {
        makeGlowing(block);
    } else if (block.typeId === VANILLA_CROP) {
        // Remember it so we can catch the moment it matures into a flower.
        trackCrop(block.location, block.dimension.id);
    }
}, { blockTypes: [VANILLA_FLOWER, VANILLA_CROP] });

// 2) Slow timer: re-check a bounded slice of the tracked crops per interval, in rotation.
//    At most CROPS_PER_CHECK entries per call, so a call costs the same on a 5-crop patch and on a
//    huge farm; <= 32 crops are all checked every interval. Unloaded chunks are skipped cheaply.
function checkPendingCrops() {
    const list = getCrops();
    if (list.length === 0) { syncCropTimer(list); return; }

    const len = list.length;
    const start = cropCursor % len;
    const n = Math.min(CROPS_PER_CHECK, len);
    let drop;

    for (let i = 0; i < n; i++) {
        const c = list[(start + i) % len];
        let block;
        try {
            const dim = world.getDimension(c.d);
            if (!dim.isChunkLoaded(c)) continue;    // unloaded - check again later
            block = dim.getBlock(c);
        } catch {
            continue;
        }
        if (!block) continue;

        if (block.typeId === VANILLA_FLOWER) {
            makeGlowing(block); // matured!
            (drop ??= new Set()).add(c);
        } else if (block.typeId !== VANILLA_CROP) {
            (drop ??= new Set()).add(c);    // crop was destroyed/replaced - stop tracking
        }
    }

    const next = start + n;     // first entry not yet checked, in the old list
    if (drop) {
        let before = 0;         // surviving entries before `next`, the new cursor
        crops = list.filter((c, i) => {
            if (drop.has(c)) { cropKeys.delete(cropKey(c.d, c.x, c.y, c.z)); return false; }
            if (i < next) before++;
            return true;
        });
        cropCursor = before;
        savePendingCrops();
    } else {
        cropCursor = next;
    }
    syncCropTimer(crops);
}

// 3) Existing finite sweep also discovers growing crops, regardless of planter.
//    Uses system.runJob and yields between reads so the engine can spread the
//    finite volume walk across ticks. One job function serves the setup sweep, the command sweep
//    and the Kindler (options: shape, effects, report).
//    No lock: sweeps may overlap (two players, setup plus Kindler). Every write re-reads the block and
//    swaps only a vanilla flower, and enrollCrops dedupes by key, so nothing is swapped or enrolled twice.
function sweepAround(player, options) {
    const { shape, radius, height, effects, report } = options;
    const sphere = shape === "sphere";
    const dim = player.dimension;
    const o = player.location;
    const ox = Math.floor(o.x), oy = Math.floor(o.y), oz = Math.floor(o.z);

    let converted = 0;
    let stepWrites = 0;
    let growing = 0;
    let flames = 0;
    const discoveredCrops = [];

    // One filtered volume query per 16 x 16 column instead of one getBlock per
    // cell; only the matching locations are read, and control returns to the
    // game between columns. Y is clamped to the dimension's height range.
    let minY = oy - height, maxY = oy + height;
    try {
        minY = Math.max(minY, dim.heightRange.min);
        maxY = Math.min(maxY, dim.heightRange.max - 1);
    } catch { /* keep the unclamped range; getBlocks failures are skipped below */ }
    const filter = { includeTypes: [VANILLA_FLOWER, VANILLA_CROP] };

    system.runJob(function* () {
        if (minY <= maxY) {
            for (let x0 = ox - radius; x0 <= ox + radius; x0 += 16) {
                const x1 = Math.min(x0 + 15, ox + radius);
                for (let z0 = oz - radius; z0 <= oz + radius; z0 += 16) {
                    const z1 = Math.min(z0 + 15, oz + radius);
                    let hits = [];
                    try {
                        const found = dim.getBlocks(
                            new BlockVolume({ x: x0, y: minY, z: z0 }, { x: x1, y: maxY, z: z1 }),
                            filter, true);
                        hits = [...found.getBlockLocationIterator()];
                    } catch {
                        hits = [];  // unreadable column: skip it
                    }
                    for (const loc of hits) {
                        if (sphere) {
                            const dx = loc.x - ox, dy = loc.y - oy, dz = loc.z - oz;
                            if (dx * dx + dy * dy + dz * dz > radius * radius) continue;
                        }
                        let block;
                        try {
                            block = dim.getBlock(loc);  // fresh read just before the write
                        } catch {
                            block = undefined;
                        }
                        const type = block?.typeId;
                        if (type === VANILLA_FLOWER) {
                            makeGlowing(block);
                            converted++;
                            if (effects && flames < SPARK_LIMIT) { flames++; flameAt(dim, loc); }
                            if (++stepWrites >= SWEEP_WRITES_PER_STEP) { stepWrites = 0; yield; }
                        } else if (type === VANILLA_CROP) {
                            growing++;
                            discoveredCrops.push({ ...block.location });
                        }
                    }
                    stepWrites = 0;
                    yield; // hand control back to the game each column
                }
            }
        }
        const fresh = enrollCrops(discoveredCrops, dim.id);
        if (effects) for (const loc of fresh.slice(0, SPARK_LIMIT)) cropGrowthAt(dim, loc);
        try {
            report(player, { converted, growing, newlyTracked: fresh.length });
        } catch { /* the player left while the job ran */ }
    }());
}

function chatReport(label) {
    return (player, { converted, growing, newlyTracked }) => {
        if (converted > 0) player.sendMessage(message(`${label}.complete`, converted));
        else if (growing === 0) player.sendMessage(message(`${label}.empty`));
        if (newlyTracked > 0) player.sendMessage(message("crops.tracked", newlyTracked));
    };
}

function kindlerReport(player, { converted, newlyTracked }) {
    const bar = converted > 0 ? message("kindler.lit", converted)
        : newlyTracked > 0 ? message("kindler.crops", newlyTracked)
        : message("kindler.empty");
    player.onScreenDisplay.setActionBar(bar);
}

// --- cosmetic effects (a failure here must never touch the logic above) -----------------------

function fx(fn) {
    try { fn(); } catch { /* an effect may fail (unloaded chunk); the sweep is unaffected */ }
}
const flameAt = (dim, loc) => fx(() => dim.spawnParticle("minecraft:basic_flame_particle", { x: loc.x + 0.5, y: loc.y + 0.4, z: loc.z + 0.5 }));
const cropGrowthAt = (dim, loc) => fx(() => dim.spawnParticle("minecraft:crop_growth_emitter", { x: loc.x + 0.5, y: loc.y + 0.5, z: loc.z + 0.5 }));

// --- Torchflower Kindler -------------------------------------------------------------------------
// Use triggers: onUse fires even during the item cooldown (MCPE-182991), onUseOn is unreliable
// (MCPE-189942) and the player may aim at glass, so both go to one handler. A per-player script
// debounce (not getCooldownTicksRemaining: the native cooldown may already have started) makes a held
// use button start at most one sweep per second.

const KINDLER_ID = "tel_torchflower:torchflower_kindler";
const KINDLER_COOLDOWN_CATEGORY = "tel_torchflower:kindler";
const KINDLER_DEBOUNCE_TICKS = 20;
const KINDLER_EFFECT_SECONDS = 0.8;
const KINDLER_SOUND = "chime.amethyst_block";
// Scripted arm swing (RP animations/swing.animation.json): a custom component's use has no native one. Others and F5 see
// it, the player's own first-person view does not (bedrock-scripting arm-swing.md).
const KINDLER_SWING = "animation.tel_torchflower.swing";
const KINDLER_SWING_OPTIONS = { controller: "tel_torchflower.swing", stopExpression: "query.all_animations_finished", blendOutTime: 0 };
const lastKindlerUse = new Map();   // player id -> system.currentTick of the last accepted use

function useKindler(player) {
    const now = system.currentTick;
    const last = lastKindlerUse.get(player.id);
    if (last !== undefined && now - last < KINDLER_DEBOUNCE_TICKS) return;
    lastKindlerUse.set(player.id, now);
    fx(() => player.startItemCooldown(KINDLER_COOLDOWN_CATEGORY, KINDLER_DEBOUNCE_TICKS));  // hotbar overlay
    kindlerEffect(player);
    fx(() => player.playAnimation(KINDLER_SWING, KINDLER_SWING_OPTIONS));
    sweepAround(player, KINDLER_SWEEP);
}

world.afterEvents.playerLeave.subscribe((e) => lastKindlerUse.delete(e.playerId));

// The effect is a pack setting (BP manifest toggle, per world): off = ring (default), on = sphere. It is
// re-read on every use; there is no settings-changed event. An absent or non-true value means ring.
const KINDLER_SPHERE_SETTING = "tel_torchflower:kindler_sphere";
function kindlerEffectId() {
    let sphere = false;
    try { sphere = world.getPackSettings()[KINDLER_SPHERE_SETTING] === true; } catch { /* unreadable: ring */ }
    return sphere ? "tel_torchflower:kindler_sphere" : "tel_torchflower:kindler_ring";
}
function kindlerEffect(player) {
    fx(() => {
        const vars = new MolangVariableMap();
        vars.setFloat("variable.radius", KINDLER_RADIUS);
        vars.setFloat("variable.duration", KINDLER_EFFECT_SECONDS);
        const l = player.location;
        player.dimension.spawnParticle(kindlerEffectId(), { x: l.x, y: l.y + 0.1, z: l.z }, vars);
        player.dimension.playSound(KINDLER_SOUND, l, { volume: 0.8, pitch: 1.0 });
    });
}

// Developer command: needs cheats, so it is not mentioned in any player text.
system.afterEvents.scriptEventReceive.subscribe((e) => {
    const player = e.sourceEntity;
    if (e.id === "tel_torchflower:sweep") {
        if (!player) return;
        player.sendMessage(message("sweep.start"));
        sweepAround(player, COMMAND_SWEEP);
    }
}, { namespaces: ["tel_torchflower"] });

// 4) First spawn: every player gets one Kindler, once; then the one-time setup sweep (once per world).
//    The gift does not depend on the setup.
const KINDLER_GIVEN_PROP = "tel_torchflower:kindler_given";

function giveKindler(player) {
    if (player.getDynamicProperty(KINDLER_GIVEN_PROP) === true) return;
    const left = player.getComponent("inventory").container.addItem(new ItemStack(KINDLER_ID, 1));
    if (left) player.dimension.spawnItem(left, player.location);   // inventory full: at their feet
    player.setDynamicProperty(KINDLER_GIVEN_PROP, true);
}

world.afterEvents.playerSpawn.subscribe((e) => {
    if (!e.initialSpawn) return;
    giveKindler(e.player);
    if (world.getDynamicProperty(MIGRATED_PROP) === true) return;

    e.player.sendMessage(message("setup.start"));
    sweepAround(e.player, SETUP_SWEEP);
    // Mark setup only after its message and background job have started.
    world.setDynamicProperty(MIGRATED_PROP, true);
});

world.afterEvents.worldLoad.subscribe(() => {
    syncCropTimer(getCrops());
});
