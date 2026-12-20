import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { nativeImage } from "electron";

export type TargetProviderProtocol = "openai" | "anthropic" | "gemini";

export interface OptimizedImageBundle {
  sha256: string;
  visionMime: "image/jpeg" | "image/png";
  visionBuffer: Buffer;
  thumbDataUrl: string;
  width: number;
  height: number;
  originalBytes: number;
  compressedBytes: number;
}

export function decodeTextBufferSafely(buf: Buffer): { text: string; encoding: string } | null {
  if (buf.length === 0) return { text: "", encoding: "utf-8" };
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(buf.subarray(3)), encoding: "utf-8-bom" };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { text: new TextDecoder("utf-16le").decode(buf.subarray(2)), encoding: "utf-16le" };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { text: new TextDecoder("utf-16be").decode(buf.subarray(2)), encoding: "utf-16be" };
  }
  const sample = buf.subarray(0, Math.min(buf.length, 8192));
  if (sample.includes(0)) return null;
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(buf), encoding: "utf-8" };
  } catch {
    try {
      return { text: new TextDecoder("gb18030").decode(buf), encoding: "gb18030" };
    } catch {
      return null;
    }
  }
}

export function optimizeImageForVision(
  rawBuffer: Buffer,
  opts: { maxLongEdge?: number; jpegQuality?: number; highDetail?: boolean } = {}
): OptimizedImageBundle {
  const maxLongEdge = opts.highDetail ? 2048 : (opts.maxLongEdge ?? 1568);
  const jpegQuality = opts.jpegQuality ?? 82;
  const sha256 = createHash("sha256").update(rawBuffer).digest("hex");

  const img = nativeImage.createFromBuffer(rawBuffer);
  if (img.isEmpty()) throw new Error("图片解码失败：文件已损坏或非受支持的图片格式");

  const origSize = img.getSize();
  const longEdge = Math.max(origSize.width, origSize.height);
  const resized =
    longEdge > maxLongEdge
      ? img.resize(
          origSize.width >= origSize.height
            ? { width: maxLongEdge, quality: "better" }
            : { height: maxLongEdge, quality: "better" }
        )
      : img;

  const finalSize = resized.getSize();
  const usePng = rawBuffer.length < 180_000 && rawBuffer[0] === 0x89 && rawBuffer[1] === 0x50;
  const visionBuffer = usePng ? resized.toPNG() : resized.toJPEG(jpegQuality);
  const visionMime: "image/jpeg" | "image/png" = usePng ? "image/png" : "image/jpeg";

  const thumb = finalSize.width > 240 ? resized.resize({ width: 240, quality: "good" }) : resized;
  const thumbDataUrl = `data:image/jpeg;base64,${thumb.toJPEG(72).toString("base64")}`;

  return {
    sha256,
    visionMime,
    visionBuffer,
    thumbDataUrl,
    width: finalSize.width,
    height: finalSize.height,
    originalBytes: rawBuffer.length,
    compressedBytes: visionBuffer.length,
  };
}

export async function writeContentAddressedBlob(
  attachmentsDir: string,
  sha256: string,
  ext: string,
  data: Buffer | string
): Promise<string> {
  const shard = sha256.slice(0, 2);
  const relPath = join("cas", shard, `${sha256}${ext}`);
  const fullPath = join(attachmentsDir, relPath);
  if (!existsSync(fullPath)) {
    await mkdir(join(attachmentsDir, "cas", shard), { recursive: true });
    await writeFile(fullPath, data);
  }
  return relPath;
}

export interface StagedAttachmentItem {
  id: string;
  kind: "image" | "text" | "pdf";
  mimeType: string;
  fileName: string;
  fullPath: string;
  sizeBytes: number;
}

