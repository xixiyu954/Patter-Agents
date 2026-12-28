"use strict";

/**
 * Patter v8.3.0 — Multi-Agent Shared Blackboard with CAS Generation Lock
 * Implements compare-and-set (ifGenerationMatch -> 412 Conflict on stale write)
 * and single-owner scope enforcement to eliminate multi-agent overwrite races.
 */

function createSharedBlackboard() {
  const store = new Map();

  function write({ key, agentId, value, ifGenerationMatch = null, transferOwnerTo = null }) {
    if (typeof key !== "string" || !key.trim() || typeof agentId !== "string" || !agentId.trim()) {
      throw new TypeError("key and agentId are required");
    }
    if (transferOwnerTo !== null && (typeof transferOwnerTo !== "string" || !transferOwnerTo.trim())) {
      throw new TypeError("transferOwnerTo must be a nonempty agent ID");
    }
    const existing = store.get(key);

    if (!existing) {
      if (ifGenerationMatch !== null && ifGenerationMatch !== 0) {
        return { ok: false, status: 412, reason: "STALE_GENERATION_KEY_MISSING", currentGeneration: 0 };
      }
      const entry = {
        key,
        ownerAgent: transferOwnerTo || agentId,
        generation: 1,
        value: structuredClone(value),
        updatedAtMs: Date.now()
      };
      store.set(key, entry);
      return { ok: true, status: 201, entry: structuredClone(entry) };
    }

    if (existing.ownerAgent !== agentId) {
      return {
        ok: false,
        status: 403,
        reason: `OWNER_CONFLICT: owned by ${existing.ownerAgent}`,
        currentGeneration: existing.generation
      };
    }

    // An existing value requires a fresh compare-and-set, even for its owner.
    if (existing.generation !== ifGenerationMatch) {
      return {
        ok: false,
        status: 412,
        reason: `STALE_GENERATION: expected ${ifGenerationMatch}, actual ${existing.generation}`,
        currentGeneration: existing.generation
      };
    }

    const updated = {
      key,
      ownerAgent: transferOwnerTo || existing.ownerAgent,
      generation: existing.generation + 1,
      value: structuredClone(value),
      updatedAtMs: Date.now()
    };
    store.set(key, updated);
    return { ok: true, status: 200, entry: structuredClone(updated) };
  }

  function read(key) {
    const entry = store.get(key);
    return entry ? structuredClone(entry) : null;
  }

  return { write, read };
}

module.exports = { createSharedBlackboard };
