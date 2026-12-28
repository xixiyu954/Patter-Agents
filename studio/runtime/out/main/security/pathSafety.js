// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/security/pathSafety.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
// D:/反重力/antigravity/scratch/patter/src/main/security/pathSafety.ts
var SENSITIVE_BASENAME_RE = /^(\.env(\..+)?|id_rsa|id_ed25519|.*\.pem|.*\.key|.*\.p12|.*\.pfx|credentials\.json|auth\.json|secrets?\..*|.*\.kdbx)$/i;
var SENSITIVE_DIR_SEGMENTS = /* @__PURE__ */ new Set([
	".ssh",
	".aws",
	".gnupg",
	".git",
	"node_modules"
]);
var WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
/**
* 规范化 Windows 大小写不敏感的路径前缀判断。
*/
function normalizeForCompare(p) {
	const n = (0, node_path.normalize)(p);
	return process.platform === "win32" ? n.toLowerCase() : n;
}
function isPathInsideRoot(rootRealPath, candidatePath) {
	const rootCmp = normalizeForCompare(rootRealPath).replace(/[\\/]+$/, "");
	const candCmp = normalizeForCompare(candidatePath).replace(/[\\/]+$/, "");
	if (candCmp === rootCmp) return true;
	return candCmp.startsWith(rootCmp + node_path.sep.toLowerCase()) || candCmp.startsWith(rootCmp + "\\") || candCmp.startsWith(rootCmp + "/");
}
/**
* 验证路径链从 root 到 target 不含任何符号链接 / Windows Junction。
* 对尚未创建的末段文件，检查从 root 到最近已存在父目录的每一段。
*/
function assertNoSymlinkOrJunctionInChain(rootRealPath, targetPath) {
	const rel = (0, node_path.relative)(rootRealPath, targetPath);
	if (!rel || rel === ".") return;
	if (rel.startsWith("..") || (0, node_path.isAbsolute)(rel)) throw new Error("PATH_ESCAPE: 目标路径越出已授权工作区边界");
	const segments = rel.split(/[\\/]+/).filter(Boolean);
	let cursor = rootRealPath;
	for (const seg of segments) {
		cursor = (0, node_path.resolve)(cursor, seg);
		if (!(0, node_fs.existsSync)(cursor)) break;
		if ((0, node_fs.lstatSync)(cursor).isSymbolicLink()) throw new Error(`SYMLINK_DETECTED: 检测到符号链接或目录联接点，拒绝越权访问 (${seg})`);
		if (!isPathInsideRoot(rootRealPath, (0, node_fs.realpathSync)(cursor))) throw new Error(`PATH_ESCAPE: 真实路径解析后越出授权工作区 (${seg})`);
	}
}
/**
* 解析并校验已存在的工作区目标路径（只读或元数据访问）。
*/
function resolveExistingPathInWorkspace(workspaceRoot, relativePath) {
	if (!workspaceRoot || !(0, node_fs.existsSync)(workspaceRoot)) throw new Error("WORKSPACE_NOT_FOUND: 工作区目录不存在");
	const rootRealPath = (0, node_fs.realpathSync)((0, node_path.resolve)(workspaceRoot));
	const cleanRel = relativePath.replace(/\\/g, "/").replace(/^\/+/, "").trim();
	if (!cleanRel || cleanRel === ".") return {
		rootRealPath,
		resolvedRealPath: rootRealPath,
		normalizedRelativePath: ""
	};
	if ((0, node_path.isAbsolute)(relativePath) || /^[a-zA-Z]:/.test(relativePath) || cleanRel.includes("\0")) throw new Error("PATH_ESCAPE: 禁止使用绝对路径或非法字符");
	const candidate = (0, node_path.resolve)(rootRealPath, cleanRel);
	if (!isPathInsideRoot(rootRealPath, candidate)) throw new Error("PATH_ESCAPE: 目标路径越出已授权工作区边界");
	assertNoSymlinkOrJunctionInChain(rootRealPath, candidate);
	if (!(0, node_fs.existsSync)(candidate)) throw new Error(`ENOENT: 目标文件或目录不存在 (${cleanRel})`);
	const resolvedRealPath = (0, node_fs.realpathSync)(candidate);
	if (!isPathInsideRoot(rootRealPath, resolvedRealPath)) throw new Error("PATH_ESCAPE: 真实路径越出已授权工作区边界");
	return {
		rootRealPath,
		resolvedRealPath,
		normalizedRelativePath: (0, node_path.relative)(rootRealPath, resolvedRealPath).replace(/\\/g, "/")
	};
}
/**
* 校验待新建导出文件路径：
* - 不允许绝对路径、.. 越界、控制字符、Windows 保留设备名
* - 父目录若存在不得经过符号链接/Junction，且解析后必须在 root 内
*/
function resolveNewFileTargetInWorkspace(workspaceRoot, targetRelativePath) {
	if (!workspaceRoot || !(0, node_fs.existsSync)(workspaceRoot)) throw new Error("WORKSPACE_NOT_FOUND: 授权工作区目录不存在");
	const rootRealPath = (0, node_fs.realpathSync)((0, node_path.resolve)(workspaceRoot));
	const raw = targetRelativePath.trim();
	if (!raw || raw.includes("\0") || (0, node_path.isAbsolute)(raw) || /^[a-zA-Z]:/.test(raw)) throw new Error("PATH_ESCAPE: 导出路径必须是工作区内的合法相对路径");
	const segments = raw.replace(/\\/g, "/").split("/").filter(Boolean);
	if (segments.length === 0) throw new Error("INVALID_FILENAME: 请提供有效的文件名");
	for (const seg of segments) {
		if (seg === "." || seg === "..") throw new Error("PATH_ESCAPE: 文件路径不得包含相对跳转段 (..)");
		if (/[<>:"|?*\x00-\x1f]/.test(seg)) throw new Error(`INVALID_FILENAME: 文件名包含 Windows 非法字符 (${seg})`);
		if (WINDOWS_RESERVED_NAME_RE.test(seg)) throw new Error(`INVALID_FILENAME: 文件名不能使用 Windows 保留名称 (${seg})`);
	}
	const normalizedRelativePath = segments.join("/");
	const resolvedTargetPath = (0, node_path.resolve)(rootRealPath, normalizedRelativePath);
	if (!isPathInsideRoot(rootRealPath, resolvedTargetPath)) throw new Error("PATH_ESCAPE: 目标导出路径越出工作区边界");
	assertNoSymlinkOrJunctionInChain(rootRealPath, resolvedTargetPath);
	const parentDir = (0, node_path.dirname)(resolvedTargetPath);
	if ((0, node_fs.existsSync)(parentDir)) {
		if (!isPathInsideRoot(rootRealPath, (0, node_fs.realpathSync)(parentDir))) throw new Error("PATH_ESCAPE: 父目录真实路径越出工作区边界");
	}
	return {
		rootRealPath,
		resolvedTargetPath,
		normalizedRelativePath,
		parentDir
	};
}
function isSensitiveRelativePath(relPath) {
	const segments = relPath.replace(/\\/g, "/").replace(/^\/+/, "").split("/").filter(Boolean);
	for (const seg of segments) if (SENSITIVE_DIR_SEGMENTS.has(seg.toLowerCase())) return true;
	const last = segments[segments.length - 1] ?? "";
	if (last === ".env.example" || last === ".env.sample") return false;
	return SENSITIVE_BASENAME_RE.test(last);
}
/**
* 脱敏日志与落库文本，防止密钥、Authorization、Cookie 泄漏进 SQLite 或日志。
*/
function sanitizeForLog(input) {
	return input.replace(/sk-[A-Za-z0-9_-]{12,}/g, "sk-[REDACTED]").replace(/Bearer\s+[A-Za-z0-9._-]{8,}/gi, "Bearer [REDACTED]").replace(/(authorization|cookie|set-cookie|x-api-key)\s*[:=]\s*[^\s,;}"']+/gi, "$1=[REDACTED]");
}
module.exports = { SENSITIVE_BASENAME_RE, SENSITIVE_DIR_SEGMENTS, WINDOWS_RESERVED_NAME_RE, normalizeForCompare, isPathInsideRoot, assertNoSymlinkOrJunctionInChain, resolveExistingPathInWorkspace, resolveNewFileTargetInWorkspace, isSensitiveRelativePath, sanitizeForLog };
