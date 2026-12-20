/**
 * Stage 4 (PR-22A): workstation tables + WorkstationRepository.
 *
 * Adapted from packs-optimized/02-v5.4-workstation
 * workstationDbMigration.ts with xhigh pre-review hardening
 * (stage4-pre P0-03..P0-06, P0-12, P0-15, P1-01/02/09):
 *  - same four table names / column names as the pack (stage-5
 *    compatibility), plus CHECK constraints, explicit NOT NULL TEXT
 *    primary keys and additional indexes; no new business columns;
 *  - structural schema validation (columns, types, PK, NOT NULL,
 *    defaults, CHECK fragments, FK target + ON DELETE CASCADE,
 *    index ownership/columns/order, no unexpected triggers/indexes)
 *    so a same-column heterogeneous pre-existing table is rejected
 *    instead of silently accepted by CREATE TABLE IF NOT EXISTS;
 *  - repository input validation, canonical UTC timestamps, CAS
 *    updates via expectedUpdatedAt, column<->JSON consistency checks
 *    on read (corruption fails closed), run state-transition guard
 *    with atomic claim, structured secret redaction before any
 *    truncation, and interrupted-run recovery that never marks a
 *    run completed.
 *
 * Migration lifecycle (backup, ledger, transaction, failure records)
 * is owned by PatterDatabase; runWorkstationMigrations only creates
 * and validates the schema inside the caller's transaction.
 */
import type {
  ProducedArtifact,
  WorkflowDefinition,
  WorkflowRunRecord,
  WorkflowRunStatus,
} from "./types";

export interface SyncSqlDatabase {
  exec: (sql: string) => void;
  prepare: (sql: string) => {
    run: (...params: unknown[]) => { changes?: number | bigint };
    get: (...params: unknown[]) => unknown;
    all: (...params: unknown[]) => unknown[];
  };
  isTransaction?: boolean;
}

export const WORKSTATION_TABLES = [
  "workflows",
  "workflow_runs",
  "workflow_step_logs",
  "gui_audit_events",
] as const;

