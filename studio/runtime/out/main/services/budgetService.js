// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/budgetService.ts
const { parseNanoCny } = require("../../shared/money.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/budgetService.ts
var BudgetService = class {
	db;
	constructor(db) {
		this.db = db;
	}
	getBudgetState(runId) {
		const run = this.db.v2.getRun(runId);
		if (!run) return null;
		const budget = parseNanoCny(run.budgetNanoCny);
		const settled = parseNanoCny(run.settledNanoCny) ?? 0n;
		const reserved = parseNanoCny(run.reservedNanoCny) ?? 0n;
		const remaining = budget !== null ? budget - settled - reserved : null;
		return {
			runId,
			budgetNanoCny: run.budgetNanoCny,
			settledNanoCny: settled.toString(),
			reservedNanoCny: reserved.toString(),
			remainingNanoCny: remaining !== null ? remaining < 0n ? "0" : remaining.toString() : null,
			exceeded: remaining !== null ? remaining < 0n : false
		};
	}
	/**
	* 原子预留任务预算；并行调用时利用 SQLite IMMEDIATE 事务避免并发超支。
	*/
	reserve(runId, amountNano) {
		const safeAmount = amountNano < 0n ? 0n : amountNano;
		return this.db.v2.reserveRunBudgetAtomic(runId, safeAmount);
	}
	/**
	* 调用完成后释放对应预留，并按实际 usage 结算；若上游未返回有效 usage（actualSettledNano = null），
	* 仍释放预留但不伪造 0 费用。
	*/
	settleAndRelease(runId, reservedNano, actualSettledNano) {
		const safeReserved = reservedNano < 0n ? 0n : reservedNano;
		return this.db.v2.settleRunBudgetAtomic(runId, safeReserved, actualSettledNano);
	}
	/**
	* 用户明确授权后追加预算；若任务正处于 waiting_budget，恢复为 paused 等待继续或 running。
	*/
	addBudget(runId, additionalNano) {
		if (additionalNano <= 0n) throw new Error("追加预算必须大于 0");
		return this.db.v2.runInTransaction(() => {
			const run = this.db.v2.getRun(runId);
			if (!run) throw new Error(`Run not found: ${runId}`);
			const nextBudget = (parseNanoCny(run.budgetNanoCny) ?? 0n) + additionalNano;
			const nextStatus = run.status === "waiting_budget" ? "paused" : run.status;
			return this.db.v2.updateRun(runId, {
				budgetNanoCny: nextBudget.toString(),
				status: nextStatus
			});
		});
	}
};
module.exports = { BudgetService };
