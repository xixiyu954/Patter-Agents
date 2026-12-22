// Reconstructed from shipped v5.0.0 bundle (Phase 0 baseline freeze). Do not edit the
// installer/ originals; this file is the editable baseline. See BASELINE.md.
// Original module: D:/反重力/antigravity/scratch/patter/src/main/services/attachments/attachmentService.ts
let node_fs = require("node:fs");
let node_path = require("node:path");
let node_crypto = require("node:crypto");
// Stage 1+2 (PR-10): multimodal pipeline from the isolated stage12 tree.
// Storage layout (relPath shape) is unchanged; every behaviour change is
// behind a default-off flag, physical orphan deletion is locked.
const multimodal = require("../../../stage12/main/services/multimodalAttachmentPipeline.js");
const { disabledFeatureFlags, isLockedExecutionAllowed } = require("../../../stage12/main/featureFlags.js");
// D:/反重力/antigravity/scratch/patter/src/main/services/attachments/attachmentService.ts
var MAX_IMAGE_BYTES = 0xa00000;
var MAX_TEXT_BYTES = 524288;
var INLINE_PREVIEW_MAX_BYTES = 819200;
var ALLOWED_TEXT_EXTS = /* @__PURE__ */ new Set([
	".txt",
	".md",
	".markdown",
	".json",
	".ts",
	".tsx",
	".js",
	".jsx",
	".mjs",
	".cjs",
	".py",
	".go",
	".rs",
	".java",
	".c",
	".cpp",
	".h",
	".css",
	".scss",
	".html",
	".xml",
	".yml",
	".yaml",
	".toml",
	".ini",
	".env",
	".csv",
	".tsv",
	".sql",
	".sh",
	".ps1",
	".log"
]);
function detectImageMagic(buf) {
	if (buf.length < 12) return null;
	if (buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71 && buf[4] === 13 && buf[5] === 10 && buf[6] === 26 && buf[7] === 10) return {
		mime: "image/png",
		ext: ".png"
	};
	if (buf[0] === 255 && buf[1] === 216 && buf[2] === 255) return {
		mime: "image/jpeg",
		ext: ".jpg"
	};
	if (buf[0] === 82 && buf[1] === 73 && buf[2] === 70 && buf[3] === 70 && buf[8] === 87 && buf[9] === 69 && buf[10] === 66 && buf[11] === 80) return {
		mime: "image/webp",
		ext: ".webp"
	};
	return null;
}
var AttachmentService = class {
	db;
	attachmentsDir;
	flags = disabledFeatureFlags();
	constructor(db) {
		this.db = db;
		this.attachmentsDir = (0, node_path.join)(db.dataDir, "attachments");
		(0, node_fs.mkdirSync)(this.attachmentsDir, { recursive: true });
	}
	setFeatureFlags(flags) {
		this.flags = flags;
	}
	stage(input) {
		const cleanName = (0, node_path.basename)(input.fileName || "attachment").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").slice(0, 120);
		const cleanBase64 = input.base64Data.replace(/^data:[^;]+;base64,/, "").trim();
		const buf = Buffer.from(cleanBase64, "base64");
		if (buf.length === 0) throw new Error("附件内容为空，无法暂存");
		const declaredImage = input.mimeType.toLowerCase().startsWith("image/");
		const magic = detectImageMagic(buf);
		if (declaredImage || magic) {
			if (!magic) throw new Error("图片格式校验未通过：仅支持真实 PNG / JPEG / WebP 图片（拒绝伪装文件头或 SVG 脚本）");
			if (buf.length > MAX_IMAGE_BYTES) throw new Error(`单张图片体积超出 10 MB 上限（当前 ${(buf.length / 1048576).toFixed(2)} MB）`);
			const id = `att-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
			let storedBuf = buf;
			let storedMime = magic.mime;
			let storedExt = magic.ext;
			let storedWidth = input.width ?? null;
			let storedHeight = input.height ?? null;
			if (this.flags.isEnabled("attachmentImageOptimize")) {
				const optimized = multimodal.optimizeImageForVision(buf);
				storedBuf = optimized.visionBuffer;
				storedMime = optimized.visionMime;
				storedExt = optimized.visionMime === "image/png" ? ".png" : ".jpg";
				storedWidth = optimized.width;
				storedHeight = optimized.height;
				if (storedBuf.length > MAX_IMAGE_BYTES) throw new Error("优化后图片仍超出 10 MB 上限");
			}
			const relPath = `${id}${storedExt}`;
			(0, node_fs.writeFileSync)((0, node_path.join)(this.attachmentsDir, relPath), storedBuf);
			const now = (/* @__PURE__ */ new Date()).toISOString();
			this.db.getRawDb().prepare(`INSERT INTO message_attachments (
            id, conversation_id, message_id, kind, mime_type, file_name, size_bytes,
            storage_rel_path, width, height, text_excerpt, created_at
          ) VALUES (?, NULL, NULL, 'image', ?, ?, ?, ?, ?, ?, NULL, ?)`).run(id, storedMime, cleanName, storedBuf.length, relPath, storedWidth, storedHeight, now);
			return {
				id,
				kind: "image",
				mimeType: storedMime,
				fileName: cleanName,
				sizeBytes: storedBuf.length,
				width: storedWidth,
				height: storedHeight,
				previewDataUrl: storedBuf.length <= INLINE_PREVIEW_MAX_BYTES ? `data:${storedMime};base64,${storedBuf.toString("base64")}` : null,
				textExcerpt: null,
				createdAt: now
			};
		}
		const ext = (0, node_path.extname)(cleanName).toLowerCase();
		if (!(input.mimeType.toLowerCase().startsWith("text/") || input.mimeType.toLowerCase().includes("json") || ALLOWED_TEXT_EXTS.has(ext))) throw new Error(`暂不支持此附件类型（${input.mimeType || ext || "未知"}），请粘贴截图或拖入文本/代码文件`);
		if (buf.length > MAX_TEXT_BYTES) throw new Error(`单份文本附件超出 512 KB 上限（当前 ${(buf.length / 1024).toFixed(1)} KB）`);
		let textContent;
		if (this.flags.isEnabled("attachmentTextDecode")) {
			// BOM-marked UTF-16 is decoded before the NUL/binary judgement;
			// unmarked binary still rejected (decode returns null on NUL).
			const decoded = multimodal.decodeTextBufferSafely(buf);
			if (!decoded) throw new Error("检测到二进制内容，拒绝作为纯文本附件读取");
			textContent = decoded.text;
			if (Buffer.byteLength(textContent, "utf8") > MAX_TEXT_BYTES) throw new Error("解码后文本超出 512 KB 上限");
		} else {
			if (buf.includes(0)) throw new Error("检测到二进制内容，拒绝作为纯文本附件读取");
			textContent = buf.toString("utf8");
		}
		const id = `att-${(0, node_crypto.randomUUID)().slice(0, 10)}`;
		const relPath = `${id}.txt`;
		const storedTextBuf = Buffer.from(textContent, "utf8");
		if (storedTextBuf.length > MAX_TEXT_BYTES) throw new Error("文本附件超出 512 KB 上限");
		(0, node_fs.writeFileSync)((0, node_path.join)(this.attachmentsDir, relPath), storedTextBuf);
		const excerpt = textContent.slice(0, 280);
		const now = (/* @__PURE__ */ new Date()).toISOString();
		this.db.getRawDb().prepare(`INSERT INTO message_attachments (
          id, conversation_id, message_id, kind, mime_type, file_name, size_bytes,
          storage_rel_path, width, height, text_excerpt, created_at
        ) VALUES (?, NULL, NULL, 'text', ?, ?, ?, ?, NULL, NULL, ?, ?)`).run(id, input.mimeType || "text/plain", cleanName, storedTextBuf.length, relPath, excerpt, now);
		return {
			id,
			kind: "text",
			mimeType: input.mimeType || "text/plain",
			fileName: cleanName,
			sizeBytes: buf.length,
			width: null,
			height: null,
			previewDataUrl: null,
			textExcerpt: excerpt,
			createdAt: now
		};
	}
	getByIds(ids) {
		if (!ids.length) return [];
		const stmt = this.db.getRawDb().prepare("SELECT * FROM message_attachments WHERE id = ?");
		const results = [];
		for (const id of ids) {
			const row = stmt.get(id);
			if (!row) continue;
			const fullPath = (0, node_path.join)(this.attachmentsDir, String(row.storage_rel_path));
			if (!(0, node_fs.existsSync)(fullPath)) continue;
			const kind = row.kind === "text" ? "text" : "image";
			const mimeType = String(row.mime_type);
			const sizeBytes = Number(row.size_bytes ?? 0);
			let previewDataUrl = null;
			let textContent;
			if (kind === "image" && sizeBytes <= INLINE_PREVIEW_MAX_BYTES) try {
				previewDataUrl = `data:${mimeType};base64,${(0, node_fs.readFileSync)(fullPath).toString("base64")}`;
			} catch {
				previewDataUrl = null;
			}
			else if (kind === "text") try {
				textContent = (0, node_fs.readFileSync)(fullPath, "utf8");
			} catch {
				textContent = "";
			}
			results.push({
				id: String(row.id),
				kind,
				mimeType,
				fileName: String(row.file_name),
				sizeBytes,
				width: row.width === null || row.width === void 0 ? null : Number(row.width),
				height: row.height === null || row.height === void 0 ? null : Number(row.height),
				previewDataUrl,
				textExcerpt: row.text_excerpt ? String(row.text_excerpt) : null,
				createdAt: String(row.created_at),
				fullPath,
				textContent
			});
		}
		return results;
	}
	bindToMessage(attachmentIds, conversationId, messageId) {
		if (!attachmentIds.length) return;
		const stmt = this.db.getRawDb().prepare("UPDATE message_attachments SET conversation_id = ?, message_id = ? WHERE id = ?");
		for (const id of attachmentIds) stmt.run(conversationId, messageId, id);
	}
	remove(id) {
		const row = this.db.getRawDb().prepare("SELECT storage_rel_path FROM message_attachments WHERE id = ?").get(id);
		if (row?.storage_rel_path) {
			const fullPath = (0, node_path.join)(this.attachmentsDir, String(row.storage_rel_path));
			if ((0, node_fs.existsSync)(fullPath)) try {
				(0, node_fs.unlinkSync)(fullPath);
			} catch {}
		}
		this.db.getRawDb().prepare("DELETE FROM message_attachments WHERE id = ?").run(id);
	}
	/**
	* 仅在主进程向支持 Vision 的模型发送请求时，将暂存图片转为 OpenAI 多模态 content blocks，
	* 以及将文本附件拼装为受控文本参考块。
	*/
	async buildProviderContent(protocol, prompt, attachmentIds) {
		// PR-10: only used when multimodalPipeline is enabled; the legacy
		// buildOpenAiUserContent path below is otherwise unchanged.
		const loaded = this.getByIds(attachmentIds);
		const content = await multimodal.buildProviderMultimodalContent({
			protocol,
			prompt,
			attachments: loaded.map((a) => ({
				id: a.id,
				kind: a.kind,
				mimeType: a.mimeType,
				fileName: a.fileName,
				fullPath: a.fullPath,
				sizeBytes: a.sizeBytes
			}))
		});
		return {
			hasImages: loaded.some((a) => a.kind === "image"),
			imageCount: loaded.filter((a) => a.kind === "image").length,
			content,
			records: loaded.map(({ fullPath: _fp, textContent: _tc, ...rec }) => rec)
		};
	}
	scanOrphanCandidates(maxAgeHours = 24) {
		// Candidate scan only: unbound attachments may be live drafts, so
		// this stage never physically deletes on a real database.
		const cutoffIso = new Date(Date.now() - maxAgeHours * 3600_000).toISOString();
		const rows = this.db.getRawDb().prepare("SELECT id, storage_rel_path, size_bytes FROM message_attachments WHERE conversation_id IS NULL AND created_at < ?").all(cutoffIso);
		return {
			candidates: rows.length,
			reclaimableBytes: rows.reduce((acc, r) => acc + Number(r.size_bytes || 0), 0)
		};
	}
	async sweepOrphansIfEnabled(flags) {
		if (!flags?.isEnabled("attachmentOrphanSweep") || !isLockedExecutionAllowed(flags, this.attachmentsDir)) return { ran: false, ...this.scanOrphanCandidates() };
		const result = await multimodal.sweepOrphanAttachments(this.db.getRawDb(), this.attachmentsDir, 24);
		return { ran: true, ...result };
	}
	buildOpenAiUserContent(prompt, attachmentIds) {
		const loaded = this.getByIds(attachmentIds);
		const records = loaded.map(({ fullPath: _fp, textContent: _tc, ...rec }) => rec);
		const textParts = [];
		for (const att of loaded) if (att.kind === "text" && att.textContent !== void 0) textParts.push(`--- 附件文本：${att.fileName} ---\n${att.textContent.slice(0, 24e3)}`);
		const combinedPrompt = textParts.length > 0 ? `${prompt}\n\n${textParts.join("\n\n")}` : prompt;
		const imageAtts = loaded.filter((a) => a.kind === "image").slice(0, 4);
		if (imageAtts.length === 0) return {
			hasImages: false,
			imageCount: 0,
			content: combinedPrompt,
			records
		};
		const parts = [{
			type: "text",
			text: combinedPrompt
		}];
		for (const img of imageAtts) {
			const b64 = (0, node_fs.readFileSync)(img.fullPath).toString("base64");
			parts.push({
				type: "image_url",
				image_url: { url: `data:${img.mimeType};base64,${b64}` }
			});
		}
		return {
			hasImages: true,
			imageCount: imageAtts.length,
			content: parts,
			records
		};
	}
};
module.exports = { MAX_IMAGE_BYTES, MAX_TEXT_BYTES, INLINE_PREVIEW_MAX_BYTES, ALLOWED_TEXT_EXTS, detectImageMagic, AttachmentService };
