// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/db/patter2Store.ts
let node_crypto = require("node:crypto");
const { nanoToSafeNumber, parseNanoCny } = require("../../shared/money.js");
const { sanitizeForLog } = require("../security/pathSafety.js");
// D:/反重力/antigravity/scratch/patter/src/main/db/patter2Store.ts
function toNullableNanoInt(value) {
	if (value === null || value === void 0) return null;
	return nanoToSafeNumber(value);
}
function fromNullableNanoCol(val) {
	if (val === null || val === void 0) return null;
	return String(val);
}
function safeJsonParse(raw, fallback) {
	if (!raw) return fallback;
	try {
		return JSON.parse(String(raw));
	} catch {
		return fallback;
	}
}
var Patter2Store = class {
	db;
	constructor(db) {
		this.db = db;
	}
	runInTransaction(fn) {
		this.db.exec("BEGIN IMMEDIATE");
		try {
			const result = fn();
			this.db.exec("COMMIT");
			return result;
		} catch (err) {
			try {
				this.db.exec("ROLLBACK");
			} catch {}
			throw err;
		}
	}
	/**
	* 启动恢复：将上次异常退出遗留的运行中任务标记为 interrupted，
	* 不自动重新执行可能产生副作用的工具调用；同时过期已超时的 pending 审批。
	*/
	recoverInterruptedRuns() {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		return this.runInTransaction(() => {
			const runRes = this.db.prepare(`UPDATE agent_runs
           SET status = 'interrupted',
               reserved_nano_cny = 0,
               error_code = COALESCE(error_code, 'APP_INTERRUPTED'),
               error_message = COALESCE(error_message, '上次应用退出时任务尚未结束，已安全保留进度并停止自动重试'),
               updated_at = ?,
               finished_at = COALESCE(finished_at, ?)
           WHERE status IN ('created', 'planning', 'running', 'cancelling')`).run(now, now);
			const appRes = this.db.prepare(`UPDATE approvals
           SET status = 'expired', updated_at = ?
           WHERE status = 'pending' AND expires_at < ?`).run(now, now);
			return {
				interruptedRuns: Number(runRes.changes ?? 0),
				expiredApprovals: Number(appRes.changes ?? 0)
			};
		});
	}
	getLayoutPreferences() {
		const row = this.db.prepare(`SELECT value FROM settings WHERE key = 'layout_prefs_json'`).get();
		const defaults = {
			sidebarOpen: true,
			inspectorOpen: false,
			inspectorWidth: 390,
			scene: "office",
			lastEnhancementStyle: "structured"
		};
		if (!row?.value) return defaults;
		return {
			...defaults,
			...safeJsonParse(row.value, {})
		};
	}
	setLayoutPreferences(patch) {
		const next = {
			...this.getLayoutPreferences(),
			...patch
		};
		this.db.prepare(`INSERT INTO settings (key, value) VALUES ('layout_prefs_json', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(JSON.stringify(next));
		return next;
	}
	mapSkillRow(r) {
		const extra = safeJsonParse(r.manifest_json, {});
		return {
			skillId: String(r.skill_id),
			source: r.source,
			rootId: String(r.root_id),
			relativeDir: String(r.relative_dir),
			name: String(r.name),
			displayName: String(r.display_name),
			description: String(r.description || ""),
			version: extra.version || "1.0.0",
			tags: Array.isArray(extra.tags) ? extra.tags : [],
			allowedTools: Array.isArray(extra.allowedTools) ? extra.allowedTools : [],
			enabled: Boolean(r.enabled),
			trustState: r.trust_state,
			contentHash: String(r.content_hash),
			trustedContentHash: r.trusted_content_hash ? String(r.trusted_content_hash) : null,
			lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
			useCount: Number(r.use_count || 0),
			discoveredAt: String(r.discovered_at),
			updatedAt: String(r.updated_at),
			hasError: Boolean(extra.hasError),
			errorMessage: extra.errorMessage ?? null
		};
	}
	listSkillsState() {
		return this.db.prepare("SELECT * FROM skills_state ORDER BY source ASC, name ASC").all().map((r) => this.mapSkillRow(r));
	}
	getSkillState(skillId) {
		const row = this.db.prepare("SELECT * FROM skills_state WHERE skill_id = ?").get(skillId);
		return row ? this.mapSkillRow(row) : null;
	}
	upsertSkillState(input) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const existing = this.getSkillState(input.skillId);
		let trustState = input.source === "builtin" ? "builtin" : "unreviewed";
		let trustedContentHash = input.source === "builtin" ? input.contentHash : null;
		let enabled = existing ? existing.enabled : input.source === "builtin" ? true : true;
		if (existing) {
			if (input.source === "builtin") {
				trustState = "builtin";
				trustedContentHash = input.contentHash;
			} else if (existing.trustState === "blocked") {
				trustState = "blocked";
				trustedContentHash = existing.trustedContentHash;
			} else if (existing.trustState === "trusted") {
				if (existing.trustedContentHash && existing.trustedContentHash !== input.contentHash) {
					trustState = "changed";
					trustedContentHash = existing.trustedContentHash;
				} else {
					trustState = "trusted";
					trustedContentHash = existing.trustedContentHash ?? input.contentHash;
				}
			} else if (existing.trustState === "changed") {
				trustState = existing.trustedContentHash === input.contentHash ? "trusted" : "changed";
				trustedContentHash = existing.trustedContentHash;
			} else {
				trustState = "unreviewed";
				trustedContentHash = null;
			}
			enabled = existing.enabled;
		}
		const manifestJson = JSON.stringify({
			version: input.version,
			tags: input.tags,
			allowedTools: input.allowedTools,
			hasError: Boolean(input.hasError),
			errorMessage: input.errorMessage ?? null
		});
		this.db.prepare(`INSERT INTO skills_state (
          skill_id, source, root_id, relative_dir, name, display_name, description,
          enabled, trust_state, content_hash, trusted_content_hash, manifest_json,
          last_used_at, use_count, discovered_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(skill_id) DO UPDATE SET
          source = excluded.source,
          root_id = excluded.root_id,
          relative_dir = excluded.relative_dir,
          name = excluded.name,
          display_name = excluded.display_name,
          description = excluded.description,
          trust_state = excluded.trust_state,
          content_hash = excluded.content_hash,
          trusted_content_hash = excluded.trusted_content_hash,
          manifest_json = excluded.manifest_json,
          updated_at = excluded.updated_at`).run(input.skillId, input.source, input.rootId, input.relativeDir, input.name, input.displayName, input.description, enabled ? 1 : 0, trustState, input.contentHash, trustedContentHash, manifestJson, existing?.lastUsedAt ?? null, existing?.useCount ?? 0, existing?.discoveredAt ?? now, now);
		return this.getSkillState(input.skillId);
	}
	pruneMissingSkills(source, activeIds) {
		const existing = this.listSkillsState().filter((s) => s.source === source);
		for (const s of existing) if (!activeIds.has(s.skillId)) this.db.prepare("DELETE FROM skills_state WHERE skill_id = ?").run(s.skillId);
	}
	setSkillEnabled(skillId, enabled) {
		if (!this.getSkillState(skillId)) throw new Error(`Skill not found: ${skillId}`);
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare("UPDATE skills_state SET enabled = ?, updated_at = ? WHERE skill_id = ?").run(enabled ? 1 : 0, now, skillId);
		return this.getSkillState(skillId);
	}
	setSkillTrust(skillId, trust) {
		const cur = this.getSkillState(skillId);
		if (!cur) throw new Error(`Skill not found: ${skillId}`);
		if (cur.source === "builtin") return cur;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const trustedHash = trust === "trusted" ? cur.contentHash : trust === "blocked" ? cur.trustedContentHash : null;
		this.db.prepare("UPDATE skills_state SET trust_state = ?, trusted_content_hash = ?, updated_at = ? WHERE skill_id = ?").run(trust, trustedHash, now, skillId);
		return this.getSkillState(skillId);
	}
	touchSkillUsage(skillId) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare("UPDATE skills_state SET last_used_at = ?, use_count = use_count + 1, updated_at = ? WHERE skill_id = ?").run(now, now, skillId);
	}
	listSkillBindings(roleId) {
		return (roleId ? this.db.prepare("SELECT * FROM skill_bindings WHERE role_id = ? ORDER BY updated_at DESC").all(roleId) : this.db.prepare("SELECT * FROM skill_bindings ORDER BY role_id ASC, skill_id ASC").all()).map((r) => ({
			skillId: String(r.skill_id),
			roleId: String(r.role_id),
			bindingMode: r.binding_mode,
			createdAt: String(r.created_at),
			updatedAt: String(r.updated_at)
		}));
	}
	upsertSkillBinding(skillId, roleId, bindingMode) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO skill_bindings (skill_id, role_id, binding_mode, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(skill_id, role_id) DO UPDATE SET
           binding_mode = excluded.binding_mode,
           updated_at = excluded.updated_at`).run(skillId, roleId, bindingMode, now, now);
		const row = this.db.prepare("SELECT * FROM skill_bindings WHERE skill_id = ? AND role_id = ?").get(skillId, roleId);
		return {
			skillId: String(row.skill_id),
			roleId: String(row.role_id),
			bindingMode: row.binding_mode,
			createdAt: String(row.created_at),
			updatedAt: String(row.updated_at)
		};
	}
	deleteSkillBinding(skillId, roleId) {
		this.db.prepare("DELETE FROM skill_bindings WHERE skill_id = ? AND role_id = ?").run(skillId, roleId);
	}
	mapRunRow(r) {
		return {
			id: String(r.id),
			rootRunId: String(r.root_run_id),
			parentRunId: r.parent_run_id ? String(r.parent_run_id) : null,
			conversationId: String(r.conversation_id),
			workspaceId: r.workspace_id ? String(r.workspace_id) : null,
			roleId: r.role_id ? String(r.role_id) : null,
			teamId: r.team_id ? String(r.team_id) : null,
			title: String(r.title),
			scene: r.scene || "office",
			mode: r.mode || "execute",
			executor: r.executor || "patter",
			status: r.status,
			budgetNanoCny: fromNullableNanoCol(r.budget_nano_cny),
			settledNanoCny: fromNullableNanoCol(r.settled_nano_cny),
			reservedNanoCny: String(r.reserved_nano_cny ?? 0),
			modelTurns: Number(r.model_turns || 0),
			toolCalls: Number(r.tool_calls || 0),
			policyJson: safeJsonParse(r.policy_json, {}),
			errorCode: r.error_code ? String(r.error_code) : null,
			errorMessage: r.error_message ? String(r.error_message) : null,
			createdAt: String(r.created_at),
			updatedAt: String(r.updated_at),
			finishedAt: r.finished_at ? String(r.finished_at) : null
		};
	}
	createRun(input) {
		const id = input.id || `run-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
		const rootRunId = input.rootRunId || id;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO agent_runs (
          id, root_run_id, parent_run_id, conversation_id, workspace_id, role_id, team_id,
          title, scene, mode, executor, status, budget_nano_cny, settled_nano_cny, reserved_nano_cny,
          model_turns, tool_calls, policy_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, NULL, 0, 0, 0, ?, ?, ?)`).run(id, rootRunId, input.parentRunId ?? null, input.conversationId, input.workspaceId, input.roleId ?? null, input.teamId ?? null, sanitizeForLog(input.title.slice(0, 140)), input.scene, input.mode, input.executor, toNullableNanoInt(input.budgetNanoCny), sanitizeForLog(JSON.stringify(input.policyJson ?? {})), now, now);
		return this.getRun(id);
	}
	getRun(runId) {
		const row = this.db.prepare("SELECT * FROM agent_runs WHERE id = ?").get(runId);
		return row ? this.mapRunRow(row) : null;
	}
	listRuns(filter) {
		const limit = filter?.limit ?? 50;
		return (filter?.conversationId ? this.db.prepare("SELECT * FROM agent_runs WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?").all(filter.conversationId, limit) : this.db.prepare("SELECT * FROM agent_runs ORDER BY created_at DESC LIMIT ?").all(limit)).map((r) => this.mapRunRow(r));
	}
	updateRun(runId, patch) {
		const cur = this.getRun(runId);
		if (!cur) throw new Error(`Run not found: ${runId}`);
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const next = {
			status: patch.status ?? cur.status,
			budgetNanoCny: patch.budgetNanoCny !== void 0 ? patch.budgetNanoCny : cur.budgetNanoCny,
			settledNanoCny: patch.settledNanoCny !== void 0 ? patch.settledNanoCny : cur.settledNanoCny,
			reservedNanoCny: patch.reservedNanoCny !== void 0 ? patch.reservedNanoCny : cur.reservedNanoCny,
			modelTurns: patch.modelTurns ?? cur.modelTurns,
			toolCalls: patch.toolCalls ?? cur.toolCalls,
			errorCode: patch.errorCode !== void 0 ? patch.errorCode : cur.errorCode,
			errorMessage: patch.errorMessage !== void 0 ? patch.errorMessage : cur.errorMessage,
			finishedAt: patch.finishedAt !== void 0 ? patch.finishedAt : cur.finishedAt
		};
		this.db.prepare(`UPDATE agent_runs SET
          status = ?, budget_nano_cny = ?, settled_nano_cny = ?, reserved_nano_cny = ?,
          model_turns = ?, tool_calls = ?, error_code = ?, error_message = ?,
          updated_at = ?, finished_at = ?
         WHERE id = ?`).run(next.status, toNullableNanoInt(next.budgetNanoCny), toNullableNanoInt(next.settledNanoCny), toNullableNanoInt(next.reservedNanoCny) ?? 0, next.modelTurns, next.toolCalls, next.errorCode, next.errorMessage ? sanitizeForLog(next.errorMessage) : null, now, next.finishedAt, runId);
		return this.getRun(runId);
	}
	/**
	* 在单个 SQLite 事务内原子预留预算，防止并行任务超额竞争。
	*/
	reserveRunBudgetAtomic(runId, amountNano) {
		return this.runInTransaction(() => {
			const run = this.getRun(runId);
			if (!run) throw new Error(`Run not found: ${runId}`);
			const budget = parseNanoCny(run.budgetNanoCny);
			const settled = parseNanoCny(run.settledNanoCny) ?? 0n;
			const reserved = parseNanoCny(run.reservedNanoCny) ?? 0n;
			if (budget !== null) {
				const remaining = budget - settled - reserved;
				if (amountNano > remaining) return {
					ok: false,
					remainingNano: remaining < 0n ? 0n : remaining,
					run
				};
			}
			const nextReserved = reserved + amountNano;
			const updated = this.updateRun(runId, { reservedNanoCny: nextReserved.toString() });
			return {
				ok: true,
				remainingNano: budget !== null ? budget - settled - nextReserved : null,
				run: updated
			};
		});
	}
	settleRunBudgetAtomic(runId, releaseReservedNano, actualSettledNano) {
		return this.runInTransaction(() => {
			const run = this.getRun(runId);
			if (!run) throw new Error(`Run not found: ${runId}`);
			const prevReserved = parseNanoCny(run.reservedNanoCny) ?? 0n;
			const nextReserved = prevReserved > releaseReservedNano ? prevReserved - releaseReservedNano : 0n;
			let nextSettled = run.settledNanoCny;
			if (actualSettledNano !== null) nextSettled = ((parseNanoCny(run.settledNanoCny) ?? 0n) + actualSettledNano).toString();
			return this.updateRun(runId, {
				reservedNanoCny: nextReserved.toString(),
				settledNanoCny: nextSettled
			});
		});
	}
	mapStepRow(r) {
		return {
			id: String(r.id),
			runId: String(r.run_id),
			sequenceNo: Number(r.sequence_no),
			stepType: r.step_type,
			status: r.status,
			roleId: r.role_id ? String(r.role_id) : null,
			toolName: r.tool_name ? String(r.tool_name) : null,
			toolCallId: r.tool_call_id ? String(r.tool_call_id) : null,
			title: String(r.title),
			summary: String(r.summary || ""),
			inputRef: r.input_ref ? String(r.input_ref) : null,
			outputRef: r.output_ref ? String(r.output_ref) : null,
			payloadHash: r.payload_hash ? String(r.payload_hash) : null,
			approvalId: r.approval_id ? String(r.approval_id) : null,
			artifactId: r.artifact_id ? String(r.artifact_id) : null,
			estimatedNanoCny: fromNullableNanoCol(r.estimated_nano_cny),
			settledNanoCny: fromNullableNanoCol(r.settled_nano_cny),
			errorCode: r.error_code ? String(r.error_code) : null,
			errorMessage: r.error_message ? String(r.error_message) : null,
			startedAt: r.started_at ? String(r.started_at) : null,
			finishedAt: r.finished_at ? String(r.finished_at) : null,
			createdAt: String(r.created_at),
			updatedAt: String(r.updated_at)
		};
	}
	createStep(input) {
		return this.runInTransaction(() => {
			const seqRow = this.db.prepare("SELECT COALESCE(MAX(sequence_no), 0) AS m FROM agent_steps WHERE run_id = ?").get(input.runId);
			const seq = Number(seqRow?.m ?? 0) + 1;
			const id = `stp-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
			const now = (/* @__PURE__ */ new Date()).toISOString();
			const status = input.status ?? "running";
			this.db.prepare(`INSERT INTO agent_steps (
            id, run_id, sequence_no, step_type, status, role_id, tool_name, tool_call_id,
            title, summary, input_ref, payload_hash, estimated_nano_cny, settled_nano_cny,
            started_at, finished_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, input.runId, seq, input.stepType, status, input.roleId ?? null, input.toolName ?? null, input.toolCallId ?? null, sanitizeForLog(input.title), sanitizeForLog(input.summary ?? ""), input.inputRef ? sanitizeForLog(input.inputRef) : null, input.payloadHash ?? null, toNullableNanoInt(input.estimatedNanoCny), toNullableNanoInt(input.settledNanoCny), status === "running" || status === "completed" ? now : null, input.finishedAt ?? (status === "completed" ? now : null), now, now);
			return this.getStep(id);
		});
	}
	getStep(stepId) {
		const row = this.db.prepare("SELECT * FROM agent_steps WHERE id = ?").get(stepId);
		return row ? this.mapStepRow(row) : null;
	}
	listSteps(runId) {
		return this.db.prepare("SELECT * FROM agent_steps WHERE run_id = ? ORDER BY sequence_no ASC").all(runId).map((r) => this.mapStepRow(r));
	}
	updateStep(stepId, patch) {
		const cur = this.getStep(stepId);
		if (!cur) throw new Error(`Step not found: ${stepId}`);
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`UPDATE agent_steps SET
          status = ?, summary = ?, output_ref = ?, approval_id = ?, artifact_id = ?,
          settled_nano_cny = ?, error_code = ?, error_message = ?,
          finished_at = ?, updated_at = ?
         WHERE id = ?`).run(patch.status ?? cur.status, sanitizeForLog(patch.summary ?? cur.summary), patch.outputRef !== void 0 ? patch.outputRef ? sanitizeForLog(patch.outputRef) : null : cur.outputRef, patch.approvalId !== void 0 ? patch.approvalId : cur.approvalId, patch.artifactId !== void 0 ? patch.artifactId : cur.artifactId, patch.settledNanoCny !== void 0 ? toNullableNanoInt(patch.settledNanoCny) : toNullableNanoInt(cur.settledNanoCny), patch.errorCode !== void 0 ? patch.errorCode : cur.errorCode, patch.errorMessage !== void 0 ? patch.errorMessage ? sanitizeForLog(patch.errorMessage) : null : cur.errorMessage, patch.finishedAt !== void 0 ? patch.finishedAt : cur.finishedAt, now, stepId);
		return this.getStep(stepId);
	}
	mapApprovalRow(r) {
		return {
			id: String(r.id),
			runId: r.run_id ? String(r.run_id) : null,
			stepId: r.step_id ? String(r.step_id) : null,
			actionType: r.action_type,
			riskLevel: r.risk_level || "medium",
			status: r.status,
			workspaceId: String(r.workspace_id),
			targetDisplay: String(r.target_display),
			payload: safeJsonParse(r.payload_json, {}),
			payloadHash: String(r.payload_hash),
			decision: r.decision ? r.decision : null,
			decisionReason: r.decision_reason ? String(r.decision_reason) : null,
			requestedAt: String(r.requested_at),
			decidedAt: r.decided_at ? String(r.decided_at) : null,
			expiresAt: String(r.expires_at),
			consumedAt: r.consumed_at ? String(r.consumed_at) : null,
			createdAt: String(r.created_at),
			updatedAt: String(r.updated_at)
		};
	}
	createApproval(input) {
		const id = `apr-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
		const now = /* @__PURE__ */ new Date();
		const nowIso = now.toISOString();
		const expiresAt = new Date(now.getTime() + (input.expiresInMs ?? 18e5)).toISOString();
		this.db.prepare(`INSERT INTO approvals (
          id, run_id, step_id, action_type, risk_level, status, workspace_id, target_display,
          payload_json, payload_hash, requested_at, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, input.runId, input.stepId, input.actionType, input.riskLevel, input.workspaceId, input.targetDisplay, JSON.stringify(input.payload), input.payloadHash, nowIso, expiresAt, nowIso, nowIso);
		return this.getApproval(id);
	}
	getApproval(approvalId) {
		const row = this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(approvalId);
		return row ? this.mapApprovalRow(row) : null;
	}
	listApprovals(filter) {
		const limit = filter?.limit ?? 60;
		if (filter?.runId) return this.db.prepare("SELECT * FROM approvals WHERE run_id = ? ORDER BY created_at DESC LIMIT ?").all(filter.runId, limit).map((r) => this.mapApprovalRow(r));
		if (filter?.status) return this.db.prepare("SELECT * FROM approvals WHERE status = ? ORDER BY created_at DESC LIMIT ?").all(filter.status, limit).map((r) => this.mapApprovalRow(r));
		return this.db.prepare("SELECT * FROM approvals ORDER BY created_at DESC LIMIT ?").all(limit).map((r) => this.mapApprovalRow(r));
	}
	/**
	* 条件原子认领审批：仅当 status='pending' 且未过期时才更新为 approved/rejected，
	* 确保并发点击与重复 IPC 绝对无法二次消费。
	*/
	claimApprovalDecisionAtomic(approvalId, decision, reason) {
		return this.runInTransaction(() => {
			const cur = this.getApproval(approvalId);
			if (!cur) return {
				claimed: false,
				current: null
			};
			const now = (/* @__PURE__ */ new Date()).toISOString();
			if (cur.status === "pending" && cur.expiresAt < now) {
				this.db.prepare(`UPDATE approvals SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'`).run(now, approvalId);
				return {
					claimed: false,
					current: this.getApproval(approvalId)
				};
			}
			const nextStatus = decision === "approve" ? "approved" : "rejected";
			const res = this.db.prepare(`UPDATE approvals
           SET status = ?, decision = ?, decision_reason = ?, decided_at = ?, updated_at = ?
           WHERE id = ? AND status = 'pending'`).run(nextStatus, decision, reason ? sanitizeForLog(reason) : null, now, now, approvalId);
			return {
				claimed: Number(res.changes ?? 0) === 1,
				current: this.getApproval(approvalId)
			};
		});
	}
	markApprovalConsumedAtomic(approvalId, reason) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const res = this.db.prepare(`UPDATE approvals
         SET status = 'consumed', consumed_at = ?, decision_reason = COALESCE(?, decision_reason), updated_at = ?
         WHERE id = ? AND status = 'approved'`).run(now, reason ? sanitizeForLog(reason) : null, now, approvalId);
		return Number(res.changes ?? 0) === 1;
	}
	cancelPendingApprovalsForRun(runId) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		const res = this.db.prepare(`UPDATE approvals SET status = 'cancelled', updated_at = ? WHERE run_id = ? AND status = 'pending'`).run(now, runId);
		return Number(res.changes ?? 0);
	}
	mapArtifactRow(r) {
		return {
			id: String(r.id),
			runId: r.run_id ? String(r.run_id) : null,
			stepId: r.step_id ? String(r.step_id) : null,
			conversationId: r.conversation_id ? String(r.conversation_id) : null,
			workspaceId: r.workspace_id ? String(r.workspace_id) : null,
			parentArtifactId: r.parent_artifact_id ? String(r.parent_artifact_id) : null,
			kind: r.kind,
			title: String(r.title),
			description: String(r.description || ""),
			mimeType: String(r.mime_type || "text/plain"),
			contentText: r.content_text === null || r.content_text === void 0 ? null : String(r.content_text),
			contentJson: r.content_json ? safeJsonParse(r.content_json, {}) : null,
			contentHash: String(r.content_hash),
			sizeBytes: Number(r.size_bytes || 0),
			version: Number(r.version || 1),
			storageKind: r.storage_kind || "inline_sqlite",
			relativeStoragePath: r.relative_storage_path ? String(r.relative_storage_path) : null,
			exportedRelativePath: r.exported_relative_path ? String(r.exported_relative_path) : null,
			createdAt: String(r.created_at),
			updatedAt: String(r.updated_at)
		};
	}
	insertArtifact(input) {
		const id = input.id || `art-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO artifacts (
          id, run_id, step_id, conversation_id, workspace_id, parent_artifact_id,
          kind, title, description, mime_type, content_text, content_json, content_hash,
          size_bytes, version, storage_kind, relative_storage_path, exported_relative_path,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`).run(id, input.runId, input.stepId, input.conversationId, input.workspaceId, input.parentArtifactId, input.kind, input.title, input.description, input.mimeType, input.contentText, input.contentJson ? JSON.stringify(input.contentJson) : null, input.contentHash, input.sizeBytes, input.version, input.storageKind, input.relativeStoragePath, now, now);
		return this.getArtifact(id);
	}
	getArtifact(id) {
		const row = this.db.prepare("SELECT * FROM artifacts WHERE id = ?").get(id);
		return row ? this.mapArtifactRow(row) : null;
	}
	listArtifacts(filter) {
		const where = [];
		const params = [];
		if (filter?.conversationId) {
			where.push("conversation_id = ?");
			params.push(filter.conversationId);
		}
		if (filter?.runId) {
			where.push("run_id = ?");
			params.push(filter.runId);
		}
		if (filter?.kind) {
			where.push("kind = ?");
			params.push(filter.kind);
		}
		const sql = `SELECT * FROM artifacts ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT ?`;
		params.push(filter?.limit ?? 100);
		return this.db.prepare(sql).all(...params).map((r) => this.mapArtifactRow(r));
	}
	markArtifactExported(artifactId, exportedRelativePath) {
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare("UPDATE artifacts SET exported_relative_path = ?, updated_at = ? WHERE id = ?").run(exportedRelativePath, now, artifactId);
		return this.getArtifact(artifactId);
	}
	mapEnhancementRow(r) {
		return {
			id: String(r.id),
			conversationId: String(r.conversation_id),
			runId: r.run_id ? String(r.run_id) : null,
			draftRevision: Number(r.draft_revision || 0),
			style: r.style,
			originalText: String(r.original_text),
			enhancedText: String(r.enhanced_text),
			suggestedSkillIds: safeJsonParse(r.suggested_skill_ids_json, []),
			suggestedMode: r.suggested_mode || "execute",
			source: r.source || "local_template",
			siteId: r.site_id ? String(r.site_id) : null,
			modelId: r.model_id ? String(r.model_id) : null,
			estimatedNanoCny: fromNullableNanoCol(r.estimated_nano_cny),
			settledNanoCny: fromNullableNanoCol(r.settled_nano_cny),
			status: r.status || "generated",
			createdAt: String(r.created_at),
			appliedAt: r.applied_at ? String(r.applied_at) : null,
			undoneAt: r.undone_at ? String(r.undone_at) : null
		};
	}
	insertEnhancement(input) {
		const id = input.id || `enh-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO prompt_enhancements (
          id, conversation_id, run_id, draft_revision, style, original_text, enhanced_text,
          suggested_skill_ids_json, suggested_mode, source, site_id, model_id,
          estimated_nano_cny, settled_nano_cny, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, input.conversationId, input.runId ?? null, input.draftRevision, input.style, input.originalText, input.enhancedText, JSON.stringify(input.suggestedSkillIds), input.suggestedMode, input.source, input.siteId, input.modelId, toNullableNanoInt(input.estimatedNanoCny), toNullableNanoInt(input.settledNanoCny), input.status ?? "generated", now);
		return this.getEnhancement(id);
	}
	getEnhancement(id) {
		const row = this.db.prepare("SELECT * FROM prompt_enhancements WHERE id = ?").get(id);
		return row ? this.mapEnhancementRow(row) : null;
	}
	markEnhancementAction(id, action) {
		if (!this.getEnhancement(id)) return null;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		if (action === "applied") this.db.prepare(`UPDATE prompt_enhancements SET status = 'applied', applied_at = ? WHERE id = ?`).run(now, id);
		else if (action === "undone") this.db.prepare(`UPDATE prompt_enhancements SET status = 'undone', undone_at = ? WHERE id = ?`).run(now, id);
		else this.db.prepare(`UPDATE prompt_enhancements SET status = 'discarded' WHERE id = ?`).run(id);
		return this.getEnhancement(id);
	}
	listEnhancements(conversationId, limit = 20) {
		return this.db.prepare("SELECT * FROM prompt_enhancements WHERE conversation_id = ? ORDER BY created_at DESC LIMIT ?").all(conversationId, limit).map((r) => this.mapEnhancementRow(r));
	}
	mapRoutingAttemptRow(r) {
		return {
			id: String(r.id),
			runId: r.run_id ? String(r.run_id) : null,
			stepId: r.step_id ? String(r.step_id) : null,
			enhancementId: r.enhancement_id ? String(r.enhancement_id) : null,
			purpose: r.purpose,
			attemptNo: Number(r.attempt_no || 1),
			siteId: r.site_id ? String(r.site_id) : null,
			groupId: r.group_id ? String(r.group_id) : null,
			modelId: String(r.model_id),
			groupMultiplier: r.group_multiplier === null || r.group_multiplier === void 0 ? null : Number(r.group_multiplier),
			estimatedInputTokens: Number(r.estimated_input_tokens || 0),
			estimatedOutputTokens: Number(r.estimated_output_tokens || 0),
			estimatedNanoCny: fromNullableNanoCol(r.estimated_nano_cny),
			reservedNanoCny: fromNullableNanoCol(r.reserved_nano_cny),
			settledNanoCny: fromNullableNanoCol(r.settled_nano_cny),
			inputTokens: r.input_tokens === null || r.input_tokens === void 0 ? null : Number(r.input_tokens),
			outputTokens: r.output_tokens === null || r.output_tokens === void 0 ? null : Number(r.output_tokens),
			pricingSnapshot: r.pricing_snapshot_json ? safeJsonParse(r.pricing_snapshot_json, null) : null,
			status: r.status,
			fallbackReason: r.fallback_reason ? String(r.fallback_reason) : null,
			errorCode: r.error_code ? String(r.error_code) : null,
			startedAt: String(r.started_at),
			finishedAt: r.finished_at ? String(r.finished_at) : null
		};
	}
	insertRoutingAttempt(input) {
		const id = `rta-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`INSERT INTO routing_attempts (
          id, run_id, step_id, enhancement_id, purpose, attempt_no, site_id, group_id, model_id,
          group_multiplier, estimated_input_tokens, estimated_output_tokens,
          estimated_nano_cny, reserved_nano_cny, settled_nano_cny, input_tokens, output_tokens,
          pricing_snapshot_json, status, fallback_reason, error_code, started_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, input.runId ?? null, input.stepId ?? null, input.enhancementId ?? null, input.purpose, input.attemptNo ?? 1, input.siteId, input.groupId, input.modelId, input.groupMultiplier, input.estimatedInputTokens, input.estimatedOutputTokens, toNullableNanoInt(input.estimatedNanoCny), toNullableNanoInt(input.reservedNanoCny), toNullableNanoInt(input.settledNanoCny), input.inputTokens ?? null, input.outputTokens ?? null, input.pricingSnapshot ? JSON.stringify(input.pricingSnapshot) : null, input.status, input.fallbackReason ? sanitizeForLog(input.fallbackReason) : null, input.errorCode ?? null, now, input.finishedAt ?? null);
		return this.getRoutingAttempt(id);
	}
	getRoutingAttempt(id) {
		const row = this.db.prepare("SELECT * FROM routing_attempts WHERE id = ?").get(id);
		return row ? this.mapRoutingAttemptRow(row) : null;
	}
	updateRoutingAttempt(id, patch) {
		const cur = this.getRoutingAttempt(id);
		if (!cur) throw new Error(`Routing attempt not found: ${id}`);
		this.db.prepare(`UPDATE routing_attempts SET
          settled_nano_cny = ?, reserved_nano_cny = ?, input_tokens = ?, output_tokens = ?,
          status = ?, fallback_reason = ?, error_code = ?, finished_at = ?
         WHERE id = ?`).run(patch.settledNanoCny !== void 0 ? toNullableNanoInt(patch.settledNanoCny) : toNullableNanoInt(cur.settledNanoCny), patch.reservedNanoCny !== void 0 ? toNullableNanoInt(patch.reservedNanoCny) : toNullableNanoInt(cur.reservedNanoCny), patch.inputTokens !== void 0 ? patch.inputTokens : cur.inputTokens, patch.outputTokens !== void 0 ? patch.outputTokens : cur.outputTokens, patch.status ?? cur.status, patch.fallbackReason !== void 0 ? patch.fallbackReason ? sanitizeForLog(patch.fallbackReason) : null : cur.fallbackReason, patch.errorCode !== void 0 ? patch.errorCode : cur.errorCode, patch.finishedAt !== void 0 ? patch.finishedAt : cur.finishedAt, id);
		return this.getRoutingAttempt(id);
	}
	listRoutingAttempts(filter) {
		const limit = filter?.limit ?? 60;
		if (filter?.runId) return this.db.prepare("SELECT * FROM routing_attempts WHERE run_id = ? ORDER BY started_at DESC LIMIT ?").all(filter.runId, limit).map((r) => this.mapRoutingAttemptRow(r));
		if (filter?.enhancementId) return this.db.prepare("SELECT * FROM routing_attempts WHERE enhancement_id = ? ORDER BY started_at DESC LIMIT ?").all(filter.enhancementId, limit).map((r) => this.mapRoutingAttemptRow(r));
		return this.db.prepare("SELECT * FROM routing_attempts ORDER BY started_at DESC LIMIT ?").all(limit).map((r) => this.mapRoutingAttemptRow(r));
	}
	appendRunEvent(runId, eventType, payload) {
		return this.runInTransaction(() => {
			const seqRow = this.db.prepare("SELECT COALESCE(MAX(sequence_no), 0) AS m FROM run_events WHERE run_id = ?").get(runId);
			const seq = Number(seqRow?.m ?? 0) + 1;
			const id = `evt-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
			const now = (/* @__PURE__ */ new Date()).toISOString();
			const cleanJson = sanitizeForLog(JSON.stringify(payload));
			this.db.prepare(`INSERT INTO run_events (id, run_id, sequence_no, event_type, payload_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`).run(id, runId, seq, eventType, cleanJson, now);
			return {
				id,
				runId,
				sequenceNo: seq,
				eventType,
				payload: safeJsonParse(cleanJson, {}),
				createdAt: now
			};
		});
	}
	listRunEvents(runId, limit = 200) {
		return this.db.prepare("SELECT * FROM run_events WHERE run_id = ? ORDER BY sequence_no ASC LIMIT ?").all(runId, limit).map((r) => ({
			id: String(r.id),
			runId: String(r.run_id),
			sequenceNo: Number(r.sequence_no),
			eventType: r.event_type,
			payload: safeJsonParse(r.payload_json, {}),
			createdAt: String(r.created_at)
		}));
	}
};
module.exports = { toNullableNanoInt, fromNullableNanoCol, safeJsonParse, Patter2Store };