export async function buildProviderMultimodalContent(opts: {
  protocol: TargetProviderProtocol;
  prompt: string;
  attachments: StagedAttachmentItem[];
  inlineTextCharLimit?: number;
  imageDetail?: "auto" | "low" | "high";
}): Promise<unknown> {
  const limit = opts.inlineTextCharLimit ?? 12_000;
  const textBlocks: string[] = [];
  const imageItems: Array<{ mimeType: string; base64: string }> = [];
  const pdfItems: Array<{ base64: string; fileName: string }> = [];

  for (const att of opts.attachments) {
    if (att.kind === "text") {
      const content = await readFile(att.fullPath, "utf8");
      if (content.length <= limit) {
        textBlocks.push(`<attachment id="${att.id}" name="${att.fileName}" mode="inline">\n${content}\n</attachment>`);
      } else {
        const lines = content.split(/\r?\n/);
        const preview = lines.slice(0, 40).join("\n");
        const estTokens = Math.ceil(content.length / 3.2);
        textBlocks.push(
          `<attachment id="${att.id}" name="${att.fileName}" mode="indexed" total_lines="${lines.length}" est_tokens="${estTokens}">\n` +
            `[大文档已启用按需索引模式，请调用 attachment_read_range(id="${att.id}", startLine, endLine) 读取指定行]\n` +
            `--- 前 40 行预览 ---\n${preview}\n</attachment>`
        );
      }
    } else if (att.kind === "image") {
      if (imageItems.length >= 6) continue;
      imageItems.push({ mimeType: att.mimeType, base64: (await readFile(att.fullPath)).toString("base64") });
    } else if (att.kind === "pdf" && opts.protocol === "anthropic" && att.sizeBytes <= 8 * 1024 * 1024) {
      pdfItems.push({ base64: (await readFile(att.fullPath)).toString("base64"), fileName: att.fileName });
    }
  }

  const combinedText = textBlocks.length > 0 ? `${opts.prompt}\n\n${textBlocks.join("\n\n")}` : opts.prompt;
  if (imageItems.length === 0 && pdfItems.length === 0) return combinedText;

  if (opts.protocol === "anthropic") {
    return [
      ...pdfItems.map((pdf) => ({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: pdf.base64 },
      })),
      ...imageItems.map((img) => ({
        type: "image",
        source: { type: "base64", media_type: img.mimeType, data: img.base64 },
      })),
      { type: "text", text: combinedText },
    ];
  }
  if (opts.protocol === "gemini") {
    return [
      { text: combinedText },
      ...imageItems.map((img) => ({ inlineData: { mimeType: img.mimeType, data: img.base64 } })),
    ];
  }
  return [
    { type: "text", text: combinedText },
    ...imageItems.map((img) => ({
      type: "image_url",
      image_url: { url: `data:${img.mimeType};base64,${img.base64}`, detail: opts.imageDetail ?? "auto" },
    })),
  ];
}

export async function readAttachmentLines(
  fullPath: string,
  startLine = 1,
  endLine = 150
): Promise<{ totalLines: number; range: [number, number]; text: string; hasMore: boolean }> {
  const raw = await readFile(fullPath, "utf8");
  const lines = raw.split(/\r?\n/);
  const s = Math.max(1, Math.min(startLine, lines.length));
  const e = Math.max(s, Math.min(endLine, s + 250, lines.length));
  const numbered = lines.slice(s - 1, e).map((line, idx) => `L${s + idx}: ${line}`).join("\n");
  return { totalLines: lines.length, range: [s, e], text: numbered, hasMore: e < lines.length };
}

export async function sweepOrphanAttachments(
  db: DatabaseSync,
  attachmentsDir: string,
  maxAgeHours = 24
): Promise<{ deletedRows: number; freedBytes: number }> {
  const cutoffIso = new Date(Date.now() - maxAgeHours * 3600_000).toISOString();
  const orphans = db
    .prepare(`SELECT id, storage_rel_path FROM message_attachments WHERE conversation_id IS NULL AND created_at < ?`)
    .all(cutoffIso) as Array<{ id: string; storage_rel_path: string }>;

  if (orphans.length === 0) return { deletedRows: 0, freedBytes: 0 };
  let freedBytes = 0;
  const delStmt = db.prepare(`DELETE FROM message_attachments WHERE id = ?`);
  const refCountStmt = db.prepare(`SELECT COUNT(*) AS cnt FROM message_attachments WHERE storage_rel_path = ?`);

  for (const row of orphans) {
    delStmt.run(row.id);
    const ref = refCountStmt.get(row.storage_rel_path) as { cnt?: number } | undefined;
    if ((ref?.cnt ?? 0) === 0 && row.storage_rel_path) {
      const fullPath = join(attachmentsDir, row.storage_rel_path);
      try {
        const info = await stat(fullPath);
        await unlink(fullPath);
        freedBytes += info.size;
      } catch {
        // ignore missing blob
      }
    }
  }
  return { deletedRows: orphans.length, freedBytes };
}