export const WORKSTATION_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT NOT NULL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  workspace_root TEXT NOT NULL,
  output_subdir TEXT NOT NULL DEFAULT 'patter-output',
  default_model_tier TEXT NOT NULL DEFAULT 'reasoning'
    CHECK (default_model_tier IN ('fast', 'reasoning', 'vision')),
  trust_mode TEXT NOT NULL DEFAULT 'default_approval'
    CHECK (trust_mode IN ('default_approval', 'trusted_workspace')),
  definition_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_runs (
  run_id TEXT NOT NULL PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  status TEXT NOT NULL
    CHECK (status IN ('queued', 'running', 'awaiting_approval', 'completed', 'failed', 'aborted')),
  started_at TEXT NOT NULL,
  finished_at TEXT,
  summary TEXT,
  artifacts_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  FOREIGN KEY (workflow_id) REFERENCES workflows(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workflow_step_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  node_type TEXT NOT NULL,
  status TEXT NOT NULL,
  output TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  created_at TEXT NOT NULL,
  FOREIGN KEY (run_id) REFERENCES workflow_runs(run_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS gui_audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  process_name TEXT NOT NULL,
  window_title TEXT NOT NULL DEFAULT '',
  action_json TEXT NOT NULL DEFAULT '{}',
  outcome TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workflow_runs_wf_started ON workflow_runs(workflow_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflow_step_logs_run ON workflow_step_logs(run_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_gui_audit_events_run ON gui_audit_events(run_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_status ON workflow_runs(status, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_workflows_enabled_updated ON workflows(enabled, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_gui_audit_events_created ON gui_audit_events(created_at DESC, id DESC);
`;

// redaction.ts

const RD_MASK = "[REDACTED]";
const RD_TRUNCATED = "\u2026[truncated]";
const RD_DEFAULT_JSON_LIMIT = 8000;

const RD_MAX_DEPTH = 8;
const RD_MAX_ENTRIES = 256;
const RD_MAX_NODES = 16384;
const RD_MAX_TEXT_UNITS = 4 * 1024 * 1024;

// 文本容器使用独立的显式栈，不占用 JavaScript 调用栈。
// 与结构化对象的遍历深度预算相互独立。
const RD_MAX_CONTAINER_DEPTH = 4096;

const RD_MAX_SCAN_PARTS = RD_MAX_NODES * 4;
const RD_ASSOCIATION_LIMIT = 200;

const RD_SECRET_KEY =
  /(?:api[._\s-]?key|token|secret|password|passwd|authorization|cookie|credential|private[._\s-]?key|session[._\s-]?id)/i;

const RD_HEADER_KEY = /(?:authorization|cookie)/i;
const RD_SCHEME = /^(?:Bearer|Basic|Digest)$/i;
const RD_STANDALONE_SK = /^sk-[A-Za-z0-9_-]{8,}$/i;

const RD_PEM_PRIVATE_KEY =
  /-----BEGIN [A-Z0-9 -]{0,64}PRIVATE KEY(?: BLOCK)?-----/i;

const RD_ENCODED_UNIT =
  /\\(?:u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2})/;

const RD_ASSOCIATION_KEYS = [
  "callId",
  "toolName",
  "ok",
  "errorCode",
  "approvalId",
  "runId",
  "nodeId",
  "status",
] as const;

const RD_ASSOCIATION_SET = new Set<string>(RD_ASSOCIATION_KEYS);

type RdRecord = Record<string, unknown>;

interface RdState {
  remaining: number;
  remainingUnits: number;
  insideText: boolean;
  ancestors: WeakSet<object>;
}

function rdNewState(insideText: boolean): RdState {
  return {
    remaining: RD_MAX_NODES,
    remainingUnits: RD_MAX_TEXT_UNITS,
    insideText,
    ancestors: new WeakSet<object>(),
  };
}

function rdDictionary(): RdRecord {
  return Object.create(null) as RdRecord;
}

function rdOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

/**
 * 只读取自有数据属性。
 * accessor 一律视为不可安全读取，不调用 getter。
 */
function rdRead(record: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);

  if (!descriptor) return undefined;
  if (!rdOwn(descriptor, "value")) return RD_MASK;

  return descriptor.value;
}

function rdWellFormed(value: string): string {
  return value.replace(
    /[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g,
    (part) => (part.length === 2 ? part : "\uFFFD"),
  );
}

function rdIsHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function rdIsLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * 按 UTF-16 代码单元截断。
 * 不拆分有效代理对，并修复原始输入中的孤立代理项。
 */
export function safeSlice(value: string, maxChars: number): string {
  if (!(maxChars > 0)) return "";

  let end = Math.min(value.length, Math.floor(maxChars));

  if (
    end > 0 &&
    end < value.length &&
    rdIsHighSurrogate(value.charCodeAt(end - 1)) &&
    rdIsLowSurrogate(value.charCodeAt(end))
  ) {
    end -= 1;
  }

  return rdWellFormed(value.slice(0, end));
}

function rdAfterBackslashes(value: string, start: number): number {
  let i = start;

  while (i < value.length && value.charAt(i) === "\\") {
    i += 1;
  }

  return i;
}

function rdEscapedWhitespaceEnd(
  value: string,
  start: number,
): number {
  if (value.charAt(start) !== "\\") return -1;

  const next = rdAfterBackslashes(value, start);
  const escaped = value.charAt(next);

  return escaped === "n" || escaped === "r" || escaped === "t"
    ? next + 1
    : -1;
}

/**
 * 跳过水平空白。
 *
 * encoded=true 时同时接受序列化产生的 \n、\r、\t，
 * 但仍然不越过实际换行符。
 */
function rdSkipHorizontal(
  value: string,
  start: number,
  encoded = false,
): number {
  let i = start;

  while (i < value.length) {
    const ch = value.charAt(i);

    if (ch === "\n" || ch === "\r") break;

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (encoded && ch === "\\") {
      const end = rdEscapedWhitespaceEnd(value, i);

      if (end >= 0) {
        i = end;
        continue;
      }
    }

    break;
  }

  return i;
}

/**
 * 跳过实际空白以及序列化产生的空白。
 */
function rdSkipSpace(value: string, start: number): number {
  let i = start;

  while (i < value.length) {
    const ch = value.charAt(i);

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === "\\") {
      const end = rdEscapedWhitespaceEnd(value, i);

      if (end >= 0) {
        i = end;
        continue;
      }
    }

    break;
  }

  return i;
}

function rdQuoteAt(value: string, start: number): number {
  const index = rdAfterBackslashes(value, start);
  const ch = value.charAt(index);

  return ch === '"' || ch === "'" ? index : -1;
}

/**
 * 判断一段连续反斜杠后的引号能否关闭当前字符串。
 *
 * 普通字符串使用反斜杠奇偶规则。
 *
 * 对标准 JSON 重复序列化产生的引号宽度：
 *   0、1、3、7、15 ...
 *
 * 允许字符串末尾存在完整编码的字面反斜杠，
 * 但不能把更内层的转义引号当作当前层闭合引号。
 */
function rdClosesQuote(
  backslashes: number,
  escapeWidth: number,
): boolean {
  if (escapeWidth === 0) {
    return backslashes % 2 === 0;
  }

  if (backslashes === escapeWidth) return true;

  if (backslashes < escapeWidth) return false;

  // 非标准宽度只接受完全相同的转义层级。
  if ((escapeWidth & (escapeWidth + 1)) !== 0) {
    return false;
  }

  const period = 2 * (escapeWidth + 1);

  return (backslashes - escapeWidth) % period === 0;
}

/**
 * 返回闭合引号之后的位置。
 * 无法确认闭合边界时返回 -1。
 */
function rdQuotedEnd(
  value: string,
  start: number,
  quoteIndex: number,
): number {
  const quote = value.charAt(quoteIndex);
  const escapeWidth = quoteIndex - start;

  let backslashes = 0;

  for (let i = quoteIndex + 1; i < value.length; i += 1) {
    const ch = value.charAt(i);

    if (ch === "\\") {
      backslashes += 1;
      continue;
    }

    if (
      ch === quote &&
      rdClosesQuote(backslashes, escapeWidth)
    ) {
      return i + 1;
    }

    backslashes = 0;
  }

  return -1;
}

/**
 * 使用显式栈读取一个完整的对象或数组。
 *
 * 返回最外层闭合符之后的位置。
 *
 * 支持：
 * - 普通及转义引号；
 * - 对象、数组任意混合嵌套；
 * - 字符串中的括号及转义引号；
 * - 实际跨行与编码换行；
 * - 至少 2048 层嵌套。
 *
 * 不匹配、未闭合或超过预算时返回 -1。
 */
function rdContainerEnd(value: string, start: number): number {
  const first = value.charAt(start);

  if (first !== "{" && first !== "[") return -1;

  const closers: string[] = [first === "{" ? "}" : "]"];

  let i = start + 1;

  while (i < value.length) {
    const ch = value.charAt(i);

    if (ch === '"' || ch === "'" || ch === "\\") {
      const quoteIndex = rdQuoteAt(value, i);

      if (quoteIndex >= 0) {
        const end = rdQuotedEnd(value, i, quoteIndex);

        if (end < 0) return -1;

        i = end;
        continue;
      }

      if (ch === "\\") {
        // 完整消费连续反斜杠，避免重复回扫。
        i = rdAfterBackslashes(value, i);
        continue;
      }
    }

    if (ch === "{" || ch === "[") {
      if (closers.length >= RD_MAX_CONTAINER_DEPTH) {
        return -1;
      }

      closers.push(ch === "{" ? "}" : "]");
      i += 1;
      continue;
    }

    if (ch === "}" || ch === "]") {
      if (closers.pop() !== ch) return -1;

      i += 1;

      if (closers.length === 0) return i;

      continue;
    }

    i += 1;
  }

  return -1;
}

/**
 * 识别明确的下一个字段。
 *
 * 不把任意空白或任意标点直接认定为敏感裸值的结束。
 * jsonOnly=true 时只接受带引号的键及冒号。
 */
function rdFieldAt(
  value: string,
  start: number,
  jsonOnly = false,
): boolean {
  let i = jsonOnly
    ? rdSkipSpace(value, start)
    : rdSkipHorizontal(value, start);

  if (i >= value.length) return false;

  const opening = rdQuoteAt(value, i);
  let quote = "";
  let quoteWidth = 0;

  if (opening >= 0) {
    quote = value.charAt(opening);
    quoteWidth = opening - i;
    i = opening + 1;
  } else if (jsonOnly) {
    return false;
  }

  const nameStart = i;

  while (
    i < value.length &&
    /[A-Za-z0-9_.-]/.test(value.charAt(i))
  ) {
    i += 1;
  }

  if (i === nameStart) return false;

  if (quote !== "") {
    const closing = rdQuoteAt(value, i);

    if (
      closing < 0 ||
      closing - i !== quoteWidth ||
      value.charAt(closing) !== quote
    ) {
      return false;
    }

    i = closing + 1;
  }

  i = jsonOnly
    ? rdSkipSpace(value, i)
    : rdSkipHorizontal(value, i);

  const operator = value.charAt(i);

  return jsonOnly
    ? operator === ":"
    : operator === ":" || operator === "=";
}

/**
 * 仅识别明确的日志结束标记 finished。
 *
 * 不把任意英文单词、普通空格或 finished 的子串
 * 当作裸值边界。
 */
function rdFinishedAt(value: string, start: number): boolean {
  const marker = "finished";

  if (!value.startsWith(marker, start)) return false;

  const markerEnd = start + marker.length;
  const next = rdSkipHorizontal(value, markerEnd);
  const following = value.charAt(next);

  if (
    following === "" ||
    following === "\r" ||
    following === "\n"
  ) {
    return true;
  }

  return next > markerEnd && rdFieldAt(value, next);
}

/**
 * JSON 风格字段的同级结构边界。
 */
function rdJsonBoundary(value: string, start: number): boolean {
  const next = rdSkipSpace(value, start);
  const ch = value.charAt(next);

  if (ch === "}" || ch === "]") return true;

  return ch === "," && rdFieldAt(value, next + 1, true);
}

/**
 * 判断外层容器闭合符是否可以安全保留。
 *
 * 例如：
 *   msg="{\"password\":123}" finished
 *
 * 其中 } 后面紧跟外层引号，不能把 }、外层引号和
 * finished 一并吞入敏感值。
 */
function rdOuterCloserAt(
  value: string,
  start: number,
  jsonKey: boolean,
): boolean {
  const ch = value.charAt(start);

  if (ch !== "}" && ch !== "]") return false;

  const following = value.charAt(start + 1);

  if (
    following === "" ||
    /[\s,;}\]]/.test(following)
  ) {
    return true;
  }

  if (!jsonKey) return false;

  if (rdQuoteAt(value, start + 1) >= 0) return true;

  return rdEscapedWhitespaceEnd(value, start + 1) >= 0;
}

/**
 * 将点号形式和空格形式的组合键恢复为敏感键候选。
 *
 * 保持独立标识符的词法边界，因此不会把
 * call-sk-00000001 拆成独立 sk 凭据。
 */
function rdSecretAt(
  value: string,
  start: number,
  name: string,
): boolean {
  if (RD_SECRET_KEY.test(name)) return true;

  if (!/^(?:key|id)/i.test(name) || start < 2) return false;

  const separator = value.charAt(start - 1);

  if (
    separator !== "." &&
    separator !== " " &&
    separator !== "\t"
  ) {
    return false;
  }

  const prefix = value.slice(Math.max(0, start - 8), start - 1);

  if (/^key/i.test(name)) {
    return /(?:api|private)$/i.test(prefix);
  }

  return /^id/i.test(name) && /session$/i.test(prefix);
}

/**
 * 对非完整 JSON 中的编码语法执行保守检查。
 *
 * 解码结果只用于风险判断，绝不作为输出。
 * 完整合法 JSON 优先由 JSON.parse 及结构化遍历处理。
 */
function rdEncodedRisk(value: string): boolean {
  if (!RD_ENCODED_UNIT.test(value)) return false;

  let probe = value;

  for (let pass = 0; pass < 4; pass += 1) {
    const next = probe
      .replace(/\\+/g, "\\")
      .replace(
        /\\(?:u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2})/g,
        (part) =>
          String.fromCharCode(Number.parseInt(part.slice(2), 16)),
      );

    if (next === probe) break;

    probe = next;

    if (
      RD_SECRET_KEY.test(probe) ||
      RD_PEM_PRIVATE_KEY.test(probe) ||
      /(?:type_text|uia_set_value)/i.test(probe) ||
      /(?:Bearer|Basic|Digest)(?:\s|\\)/i.test(probe) ||
      /sk-[A-Za-z0-9_-]{8,}/i.test(probe)
    ) {
      return true;
    }

    if (!RD_ENCODED_UNIT.test(probe)) return false;
  }

  return RD_ENCODED_UNIT.test(probe);
}

/**
 * 读取裸值、嵌套对象、数组或认证头。
 *
 * 安全边界：
 * - 裸值内部的引号属于值的一部分。
 * - 反斜杠加 n/r/t 不无条件作为裸值边界。
 * - 不把普通空格直接当成密码等裸值的结束。
 * - finished 只作为明确的独立日志结束标记。
 * - 容器与引号不匹配时保守遮蔽剩余内容。
 * - 容器通过独立的显式栈读取。
 */
function rdSpanEnd(
  value: string,
  start: number,
  header: boolean,
  jsonKey = false,
): number {
  let i = start;
  let lastNonSpace = "";
  let completedContainer = false;

  while (i < value.length) {
    const ch = value.charAt(i);

    if (ch === "\n" || ch === "\r") {
      const next =
        ch === "\r" && value.charAt(i + 1) === "\n"
          ? i + 2
          : i + 1;

      const continuation =
        lastNonSpace === "\\" ||
        (header &&
          (lastNonSpace === "," ||
            lastNonSpace === ";" ||
            lastNonSpace === ":" ||
            lastNonSpace === "=" ||
            value.charAt(next) === " " ||
            value.charAt(next) === "\t"));

      if (!continuation) return i;

      i = next;
      continue;
    }

    if (!header) {
      if (rdOuterCloserAt(value, i, jsonKey)) {
        return i;
      }

      if (/\s/.test(ch) || ch === "," || ch === ";") {
        const next = rdSkipHorizontal(value, i + 1, jsonKey);
        const following = value.charAt(next);

        if (
          completedContainer ||
          next >= value.length ||
          following === "\r" ||
          following === "\n" ||
          following === "}" ||
          following === "]" ||
          rdFieldAt(value, next) ||
          (i > start && rdFinishedAt(value, next)) ||
          (jsonKey &&
            following === "," &&
            rdFieldAt(value, next + 1, true))
        ) {
          return i;
        }

        if (ch === "," || ch === ";") {
          lastNonSpace = ch;
        }

        i = next;
        continue;
      }
    }

    if (ch === '"' || ch === "'" || ch === "\\") {
      const quoteIndex = rdQuoteAt(value, i);

      if (quoteIndex >= 0) {
        const end = rdQuotedEnd(value, i, quoteIndex);

        if (end < 0) return value.length;

        lastNonSpace = value.charAt(quoteIndex);
        completedContainer = false;
        i = end;
        continue;
      }

      if (ch === "\\") {
        const next = rdAfterBackslashes(value, i);
        const escaped = value.charAt(next);

        if (
          !header &&
          (escaped === "n" ||
            escaped === "r" ||
            escaped === "t")
        ) {
          const afterEscape = next + 1;
          const afterSpace = rdSkipHorizontal(
            value,
            afterEscape,
            true,
          );

          const following = value.charAt(afterSpace);

          if (
            afterSpace >= value.length ||
            rdFieldAt(value, afterSpace) ||
            (jsonKey &&
              (completedContainer ||
                following === "}" ||
                following === "]" ||
                following === "\r" ||
                following === "\n" ||
                (following === "," &&
                  rdFieldAt(value, afterSpace + 1, true))))
          ) {
            return i;
          }

          // C:\temp\abc 中的 \t 不是字段边界。
          lastNonSpace = escaped;
          completedContainer = false;
          i = afterSpace;
          continue;
        }

        lastNonSpace = "\\";
        completedContainer = false;
        i = next;
        continue;
      }
    }

    if (ch === "{" || ch === "[") {
      const end = rdContainerEnd(value, i);

      if (end < 0) return value.length;

      completedContainer = true;
      lastNonSpace = value.charAt(end - 1);
      i = end;
      continue;
    }

    if (!/\s/.test(ch)) {
      completedContainer = false;
      lastNonSpace = ch;
    }

    i += 1;
  }

  return value.length;
}

/**
 * 读取已经带引号的敏感值。
 *
 * 认证头中的引号不一定表示整个认证头已经结束。
 * 只有能够确认的 JSON 同级字段才作为认证头的结构边界。
 */
function rdQuotedSensitiveEnd(
  value: string,
  start: number,
  opening: number,
  header: boolean,
  keyDelimiter: string,
): number {
  const quotedEnd = rdQuotedEnd(value, start, opening);

  if (quotedEnd < 0) return value.length;

  const escapeWidth = opening - start;
  const bodyEnd = quotedEnd - 1 - escapeWidth;

  const body =
    bodyEnd >= opening + 1
      ? value.slice(opening + 1, bodyEnd)
      : "";

  const quotedScheme = RD_SCHEME.test(body);
  const after = rdSkipSpace(value, quotedEnd);
  const jsonKey = keyDelimiter !== "";

  if (header || quotedScheme) {
    if (jsonKey && rdJsonBoundary(value, quotedEnd)) {
      return quotedEnd;
    }

    if (
      quotedScheme &&
      after > quotedEnd &&
      after < value.length
    ) {
      return rdSpanEnd(value, after, true, jsonKey);
    }

    return rdSpanEnd(value, quotedEnd, true, jsonKey);
  }

  const immediate = value.charAt(quotedEnd);

  if (
    jsonKey &&
    immediate === "\\" &&
    rdEscapedWhitespaceEnd(value, quotedEnd) >= 0 &&
    rdJsonBoundary(value, quotedEnd)
  ) {
    return quotedEnd;
  }

  // password="left"right 或 password="left""right"
  // 不能只遮蔽第一段。
  if (
    immediate !== "" &&
    !/[\s,;}\]]/.test(immediate)
  ) {
    return rdSpanEnd(value, quotedEnd, false, jsonKey);
  }

  return quotedEnd;
}

/**
 * 非完整 JSON 的显示文本采用原值的词法形态。
 *
 * - 已带引号的值保留原有引号及其转义层级。
 * - 转义键对应的数字、对象、数组等裸值使用裸遮蔽标记。
 * - 普通 JSON 风格带引号键保留可解析的字符串遮蔽形式。
 *
 * 完整合法 JSON 不经过这里，而由结构化遍历重新序列化。
 */
function rdBareDelimiter(keyDelimiter: string): string {
  return keyDelimiter.length === 1 ? keyDelimiter : "";
}

/**
 * 单次词法扫描。
 *
 * 所有定位基于原始输入，不在替换结果上串联正则。
 * 连续反斜杠始终完整消费，避免从每个位置重复尝试匹配。
 */
function rdScanText(value: string): string {
  if (value.length > RD_MAX_TEXT_UNITS) return RD_MASK;

  if (RD_PEM_PRIVATE_KEY.test(value) || rdEncodedRisk(value)) {
    return RD_MASK;
  }

  const hasTypeText = /type_text/i.test(value);
  const hasSetValue = /uia_set_value/i.test(value);

  const words = /\\+[nrt]?|[A-Za-z0-9_-]+/g;
  const parts: string[] = [];

  let copiedUntil = 0;
  let match: RegExpExecArray | null;

  while ((match = words.exec(value)) !== null) {
    if (parts.length > RD_MAX_SCAN_PARTS) return RD_MASK;

    const name = match[0];
    const nameEnd = words.lastIndex;

    if (name.charAt(0) === "\\") continue;

    if (RD_STANDALONE_SK.test(name)) {
      parts.push(value.slice(copiedUntil, match.index), RD_MASK);
      copiedUntil = nameEnd;
    }

    const guiInput =
      (hasTypeText && /^text$/i.test(name)) ||
      (hasSetValue && /^value$/i.test(name));

    let start: number;
    let header = false;
    let keyDelimiter = "";

    if (guiInput || rdSecretAt(value, match.index, name)) {
      let separator = nameEnd;

      const closingQuote = rdQuoteAt(value, separator);

      if (closingQuote >= 0) {
        keyDelimiter = value.slice(separator, closingQuote + 1);
        separator = closingQuote + 1;
      }

      separator = rdSkipSpace(value, separator);

      const operator = value.charAt(separator);

      if (operator !== ":" && operator !== "=") continue;

      if (operator !== ":") keyDelimiter = "";

      let afterOperator = separator + 1;

      if (
        operator === "=" &&
        value.charAt(afterOperator) === ">"
      ) {
        afterOperator += 1;
      } else if (
        operator === ":" &&
        value.charAt(afterOperator) === "="
      ) {
        afterOperator += 1;
        keyDelimiter = "";
      }

      start = rdSkipSpace(value, afterOperator);
      header = RD_HEADER_KEY.test(name);
    } else if (RD_SCHEME.test(name)) {
      start = rdSkipSpace(value, nameEnd);

      if (start === nameEnd || start >= value.length) continue;

      header = true;
    } else {
      continue;
    }

    let end: number;
    let delimiter = rdBareDelimiter(keyDelimiter);

    const openingQuote = rdQuoteAt(value, start);

    if (openingQuote >= 0) {
      delimiter = value.slice(start, openingQuote + 1);

      end = rdQuotedSensitiveEnd(
        value,
        start,
        openingQuote,
        header,
        keyDelimiter,
      );
    } else if (guiInput) {
      // 非结构化 GUI 输入可以包含空白、等号、多行和任意文字。
      // 无可靠边界时不恢复后续内容。
      end = value.length;
    } else {
      const scheme = /^(?:Bearer|Basic|Digest)(?=\s|\\)/i.exec(
        value.slice(start, start + 7),
      );

      let scanStart = start;

      if (scheme) {
        const afterScheme = rdSkipSpace(
          value,
          start + scheme[0].length,
        );

        if (afterScheme > start + scheme[0].length) {
          scanStart = afterScheme;
          header = true;
        }
      }

      end = rdSpanEnd(
        value,
        scanStart,
        header,
        keyDelimiter !== "",
      );
    }

    // 防御性进度检查：扫描游标绝不允许倒退或停滞。
    if (
      start < copiedUntil ||
      end < start ||
      end <= match.index ||
      end > value.length
    ) {
      return RD_MASK;
    }

    parts.push(
      value.slice(copiedUntil, start),
      delimiter,
      RD_MASK,
      delimiter,
    );

    copiedUntil = end;
    words.lastIndex = end;
  }

  if (parts.length === 0) return value;

  parts.push(value.slice(copiedUntil));

  const result = parts.join("");

  return result.length <= RD_MAX_TEXT_UNITS ? result : RD_MASK;
}

/**
 * 提取 JSON.stringify(value, null, space) 的标准缩进。
 *
 * 仅用于嵌套在字符串内的完整 JSON。
 * 缩进上限与 JSON.stringify 的 space 参数一致。
 */
function rdJsonIndent(value: string): string | undefined {
  const match = /^(?:\{|\[)\r?\n([ \t]{1,10})\S/.exec(value);

  return match?.[1];
}

function rdTextPass(
  value: string,
  depth: number,
  state: RdState,
): string {
  if (
    depth > RD_MAX_DEPTH ||
    state.remaining <= 0 ||
    value.length > RD_MAX_TEXT_UNITS
  ) {
    return RD_MASK;
  }

  const input = rdWellFormed(value);
  const trimmed = input.trim();

  const couldBeJson =
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'));

  if (couldBeJson) {
    let parsed: unknown;

    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return rdScanText(input);
    }

    const redacted = rdVisit(parsed, depth + 1, state);

    const indent =
      depth > 0 ? rdJsonIndent(trimmed) : undefined;

    const result =
      JSON.stringify(redacted, null, indent) ?? "null";

    return result.length <= RD_MAX_TEXT_UNITS ? result : RD_MASK;
  }

  return rdScanText(input);
}

/**
 * 只有达到固定点的脱敏结果才允许返回。
 *
 * 异常、资源预算超限或无法收敛时拒绝输出原文。
 */
export function redactSensitiveText(value: string): string {
  try {
    if (
      typeof value !== "string" ||
      value.length > RD_MAX_TEXT_UNITS
    ) {
      return RD_MASK;
    }

    let current = rdWellFormed(value);

    for (let pass = 0; pass < 4; pass += 1) {
      const next = rdTextPass(current, 0, rdNewState(true));

      if (next === current) return next;

      current = next;
    }

    return RD_MASK;
  } catch {
    return RD_MASK;
  }
}

/**
 * 先完整脱敏，再按 UTF-16 代码单元预算截断。
 *
 * 截断可能制造未闭合引号、半个字段或不完整标记，
 * 因此截断结果必须重新通过固定点验证。
 */
export function capRedactedText(
  value: string,
  maxChars: number,
): string {
  const limit = Math.floor(maxChars);

  if (!(limit > 0)) return "";

  const clean = redactSensitiveText(value);

  if (clean.length <= limit) return clean;

  if (limit <= RD_TRUNCATED.length) {
    return safeSlice(RD_TRUNCATED, limit);
  }

  let prefixBudget = limit - RD_TRUNCATED.length;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = safeSlice(clean, prefixBudget) + RD_TRUNCATED;
    const checked = redactSensitiveText(candidate);

    if (checked.length <= limit) return checked;

    if (prefixBudget === 0) break;

    prefixBudget = Math.max(
      0,
      prefixBudget - Math.max(1, checked.length - limit),
    );
  }

  return RD_TRUNCATED;
}

/**
 * 对结构化字符串累计计费。
 *
 * 即使输入由大量共享引用构成，也不允许无限放大字符串处理量。
 * 同时计入遮蔽及 JSON 重新编码造成的长度膨胀。
 */
function rdSanitizeString(
  value: string,
  depth: number,
  state: RdState,
): string {
  if (
    depth > RD_MAX_DEPTH ||
    value.length > state.remainingUnits
  ) {
    return RD_MASK;
  }

  state.remainingUnits -= value.length;

  const result = state.insideText
    ? rdTextPass(value, depth, state)
    : redactSensitiveText(value);

  const extra = Math.max(0, result.length - value.length);

  if (extra > state.remainingUnits) return RD_MASK;

  state.remainingUnits -= extra;

  return result;
}

/**
 * 关联字段在条目筛选和遍历阶段都具有更高优先级。
 */
function rdObjectKeys(value: object): string[] {
  const keys = Object.keys(value);
  const selected: string[] = [];

  for (const key of RD_ASSOCIATION_KEYS) {
    if (Object.prototype.propertyIsEnumerable.call(value, key)) {
      selected.push(key);
    }
  }

  for (const key of keys) {
    if (selected.length >= RD_MAX_ENTRIES) break;

    if (!RD_ASSOCIATION_SET.has(key)) {
      selected.push(key);
    }
  }

  return selected;
}

/**
 * 嵌套 JSON 字符串在完成优先级遍历以后恢复原始字段顺序。
 *
 * 只复制已经完成脱敏的输出值。
 * 被预算剔除的字段不会恢复，原始属性值也不会再次读取。
 */
function rdRestoreTextKeyOrder(
  source: object,
  sanitized: RdRecord,
): RdRecord {
  const ordered = rdDictionary();

  for (const key of Object.keys(source)) {
    if (rdOwn(sanitized, key)) {
      ordered[key] = sanitized[key];
    }
  }

  // 保留经过键名脱敏或 Unicode 修复产生的新键名。
  for (const key of Object.keys(sanitized)) {
    if (!rdOwn(ordered, key)) {
      ordered[key] = sanitized[key];
    }
  }

  return ordered;
}

/**
 * 识别名称和值分离的结构化敏感字段。
 *
 * 例如：
 *   { name: "Authorization", value: "..." }
 *   { key: "api.key", value: "..." }
 *   ["Cookie", "..."]
 */
function rdSecretLabel(value: unknown): boolean {
  return (
    typeof value === "string" &&
    (
      value === RD_MASK ||
      value.length > RD_ASSOCIATION_LIMIT ||
      RD_SECRET_KEY.test(value)
    )
  );
}

function rdNamedSensitiveValue(value: object): boolean {
  return (
    rdSecretLabel(rdRead(value, "name")) ||
    rdSecretLabel(rdRead(value, "key"))
  );
}

function rdVisit(
  value: unknown,
  depth: number,
  state: RdState,
): unknown {
  if (state.remaining <= 0) return RD_MASK;

  // 深度超限节点也计入节点预算。
  state.remaining -= 1;

  if (depth > RD_MAX_DEPTH) return RD_MASK;

  if (value === null) return null;

  switch (typeof value) {
    case "string":
      return rdSanitizeString(value, depth, state);

    case "boolean":
      return value;

    case "number":
      return Number.isFinite(value) ? value : null;

    case "bigint":
      return rdSanitizeString(String(value), depth, state);

    case "undefined":
    case "function":
    case "symbol":
      return null;

    case "object":
      break;

    default:
      return RD_MASK;
  }

  if (state.ancestors.has(value)) return RD_MASK;

  state.ancestors.add(value);

  try {
    if (Array.isArray(value)) {
      const output: unknown[] = [];
      const rawLength = rdRead(value, "length");

      if (
        typeof rawLength !== "number" ||
        !Number.isSafeInteger(rawLength) ||
        rawLength < 0
      ) {
        return RD_MASK;
      }

      const count = Math.min(rawLength, RD_MAX_ENTRIES);

      const sensitivePair =
        rawLength === 2 && rdSecretLabel(rdRead(value, "0"));

      for (let i = 0; i < count; i += 1) {
        if (state.remaining <= 0) {
          output.push(RD_MASK);
          break;
        }

        if (sensitivePair && i === 1) {
          output.push(RD_MASK);
          state.remaining -= 1;
          continue;
        }

        output.push(
          rdVisit(rdRead(value, String(i)), depth + 1, state),
        );
      }

      return output;
    }

    const output = rdDictionary();
    const actionType = rdRead(value, "type");

    // 无法安全读取 type 时，不以未知操作类型为理由放行输入。
    // 对继承的 type 同样不执行 getter。
    const uncertainActionType =
      actionType === RD_MASK ||
      (!rdOwn(value, "type") && "type" in value);

    const keys = rdObjectKeys(value);

    for (const rawKey of keys) {
      if (state.remaining <= 0) break;

      const key = rdSanitizeString(rawKey, depth + 1, state);

      const guiInput =
        (rawKey === "text" &&
          (actionType === "type_text" || uncertainActionType)) ||
        (rawKey === "value" &&
          (actionType === "uia_set_value" || uncertainActionType));

      const sensitive =
        guiInput ||
        (key !== rawKey && key.includes(RD_MASK)) ||
        RD_SECRET_KEY.test(rawKey) ||
        RD_SECRET_KEY.test(key) ||
        (rawKey === "value" && rdNamedSensitiveValue(value));

      // 键脱敏可能造成属性名碰撞。
      // 不允许后出现的数据覆盖此前已经遮蔽的值。
      if (sensitive || rdOwn(output, key)) {
        output[key] = RD_MASK;
        state.remaining -= 1;
        continue;
      }

      output[key] = rdVisit(
        rdRead(value, rawKey),
        depth + 1,
        state,
      );
    }

    if (
      state.insideText &&
      depth > 1 &&
      keys.some((key) => RD_ASSOCIATION_SET.has(key))
    ) {
      return rdRestoreTextKeyOrder(value, output);
    }

    return output;
  } finally {
    state.ancestors.delete(value);
  }
}

/**
 * 深层结构化脱敏。
 *
 * 输出字典全部使用 null prototype。
 * 不执行输入对象的 getter 或 toJSON。
 * 遇到无法可靠遍历的对象时拒绝输出原文。
 */
export function redactStructuredValue(
  value: unknown,
  depth = 0,
): unknown {
  try {
    const startDepth = Number.isFinite(depth)
      ? Math.max(0, Math.floor(depth))
      : RD_MAX_DEPTH + 1;

    return rdVisit(value, startDepth, rdNewState(false));
  } catch {
    return RD_MASK;
  }
}

/**
 * 在单调预算条件下寻找最大可用前缀。
 * 每轮严格缩小有限整数区间。
 */
function rdLargestFit(
  upper: number,
  fits: (size: number) => boolean,
): number {
  let low = 0;
  let high = Math.max(0, Math.floor(upper));

  while (low < high) {
    const middle = low + Math.ceil((high - low) / 2);

    if (fits(middle)) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return low;
}

function rdTryPut(
  record: RdRecord,
  key: string,
  value: unknown,
  limit: number,
): boolean {
  record[key] = value;

  if (JSON.stringify(record).length <= limit) return true;

  delete record[key];

  return false;
}

function rdKeepAssociations(
  source: RdRecord,
  limit: number,
): RdRecord {
  const output = rdDictionary();

  const strings: Array<{
    key: string;
    value: string;
    minimum: number;
  }> = [];

  // 先为尽可能多的关联字段保留位置。
  for (const key of RD_ASSOCIATION_KEYS) {
    if (!rdOwn(source, key)) continue;

    const value = source[key];

    if (typeof value === "string") {
      const bounded = safeSlice(value, RD_ASSOCIATION_LIMIT);

      const minimum =
        bounded.length === 0
          ? 0
          : rdIsHighSurrogate(bounded.charCodeAt(0))
            ? 2
            : 1;

      if (rdTryPut(output, key, safeSlice(bounded, minimum), limit)) {
        strings.push({ key, value: bounded, minimum });
      }
    } else {
      rdTryPut(output, key, value, limit);
    }
  }

  if (strings.length === 0) return output;

  const applyWidth = (width: number): void => {
    for (const item of strings) {
      output[item.key] = safeSlice(
        item.value,
        Math.max(item.minimum, width),
      );
    }
  };

  const width = rdLargestFit(RD_ASSOCIATION_LIMIT, (size) => {
    applyWidth(size);

    return JSON.stringify(output).length <= limit;
  });

  applyWidth(width);

  // 利用因其他字段较短或转义成本不同而留下的剩余预算。
  for (const item of strings) {
    const current = output[item.key] as string;

    if (current.length >= item.value.length) continue;

    const available = item.value.length - current.length;

    const extra = rdLargestFit(available, (size) => {
      output[item.key] = safeSlice(
        item.value,
        current.length + size,
      );

      return JSON.stringify(output).length <= limit;
    });

    output[item.key] = safeSlice(
      item.value,
      current.length + extra,
    );
  }

  return output;
}

/**
 * 序列化已经脱敏的结构。
 *
 * 不对最终 JSON 文本执行显示文本替换。
 * 正预算始终输出合法 JSON。
 * 零预算没有可容纳的合法 JSON 文本，因此返回空串。
 */
export function serializeRedactedJson(
  value: unknown,
  maxChars: number,
): string {
  const limit = Number.isFinite(maxChars)
    ? Math.floor(maxChars)
    : RD_DEFAULT_JSON_LIMIT;

  if (limit <= 0) return "";
  if (limit === 1) return "0";

  try {
    const redacted = redactStructuredValue(value);
    const serialized = JSON.stringify(redacted) ?? "null";

    if (serialized.length <= limit) return serialized;

    const output =
      redacted !== null &&
      typeof redacted === "object" &&
      !Array.isArray(redacted)
        ? rdKeepAssociations(redacted as RdRecord, limit)
        : rdDictionary();

    // 关联字段优先于截断标识、原始长度和预览。
    const hasTruncated = rdTryPut(
      output,
      "truncated",
      true,
      limit,
    );

    if (hasTruncated) {
      rdTryPut(output, "originalChars", serialized.length, limit);

      if (rdTryPut(output, "preview", "", limit)) {
        const available = limit - JSON.stringify(output).length;

        const previewLength = rdLargestFit(
          Math.min(available, serialized.length),
          (size) => {
            const preview = safeSlice(serialized, size);

            return JSON.stringify(preview).length - 2 <= available;
          },
        );

        output.preview = safeSlice(serialized, previewLength);

        if (output.preview === "") delete output.preview;
      }
    }

    const result = JSON.stringify(output);

    return result.length <= limit ? result : "{}";
  } catch {
    const fallback = JSON.stringify(RD_MASK);

    return fallback.length <= limit ? fallback : "{}";
  }
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

export class WorkstationError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export function isValidWorkstationId(value: unknown): value is string {
  return typeof value === "string" && ID_RE.test(value);
}
const CANONICAL_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function isCanonicalIso(value: unknown): value is string {
  if (typeof value !== "string" || !CANONICAL_ISO_RE.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function fail(message: string): never {
  throw new WorkstationError("WORKSTATION_VALIDATION", message);
}

function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object`);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) fail(`${label} must be a plain object`);
  return value as Record<string, unknown>;
}

function assertBoundedString(value: unknown, label: string, max: number, allowEmpty = false): string {
  if (typeof value !== "string") fail(`${label} must be a string`);
  if (!allowEmpty && value.trim().length === 0) fail(`${label} must not be empty`);
  if (value.length > max) fail(`${label} exceeds ${max} chars`);
  if (value.includes("\0")) fail(`${label} must not contain NUL`);
  if (typeof (value as any).isWellFormed === "function" && !(value as any).isWellFormed()) fail(`${label} must be well-formed Unicode`);
  return value;
}

function assertStringArray(value: unknown, label: string, maxItems: number, maxChars: number): string[] {
  if (!Array.isArray(value)) fail(`${label} must be an array`);
  if (value.length > maxItems) fail(`${label} exceeds ${maxItems} items`);
  return value.map((item, i) => assertBoundedString(item, `${label}[${i}]`, maxChars));
}

/** Relative subdir fields must never escape their root (P1-02). */
export function assertRelativeSubdir(value: unknown, label: string): string {
  const raw = assertBoundedString(value, label, 512);
  if (/^[a-zA-Z]:/.test(raw) || raw.startsWith("/") || raw.startsWith("\\")) {
    fail(`${label} must be a relative path`);
  }
  const segments = raw.split(/[\\/]+/).filter((s) => s.length > 0 && s !== ".");
  if (segments.length === 0) fail(`${label} must not be empty or '.'`);
  if (segments.some((s) => s === "..")) fail(`${label} must not contain '..'`);
  return raw;
}

function assertJsonSafe(value: unknown, label: string, depth = 0): void {
  if (depth > 10) fail(`${label} is nested too deeply`);
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail(`${label} contains a non-finite number`);
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 512) fail(`${label} array too large`);
    for (let i = 0; i < value.length; i += 1) {
      if (!(i in value)) fail(`${label} must not contain sparse arrays`);
      assertJsonSafe(value[i], label, depth + 1);
    }
    return;
  }
  if (value && typeof value === "object") {
    const record = assertPlainObject(value, label);
    const keys = Object.keys(record);
    if (keys.length > 256) fail(`${label} object too large`);
    for (const key of keys) assertJsonSafe(record[key], label, depth + 1);
    return;
  }
  fail(`${label} contains a value JSON would silently rewrite`);
}

const MODEL_TIERS = ["fast", "reasoning", "vision"];
const NODE_TYPES = ["agent_goal", "skill_sop", "script", "gui_macro", "approval_gate"];
const NODE_CONFIG_KEYS = new Set([
  "prompt", "skillId", "runtime", "scriptPath", "scriptCode", "scriptArgs",
  "guiTargetProcess", "guiGoal", "approvalMessage", "modelTier", "timeoutMs",
]);

export function validateWorkflowDefinition(input: unknown): WorkflowDefinition {
  return validateWorkflowDefinitionInternal(input, false);
}

function validateWorkflowDefinitionInternal(input: unknown, _revalidating: boolean): WorkflowDefinition {
  const wf = assertPlainObject(input, "workflow");
  assertJsonSafe(wf, "workflow");
  for (const key of Object.keys(wf)) {
    if (![
      "id", "name", "description", "enabled", "workspaceRoot", "outputSubdir",
      "enabledSkills", "enabledMcpServers", "defaultModelTier", "trustMode",
      "triggers", "nodes", "createdAt", "updatedAt",
    ].includes(key)) fail(`workflow has unknown key: ${key}`);
  }
  const id = assertBoundedString(wf.id, "workflow.id", 80);
  if (!ID_RE.test(id)) fail("workflow.id has an invalid format");
  assertBoundedString(wf.name, "workflow.name", 200);
  assertBoundedString(wf.description, "workflow.description", 2000, true);
  if (typeof wf.enabled !== "boolean") fail("workflow.enabled must be a boolean");
  assertBoundedString(wf.workspaceRoot, "workflow.workspaceRoot", 1024);
  assertRelativeSubdir(wf.outputSubdir, "workflow.outputSubdir");
  assertStringArray(wf.enabledSkills, "workflow.enabledSkills", 64, 200);
  assertStringArray(wf.enabledMcpServers, "workflow.enabledMcpServers", 64, 200);
  if (!MODEL_TIERS.includes(wf.defaultModelTier as string)) fail("workflow.defaultModelTier is invalid");
  if (wf.trustMode !== "default_approval" && wf.trustMode !== "trusted_workspace") {
    fail("workflow.trustMode is invalid");
  }
  if (!isCanonicalIso(wf.createdAt)) fail("workflow.createdAt must be canonical UTC ISO");
  if (!isCanonicalIso(wf.updatedAt)) fail("workflow.updatedAt must be canonical UTC ISO");

  if (!Array.isArray(wf.triggers) || wf.triggers.length > 16) fail("workflow.triggers must be an array of at most 16");
  for (const [i, rawTrigger] of wf.triggers.entries()) {
    const trigger = assertPlainObject(rawTrigger, `workflow.triggers[${i}]`);
    const triggerKeys: Record<string, string[]> = {
      manual: ["type"],
      cron: ["type", "expression", "timezone"],
      file_watch: ["type", "watchSubdir", "globSuffixes", "debounceMs"],
      im_command: ["type", "commandKey"],
    };
    const allowedTriggerKeys = triggerKeys[trigger.type as string];
    if (allowedTriggerKeys) {
      for (const key of Object.keys(trigger)) {
        if (!allowedTriggerKeys.includes(key)) fail(`workflow.triggers[${i}] has unknown key: ${key}`);
      }
    }
    switch (trigger.type) {
      case "manual":
        break;
      case "cron":
        assertBoundedString(trigger.expression, `triggers[${i}].expression`, 200);
        if (trigger.timezone !== undefined) assertBoundedString(trigger.timezone, `triggers[${i}].timezone`, 100);
        break;
      case "file_watch":
        assertRelativeSubdir(trigger.watchSubdir, `triggers[${i}].watchSubdir`);
        if (trigger.globSuffixes !== undefined) {
          assertStringArray(trigger.globSuffixes, `triggers[${i}].globSuffixes`, 32, 100);
        }
        if (trigger.debounceMs !== undefined &&
          (!Number.isInteger(trigger.debounceMs) || (trigger.debounceMs as number) < 0 || (trigger.debounceMs as number) > 600_000)) {
          fail(`triggers[${i}].debounceMs is invalid`);
        }
        break;
      case "im_command":
        assertBoundedString(trigger.commandKey, `triggers[${i}].commandKey`, 100);
        break;
      default:
        fail(`workflow.triggers[${i}].type is invalid`);
    }
  }

  if (!Array.isArray(wf.nodes) || wf.nodes.length > 128) fail("workflow.nodes must be an array of at most 128");
  const nodeIds = new Set<string>();
  for (const [i, rawNode] of wf.nodes.entries()) {
    const node = assertPlainObject(rawNode, `workflow.nodes[${i}]`);
    for (const key of Object.keys(node)) {
      if (!["id", "title", "type", "dependsOn", "config"].includes(key)) {
        fail(`workflow.nodes[${i}] has unknown key: ${key}`);
      }
    }
    const nodeId = assertBoundedString(node.id, `nodes[${i}].id`, 80);
    if (!ID_RE.test(nodeId)) fail(`nodes[${i}].id has an invalid format`);
    if (nodeIds.has(nodeId)) fail(`duplicate workflow node id: ${nodeId}`);
    nodeIds.add(nodeId);
    assertBoundedString(node.title, `nodes[${i}].title`, 200);
    if (!NODE_TYPES.includes(node.type as string)) fail(`nodes[${i}].type is invalid`);
    if (node.dependsOn !== undefined) assertStringArray(node.dependsOn, `nodes[${i}].dependsOn`, 128, 80);
    const config = assertPlainObject(node.config, `nodes[${i}].config`);
    for (const key of Object.keys(config)) {
      if (!NODE_CONFIG_KEYS.has(key)) fail(`nodes[${i}].config has unknown key: ${key}`);
    }
    if (config.prompt !== undefined) assertBoundedString(config.prompt, `nodes[${i}].config.prompt`, 20_000, true);
    if (config.skillId !== undefined) assertBoundedString(config.skillId, `nodes[${i}].config.skillId`, 200);
    if (config.runtime !== undefined && config.runtime !== "python" && config.runtime !== "node") {
      fail(`nodes[${i}].config.runtime is invalid`);
    }
    if (config.scriptPath !== undefined) assertRelativeSubdir(config.scriptPath, `nodes[${i}].config.scriptPath`);
    if (config.scriptCode !== undefined) assertBoundedString(config.scriptCode, `nodes[${i}].config.scriptCode`, 262_144, true);
    if (config.scriptArgs !== undefined) assertStringArray(config.scriptArgs, `nodes[${i}].config.scriptArgs`, 64, 4096);
    if (config.guiTargetProcess !== undefined) assertBoundedString(config.guiTargetProcess, `nodes[${i}].config.guiTargetProcess`, 200);
    if (config.guiGoal !== undefined) assertBoundedString(config.guiGoal, `nodes[${i}].config.guiGoal`, 4000, true);
    if (config.approvalMessage !== undefined) assertBoundedString(config.approvalMessage, `nodes[${i}].config.approvalMessage`, 2000, true);
    if (config.modelTier !== undefined && !MODEL_TIERS.includes(config.modelTier as string)) {
      fail(`nodes[${i}].config.modelTier is invalid`);
    }
    if (config.timeoutMs !== undefined &&
      (!Number.isInteger(config.timeoutMs) || (config.timeoutMs as number) < 0 || (config.timeoutMs as number) > 3_600_000)) {
      fail(`nodes[${i}].config.timeoutMs is invalid`);
    }
  }
  // Dependency references must exist and be acyclic (scheduler DAG input).
  const deps = new Map<string, string[]>();
  for (const rawNode of wf.nodes as Array<Record<string, unknown>>) {
    const dependsOn = (rawNode.dependsOn as string[] | undefined) ?? [];
    for (const dep of dependsOn) {
      if (!nodeIds.has(dep)) fail(`workflow node ${String(rawNode.id)} depends on unknown node ${dep}`);
      if (dep === rawNode.id) fail(`workflow node ${dep} depends on itself`);
    }
    deps.set(rawNode.id as string, dependsOn);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (nodeId: string): void => {
    if (visited.has(nodeId)) return;
    if (visiting.has(nodeId)) fail("workflow node dependencies contain a cycle");
    visiting.add(nodeId);
    for (const dep of deps.get(nodeId) ?? []) visit(dep);
    visiting.delete(nodeId);
    visited.add(nodeId);
  };
  for (const nodeId of nodeIds) visit(nodeId);

  const serialized = JSON.stringify(wf);
  if (!_revalidating) {
    return validateWorkflowDefinitionInternal(JSON.parse(serialized), true);
  }
  if (Buffer.byteLength(serialized, "utf8") > 256 * 1024) fail("workflow definition exceeds 256KB");
  return JSON.parse(serialized) as WorkflowDefinition;
}

export function validateArtifacts(input: unknown): ProducedArtifact[] {
  if (!Array.isArray(input)) fail("artifacts must be an array");
  if (input.length > 128) fail("artifacts exceeds 128 items");
  assertJsonSafe(input, "artifacts");
  const artifacts = input.map((raw, i) => {
    const artifact = assertPlainObject(raw, `artifacts[${i}]`);
    for (const key of Object.keys(artifact)) {
      if (!["id", "name", "relativePath", "absolutePath", "mimeType", "sizeBytes", "createdAt", "stepId"].includes(key)) {
        fail(`artifacts[${i}] has unknown key: ${key}`);
      }
    }
    const clean: ProducedArtifact = {
      id: assertBoundedString(artifact.id, `artifacts[${i}].id`, 200),
      name: assertBoundedString(artifact.name, `artifacts[${i}].name`, 500),
      relativePath: assertRelativeSubdir(artifact.relativePath, `artifacts[${i}].relativePath`),
      absolutePath: assertBoundedString(artifact.absolutePath, `artifacts[${i}].absolutePath`, 2048),
      mimeType: assertBoundedString(artifact.mimeType, `artifacts[${i}].mimeType`, 200),
      sizeBytes: artifact.sizeBytes as number,
      createdAt: artifact.createdAt as string,
    };
    if (!Number.isInteger(clean.sizeBytes) || clean.sizeBytes < 0) {
      fail(`artifacts[${i}].sizeBytes is invalid`);
    }
    if (!isCanonicalIso(clean.createdAt)) fail(`artifacts[${i}].createdAt must be canonical UTC ISO`);
    if (artifact.stepId !== undefined) {
      clean.stepId = assertBoundedString(artifact.stepId, `artifacts[${i}].stepId`, 200);
    }
    return clean;
  });
  if (Buffer.byteLength(JSON.stringify(artifacts), "utf8") > 256 * 1024) {
    fail("artifacts exceed 256KB serialized");
  }
  return artifacts;
}

// ---------------------------------------------------------------------------
// Structural schema validation (P0-03)
// ---------------------------------------------------------------------------

interface ExpectedColumn {
  name: string;
  type: string;
  notNull: boolean;
  pk: number;
  dflt: string | null;
}
interface ExpectedTable {
  columns: ExpectedColumn[];
  checkFragments: string[];
  foreignKeys: Array<{ from: string; table: string; to: string; onDelete: string }>;
}
interface ExpectedIndex {
  name: string;
  table: string;
  columns: Array<{ name: string; desc: boolean }>;
}

const col = (name: string, type: string, notNull: boolean, pk = 0, dflt: string | null = null): ExpectedColumn =>
  ({ name, type, notNull, pk, dflt });

const EXPECTED_TABLES: Record<string, ExpectedTable> = {
  workflows: {
    columns: [
      col("id", "TEXT", true, 1),
      col("name", "TEXT", true),
      col("description", "TEXT", true, 0, "''"),
      col("enabled", "INTEGER", true, 0, "1"),
      col("workspace_root", "TEXT", true),
      col("output_subdir", "TEXT", true, 0, "'patter-output'"),
      col("default_model_tier", "TEXT", true, 0, "'reasoning'"),
      col("trust_mode", "TEXT", true, 0, "'default_approval'"),
      col("definition_json", "TEXT", true),
      col("created_at", "TEXT", true),
      col("updated_at", "TEXT", true),
    ],
    checkFragments: [
      "check(enabledin(0,1))",
      "check(default_model_tierin('fast','reasoning','vision'))",
      "check(trust_modein('default_approval','trusted_workspace'))",
    ],
    foreignKeys: [],
  },
  workflow_runs: {
    columns: [
      col("run_id", "TEXT", true, 1),
      col("workflow_id", "TEXT", true),
      col("trigger_source", "TEXT", true),
      col("status", "TEXT", true),
      col("started_at", "TEXT", true),
      col("finished_at", "TEXT", false),
      col("summary", "TEXT", false),
      col("artifacts_json", "TEXT", true, 0, "'[]'"),
      col("error", "TEXT", false),
    ],
    checkFragments: [
      "check(statusin('queued','running','awaiting_approval','completed','failed','aborted'))",
    ],
    foreignKeys: [{ from: "workflow_id", table: "workflows", to: "id", onDelete: "CASCADE" }],
  },
  workflow_step_logs: {
    columns: [
      col("id", "INTEGER", false, 1),
      col("run_id", "TEXT", true),
      col("node_id", "TEXT", true),
      col("node_type", "TEXT", true),
      col("status", "TEXT", true),
      col("output", "TEXT", true, 0, "''"),
      col("duration_ms", "INTEGER", true, 0, "0"),
      col("created_at", "TEXT", true),
    ],
    checkFragments: ["check(duration_ms>=0)"],
    foreignKeys: [{ from: "run_id", table: "workflow_runs", to: "run_id", onDelete: "CASCADE" }],
  },
  gui_audit_events: {
    columns: [
      col("id", "INTEGER", false, 1),
      col("run_id", "TEXT", true),
      col("mode", "TEXT", true),
      col("process_name", "TEXT", true),
      col("window_title", "TEXT", true, 0, "''"),
      col("action_json", "TEXT", true, 0, "'{}'"),
      col("outcome", "TEXT", true),
      col("detail", "TEXT", false),
      col("created_at", "TEXT", true),
    ],
    checkFragments: [],
    foreignKeys: [],
  },
};

const EXPECTED_INDEXES: ExpectedIndex[] = [
  { name: "idx_workflow_runs_wf_started", table: "workflow_runs", columns: [{ name: "workflow_id", desc: false }, { name: "started_at", desc: true }] },
  { name: "idx_workflow_step_logs_run", table: "workflow_step_logs", columns: [{ name: "run_id", desc: false }, { name: "id", desc: false }] },
  { name: "idx_gui_audit_events_run", table: "gui_audit_events", columns: [{ name: "run_id", desc: false }, { name: "created_at", desc: true }] },
  { name: "idx_workflow_runs_status", table: "workflow_runs", columns: [{ name: "status", desc: false }, { name: "started_at", desc: true }] },
  { name: "idx_workflows_enabled_updated", table: "workflows", columns: [{ name: "enabled", desc: false }, { name: "updated_at", desc: true }] },
  { name: "idx_gui_audit_events_created", table: "gui_audit_events", columns: [{ name: "created_at", desc: true }, { name: "id", desc: true }] },
];

function normalizeDdl(sql: string): string {
  // Lexical normalization preserving string-literal semantics:
  // comments are stripped and code is lowercased/compacted only
  // OUTSIDE single-quoted literals, so 'QUEUED' or 'queued ' in a
  // CHECK can never masquerade as 'queued' (P0-02).
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'") {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") { j += 2; continue; }
          j += 1;
          break;
        }
        j += 1;
      }
      const literal = sql.slice(i, j);
      out += /\(|autoincrement|check/i.test(literal) ? "'_literal_'" : literal;
      i = j;
    } else if (ch === '"' || ch === "`" || ch === "[") {
      const close = ch === "[" ? "]" : ch;
      i += 1;
      while (i < sql.length && sql[i] !== close) i += 1;
      i += 1;
      out += "_ident_";
    } else if (ch === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
    } else if (ch === "-" && sql[i + 1] === "-") {
      const end = sql.indexOf("\n", i + 2);
      i = end === -1 ? sql.length : end + 1;
    } else if (/\s/.test(ch)) {
      i += 1;
    } else {
      out += ch.toLowerCase();
      i += 1;
    }
  }
  return out;
}

export interface WorkstationSchemaHealth {
  ok: boolean;
  errors: string[];
}

function hasRealAutoincrement(sql: string): boolean {
  // Single-pass lexical scan: code / quoted identifier / string /
  // comment states are mutually exclusive (P0-02).
  let code = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1] ?? "";
    if (ch === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
      code += " ";
    } else if (ch === "-" && next === "-") {
      const end = sql.indexOf("\n", i + 2);
      i = end === -1 ? sql.length : end + 1;
      code += " ";
    } else if (ch === '"' || ch === "`" || ch === "[" || ch === "'") {
      const close = ch === "[" ? "]" : ch;
      i += 1;
      while (i < sql.length) {
        if (sql[i] === close) {
          if (sql[i + 1] === close && close !== "]") { i += 2; continue; }
          i += 1;
          break;
        }
        i += 1;
      }
      code += " _quoted_ ";
    } else {
      code += ch;
      i += 1;
    }
  }
  return /(?:^|[^A-Za-z0-9_$])primary[ \t\r\n\f]+key[ \t\r\n\f]+autoincrement(?![A-Za-z0-9_$])/i.test(code);
}

