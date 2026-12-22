"use strict";

/**
 * Patter v8.3.0 — A2A Agent Card Registry & Handoff Arbitrator
 * Supports /.well-known/agent-card capability discovery, structured handoff envelopes,
 * and deterministic conflict arbitration (priority + debate critique score).
 */

const crypto = require("node:crypto");

function createHandoffArbitrator() {
  const cards = new Map();
  const handoffs = new Map();

  function registerAgentCard(card) {
    if (!card || !card.agentId || !Array.isArray(card.capabilities)) {
      throw new TypeError("Valid A2A agent card requires agentId and capabilities[]");
    }
    cards.set(card.agentId, {
      agentId: card.agentId,
      name: card.name || card.agentId,
      capabilities: card.capabilities.slice(),
      priority: Number.isFinite(card.priority) ? card.priority : 50
    });
  }

  function discoverByCapability(capability) {
    return Array.from(cards.values())
      .filter((c) => c.capabilities.includes(capability))
      .sort((a, b) => b.priority - a.priority)
      .map(card => structuredClone(card));
  }

  function createHandoff({ fromAgent, toAgent, capabilityTag, payload }) {
    const target = cards.get(toAgent);
    if (!target) return { ok: false, reason: "TARGET_AGENT_NOT_REGISTERED" };
    if (!target.capabilities.includes(capabilityTag)) {
      return { ok: false, reason: "CAPABILITY_MISMATCH" };
    }
    const handoffId = `hof_${crypto.randomBytes(6).toString("hex")}`;
    const payloadSha256 = crypto.createHash("sha256").update(JSON.stringify(payload || {})).digest("hex");
    const rec = {
      handoffId,
      fromAgent,
      toAgent,
      capabilityTag,
      payloadSha256,
      status: "pending",
      createdAtMs: Date.now()
    };
    handoffs.set(handoffId, structuredClone(rec));
    return { ok: true, handoff: structuredClone(rec) };
  }

  function arbitrateProposals(proposals = []) {
    if (!Array.isArray(proposals) || proposals.length === 0) {
      throw new TypeError("proposals must be a non-empty array");
    }
    const ranked = proposals.map((p) => {
      const card = cards.get(p.agentId) || { priority: 50 };
      const score = Number(((Number(p.confidence || 0) * 0.7) + (card.priority / 100) * 0.3).toFixed(4));
      return { ...p, score };
    }).sort((a, b) => b.score - a.score);
    return { winner: ranked[0], ranked };
  }

  return {
    registerAgentCard,
    discoverByCapability,
    createHandoff,
    arbitrateProposals
  };
}

module.exports = { createHandoffArbitrator };
