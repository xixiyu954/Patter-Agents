// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/agent/approvalService.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_crypto = require("node:crypto");
const { assertNoSymlinkOrJunctionInChain, isPathInsideRoot, resolveNewFileTargetInWorkspace } = require("../../security/pathSafety.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/agent/approvalService.ts
function computeExportApprovalPayloadHash(payload) {
	const canonical = JSON.stringify({
		runId: payload.runId,
		stepId: payload.stepId,
		actionType: payload.actionType,
		workspaceId: payload.workspaceId,
		workspaceRootRealPath: payload.workspaceRootRealPath,
		normalizedRelativePath: payload.normalizedRelativePath,
		artifactId: payload.artifactId,
		artifactVersion: payload.artifactVersion,
		contentHash: payload.contentHash,
		format: payload.format,
		mode: payload.mode
	});
	return (0, node_crypto.createHash)("sha256").update(canonical, "utf8").digest("hex");
}
var ApprovalService = class {
	db;
	artifacts;
	onEvent;
	constructor(db, artifacts, onEvent) {
		this.db = db;
		this.artifacts = artifacts;
		this.onEvent = onEvent;
		// Stage 3 (PR-14): ephemeral single-use tool approvals. They live
		// only in this service's memory with their own id namespace
		// (tapr-*) and are aggregated into APPROVALS_LIST/DECIDE; they are
		// never written to the legacy approvals table, so a downgraded
		// v5.0.0 can never claim an unknown-type pending row (P0-03).
		this.toolApprovals = new Map();
		this.toolApprovalWaiters = new Map();
		this.shuttingDown = false;
	}
	pruneToolApprovals() {
		// Bounded terminal history (P2-R01); pending/approved/executing kept.
		const terminal = [...this.toolApprovals.values()]
			.filter((r) => ["rejected", "expired", "cancelled", "consumed", "failed"].includes(r.status))
			.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
		while (terminal.length > 200) {
			const oldest = terminal.shift();
			this.toolApprovals.delete(oldest.id);
		}
	}
	/**
	* Request a single-use tool approval. Registers the waiter BEFORE
	* emitting the event, binds the display payload to the evaluation
	* fingerprint, and resolves exactly once (approve / reject /
	* timeout / cancel). Restart never restores execution rights.
	*/
	requestToolApproval(params) {
		if (this.shuttingDown) {
			return Promise.resolve({ approved: false, via: "cancelled", approvalId: null, record: null });
		}
		const ttlMs = params.ttlMs ?? 3e5;
		const id = `tapr-${(0, node_crypto.randomUUID)()}`;
		const now = new Date();
		const record = {
			id,
			runId: params.runId ?? null,
			stepId: params.stepId ?? null,
			actionType: "tool.execute",
			riskLevel: params.riskLevel ?? "high",
			status: "pending",
			workspaceId: params.workspaceId ?? "",
			targetDisplay: params.display.targetDisplay,
			payload: {
				actionType: "tool.execute",
				toolName: params.intent.toolName,
				requesterLabel: params.display.requesterLabel,
				riskNotice: params.display.riskNotice,
				previewSnippet: params.display.previewSnippet,
				undoable: Boolean(params.display.undoable),
				tier: params.evaluation.tier,
				reason: params.evaluation.reason
			},
			payloadHash: params.evaluation.fingerprint,
			decision: null,
			decisionReason: null,
			requestedAt: now.toISOString(),
			decidedAt: null,
			expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
			consumedAt: null,
			createdAt: now.toISOString(),
			updatedAt: now.toISOString(),
			conversationId: params.conversationId ?? null
		};
		this.toolApprovals.set(id, record);
		const promise = new Promise((resolve) => {
			const timer = setTimeout(() => {
				this.settleToolApproval(id, "expired", "审批超时（5 分钟），未执行");
			}, ttlMs);
			if (typeof timer.unref === "function") timer.unref();
			let abortHandler = null;
			if (params.signal) {
				abortHandler = () => this.settleToolApproval(id, "cancelled", "任务已取消，未执行");
				if (params.signal.aborted) {
					// Settle after waiter registration below.
					queueMicrotask(abortHandler);
				} else params.signal.addEventListener("abort", abortHandler, { once: true });
			}
			this.toolApprovalWaiters.set(id, { resolve, timer, signal: params.signal ?? null, abortHandler });
		});
		this.onEvent?.({
			runId: record.runId,
			conversationId: record.conversationId,
			eventType: "approval.requested",
			approval: record,
			artifactId: null
		});
		return promise.then((outcome) => ({ ...outcome, approvalId: id, record }));
	}
	settleToolApproval(id, status, reason) {
		const record = this.toolApprovals.get(id);
		if (!record) return false;
		const allowed = record.status === "pending"
			? ["approved", "rejected", "expired", "cancelled"].includes(status)
			: record.status === "approved"
				? ["cancelled", "expired"].includes(status)
				: false;
		if (!allowed) return false;
		record.status = status;
		record.decision = status === "approved" ? "approve" : "reject";
		record.decisionReason = reason ?? null;
		record.decidedAt = new Date().toISOString();
		record.updatedAt = record.decidedAt;
		const waiter = this.toolApprovalWaiters.get(id);
		if (waiter) {
			clearTimeout(waiter.timer);
			if (waiter.signal && waiter.abortHandler) waiter.signal.removeEventListener("abort", waiter.abortHandler);
			this.toolApprovalWaiters.delete(id);
			waiter.resolve({
				approved: status === "approved",
				via: status === "approved" ? "user" : status === "expired" ? "timeout" : status === "cancelled" ? "cancelled" : "denied"
			});
		}
		this.onEvent?.({
			runId: record.runId,
			conversationId: record.conversationId,
			eventType: "approval.resolved",
			approval: record,
			artifactId: null
		});
		return true;
	}
	/**
	* Atomically claim the single execution right. The claim must prove
	* it is the same call that was approved: fingerprint + run + tool
	* binding, still within validity, not shutting down (P0-R01/R02).
	*/
	beginToolExecution(id, expected = {}) {
		if (this.shuttingDown) return false;
		const record = this.toolApprovals.get(id);
		if (!record || record.status !== "approved") return false;
		if (record.expiresAt <= new Date().toISOString()) {
			this.settleToolApproval(id, "expired", "审批已过期，未执行");
			return false;
		}
		if (expected.fingerprint && expected.fingerprint !== record.payloadHash) return false;
		if (expected.runId !== undefined && expected.runId !== null && expected.runId !== record.runId) return false;
		if (expected.toolName && expected.toolName !== record.payload?.toolName) return false;
		if (expected.signal?.aborted) {
			this.settleToolApproval(id, "cancelled", "任务已取消，未执行");
			return false;
		}
		record.status = "executing";
		record.updatedAt = new Date().toISOString();
		return true;
	}
	cancelToolApproval(id, reason) {
		return this.settleToolApproval(id, "cancelled", reason ?? "已取消，未执行");
	}
	cancelAllToolApprovals(reason) {
		this.shuttingDown = true;
		let count = 0;
		for (const record of [...this.toolApprovals.values()]) {
			if (record.status === "pending" || record.status === "approved") {
				if (this.settleToolApproval(record.id, "cancelled", reason ?? "应用退出，未执行")) count++;
			}
		}
		this.pruneToolApprovals();
		return count;
	}
	/**
	* Shared approval-execution primitive (P0-R03): Registry, stage3
	* facade and config coordinator all claim execution rights here so
	* authorization success conditions cannot diverge. L2 operations
	* must present the approvalId issued for this exact call.
	*/
	async runApprovedOperation(opts, operation) {
		const { outcome, evaluation, intent, runId, signal } = opts;
		if (signal?.aborted) throw new Error("ABORTED: 任务已取消，未执行");
		if (evaluation?.tier === "L0_AUTO_ALLOW") {
			if (!["local_state_audited", "already_gated", "trusted_read_only"].includes(evaluation.via)) {
				throw new Error("APPROVAL_REQUIRED: L0 放行缺少可信策略来源，未执行");
			}
			return operation(null);
		}
		if (!evaluation || evaluation.tier === "L3_HARD_DENY") {
			throw new Error("APPROVAL_HARD_DENY: 硬拒绝，未执行");
		}
		const approvalId = outcome?.approvalId ?? null;
		if (!approvalId || outcome?.approved !== true) {
			throw new Error("APPROVAL_REQUIRED: 副作用操作缺少本次审批凭证，未执行");
		}
		if (signal?.aborted) {
			this.cancelToolApproval(approvalId, "任务已取消，未执行");
			throw new Error("ABORTED: 任务已取消，未执行");
		}
		const claimed = this.beginToolExecution(approvalId, {
			fingerprint: evaluation?.fingerprint,
			runId,
			toolName: intent?.toolName,
			signal
		});
		if (!claimed) {
			throw new Error("APPROVAL_ALREADY_CONSUMED: 审批凭证无效、已过期或已被消费，未执行");
		}
		try {
			const result = await operation(approvalId);
			this.finishToolExecution(approvalId, result?.ok !== false);
			return result;
		} catch (err) {
			this.finishToolExecution(approvalId, false);
			throw err;
		}
	}
	finishToolExecution(id, ok) {
		const record = this.toolApprovals.get(id);
		if (!record || record.status !== "executing") return false;
		record.status = ok ? "consumed" : "failed";
		record.consumedAt = new Date().toISOString();
		record.updatedAt = record.consumedAt;
		this.pruneToolApprovals();
		return true;
	}
	listToolApprovals(filter) {
		let list = [...this.toolApprovals.values()];
		if (filter?.runId) list = list.filter((r) => r.runId === filter.runId);
		if (filter?.status) list = list.filter((r) => r.status === filter.status);
		list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
		return list.slice(0, filter?.limit ?? 60);
	}
	cancelToolApprovalsForRun(runId) {
		let count = 0;
		for (const record of [...this.toolApprovals.values()]) {
			if (record.runId === runId && (record.status === "pending" || record.status === "approved")) {
				if (this.settleToolApproval(record.id, "cancelled", "任务已取消，未执行")) count++;
			}
		}
		return count;
	}
	decideToolApproval(input) {
		const record = this.toolApprovals.get(input.approvalId);
		if (!record) throw new Error(`APPROVAL_NOT_FOUND: 未找到审批单 (${input.approvalId})`);
		if (input.decision !== "approve" && input.decision !== "reject") {
			return { ok: false, approval: record, errorCode: "INVALID_DECISION", message: "审批决定不合法" };
		}
		if (record.status !== "pending") {
			return {
				ok: false,
				approval: record,
				errorCode: record.status === "expired" ? "EXPIRED" : "ALREADY_DECIDED",
				message: `审批单当前状态为「${record.status}」，不可重复处理。`
			};
		}
		if (record.expiresAt <= new Date().toISOString()) {
			this.settleToolApproval(record.id, "expired", "审批已过期，未执行");
			return { ok: false, approval: record, errorCode: "EXPIRED", message: "审批单已过期，未执行。" };
		}
		const approved = input.decision === "approve";
		this.settleToolApproval(record.id, approved ? "approved" : "rejected", input.reason ?? null);
		return {
			ok: true,
			approval: record,
			message: approved ? `已批准执行「${record.targetDisplay}」` : `已拒绝「${record.targetDisplay}」，未发生任何改动。`
		};
	}
	createExportApproval(params) {
		const artifact = this.artifacts.get(params.artifactId);
		if (!artifact) throw new Error(`ARTIFACT_NOT_FOUND: 找不到成果记录 (${params.artifactId})`);
		const resolved = resolveNewFileTargetInWorkspace(params.workspacePath, params.targetRelativePath);
		if ((0, node_fs.existsSync)(resolved.resolvedTargetPath)) throw new Error(`FILE_ALREADY_EXISTS: 目标文件「${resolved.normalizedRelativePath}」已存在。P1 禁止静默覆盖，请更改新文件名后重试。`);
		const format = params.format ?? "default";
		const serialized = this.artifacts.serializeForExport(artifact, format);
		const sizeBytes = Buffer.byteLength(serialized.content, "utf8");
		const previewSnippet = serialized.content.replace(/^\uFEFF/, "").slice(0, 1400);
		const payload = {
			runId: params.runId ?? artifact.runId ?? null,
			stepId: params.stepId ?? artifact.stepId ?? null,
			actionType: "artifact.export_to_workspace",
			workspaceId: resolved.rootRealPath,
			workspaceRootRealPath: resolved.rootRealPath,
			normalizedRelativePath: resolved.normalizedRelativePath,
			resolvedTargetPath: resolved.resolvedTargetPath,
			artifactId: artifact.id,
			artifactVersion: artifact.version,
			contentHash: artifact.contentHash,
			format,
			sizeBytes,
			previewSnippet,
			mode: "create_only",
			requesterLabel: params.requesterLabel ?? `成果导出 · ${artifact.title}`,
			riskNotice: "仅在已授权工作区内独占新建此文件，不会修改、移动或覆盖任何既有文件。"
		};
		const payloadHash = computeExportApprovalPayloadHash(payload);
		const approval = this.db.v2.createApproval({
			runId: payload.runId,
			stepId: payload.stepId,
			actionType: payload.actionType,
			riskLevel: "medium",
			workspaceId: payload.workspaceId,
			targetDisplay: payload.normalizedRelativePath,
			payload,
			payloadHash
		});
		this.onEvent?.({
			runId: approval.runId,
			conversationId: artifact.conversationId,
			eventType: "approval.requested",
			approval,
			artifactId: artifact.id
		});
		return approval;
	}
	/**
	* 原子处理审批决定：
	* - Renderer 只能提交 approvalId 和 decision，无法修改目标路径与内容
	* - 拒绝时不写入任何字节
	* - 批准时以 SQLite IMMEDIATE 事务单次认领，再二次校验所有路径/哈希/存在性约束，并以 flag:'wx' 独占新建
	*/
	decideApproval(input) {
		if (input.decision !== "approve" && input.decision !== "reject") {
			return { ok: false, approval: null, errorCode: "INVALID_DECISION", message: "审批决定不合法" };
		}
		// Stage 3 (PR-14): strict dispatch by trusted record type.
		if (typeof input.approvalId === "string" && input.approvalId.startsWith("tapr-")) {
			return this.decideToolApproval(input);
		}
		const existing = this.db.v2.getApproval(input.approvalId);
		if (existing && existing.actionType !== "artifact.export_to_workspace") {
			return {
				ok: false,
				approval: existing,
				errorCode: "UNKNOWN_ACTION_TYPE",
				message: `未知审批类型「${existing.actionType}」，已拒绝处理。`
			};
		}
		const claim = this.db.v2.claimApprovalDecisionAtomic(input.approvalId, input.decision, input.reason);
		if (!claim.current) throw new Error(`APPROVAL_NOT_FOUND: 未找到审批单 (${input.approvalId})`);
		const approval = claim.current;
		if (!claim.claimed) {
			const code = approval.status === "expired" ? "EXPIRED" : "ALREADY_DECIDED";
			return {
				ok: false,
				approval,
				errorCode: code,
				message: code === "EXPIRED" ? "审批单已过期，请重新发起导出确认。" : `审批单当前状态为「${approval.status}」，不可重复处理。`
			};
		}
		if (input.decision === "reject") {
			const rejectedArtifact = approval.payload.artifactId ? this.artifacts.get(approval.payload.artifactId) : null;
			this.onEvent?.({
				runId: approval.runId,
				conversationId: rejectedArtifact?.conversationId ?? null,
				eventType: "approval.resolved",
				approval,
				artifactId: approval.payload.artifactId
			});
			return {
				ok: true,
				approval,
				message: `已拒绝写入「${approval.targetDisplay}」，工作区未发生任何改动。`
			};
		}
		const artifact = this.artifacts.get(approval.payload.artifactId);
		const payload = approval.payload;
		if (computeExportApprovalPayloadHash(payload) !== approval.payloadHash) return {
			ok: false,
			approval,
			errorCode: "HASH_MISMATCH",
			message: "审批载荷哈希校验失败，参数可能发生变化，请重新发起审批。"
		};
		if (!artifact || artifact.version !== payload.artifactVersion || artifact.contentHash !== payload.contentHash) return {
			ok: false,
			approval,
			errorCode: "HASH_MISMATCH",
			message: "成果版本或内容哈希已发生变化，旧审批已失效，请重新发起审批。"
		};
		if (!(0, node_fs.existsSync)(payload.workspaceRootRealPath)) return {
			ok: false,
			approval,
			errorCode: "WORKSPACE_CHANGED",
			message: "原授权工作区目录已不存在，已阻止写入。"
		};
		let currentRootReal;
		try {
			currentRootReal = (0, node_fs.realpathSync)(payload.workspaceRootRealPath);
		} catch {
			return {
				ok: false,
				approval,
				errorCode: "WORKSPACE_CHANGED",
				message: "无法验证工作区真实路径，已阻止写入。"
			};
		}
		if (currentRootReal.toLowerCase() !== payload.workspaceRootRealPath.toLowerCase()) return {
			ok: false,
			approval,
			errorCode: "WORKSPACE_CHANGED",
			message: "工作区真实路径发生变化，请重新挂载并重新审批。"
		};
		let targetCheck;
		try {
			targetCheck = resolveNewFileTargetInWorkspace(currentRootReal, payload.normalizedRelativePath);
			assertNoSymlinkOrJunctionInChain(currentRootReal, targetCheck.resolvedTargetPath);
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			return {
				ok: false,
				approval,
				errorCode: msg.includes("SYMLINK_DETECTED") ? "SYMLINK_DETECTED" : "PATH_ESCAPE",
				message: msg
			};
		}
		if ((0, node_fs.existsSync)(targetCheck.resolvedTargetPath)) return {
			ok: false,
			approval,
			errorCode: "FILE_ALREADY_EXISTS",
			message: `目标文件「${payload.normalizedRelativePath}」已存在，禁止静默覆盖，请改名后重新审批。`
		};
		const serialized = this.artifacts.serializeForExport(artifact, payload.format);
		const parent = (0, node_path.dirname)(targetCheck.resolvedTargetPath);
		try {
			if (!(0, node_fs.existsSync)(parent)) (0, node_fs.mkdirSync)(parent, { recursive: true });
			const parentReal = (0, node_fs.realpathSync)(parent);
			if (!isPathInsideRoot(currentRootReal, parentReal)) return {
				ok: false,
				approval,
				errorCode: "PATH_ESCAPE",
				message: "目标父目录真实路径越出工作区边界，已阻止写入。"
			};
			(0, node_fs.writeFileSync)(targetCheck.resolvedTargetPath, serialized.content, {
				encoding: "utf8",
				flag: "wx"
			});
		} catch (err) {
			if (err?.code === "EEXIST") return {
				ok: false,
				approval,
				errorCode: "FILE_ALREADY_EXISTS",
				message: `目标文件「${payload.normalizedRelativePath}」已存在（独占新建保护触发），未发生覆盖。`
			};
			return {
				ok: false,
				approval,
				errorCode: "WRITE_FAILED",
				message: `写入文件失败：${err instanceof Error ? err.message : String(err)}`
			};
		}
		const diskBuf = (0, node_fs.readFileSync)(targetCheck.resolvedTargetPath);
		const verifiedHash = (0, node_crypto.createHash)("sha256").update(diskBuf).digest("hex");
		this.db.v2.markApprovalConsumedAtomic(approval.id, `已独占新建 ${payload.normalizedRelativePath} (${diskBuf.length}B)`);
		this.db.v2.markArtifactExported(artifact.id, payload.normalizedRelativePath);
		const finalApproval = this.db.v2.getApproval(approval.id);
		this.onEvent?.({
			runId: finalApproval.runId,
			conversationId: artifact.conversationId,
			eventType: "approval.resolved",
			approval: finalApproval,
			artifactId: artifact.id
		});
		this.onEvent?.({
			runId: finalApproval.runId,
			conversationId: artifact.conversationId,
			eventType: "artifact.exported",
			approval: finalApproval,
			artifactId: artifact.id
		});
		return {
			ok: true,
			approval: finalApproval,
			writtenRelativePath: payload.normalizedRelativePath,
			writtenBytes: diskBuf.length,
			verifiedHash,
			message: `已批准并安全新建文件「${payload.normalizedRelativePath}」（${diskBuf.length} 字节，原始文件零改动）。`
		};
	}
};
module.exports = { computeExportApprovalPayloadHash, ApprovalService };
