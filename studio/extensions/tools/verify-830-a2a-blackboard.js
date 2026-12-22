"use strict";

const assert = require("node:assert/strict");
const { auditSchemas } = require("../out/main/p621/l3Acceptance700");
const { createSharedBlackboard } = require("../out/main/p621/sharedBlackboard830");
const { createHandoffArbitrator } = require("../out/main/p621/handoffArbitrator830");

async function run() {
  let pass = 0;

  // 1. Schema 99i applies cleanly
  const { applied } = auditSchemas();
  assert.ok(applied.includes("p621.99i-a2a-blackboard"));
  pass++;

  // 2. Shared Blackboard CAS generation lock & single-owner conflict rejection
  const bb = createSharedBlackboard();
  const r1 = bb.write({ key: "plan.v1", agentId: "planner", value: { step: 1 } });
  assert.equal(r1.ok, true);
  assert.equal(r1.entry.generation, 1);

  // Other agent blocked by single-owner policy
  const rOwner = bb.write({ key: "plan.v1", agentId: "coder", value: { step: 2 }, ifGenerationMatch: 1 });
  assert.equal(rOwner.ok, false);
  assert.equal(rOwner.status, 403);

  // Stale generation returns 412
  const r2 = bb.write({ key: "plan.v1", agentId: "planner", value: { step: 2 }, ifGenerationMatch: 1, transferOwnerTo: "coder" });
  assert.equal(r2.ok, true);
  assert.equal(r2.entry.generation, 2);
  const rStale = bb.write({ key: "plan.v1", agentId: "coder", value: { step: 3 }, ifGenerationMatch: 1 });
  assert.equal(rStale.ok, false);
  assert.equal(rStale.status, 412);
  pass++;

  // 3. A2A Agent Card discovery, capability-checked handoff & proposal arbitration
  const arb = createHandoffArbitrator();
  arb.registerAgentCard({ agentId: "sec-auditor", capabilities: ["security.audit"], priority: 90 });
  arb.registerAgentCard({ agentId: "fast-coder", capabilities: ["code.edit"], priority: 60 });

  assert.equal(arb.discoverByCapability("security.audit")[0].agentId, "sec-auditor");
  const badHandoff = arb.createHandoff({ fromAgent: "fast-coder", toAgent: "sec-auditor", capabilityTag: "code.edit", payload: {} });
  assert.equal(badHandoff.ok, false);
  const okHandoff = arb.createHandoff({ fromAgent: "fast-coder", toAgent: "sec-auditor", capabilityTag: "security.audit", payload: { diff: "ok" } });
  assert.equal(okHandoff.ok, true);

  const verdict = arb.arbitrateProposals([
    { agentId: "fast-coder", confidence: 0.75, answer: "A" },
    { agentId: "sec-auditor", confidence: 0.80, answer: "B" }
  ]);
  assert.equal(verdict.winner.agentId, "sec-auditor");
  pass++;

  console.log(`verify-830-a2a-blackboard: ${pass} passed, 0 failed`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
