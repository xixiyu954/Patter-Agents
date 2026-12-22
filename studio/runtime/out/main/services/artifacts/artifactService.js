// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/artifacts/artifactService.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_crypto = require("node:crypto");
// D:/反重力/antigravity/scratch/patter/src/main/services/artifacts/artifactService.ts
var INLINE_THRESHOLD_BYTES = 262144;
var DEFAULT_MIME = {
	markdown: "text/markdown; charset=utf-8",
	html: "text/html; charset=utf-8",
	svg: "image/svg+xml; charset=utf-8",
	table: "application/json; charset=utf-8",
	diff: "text/x-diff; charset=utf-8",
	text: "text/plain; charset=utf-8"
};
function sha256Text(text) {
	return (0, node_crypto.createHash)("sha256").update(text, "utf8").digest("hex");
}
/**
* RFC-4180 安全 CSV 单元格转义 + 电子表格公式注入（CSV Injection）防护。
* 对以 = + - @ \t \r 开头的字符串单元格自动加前置单引号，防止 Excel/WPS 误执行公式。
*/
function escapeCsvCell(value) {
	if (value === null || value === void 0) return "";
	let str = String(value);
	if (typeof value === "string" && /^[=+\-@\t\r]/.test(str)) str = `'${str}`;
	if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, "\"\"")}"`;
	return str;
}
var PatterArtifactService = class {
	db;
	storageDir;
	constructor(db) {
		this.db = db;
		this.storageDir = (0, node_path.join)(db.dataDir, "artifacts");
	}
	renderCsvFromTable(table) {
		const lines = [table.columns.map((c) => escapeCsvCell(c.label)).join(",")];
		for (const row of table.rows) {
			const cells = table.columns.map((c) => escapeCsvCell(row[c.key]));
			lines.push(cells.join(","));
		}
		return `\uFEFF${lines.join("\r\n")}\r\n`;
	}
	serializeForExport(artifact, format = "default") {
		if (artifact.kind === "table" && artifact.contentJson) {
			const table = artifact.contentJson;
			if (format === "json") return {
				content: JSON.stringify(table, null, 2),
				defaultExtension: ".json"
			};
			if (format === "markdown") return {
				content: [
					`| ${table.columns.map((c) => c.label).join(" | ")} |`,
					`| ${table.columns.map(() => "---").join(" | ")} |`,
					...table.rows.map((r) => `| ${table.columns.map((c) => String(r[c.key] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`)
				].join("\n") + "\n",
				defaultExtension: ".md"
			};
			return {
				content: this.renderCsvFromTable(table),
				defaultExtension: ".csv"
			};
		}
		if (artifact.kind === "diff" && artifact.contentJson && typeof artifact.contentJson.unifiedDiff === "string") return {
			content: String(artifact.contentJson.unifiedDiff),
			defaultExtension: ".diff"
		};
		return {
			content: artifact.contentText ?? (artifact.contentJson ? JSON.stringify(artifact.contentJson, null, 2) : ""),
			defaultExtension: {
				markdown: ".md",
				html: ".html",
				svg: ".svg",
				table: ".csv",
				diff: ".diff",
				text: ".txt"
			}[artifact.kind]
		};
	}
	create(input) {
		const id = `art-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
		const parent = input.parentArtifactId ? this.db.v2.getArtifact(input.parentArtifactId) : null;
		const version = parent ? parent.version + 1 : 1;
		const rawText = input.contentText ?? null;
		const rawJson = input.contentJson ?? null;
		const canonicalForHash = rawText !== null ? rawText : JSON.stringify(rawJson ?? {});
		const contentHash = sha256Text(`${input.kind}\n${canonicalForHash}`);
		const sizeBytes = Buffer.byteLength(canonicalForHash, "utf8");
		let storageKind = "inline_sqlite";
		let relativeStoragePath = null;
		let storedText = rawText;
		let storedJson = rawJson;
		if (sizeBytes > INLINE_THRESHOLD_BYTES) {
			(0, node_fs.mkdirSync)(this.storageDir, { recursive: true });
			const blobName = `${id}.json`;
			const blobFull = (0, node_path.join)(this.storageDir, blobName);
			(0, node_fs.writeFileSync)(blobFull, JSON.stringify({
				contentText: rawText,
				contentJson: rawJson
			}), "utf8");
			storageKind = "managed_file";
			relativeStoragePath = blobName;
			storedText = null;
			storedJson = null;
		}
		const created = this.db.v2.insertArtifact({
			id,
			runId: input.runId ?? null,
			stepId: input.stepId ?? null,
			conversationId: input.conversationId ?? null,
			workspaceId: input.workspaceId ?? null,
			parentArtifactId: input.parentArtifactId ?? null,
			kind: input.kind,
			title: input.title.trim(),
			description: input.description?.trim() ?? "",
			mimeType: input.mimeType ?? DEFAULT_MIME[input.kind],
			contentText: storedText,
			contentJson: storedJson,
			contentHash,
			sizeBytes,
			version,
			storageKind,
			relativeStoragePath
		});
		return this.hydrate(created);
	}
	hydrate(rec) {
		if (rec.storageKind === "managed_file" && rec.relativeStoragePath) {
			const full = (0, node_path.join)(this.storageDir, rec.relativeStoragePath);
			if ((0, node_fs.existsSync)(full)) try {
				const parsed = JSON.parse((0, node_fs.readFileSync)(full, "utf8"));
				return {
					...rec,
					contentText: parsed.contentText ?? null,
					contentJson: parsed.contentJson ?? null
				};
			} catch {
				return rec;
			}
		}
		return rec;
	}
	get(id) {
		const rec = this.db.v2.getArtifact(id);
		return rec ? this.hydrate(rec) : null;
	}
	list(filter) {
		return this.db.v2.listArtifacts(filter).map((r) => this.hydrate(r));
	}
};
module.exports = { INLINE_THRESHOLD_BYTES, DEFAULT_MIME, sha256Text, escapeCsvCell, PatterArtifactService };
