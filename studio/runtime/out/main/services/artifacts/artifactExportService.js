// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/artifacts/artifactExportService.ts
// D:/反重力/antigravity/scratch/patter/src/main/services/artifacts/artifactExportService.ts
var ArtifactExportService = class {
	artifacts;
	approvals;
	constructor(artifacts, approvals) {
		this.artifacts = artifacts;
		this.approvals = approvals;
	}
	/**
	* 发起成果导出审批（绝不直接写盘，统一经由 ApprovalService 生成不可变 payload_hash 审批卡）。
	*/
	requestExport(req) {
		const artifact = this.artifacts.get(req.artifactId);
		if (!artifact) throw new Error(`找不到成果记录 (${req.artifactId})`);
		const approval = this.approvals.createExportApproval({
			artifactId: req.artifactId,
			workspacePath: req.workspacePath,
			targetRelativePath: req.targetRelativePath,
			format: req.format ?? "default",
			runId: req.runId ?? artifact.runId,
			stepId: req.stepId ?? artifact.stepId,
			requesterLabel: `保存成果「${artifact.title}」到工作区`
		});
		return {
			approval,
			message: `已生成写入审批单，请在确认目标路径「${approval.targetDisplay}」与内容预览后批准新建。`
		};
	}
};
module.exports = { ArtifactExportService };
