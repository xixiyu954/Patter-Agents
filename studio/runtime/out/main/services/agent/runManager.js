// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/agent/runManager.ts
// D:/反重力/antigravity/scratch/patter/src/main/services/agent/runManager.ts
// Branch ④ watchdog hooks.
function pt621ManagerWatchdog(method, ...args) {
  try {
    const {
      getAgentWatchdogService
    } = require("../agents/agentWatchdogService.js");

    const hooks = getAgentWatchdogService()?.runtimeHooks;
    const fn = hooks?.[method];

    if (typeof fn === "function") return fn.apply(hooks, args);
  } catch {
    // Runtime bookkeeping must not block normal run management.
  }

  return undefined;
}
var RunManager = class {
	db;
	toolLoop;
	constructor(db, toolLoop) {
		this.db = db;
		this.toolLoop = toolLoop;
	}
	async startRun(input) {
		const pt621StartedRun = await this.toolLoop.startRun(input);
		const pt621Run = pt621StartedRun?.run ?? pt621StartedRun;
		if (pt621Run?.id && !["completed", "failed", "aborted", "cancelled"].includes(pt621Run.status)) {
			pt621ManagerWatchdog("beginLocal", pt621Run, input);
		}
		return pt621StartedRun;
	}
	compareOrRegenerate(input) {
		return this.toolLoop.compareOrRegenerate(input);
	}
	getRun(runId) {
		return this.toolLoop.getRunDetail(runId);
	}
	listRuns(filter) {
		return this.db.v2.listRuns(filter);
	}
	cancelRun(runId) {
		pt621ManagerWatchdog("finishLocal", runId);
		return this.toolLoop.cancelRun(runId);
	}
	addBudget(runId, additionalNanoCny) {
		return this.toolLoop.addBudget(runId, additionalNanoCny);
	}
	listSteps(runId) {
		return this.db.v2.listSteps(runId);
	}
	listEvents(runId, limit = 200) {
		return this.db.v2.listRunEvents(runId, limit);
	}
};
module.exports = { RunManager };