export function validateWorkstationSchema(db: SyncSqlDatabase): WorkstationSchemaHealth {
  const errors: string[] = [];
  const master = db
    .prepare(
      `SELECT type, name, tbl_name, sql FROM sqlite_master
       WHERE lower(tbl_name) IN ('workflows','workflow_runs','workflow_step_logs','gui_audit_events')`
    )
    .all() as Array<{ type: string; name: string; tbl_name: string; sql: string | null }>;

  for (const table of WORKSTATION_TABLES) {
    const expected = EXPECTED_TABLES[table];
    const entry = master.find((m) => m.type === "table" && m.name === table);
    if (!entry) {
      errors.push(`missing table ${table}`);
      continue;
    }
    const ddl = normalizeDdl(entry.sql ?? "");
    for (const fragment of expected.checkFragments) {
      if (!ddl.includes(fragment)) errors.push(`${table} missing CHECK ${fragment}`);
    }
    const checkCount = (ddl.match(/check\(/g) ?? []).length;
    if (checkCount !== expected.checkFragments.length) {
      errors.push(`${table} CHECK count ${checkCount} != ${expected.checkFragments.length}`);
    }
    if (ddl.includes("unique") || ddl.includes("onconflict") || ddl.includes("generatedalways")) {
      errors.push(`${table} DDL contains forbidden UNIQUE/ON CONFLICT/GENERATED constraint`);
    }
    if (ddl.includes("collate")) {
      errors.push(`${table} DDL contains forbidden COLLATE clause`);
    }
    const pkCol = expected.columns.find((c) => c.pk === 1);
    if (pkCol && pkCol.type === "INTEGER" && !hasRealAutoincrement(entry.sql ?? "")) {
      errors.push(`${table} INTEGER primary key missing AUTOINCREMENT`);
    }
    if (pkCol && pkCol.type === "TEXT" && hasRealAutoincrement(entry.sql ?? "")) {
      errors.push(`${table} TEXT primary key must not use AUTOINCREMENT`);
    }
    // Hidden/generated columns are invisible to table_info.
    const xcolumns = db.prepare(`PRAGMA table_xinfo(${table})`).all() as Array<{
      name: string; hidden: number;
    }>;
    if (xcolumns.length !== expected.columns.length ||
      xcolumns.some((c) => Number(c.hidden) !== 0)) {
      errors.push(`${table} has hidden/generated columns`);
    }
    // Implicit indexes: only the TEXT primary key autoindex may
    // exist; any UNIQUE-origin index is heterogeneous (P0-02).
    const indexList = db.prepare(`PRAGMA index_list(${table})`).all() as Array<{
      name: string; unique: number; origin: string; partial: number;
    }>;
    const pkColumn = expected.columns.find((c) => c.pk === 1);
    for (const idx of indexList) {
      if (idx.origin === "u") {
        errors.push(`${table} has unexpected UNIQUE constraint index ${idx.name}`);
      } else if (idx.origin === "pk") {
        const cols = (db.prepare(`PRAGMA index_xinfo(${idx.name})`).all() as Array<{
          name: string | null; key: number; coll: string;
        }>).filter((x) => Number(x.key) === 1);
        if (cols.some((c) => String(c.coll ?? "BINARY").toUpperCase() !== "BINARY")) {
          errors.push(`${table} primary-key autoindex uses non-BINARY collation`);
        }
        if (!pkColumn || pkColumn.type !== "TEXT" || cols.length !== 1 || cols[0].name !== pkColumn.name) {
          errors.push(`${table} primary-key autoindex ${idx.name} is heterogeneous`);
        }
      } else if (idx.origin !== "c") {
        errors.push(`${table} index ${idx.name} has unknown origin ${idx.origin}`);
      }
      if (Number(idx.partial) !== 0) {
        errors.push(`${table} index ${idx.name} must not be partial`);
      }
    }
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
      name: string; type: string; notnull: number; dflt_value: string | null; pk: number;
    }>;
    if (columns.length !== expected.columns.length) {
      errors.push(`${table} column count ${columns.length} != ${expected.columns.length}`);
    }
    expected.columns.forEach((exp, i) => {
      const actual = columns[i];
      if (!actual) return;
      if (actual.name !== exp.name) errors.push(`${table} column[${i}] ${actual.name} != ${exp.name}`);
      if ((actual.type ?? "").toUpperCase() !== exp.type) errors.push(`${table}.${exp.name} type ${actual.type} != ${exp.type}`);
      if (Boolean(actual.notnull) !== exp.notNull) errors.push(`${table}.${exp.name} notnull mismatch`);
      if (Number(actual.pk) !== exp.pk) errors.push(`${table}.${exp.name} pk mismatch`);
      const actualDflt = actual.dflt_value === null ? null : String(actual.dflt_value).trim();
      if (actualDflt !== exp.dflt) errors.push(`${table}.${exp.name} default ${actualDflt} != ${exp.dflt}`);
    });
    const fks = db.prepare(`PRAGMA foreign_key_list(${table})`).all() as Array<{
      table: string; from: string; to: string; on_delete: string; on_update: string;
    }>;
    if (fks.length !== expected.foreignKeys.length) {
      errors.push(`${table} foreign key count ${fks.length} != ${expected.foreignKeys.length}`);
    }
    for (const exp of expected.foreignKeys) {
      const match = fks.find((fk) => fk.from === exp.from);
      if (!match || match.table !== exp.table || match.to !== exp.to ||
        String(match.on_delete).toUpperCase() !== exp.onDelete ||
        String(match.on_update).toUpperCase() !== "NO ACTION") {
        errors.push(`${table}.${exp.from} foreign key mismatch`);
      }
    }
    const triggers = master.filter((m) => m.type === "trigger" && m.tbl_name.toLowerCase() === table);
    if (triggers.length > 0) errors.push(`${table} has unexpected triggers: ${triggers.map((t) => t.name).join(",")}`);
  }

  const indexEntries = master.filter((m) => m.type === "index" && !m.name.startsWith("sqlite_autoindex"));
  for (const exp of EXPECTED_INDEXES) {
    const entry = indexEntries.find((m) => m.name === exp.name);
    if (!entry) {
      errors.push(`missing index ${exp.name}`);
      continue;
    }
    if (entry.tbl_name !== exp.table) errors.push(`index ${exp.name} belongs to ${entry.tbl_name} != ${exp.table}`);
    const list = db.prepare(`PRAGMA index_list(${exp.table})`).all() as Array<{ name: string; unique: number; partial: number; origin: string }>;
    const listed = list.find((i) => i.name === exp.name);
    if (!listed) {
      errors.push(`index ${exp.name} not listed on ${exp.table}`);
      continue;
    }
    if (Number(listed.unique) !== 0) errors.push(`index ${exp.name} must not be unique`);
    if (Number(listed.partial) !== 0) errors.push(`index ${exp.name} must not be partial`);
    if (listed.origin !== "c") errors.push(`index ${exp.name} origin must be explicit CREATE INDEX`);
    const xinfo = (db.prepare(`PRAGMA index_xinfo(${exp.name})`).all() as Array<{
      seqno: number; name: string | null; desc: number; key: number; coll: string;
    }>).filter((x) => Number(x.key) === 1).sort((a, b) => a.seqno - b.seqno);
    if (xinfo.some((c) => String(c.coll ?? "BINARY").toUpperCase() !== "BINARY")) {
      errors.push(`index ${exp.name} uses non-BINARY collation`);
    }
    if (xinfo.length !== exp.columns.length) {
      errors.push(`index ${exp.name} column count mismatch`);
      continue;
    }
    exp.columns.forEach((expCol, i) => {
      const actual = xinfo[i];
      if (actual.name !== expCol.name || Boolean(actual.desc) !== expCol.desc) {
        errors.push(`index ${exp.name} column[${i}] mismatch`);
      }
    });
  }
  for (const entry of indexEntries) {
    if (!EXPECTED_INDEXES.some((exp) => exp.name === entry.name)) {
      errors.push(`unexpected index ${entry.name} on ${entry.tbl_name}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Create (if absent) and structurally validate the four tables.
 * Caller owns backup/ledger/transaction; a validation failure throws
 * so the caller's transaction rolls back. Pre-existing heterogeneous
 * tables are never dropped or altered.
 */
export function runWorkstationMigrations(db: SyncSqlDatabase): void {
  const fk = db.prepare("PRAGMA foreign_keys").get() as Record<string, unknown> | undefined;
  const fkValue = fk ? Number(Object.values(fk)[0]) : 0;
  if (fkValue !== 1) {
    throw new WorkstationError("WORKSTATION_FK_OFF", "foreign_keys pragma is not ON on this connection");
  }
  db.exec(WORKSTATION_MIGRATION_SQL);
  const health = validateWorkstationSchema(db);
  if (!health.ok) {
    throw new WorkstationError(
      "WORKSTATION_SCHEMA_MISMATCH",
      `workstation schema validation failed: ${health.errors.join("; ")}`
    );
  }
}

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------

const RUN_STATUSES: WorkflowRunStatus[] = [
  "queued", "running", "awaiting_approval", "completed", "failed", "aborted",
];
const TERMINAL_STATUSES = new Set<WorkflowRunStatus>(["completed", "failed", "aborted"]);
const ALLOWED_TRANSITIONS: Record<WorkflowRunStatus, WorkflowRunStatus[]> = {
  queued: ["queued", "running", "awaiting_approval", "failed", "aborted"],
  running: ["running", "awaiting_approval", "completed", "failed", "aborted"],
  awaiting_approval: ["awaiting_approval", "running", "failed", "aborted"],
  completed: ["completed"],
  failed: ["failed"],
  aborted: ["aborted"],
};

interface WorkflowRow {
  id: string; name: string; description: string; enabled: number;
  workspace_root: string; output_subdir: string; default_model_tier: string;
  trust_mode: string; definition_json: string; created_at: string; updated_at: string;
}
interface RunRow {
  run_id: string; workflow_id: string; trigger_source: string; status: string;
  started_at: string; finished_at: string | null; summary: string | null;
  artifacts_json: string; error: string | null;
}

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit === undefined) return fallback;
  if (!Number.isInteger(limit) || limit < 1) fail("limit must be a positive integer");
  return Math.min(limit, max);
}

export class WorkstationRepository {
  constructor(private readonly db: SyncSqlDatabase) {}

  private withTransaction<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn();
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const result = fn();
      this.db.exec("COMMIT;");
      return result;
    } catch (err) {
      try { this.db.exec("ROLLBACK;"); } catch { /* already rolled back */ }
      throw err;
    }
  }

  private rowToWorkflow(row: WorkflowRow): WorkflowDefinition {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.definition_json);
    } catch {
      throw new WorkstationError("WORKSTATION_DATA_CORRUPT", `workflow ${row.id} definition_json is not valid JSON`);
    }
    let wf: WorkflowDefinition;
    try {
      wf = validateWorkflowDefinition(parsed);
    } catch (err) {
      throw new WorkstationError(
        "WORKSTATION_DATA_CORRUPT",
        `workflow ${row.id} definition failed validation: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    const consistent =
      wf.id === row.id &&
      wf.name === row.name &&
      wf.description === row.description &&
      wf.enabled === (row.enabled === 1) &&
      wf.workspaceRoot === row.workspace_root &&
      wf.outputSubdir === row.output_subdir &&
      wf.defaultModelTier === row.default_model_tier &&
      wf.trustMode === row.trust_mode &&
      wf.createdAt === row.created_at &&
      wf.updatedAt === row.updated_at;
    if (!consistent) {
      throw new WorkstationError("WORKSTATION_DATA_CORRUPT", `workflow ${row.id} columns diverge from definition_json`);
    }
    return wf;
  }

  private getWorkflowRow(id: string): WorkflowRow | null {
    const row = this.db.prepare("SELECT * FROM workflows WHERE id = ?").get(id) as WorkflowRow | undefined;
    return row ?? null;
  }

  /**
   * Insert or CAS-update a workflow. Updates require expectedUpdatedAt
   * to match the stored updated_at and a strictly newer updatedAt, so
   * equal-timestamp or stale-object writes cannot silently overwrite.
   */
  upsertWorkflow(
    input: WorkflowDefinition,
    opts: { expectedUpdatedAt?: string | null } = {}
  ): WorkflowDefinition {
    const wf = validateWorkflowDefinition(input);
    return this.withTransaction(() => {
      const existing = this.getWorkflowRow(wf.id);
      if (!existing) {
        if (opts.expectedUpdatedAt !== undefined && opts.expectedUpdatedAt !== null) {
          throw new WorkstationError("WORKSTATION_STALE_WRITE", `workflow ${wf.id} does not exist for CAS update`);
        }
        this.db.prepare(
          `INSERT INTO workflows (
            id, name, description, enabled, workspace_root, output_subdir,
            default_model_tier, trust_mode, definition_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          wf.id, wf.name, wf.description, wf.enabled ? 1 : 0, wf.workspaceRoot,
          wf.outputSubdir, wf.defaultModelTier, wf.trustMode,
          JSON.stringify(wf), wf.createdAt, wf.updatedAt
        );
        return wf;
      }
      this.rowToWorkflow(existing); // stored state must be consistent before update
      if (opts.expectedUpdatedAt !== existing.updated_at) {
        throw new WorkstationError(
          "WORKSTATION_STALE_WRITE",
          `workflow ${wf.id} expectedUpdatedAt does not match stored updated_at`
        );
      }
      if (wf.updatedAt <= existing.updated_at) {
        throw new WorkstationError("WORKSTATION_STALE_WRITE", `workflow ${wf.id} updatedAt is not newer than stored`);
      }
      const stored = validateWorkflowDefinition({ ...wf, createdAt: existing.created_at });
      const result = this.db.prepare(
        `UPDATE workflows SET
          name = ?, description = ?, enabled = ?, workspace_root = ?, output_subdir = ?,
          default_model_tier = ?, trust_mode = ?, definition_json = ?, updated_at = ?
         WHERE id = ? AND updated_at = ?`
      ).run(
        stored.name, stored.description, stored.enabled ? 1 : 0, stored.workspaceRoot,
        stored.outputSubdir, stored.defaultModelTier, stored.trustMode,
        JSON.stringify(stored), stored.updatedAt, stored.id, existing.updated_at
      );
      if (Number(result.changes ?? 0) !== 1) {
        throw new WorkstationError("WORKSTATION_STALE_WRITE", `workflow ${wf.id} CAS update lost a race`);
      }
      return stored;
    });
  }

  getWorkflowById(id: string): WorkflowDefinition | null {
    if (!isValidWorkstationId(id)) fail("workflow id has an invalid format");
    const row = this.getWorkflowRow(id);
    return row ? this.rowToWorkflow(row) : null;
  }

  listWorkflows(limit?: number): WorkflowDefinition[] {
    const rows = this.db
      .prepare("SELECT * FROM workflows ORDER BY updated_at DESC, id ASC LIMIT ?")
      .all(clampLimit(limit, 500, 1000)) as WorkflowRow[];
    return rows.map((row) => this.rowToWorkflow(row));
  }

  listEnabledWorkflows(limit?: number): WorkflowDefinition[] {
    const rows = this.db
      .prepare("SELECT * FROM workflows WHERE enabled = 1 ORDER BY updated_at DESC, id ASC LIMIT ?")
      .all(clampLimit(limit, 500, 1000)) as WorkflowRow[];
    return rows.map((row) => this.rowToWorkflow(row));
  }

  setWorkflowEnabled(
    id: string,
    enabled: boolean,
    expectedUpdatedAt: string,
    nowIso: string = new Date().toISOString()
  ): WorkflowDefinition {
    if (!isValidWorkstationId(id)) fail("workflow id has an invalid format");
    if (typeof enabled !== "boolean") fail("enabled must be a boolean");
    if (!isCanonicalIso(nowIso)) fail("nowIso must be canonical UTC ISO");
    return this.withTransaction(() => {
      const existing = this.getWorkflowRow(id);
      if (!existing) throw new WorkstationError("WORKSTATION_NOT_FOUND", `workflow ${id} not found`);
      if (expectedUpdatedAt !== existing.updated_at) {
        throw new WorkstationError("WORKSTATION_STALE_WRITE", `workflow ${id} CAS mismatch`);
      }
      const wf = this.rowToWorkflow(existing);
      const nextUpdated = nowIso > existing.updated_at
        ? nowIso
        : new Date(Date.parse(existing.updated_at) + 1).toISOString();
      const stored = validateWorkflowDefinition({ ...wf, enabled, updatedAt: nextUpdated });
      const result = this.db.prepare(
        "UPDATE workflows SET enabled = ?, definition_json = ?, updated_at = ? WHERE id = ? AND updated_at = ?"
      ).run(enabled ? 1 : 0, JSON.stringify(stored), nextUpdated, id, existing.updated_at);
      if (Number(result.changes ?? 0) !== 1) {
        throw new WorkstationError("WORKSTATION_STALE_WRITE", `workflow ${id} CAS update lost a race`);
      }
      return stored;
    });
  }

  /** Refuses to delete a workflow with non-terminal runs (P0-12). */
  deleteWorkflow(id: string): boolean {
    if (!isValidWorkstationId(id)) fail("workflow id has an invalid format");
    return this.withTransaction(() => {
      const active = this.db.prepare(
        `SELECT COUNT(*) AS n FROM workflow_runs
         WHERE workflow_id = ? AND status IN ('queued','running','awaiting_approval')`
      ).get(id) as { n: number };
      if (Number(active.n) > 0) {
        throw new WorkstationError("WORKSTATION_ACTIVE_RUNS", `workflow ${id} has non-terminal runs`);
      }
      const result = this.db.prepare("DELETE FROM workflows WHERE id = ?").run(id);
      return Number(result.changes ?? 0) === 1;
    });
  }

  private normalizeRun(input: WorkflowRunRecord): Required<Omit<WorkflowRunRecord, "finishedAt" | "summary" | "error">> & {
    finishedAt: string | null; summary: string | null; error: string | null;
  } {
    const run = assertPlainObject(input, "run") as unknown as WorkflowRunRecord;
    if (!ID_RE.test(assertBoundedString(run.runId, "run.runId", 80))) fail("run.runId has an invalid format");
    if (!ID_RE.test(assertBoundedString(run.workflowId, "run.workflowId", 80))) fail("run.workflowId has an invalid format");
    assertBoundedString(run.triggerSource, "run.triggerSource", 100);
    if (!RUN_STATUSES.includes(run.status)) fail("run.status is invalid");
    if (!isCanonicalIso(run.startedAt)) fail("run.startedAt must be canonical UTC ISO");
    const terminal = TERMINAL_STATUSES.has(run.status);
    let finishedAt: string | null = null;
    if (run.finishedAt !== undefined && run.finishedAt !== null) {
      if (!isCanonicalIso(run.finishedAt)) fail("run.finishedAt must be canonical UTC ISO");
      finishedAt = run.finishedAt;
    }
    if (terminal && !finishedAt) {
      const now = new Date().toISOString();
      finishedAt = now < run.startedAt ? run.startedAt : now;
    }
    if (!terminal && finishedAt) fail("non-terminal run must not have finishedAt");
    if (finishedAt && finishedAt < run.startedAt) fail("run.finishedAt precedes startedAt");
    return {
      runId: run.runId,
      workflowId: run.workflowId,
      triggerSource: run.triggerSource,
      status: run.status,
      startedAt: run.startedAt,
      finishedAt,
      summary: run.summary === undefined || run.summary === null ? null : capRedactedText(String(run.summary), 4000),
      artifacts: validateArtifacts(run.artifacts ?? []),
      error: run.error === undefined || run.error === null ? null : capRedactedText(String(run.error), 2000),
    };
  }

  private rowToRun(row: RunRow): WorkflowRunRecord {
    if (!RUN_STATUSES.includes(row.status as WorkflowRunStatus)) {
      throw new WorkstationError("WORKSTATION_DATA_CORRUPT", `run ${row.run_id} has invalid status ${row.status}`);
    }
    if (!isValidWorkstationId(row.run_id) || !isValidWorkstationId(row.workflow_id) ||
      typeof row.trigger_source !== "string" || !row.trigger_source.trim() ||
      row.trigger_source.length > 100 || row.trigger_source.includes("\0") ||
      (row.summary !== null && (typeof row.summary !== "string" || row.summary.length > 4000)) ||
      (row.error !== null && (typeof row.error !== "string" || row.error.length > 2000)) ||
      !isCanonicalIso(row.started_at) ||
      (row.finished_at !== null && !isCanonicalIso(row.finished_at))) {
      throw new WorkstationError("WORKSTATION_DATA_CORRUPT", `run ${row.run_id} identity/timestamps are corrupt`);
    }
    const terminal = TERMINAL_STATUSES.has(row.status as WorkflowRunStatus);
    if (terminal && !row.finished_at) {
      throw new WorkstationError("WORKSTATION_DATA_CORRUPT", `terminal run ${row.run_id} missing finished_at`);
    }
    if (!terminal && row.finished_at) {
      throw new WorkstationError("WORKSTATION_DATA_CORRUPT", `non-terminal run ${row.run_id} has finished_at`);
    }
    if (row.finished_at && row.finished_at < row.started_at) {
      throw new WorkstationError("WORKSTATION_DATA_CORRUPT", `run ${row.run_id} finished before it started`);
    }
    let artifacts: ProducedArtifact[];
    try {
      artifacts = validateArtifacts(JSON.parse(row.artifacts_json));
    } catch {
      throw new WorkstationError("WORKSTATION_DATA_CORRUPT", `run ${row.run_id} artifacts_json is corrupt`);
    }
    return {
      runId: row.run_id,
      workflowId: row.workflow_id,
      triggerSource: row.trigger_source,
      status: row.status as WorkflowRunStatus,
      startedAt: row.started_at,
      ...(row.finished_at ? { finishedAt: row.finished_at } : {}),
      ...(row.summary !== null ? { summary: row.summary } : {}),
      artifacts,
      ...(row.error !== null ? { error: row.error } : {}),
    };
  }

  private getRunRow(runId: string): RunRow | null {
    const row = this.db.prepare("SELECT * FROM workflow_runs WHERE run_id = ?").get(runId) as RunRow | undefined;
    return row ?? null;
  }

  /**
   * Create (queued only) or transition a run under the state guard.
   * Identity fields are immutable; terminal re-saves must be
   * content-identical after normalization.
   */
  saveRun(input: WorkflowRunRecord): WorkflowRunRecord {
    const run = this.normalizeRun(input);
    return this.withTransaction(() => {
      const existing = this.getRunRow(run.runId);
      if (!existing) {
        if (run.status !== "queued") {
          throw new WorkstationError("WORKSTATION_RUN_STATE", "new workflow runs must be created as queued");
        }
        this.db.prepare(
          `INSERT INTO workflow_runs (
            run_id, workflow_id, trigger_source, status, started_at, finished_at, summary, artifacts_json, error
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          run.runId, run.workflowId, run.triggerSource, run.status, run.startedAt,
          run.finishedAt, run.summary, JSON.stringify(run.artifacts), run.error
        );
        return this.rowToRun(this.getRunRow(run.runId) as RunRow);
      }
      if (existing.workflow_id !== run.workflowId ||
        existing.trigger_source !== run.triggerSource ||
        existing.started_at !== run.startedAt) {
        throw new WorkstationError("WORKSTATION_RUN_IDENTITY", `run ${run.runId} identity fields are immutable`);
      }
      const from = existing.status as WorkflowRunStatus;
      if (!ALLOWED_TRANSITIONS[from].includes(run.status)) {
        throw new WorkstationError("WORKSTATION_RUN_STATE", `run ${run.runId} cannot transition ${from} -> ${run.status}`);
      }
      if (TERMINAL_STATUSES.has(from)) {
        const identical =
          existing.finished_at === run.finishedAt &&
          existing.summary === run.summary &&
          existing.error === run.error &&
          existing.artifacts_json === JSON.stringify(run.artifacts);
        if (!identical) {
          throw new WorkstationError("WORKSTATION_RUN_STATE", `terminal run ${run.runId} content is immutable`);
        }
        return this.rowToRun(existing);
      }
      const result = this.db.prepare(
        `UPDATE workflow_runs SET status = ?, finished_at = ?, summary = ?, artifacts_json = ?, error = ?
         WHERE run_id = ? AND status = ?`
      ).run(
        run.status, run.finishedAt, run.summary, JSON.stringify(run.artifacts), run.error,
        run.runId, from
      );
      if (Number(result.changes ?? 0) !== 1) {
        throw new WorkstationError("WORKSTATION_RUN_STATE", `run ${run.runId} transition lost a race`);
      }
      return this.rowToRun(this.getRunRow(run.runId) as RunRow);
    });
  }

  /** Atomic queued -> running claim; exactly one caller wins (P0-12). */
  claimRun(runId: string, workflowId: string): WorkflowRunRecord {
    if (!isValidWorkstationId(runId) || !isValidWorkstationId(workflowId)) fail("run/workflow id has an invalid format");
    return this.withTransaction(() => {
      const existing = this.getRunRow(runId);
      if (!existing) throw new WorkstationError("WORKSTATION_NOT_FOUND", `run ${runId} not found`);
      if (existing.workflow_id !== workflowId) {
        throw new WorkstationError("WORKSTATION_RUN_IDENTITY", `run ${runId} does not belong to workflow ${workflowId}`);
      }
      const result = this.db.prepare(
        "UPDATE workflow_runs SET status = 'running' WHERE run_id = ? AND workflow_id = ? AND status = 'queued'"
      ).run(runId, workflowId);
      if (Number(result.changes ?? 0) !== 1) {
        throw new WorkstationError(
          "WORKSTATION_RUN_STATE",
          `run ${runId} is not claimable (status ${existing.status})`
        );
      }
      return this.rowToRun(this.getRunRow(runId) as RunRow);
    });
  }

  /**
   * Atomic claim with eligibility re-verification inside the same
   * transaction (P0-10): workflow must still exist, be enabled, and
   * match the definition version + workspace binding the caller
   * validated. Eligibility drift rejects and retains queued.
   */
  claimWorkflowRun(input: {
    runId: string;
    workflowId: string;
    expectedWorkflowUpdatedAt: string;
    expectedWorkspaceRoot: string;
  }): WorkflowRunRecord {
    const claimRunId = input?.runId;
    const claimWorkflowId = input?.workflowId;
    const claimExpectedUpdatedAt = input?.expectedWorkflowUpdatedAt;
    const claimExpectedRoot = input?.expectedWorkspaceRoot;
    if (!isValidWorkstationId(claimRunId) || !isValidWorkstationId(claimWorkflowId)) {
      fail("claim run/workflow id has an invalid format");
    }
    return this.withTransaction(() => {
      const workflowRow = this.getWorkflowRow(claimWorkflowId);
      if (!workflowRow) {
        throw new WorkstationError("WORKSTATION_NOT_FOUND", `workflow ${claimWorkflowId} not found`);
      }
      const workflow = this.rowToWorkflow(workflowRow);
      if (!workflow.enabled) {
        throw new WorkstationError("WORKSTATION_DISABLED", `workflow ${claimWorkflowId} is disabled`);
      }
      if (workflow.updatedAt !== claimExpectedUpdatedAt ||
        workflow.workspaceRoot !== claimExpectedRoot) {
        throw new WorkstationError(
          "WORKSTATION_CLAIM_STALE",
          `workflow ${claimWorkflowId} changed since validation; claim refused, run stays queued`
        );
      }
      return this.claimRun(claimRunId, claimWorkflowId);
    });
  }

  /** Controlled closeout for a never-claimed queued run (P1-08). */
  closeQueuedRun(runId: string, workflowId: string, reason: string): WorkflowRunRecord {
    if (!isValidWorkstationId(runId) || !isValidWorkstationId(workflowId)) {
      fail("run/workflow id has an invalid format");
    }
    return this.withTransaction(() => {
      const existing = this.getRunRow(runId);
      if (!existing) throw new WorkstationError("WORKSTATION_NOT_FOUND", `run ${runId} not found`);
      if (existing.workflow_id !== workflowId) {
        throw new WorkstationError("WORKSTATION_RUN_IDENTITY", `run ${runId} does not belong to workflow ${workflowId}`);
      }
      const now = new Date().toISOString();
      const finishedAt = now >= existing.started_at ? now : existing.started_at;
      const result = this.db.prepare(
        `UPDATE workflow_runs SET status = 'aborted', finished_at = ?, error = ?
         WHERE run_id = ? AND workflow_id = ? AND status = 'queued'`
      ).run(finishedAt, capRedactedText(String(reason ?? "cancelled before claim"), 2000), runId, workflowId);
      if (Number(result.changes ?? 0) !== 1) {
        throw new WorkstationError(
          "WORKSTATION_RUN_STATE",
          `run ${runId} is not queued (status ${existing.status}); closeout refused`
        );
      }
      return this.rowToRun(this.getRunRow(runId) as RunRow);
    });
  }

  getRun(runId: string): WorkflowRunRecord | null {
    if (!isValidWorkstationId(runId)) fail("run id has an invalid format");
    const row = this.getRunRow(runId);
    return row ? this.rowToRun(row) : null;
  }

  listRuns(workflowId: string, limit?: number): WorkflowRunRecord[] {
    if (!isValidWorkstationId(workflowId)) fail("workflow id has an invalid format");
    const rows = this.db.prepare(
      "SELECT * FROM workflow_runs WHERE workflow_id = ? ORDER BY started_at DESC, run_id ASC LIMIT ?"
    ).all(workflowId, clampLimit(limit, 100, 500)) as RunRow[];
    return rows.map((row) => this.rowToRun(row));
  }

  appendStepLog(entry: {
    runId: string;
    nodeId: string;
    nodeType: string;
    status: string;
    output: string;
    durationMs: number;
  }): void {
    if (!ID_RE.test(assertBoundedString(entry.runId, "stepLog.runId", 80))) fail("stepLog.runId has an invalid format");
    if (!isValidWorkstationId(entry.nodeId)) fail("stepLog.nodeId has an invalid format");
    assertBoundedString(entry.nodeType, "stepLog.nodeType", 100);
    assertBoundedString(entry.status, "stepLog.status", 50);
    if (!Number.isFinite(entry.durationMs) || entry.durationMs < 0) fail("stepLog.durationMs is invalid");
    const durationMs = Math.min(Math.floor(entry.durationMs), 86_400_000);
    const rawOutput = String(entry.output ?? "");
    let storedOutput: string;
    try {
      const parsed: unknown = JSON.parse(rawOutput);
      storedOutput = parsed && typeof parsed === "object"
        ? serializeRedactedJson(parsed, 8000)
        : capRedactedText(rawOutput, 8000);
    } catch {
      storedOutput = capRedactedText(rawOutput, 8000);
    }
    this.db.prepare(
      `INSERT INTO workflow_step_logs (run_id, node_id, node_type, status, output, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entry.runId, entry.nodeId, entry.nodeType, entry.status,
      storedOutput, durationMs,
      new Date().toISOString()
    );
  }

  listStepLogs(runId: string, limit?: number): Array<Record<string, unknown>> {
    if (!isValidWorkstationId(runId)) fail("run id has an invalid format");
    return this.db.prepare(
      "SELECT * FROM workflow_step_logs WHERE run_id = ? ORDER BY id ASC LIMIT ?"
    ).all(runId, clampLimit(limit, 500, 2000)) as Array<Record<string, unknown>>;
  }

  logGuiEvent(entry: {
    runId: string;
    mode: string;
    processName: string;
    windowTitle: string;
    actionJson: string;
    outcome: string;
    detail?: string;
  }): void {
    if (!ID_RE.test(assertBoundedString(entry.runId, "guiEvent.runId", 80))) fail("guiEvent.runId has an invalid format");
    assertBoundedString(entry.mode, "guiEvent.mode", 100);
    assertBoundedString(entry.processName, "guiEvent.processName", 200);
    assertBoundedString(entry.outcome, "guiEvent.outcome", 100);
    let action: unknown;
    try {
      action = JSON.parse(entry.actionJson);
    } catch {
      fail("guiEvent.actionJson must be valid JSON");
    }
    if (!action || typeof action !== "object" || Array.isArray(action)) {
      fail("guiEvent.actionJson must encode a JSON object");
    }
    this.db.prepare(
      `INSERT INTO gui_audit_events (run_id, mode, process_name, window_title, action_json, outcome, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entry.runId, entry.mode, entry.processName,
      capRedactedText(String(entry.windowTitle ?? ""), 500),
      serializeRedactedJson(action, 8000),
      entry.outcome,
      entry.detail === undefined ? null : capRedactedText(String(entry.detail), 2000),
      new Date().toISOString()
    );
  }

  listGuiEvents(runId: string, limit?: number): Array<Record<string, unknown>> {
    if (!isValidWorkstationId(runId)) fail("run id has an invalid format");
    return this.db.prepare(
      "SELECT * FROM gui_audit_events WHERE run_id = ? ORDER BY created_at DESC, id DESC LIMIT ?"
    ).all(runId, clampLimit(limit, 200, 1000)) as Array<Record<string, unknown>>;
  }

  /**
   * Startup recovery: non-terminal runs from a previous process are
   * aborted, never completed, and never auto-retried (P0-15).
   * Idempotent; terminal rows untouched.
   */
  recoverInterruptedWorkflowRuns(nowIso: string = new Date().toISOString()): number {
    if (!isCanonicalIso(nowIso)) fail("nowIso must be canonical UTC ISO");
    const result = this.db.prepare(
      `UPDATE workflow_runs
       SET status = 'aborted',
           finished_at = CASE WHEN started_at > ? THEN started_at ELSE ? END,
           error = COALESCE(error, 'APP_INTERRUPTED: 上次应用退出时工作流尚未结束，未自动重试')
       WHERE status IN ('queued', 'running', 'awaiting_approval')`
    ).run(nowIso, nowIso);
    return Number(result.changes ?? 0);
  }
}
