// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/skills/skillTrustService.ts
// D:/反重力/antigravity/scratch/patter/src/main/services/skills/skillTrustService.ts
var SkillTrustService = class {
	/**
	* 检查技能是否已被授权可自动激活：
	* - builtin 自动可信
	* - external 仅当 enabled && trustState === 'trusted' && contentHash === trustedContentHash
	*/
	isTrustedForAutoActivation(skill) {
		if (!skill.enabled) return false;
		if (skill.source === "builtin") return true;
		return skill.trustState === "trusted" && Boolean(skill.trustedContentHash) && skill.trustedContentHash === skill.contentHash;
	}
	/**
	* 检查用户显式选中的技能是否可以激活：
	* - blocked 或 disabled 禁止激活
	* - changed 需提示内容已变更，必须重新信任
	*/
	canActivateExplicitly(skill) {
		if (!skill.enabled) return {
			ok: false,
			reason: `技能「${skill.displayName}」已被停用，请先在技能中心启用`
		};
		if (skill.trustState === "blocked") return {
			ok: false,
			reason: `技能「${skill.displayName}」已被屏蔽，无法激活`
		};
		if (skill.source !== "builtin" && skill.trustState === "changed") return {
			ok: false,
			reason: `技能「${skill.displayName}」内容已变更（哈希不再匹配旧授权），请到技能中心审阅后重新授予信任`
		};
		return { ok: true };
	}
	/**
	* 按角色绑定策略解析最终激活技能列表：
	* - required: 必须存在、启用且可信，否则阻止执行并给出明确解决方式
	* - automatic: 已信任且启用时自动挂载并在界面可见
	* - preferred: 仅做推荐，不强制阻断
	*/
	resolveRoleBindings(params) {
		const missingRequired = [];
		const autoMounted = [];
		const preferred = [];
		const blockedMessages = [];
		for (const sid of params.explicitSkillIds) {
			const s = params.skillMap.get(sid);
			if (!s) continue;
			const check = this.canActivateExplicitly(s);
			if (!check.ok && check.reason) blockedMessages.push(check.reason);
		}
		for (const binding of params.roleBindings) {
			const skill = params.skillMap.get(binding.skillId);
			if (binding.bindingMode === "required") {
				if (!skill) {
					missingRequired.push(binding.skillId);
					blockedMessages.push(`角色必需技能 ${binding.skillId} 未找到，请检查技能目录或移除绑定`);
					continue;
				}
				if (!this.isTrustedForAutoActivation(skill)) {
					missingRequired.push(binding.skillId);
					const why = !skill.enabled ? "已停用" : skill.trustState === "changed" ? "内容已变更导致信任失效" : skill.trustState === "blocked" ? "已被屏蔽" : "尚未授予信任";
					blockedMessages.push(`角色必需技能「${skill.displayName}」当前${why}，已阻止执行。请前往「技能中心」启用并授予信任后重试。`);
					continue;
				}
				autoMounted.push(skill.skillId);
			} else if (binding.bindingMode === "automatic") {
				if (skill && this.isTrustedForAutoActivation(skill)) autoMounted.push(skill.skillId);
			} else if (binding.bindingMode === "preferred") {
				if (skill && skill.enabled && skill.trustState !== "blocked") preferred.push(skill.skillId);
			}
		}
		if (blockedMessages.length > 0) return {
			allowed: false,
			blockedReason: blockedMessages.join("；"),
			missingRequiredSkillIds: missingRequired,
			autoMountedSkillIds: autoMounted,
			preferredSkillIds: preferred,
			activatedSkillIds: []
		};
		return {
			allowed: true,
			blockedReason: null,
			missingRequiredSkillIds: [],
			autoMountedSkillIds: autoMounted,
			preferredSkillIds: preferred,
			activatedSkillIds: Array.from(/* @__PURE__ */ new Set([...params.explicitSkillIds, ...autoMounted])).filter((id) => params.skillMap.has(id))
		};
	}
};
module.exports = { SkillTrustService };
