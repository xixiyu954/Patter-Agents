// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/skills/skillParser.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_crypto = require("node:crypto");
let yaml = require("yaml");
const { skillFrontMatterSchema } = require("../../../shared/schemas/enhancerSchemas.js");
const { isPathInsideRoot } = require("../../security/pathSafety.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/skills/skillParser.ts
var FRONT_MATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
function hashSkillContent(rawContent) {
	return (0, node_crypto.createHash)("sha256").update(rawContent, "utf8").digest("hex");
}
function parseSkillMarkdown(rawContent, fallbackFolderName) {
	const contentHash = hashSkillContent(rawContent);
	const trimmedStart = rawContent.replace(/^\uFEFF/, "");
	const match = trimmedStart.match(FRONT_MATTER_RE);
	if (!match) {
		const headingMatch = trimmedStart.match(/^#\s+(.+)$/m);
		const firstPara = trimmedStart.split(/\r?\n\r?\n/).map((s) => s.trim()).find((s) => s && !s.startsWith("#"));
		return {
			name: fallbackFolderName,
			displayName: headingMatch?.[1]?.trim() || fallbackFolderName,
			description: firstPara ? firstPara.slice(0, 240) : "未提供技能简介",
			version: "1.0.0",
			tags: [],
			allowedTools: [],
			bodyMarkdown: trimmedStart.trim(),
			contentHash,
			frontMatterValid: false,
			parseWarning: "缺少 YAML Front Matter，已降级提取目录名与正文首段"
		};
	}
	const yamlText = match[1];
	const bodyMarkdown = trimmedStart.slice(match[0].length).trim();
	let parsedRaw;
	try {
		parsedRaw = (0, yaml.parse)(yamlText, { maxAliasCount: 25 });
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err);
		throw new Error(`MALFORMED_FRONTMATTER: YAML 解析失败 (${msg.slice(0, 120)})`);
	}
	if (!parsedRaw || typeof parsedRaw !== "object" || Array.isArray(parsedRaw)) throw new Error("MALFORMED_FRONTMATTER: Front Matter 必须是键值对象");
	const safe = skillFrontMatterSchema.safeParse(parsedRaw);
	if (!safe.success) throw new Error(`MALFORMED_FRONTMATTER: 字段校验失败 (${safe.error.issues[0]?.message ?? "格式错误"})`);
	const data = safe.data;
	const name = (data.name || fallbackFolderName).trim();
	return {
		name,
		displayName: (data.displayName || data.display_name || name).trim(),
		description: (data.description || "外部技能（点击查看完整 SKILL.md 说明）").trim(),
		version: data.version !== void 0 ? String(data.version) : "1.0.0",
		tags: data.tags ?? [],
		allowedTools: data.allowedTools ?? data.allowed_tools ?? [],
		bodyMarkdown,
		contentHash,
		frontMatterValid: true
	};
}
var WINDOWS_RESERVED_NAMES = /* @__PURE__ */ new Set([
	"CON",
	"PRN",
	"AUX",
	"NUL",
	"COM1",
	"COM2",
	"COM3",
	"COM4",
	"COM5",
	"COM6",
	"COM7",
	"COM8",
	"COM9",
	"LPT1",
	"LPT2",
	"LPT3",
	"LPT4",
	"LPT5",
	"LPT6",
	"LPT7",
	"LPT8",
	"LPT9"
]);
function sanitizeSkillDirSegment(raw) {
	const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
	if (!cleaned || WINDOWS_RESERVED_NAMES.has(cleaned.toUpperCase())) return "skill-pkg";
	return cleaned;
}
function validateSkillEntryPath(relativePath, sizeBytes) {
	if (!relativePath || typeof relativePath !== "string") return {
		ok: false,
		reason: "路径为空"
	};
	if (/[\0\r\n]/.test(relativePath)) return {
		ok: false,
		reason: "路径包含非法控制字符"
	};
	const normalized = relativePath.replace(/\\/g, "/");
	if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) return {
		ok: false,
		reason: `禁止绝对路径：${relativePath}`
	};
	const segments = normalized.split("/").filter(Boolean);
	if (segments.length === 0) return {
		ok: false,
		reason: "路径段为空"
	};
	for (const seg of segments) {
		if (seg === "." || seg === "..") return {
			ok: false,
			reason: `禁止路径穿越段：${relativePath}`
		};
		const baseName = seg.split(".")[0].toUpperCase();
		if (WINDOWS_RESERVED_NAMES.has(baseName)) return {
			ok: false,
			reason: `禁止 Windows 保留文件名：${seg}`
		};
		if (/[<>:"|?*]/.test(seg)) return {
			ok: false,
			reason: `文件名含非法字符：${seg}`
		};
	}
	if (typeof sizeBytes === "number" && sizeBytes > 2097152) return {
		ok: false,
		reason: `单文件超过 2MB 体积上限：${relativePath}`
	};
	return { ok: true };
}
/**
* 校验暂存目录中的 Skill 包：
* - 禁止任何符号链接或路径逃逸
* - 校验总大小 <= 20MB
* - 校验根目录存在合法 SKILL.md 并能通过 YAML Frontmatter 解析
* - 绝不执行目录中任何脚本
*/
function validateStagedSkillDirectory(stagedDir, fallbackName) {
	if (!(0, node_fs.existsSync)(stagedDir)) return {
		ok: false,
		reason: "暂存目录不存在",
		totalBytes: 0,
		hasScripts: false
	};
	let rootReal;
	try {
		rootReal = (0, node_fs.realpathSync)(stagedDir);
	} catch {
		return {
			ok: false,
			reason: "无法解析暂存目录真实路径",
			totalBytes: 0,
			hasScripts: false
		};
	}
	let totalBytes = 0;
	let hasScripts = false;
	let symlinkError = null;
	const walk = (dir, relPrefix) => {
		if (symlinkError) return;
		const entries = (0, node_fs.readdirSync)(dir, { withFileTypes: true });
		for (const ent of entries) {
			const full = (0, node_path.join)(dir, ent.name);
			const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
			const pathCheck = validateSkillEntryPath(rel);
			if (!pathCheck.ok) {
				symlinkError = pathCheck.reason ?? "非法文件路径";
				return;
			}
			const st = (0, node_fs.lstatSync)(full);
			if (st.isSymbolicLink()) {
				symlinkError = `安全拦截：Skill 包内不允许包含符号链接（${rel}）`;
				return;
			}
			const real = (0, node_fs.realpathSync)(full);
			if (!isPathInsideRoot(rootReal, real)) {
				symlinkError = `安全拦截：文件真实路径越界（${rel}）`;
				return;
			}
			if (st.isDirectory()) {
				if (ent.name.toLowerCase() === "scripts") hasScripts = true;
				walk(real, rel);
			} else if (st.isFile()) {
				if (st.size > 2097152) {
					symlinkError = `单文件体积超限（>2MB）：${rel}`;
					return;
				}
				totalBytes += st.size;
				if (totalBytes > 20971520) {
					symlinkError = "Skill 包总大小超过 20MB 上限";
					return;
				}
			}
		}
	};
	walk(rootReal, "");
	if (symlinkError) return {
		ok: false,
		reason: symlinkError,
		totalBytes,
		hasScripts
	};
	const skillMdPath = (0, node_path.join)(rootReal, "SKILL.md");
	if (!(0, node_fs.existsSync)(skillMdPath)) return {
		ok: false,
		reason: "缺少必需的 SKILL.md 文件",
		totalBytes,
		hasScripts
	};
	try {
		const raw = (0, node_fs.readFileSync)(skillMdPath, "utf8");
		return {
			ok: true,
			parsed: parseSkillMarkdown(raw, fallbackName),
			digest: (0, node_crypto.createHash)("sha256").update(raw, "utf8").digest("hex"),
			totalBytes,
			hasScripts
		};
	} catch (err) {
		return {
			ok: false,
			reason: `SKILL.md 解析失败：${err instanceof Error ? err.message : String(err)}`,
			totalBytes,
			hasScripts
		};
	}
}
module.exports = { FRONT_MATTER_RE, hashSkillContent, parseSkillMarkdown, WINDOWS_RESERVED_NAMES, sanitizeSkillDirSegment, validateSkillEntryPath, validateStagedSkillDirectory };
