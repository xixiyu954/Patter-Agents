// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/agent/runEventService.ts
// D:/反重力/antigravity/scratch/patter/src/main/services/agent/runEventService.ts
var RunEventService = class {
	db;
	pushToRenderer;
	constructor(db, pushToRenderer) {
		this.db = db;
		this.pushToRenderer = pushToRenderer;
	}
	emit(params) {
		if (params.persist !== false && params.eventType !== "run.message_delta") this.db.v2.appendRunEvent(params.runId, params.eventType, params.payload ?? {});
		this.pushToRenderer?.({
			runId: params.runId,
			conversationId: params.conversationId,
			eventType: params.eventType,
			run: params.run,
			step: params.step,
			approval: params.approval,
			artifact: params.artifact,
			routingAttempt: params.routingAttempt,
			textDelta: params.textDelta,
			timestamp: (/* @__PURE__ */ new Date()).toISOString()
		});
	}
};
module.exports = { RunEventService };
