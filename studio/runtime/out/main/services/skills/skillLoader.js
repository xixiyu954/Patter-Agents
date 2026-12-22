// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/skills/skillLoader.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
const { isPathInsideRoot } = require("../../security/pathSafety.js");
const { parseSkillMarkdown } = require("./skillParser.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/skills/skillLoader.ts
var MAX_SINGLE_SKILL_BODY_CHARS = 12e3;
var MAX_TOTAL_SKILLS_BODY_CHARS = 28e3;
var MAX_RESOURCE_BYTES = 65536;
var ALLOWED_RESOURCE_EXTS = /* @__PURE__ */ new Set([
	".md",
	".txt",
	".json",
	".yaml",
	".yml",
	".csv",
	".xml",
	".html",
	".css",
	".svg"
]);
var SkillLoader = class {
	/**
	* Level 2：有界加载激活技能的 SKILL.md 正文，控制单技能与总上下文上限。
	*/
	boundBodies(items) {
		let remainingBudget = MAX_TOTAL_SKILLS_BODY_CHARS;
		const out = [];
		for (const item of items) {
			if (remainingBudget <= 200) break;
			const limit = Math.min(MAX_SINGLE_SKILL_BODY_CHARS, remainingBudget);
			const truncated = item.rawBody.length > limit;
			const body = truncated ? `${item.rawBody.slice(0, limit)}\n\n[已按上下文预算截断]` : item.rawBody;
			remainingBudget -= body.length;
			out.push({
				skillId: item.skillId,
				name: item.name,
				version: item.version,
				contentHash: item.contentHash,
				body,
				truncated
			});
		}
		return out;
	}
	/**
	* Level 3：按需加载技能目录内 references/ 或 assets/ 资源，
	* 严禁访问目录外文件、严禁读取或执行 scripts/、拒绝符号链接与超限大文件。
	*/
	loadSkillResource(skillRootRealPath, relativePath) {
		const cleanRel = relativePath.replace(/\\/g, "/").replace(/^\/+/, "").trim();
		if (!cleanRel || cleanRel.includes("..") || cleanRel.includes("\0")) throw new Error("PATH_ESCAPE: 非法的技能资源相对路径");
		if (cleanRel.startsWith("scripts/") || cleanRel === "scripts") throw new Error("SCRIPT_ACCESS_BLOCKED: P1 禁止直接加载或执行外部技能脚本目录中的文件");
		if (!cleanRel.startsWith("references/") && !cleanRel.startsWith("assets/")) throw new Error("RESOURCE_SCOPE_DENIED: Level 3 仅允许按需读取 references/ 或 assets/ 内的参考资源");
		const candidate = (0, node_path.resolve)(skillRootRealPath, cleanRel);
		if (!isPathInsideRoot(skillRootRealPath, candidate)) throw new Error("PATH_ESCAPE: 技能资源路径越出技能目录边界");
		if (!(0, node_fs.existsSync)(candidate)) throw new Error(`RESOURCE_NOT_FOUND: 找不到技能资源 (${cleanRel})`);
		if ((0, node_fs.lstatSync)(candidate).isSymbolicLink()) throw new Error("SYMLINK_DETECTED: 技能资源为符号链接，已拒绝加载");
		const real = (0, node_fs.realpathSync)(candidate);
		if (!isPathInsideRoot(skillRootRealPath, real)) throw new Error("PATH_ESCAPE: 技能资源真实路径越出技能目录边界");
		const ext = (0, node_path.extname)(real).toLowerCase();
		if (!ALLOWED_RESOURCE_EXTS.has(ext)) throw new Error(`UNSUPPORTED_RESOURCE_TYPE: 仅允许读取纯文本/结构化参考文件，已拒绝 ${ext || "无扩展名"}`);
		if (!(0, node_fs.statSync)(real).isFile()) throw new Error("INVALID_RESOURCE: 目标不是常规文件");
		const buf = (0, node_fs.readFileSync)(real);
		const truncated = buf.length > MAX_RESOURCE_BYTES;
		return {
			relativePath: cleanRel,
			content: (truncated ? buf.subarray(0, MAX_RESOURCE_BYTES) : buf).toString("utf8"),
			truncated
		};
	}
};
var MAX_SKILL_MD_BYTES = 262144;
function scanResourceSubdir(skillRootReal, category, out) {
	const catDir = (0, node_path.join)(skillRootReal, category);
	if (!(0, node_fs.existsSync)(catDir)) return;
	try {
		const lst = (0, node_fs.lstatSync)(catDir);
		if (lst.isSymbolicLink() || !lst.isDirectory()) return;
		const catReal = (0, node_fs.realpathSync)(catDir);
		if (!isPathInsideRoot(skillRootReal, catReal)) return;
		const walk = (dir, depth) => {
			if (depth > 2 || out.length >= 60) return;
			let entries;
			try {
				entries = (0, node_fs.readdirSync)(dir, { withFileTypes: true });
			} catch {
				return;
			}
			for (const ent of entries) {
				if (out.length >= 60) break;
				const full = (0, node_path.join)(dir, ent.name);
				let st;
				try {
					st = (0, node_fs.lstatSync)(full);
				} catch {
					continue;
				}
				if (st.isSymbolicLink()) continue;
				const real = (0, node_fs.realpathSync)(full);
				if (!isPathInsideRoot(skillRootReal, real)) continue;
				if (st.isDirectory()) walk(real, depth + 1);
				else if (st.isFile()) {
					const relPath = (0, node_path.relative)(skillRootReal, real).replace(/\\/g, "/");
					out.push({
						category,
						relativePath: relPath,
						sizeBytes: st.size,
						executableWarning: category === "scripts" ? true : void 0
					});
				}
			}
		};
		walk(catReal, 0);
	} catch {}
}
function scanSkillRoot(params) {
	const discovered = [];
	const issues = [];
	if (!params.rootPath || !(0, node_fs.existsSync)(params.rootPath)) return {
		discovered,
		issues
	};
	let rootReal;
	try {
		rootReal = (0, node_fs.realpathSync)((0, node_path.resolve)(params.rootPath));
	} catch (err) {
		issues.push({
			source: params.source,
			relativeDir: ".",
			code: "READ_ERROR",
			message: `无法访问技能根目录：${err instanceof Error ? err.message : String(err)}`
		});
		return {
			discovered,
			issues
		};
	}
	let entries;
	try {
		entries = (0, node_fs.readdirSync)(rootReal, { withFileTypes: true });
	} catch (err) {
		issues.push({
			source: params.source,
			relativeDir: ".",
			code: "READ_ERROR",
			message: `无法列出技能目录：${err instanceof Error ? err.message : String(err)}`
		});
		return {
			discovered,
			issues
		};
	}
	entries.sort((a, b) => a.name.localeCompare(b.name));
	const seenNames = /* @__PURE__ */ new Map();
	for (const ent of entries) {
		if (discovered.length >= 120) break;
		if (ent.name.startsWith(".")) continue;
		const candidateDir = (0, node_path.join)(rootReal, ent.name);
		let dirLstat;
		try {
			dirLstat = (0, node_fs.lstatSync)(candidateDir);
		} catch (err) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "READ_ERROR",
				message: `读取目录属性失败：${err instanceof Error ? err.message : String(err)}`
			});
			continue;
		}
		if (dirLstat.isSymbolicLink()) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "SYMLINK_SKIPPED",
				message: `跳过符号链接或目录联接点：${ent.name}`
			});
			continue;
		}
		if (!dirLstat.isDirectory()) continue;
		let skillDirReal;
		try {
			skillDirReal = (0, node_fs.realpathSync)(candidateDir);
		} catch {
			continue;
		}
		if (!isPathInsideRoot(rootReal, skillDirReal)) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "PATH_ESCAPE",
				message: `技能目录真实路径越出允许根目录：${ent.name}`
			});
			continue;
		}
		const skillMdPath = (0, node_path.join)(skillDirReal, "SKILL.md");
		if (!(0, node_fs.existsSync)(skillMdPath)) continue;
		let mdLstat;
		try {
			mdLstat = (0, node_fs.lstatSync)(skillMdPath);
		} catch (err) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "READ_ERROR",
				message: `读取 SKILL.md 失败：${err instanceof Error ? err.message : String(err)}`
			});
			continue;
		}
		if (mdLstat.isSymbolicLink()) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "SYMLINK_SKIPPED",
				message: `跳过符号链接文件 SKILL.md：${ent.name}`
			});
			continue;
		}
		if (mdLstat.size > 262144) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "FILE_TOO_LARGE",
				message: `SKILL.md 超出 ${Math.round(MAX_SKILL_MD_BYTES / 1024)}KB 限制 (${ent.name})`
			});
			continue;
		}
		const mdReal = (0, node_fs.realpathSync)(skillMdPath);
		if (!isPathInsideRoot(skillDirReal, mdReal)) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "PATH_ESCAPE",
				message: `SKILL.md 越出技能目录边界：${ent.name}`
			});
			continue;
		}
		let rawContent;
		try {
			if (!(0, node_fs.statSync)(mdReal).isFile()) continue;
			rawContent = (0, node_fs.readFileSync)(mdReal, "utf8");
		} catch (err) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "READ_ERROR",
				message: `无法读取 SKILL.md 内容：${err instanceof Error ? err.message : String(err)}`
			});
			continue;
		}
		let parsed;
		try {
			parsed = parseSkillMarkdown(rawContent, ent.name);
		} catch (err) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "MALFORMED_FRONTMATTER",
				message: err instanceof Error ? err.message : String(err)
			});
			continue;
		}
		const normName = parsed.name.toLowerCase();
		if (seenNames.has(normName)) {
			issues.push({
				source: params.source,
				relativeDir: ent.name,
				code: "DUPLICATE_NAME",
				message: `发现重复技能名称「${parsed.name}」（已存在于 ${seenNames.get(normName)}），跳过重复目录 ${ent.name}`
			});
			continue;
		}
		seenNames.set(normName, ent.name);
		const resources = [];
		scanResourceSubdir(skillDirReal, "references", resources);
		scanResourceSubdir(skillDirReal, "assets", resources);
		scanResourceSubdir(skillDirReal, "scripts", resources);
		const relativeDir = (0, node_path.relative)(rootReal, skillDirReal).replace(/\\/g, "/");
		const skillId = `${params.source}:${relativeDir}`;
		discovered.push({
			skillId,
			source: params.source,
			rootId: params.rootId,
			relativeDir,
			resolvedDir: skillDirReal,
			skillMdPath: mdReal,
			parsed,
			resources
		});
	}
	return {
		discovered,
		issues
	};
}
module.exports = { MAX_SINGLE_SKILL_BODY_CHARS, MAX_TOTAL_SKILLS_BODY_CHARS, MAX_RESOURCE_BYTES, ALLOWED_RESOURCE_EXTS, SkillLoader, MAX_SKILL_MD_BYTES, scanResourceSubdir, scanSkillRoot };
