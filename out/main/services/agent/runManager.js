// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: src/main/services/agent/runManager.ts
// src/main/services/agent/runManager.ts
var RunManager = class {
	db;
	toolLoop;
	constructor(db, toolLoop) {
		this.db = db;
		this.toolLoop = toolLoop;
	}
	startRun(input) {
		return this.toolLoop.startRun(input);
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
