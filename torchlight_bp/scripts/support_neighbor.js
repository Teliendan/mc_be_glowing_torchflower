// Native neighbour-change support survival (Minecraft 26.70, minecraft:neighbor_change + onNeighborChanged).
// Replaces support_motion_service.js: no records, no reverse index, no timers, no pistonActivate, no random tick.
// Pure module (no @minecraft/server import); the mod injects describe/read/remove/runJob. Canonical copy in
// tools/shared/ (registry mods.json "shared"); the mods vendor it byte for byte (.\mods sync-shared).
// Rules (plan temp/update-26.70/neighbor-plan.md C1; documented, not yet checked in game):
//  1 an event matters only when a changed direction is the cell of one of describe(block).supports
//  2 departure: the support cell became moving_block / a piston head (and was not already) -> remove, even when a
//    valid block replaces it (vanilla dust/torch parity)
//  3 otherwise a live read of the support cell: missing or moving_block = unknown (nothing), valid() === false -> remove
//  4 check(block) (onPlace) is the stateless rule 3 over all supports
//  5 one deduplicated queue, one runJob; per step <= maxRemovals removals and <= maxReads reads; before removing the
//    cell is re-read and must still hold the queued identity (duplicate events, native pops, a fresh block there)
//  describe(block) -> undefined | { identity, supports: [{ position, valid(supportBlock) -> true|false|undefined }] }
const MOVING = "minecraft:moving_block";
const DEPARTED = new Set([MOVING, "minecraft:piston_arm_collision", "minecraft:sticky_piston_arm_collision"]);
// Script API Direction -> cell offset (Up +y, Down -y, North -z, South +z, East +x, West -x)
const OFFSETS = {
  up: { x: 0, y: 1, z: 0 }, down: { x: 0, y: -1, z: 0 }, north: { x: 0, y: 0, z: -1 },
  south: { x: 0, y: 0, z: 1 }, east: { x: 1, y: 0, z: 0 }, west: { x: -1, y: 0, z: 0 },
};
const keyOf = (dimension, p) => `${dimension.id}|${p.x},${p.y},${p.z}`;
const samePosition = (a, b) => a.x === b.x && a.y === b.y && a.z === b.z;

export function createNeighborSupport({ describe, read, remove, runJob, maxRemovals = 16, maxReads = 128 }) {
  const queue = new Map();
  let running = false;

  function enqueue(dimension, position, identity, reason) {
    const key = keyOf(dimension, position), queued = queue.get(key);
    if (queued && queued.identity === identity) {
      if (reason === "support-departed") queued.reason = reason; // the stronger reason wins
      return;
    }
    queue.set(key, { dimension, position: { x: position.x, y: position.y, z: position.z }, identity, reason });
    if (!running) {
      running = true;
      runJob(drain());
    }
  }

  function* drain() {
    try {
      let removals = 0, reads = 0;
      while (queue.size) {
        const [key, entry] = queue.entries().next().value;
        queue.delete(key);
        if (removals >= maxRemovals || reads >= maxReads) {
          removals = 0;
          reads = 0;
          yield;
        }
        reads += 1;
        const current = read(entry.dimension, entry.position);
        if (!current || describe(current)?.identity !== entry.identity) continue;
        remove(current, entry.reason);
        removals += 1;
      }
    } finally {
      running = false;
    }
  }

  // Rule 3 for one support: true when the support is known and invalid.
  function invalidSupport(dimension, support) {
    const current = read(dimension, support.position);
    if (!current || current.typeId === MOVING) return false;
    return support.valid(current) === false;
  }

  function onNeighborChanged(event) {
    const block = event.block, info = describe(block);
    if (!info) return;
    const dimension = event.dimension ?? block.dimension;
    for (const change of event.getChanges()) {
      const offset = OFFSETS[String(change.direction).toLowerCase()];
      if (!offset) continue;
      const cell = { x: block.location.x + offset.x, y: block.location.y + offset.y, z: block.location.z + offset.z };
      const support = (info.supports || []).find(s => samePosition(s.position, cell));
      if (!support) continue;
      const after = change.blockPermutation?.type?.id, before = change.previousPermutation?.type?.id;
      if (DEPARTED.has(after) && after !== before) {
        enqueue(dimension, block.location, info.identity, "support-departed");
      } else if (invalidSupport(dimension, support)) {
        enqueue(dimension, block.location, info.identity, "invalid-support");
      }
    }
  }

  function check(block) {
    const info = describe(block);
    if (!info) return;
    for (const support of info.supports || []) {
      if (invalidSupport(block.dimension, support)) {
        enqueue(block.dimension, block.location, info.identity, "invalid-support");
        return;
      }
    }
  }

  return { onNeighborChanged, check, pending: () => queue.size };
}
