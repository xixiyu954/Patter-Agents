export interface MessageSegment {
  kind: "markdown" | "code" | "openui" | "diagram";
  content: string;
  language?: string;
  closed: boolean;
  key: string;
}

export interface OpenUiDirective {
  component: string;
  props: Record<string, string>;
}

export const OPENUI_COMPONENTS: readonly string[] = Object.freeze([
  "SectionHeader",
  "MetricCard",
  "ChecklistItem",
  "ActionButton",
  // 6.2.0 celadon library names (legacy line-DSL fallback rendering;
  // the primary path is @openuidev/react-lang statement DSL).
  "ChecklistGroup",
  "DataTable",
  "FormInput",
  "FormTextarea",
  "FormSelect",
  "ProgressBar",
  "StatusBadge",
  "BarChart",
  "LineChart",
  "FlexLayout",
  "GridLayout",
]);

export interface OpenUiAction {
  actionId: string;
  type: string;
  payload: Record<string, string>;
}

export const OPENUI_ACTION_TYPES: readonly string[] = Object.freeze([
  "trigger_workflow",
  "abort_fleet",
  "emergency_stop",
  "open_studio",
  // 6.2.0: form data return to the model (no side effect, result
  // is reinjected into the next prompt; still idempotency-recorded).
  "submit_form",
]);

const MAX_PROPS = 16;
const MAX_PROP_NAME = 48;
const MAX_PROP_VALUE = 512;
const MAX_DIRECTIVE_LINE = 8_192;
const MAX_DIRECTIVES = 256;

const FORBIDDEN_PROP_NAMES = new Set<string>([
  "__proto__",
  "prototype",
  "constructor",
]);

const ACTION_TARGET = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u;

interface Fence {
  marker: "`" | "~";
  length: number;
  language: string;
  bodyStart: number;
}

interface ParsedValue {
  value: string;
  next: number;
  quoted: boolean;
}

/**
 * 两个独立 32 位累加器组成稳定的非随机标识。
 * 仅用于渲染键和幂等关联，不承担鉴权职责。
 */
function stableHash(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;

  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
    second ^= second >>> 13;
  }

  return (first >>> 0).toString(16).padStart(8, "0") +
    (second >>> 0).toString(16).padStart(8, "0");
}

function readFenceOpening(line: string, bodyStart: number): Fence | null {
  const match = /^ {0,3}(`{3,}|~{3,})([^\r\n]*)$/u.exec(line);
  if (!match) return null;

  const markers = match[1]!;
  const info = match[2]!.trim();

  if (markers[0] === "`" && info.includes("`")) {
    return null;
  }

  const language = info.split(/\s+/u, 1)[0]?.toLowerCase() ?? "";

  return {
    marker: markers[0] === "`" ? "`" : "~",
    length: markers.length,
    language,
    bodyStart,
  };
}

function isFenceClosing(line: string, fence: Fence): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line);
  if (!match) return false;
  const markers = match[1]!;
  return markers[0] === fence.marker && markers.length >= fence.length;
}

function fenceKind(language: string): MessageSegment["kind"] {
  if (language === "openui") return "openui";
  if (language === "diagram") return "diagram";
  return "code";
}

/**
 * 唯一消息分段管线。围栏正文保留原始换行，代码块内不递归识别指令。
 * 不缓存消息、不调用渲染器，也不派发任何动作。
 */
export function segmentMessage(content: string): MessageSegment[] {
  if (typeof content !== "string" || content.length === 0) return [];

  const result: MessageSegment[] = [];
  let fence: Fence | null = null;
  let markdownStart = 0;
  let offset = 0;

  const push = (
    kind: MessageSegment["kind"],
    body: string,
    closed: boolean,
    language?: string,
  ): void => {
    const ordinal = result.length;
    const key = `${ordinal}:${kind}:${stableHash(
      `${language ?? ""}\u0000${body}`,
    )}`;

    const segment: MessageSegment = {
      kind,
      content: body,
      closed,
      key,
    };

    if (language) segment.language = language;
    result.push(segment);
  };

  while (offset < content.length) {
    const lineStart = offset;
    let lineEnd = offset;

    while (
      lineEnd < content.length &&
      content[lineEnd] !== "\n" &&
      content[lineEnd] !== "\r"
    ) {
      lineEnd += 1;
    }

    const line = content.slice(lineStart, lineEnd);

    if (
      content[lineEnd] === "\r" &&
      content[lineEnd + 1] === "\n"
    ) {
      offset = lineEnd + 2;
    } else if (lineEnd < content.length) {
      offset = lineEnd + 1;
    } else {
      offset = lineEnd;
    }

    if (fence !== null) {
      if (isFenceClosing(line, fence)) {
        push(
          fenceKind(fence.language),
          content.slice(fence.bodyStart, lineStart),
          true,
          fence.language,
        );
        fence = null;
        markdownStart = offset;
      }
      continue;
    }

    const opening = readFenceOpening(line, offset);
    if (!opening) continue;

    if (lineStart > markdownStart) {
      push("markdown", content.slice(markdownStart, lineStart), true);
    }

    fence = opening;
  }

  if (fence !== null) {
    push(
      fenceKind(fence.language),
      content.slice(fence.bodyStart),
      false,
      fence.language,
    );
  } else if (markdownStart < content.length) {
    push("markdown", content.slice(markdownStart), true);
  }

  return result;
}

function skipSpace(value: string, start: number): number {
  let index = start;
  while (index < value.length && /[ \t]/u.test(value[index]!)) {
    index += 1;
  }
  return index;
}

function parseValue(line: string, start: number): ParsedValue | null {
  const first = line[start];
  if (first === undefined) return null;

  if (first !== '"' && first !== "'") {
    const match = /^[A-Za-z0-9_./:+%#-]+/u.exec(line.slice(start));
    if (!match || match[0].length > MAX_PROP_VALUE) return null;

    return {
      value: match[0],
      next: start + match[0].length,
      quoted: false,
    };
  }

  const quote = first;
  let value = "";
  let index = start + 1;

  while (index < line.length) {
    const character = line[index++]!;

    if (character === quote) {
      return { value, next: index, quoted: true };
    }

    if (character === "\\") {
      const escaped = line[index++];
      if (escaped === undefined) return null;

      switch (escaped) {
        case '"':
        case "'":
        case "\\":
        case "/":
          value += escaped;
          break;
        case "n":
          value += "\n";
          break;
        case "r":
          value += "\r";
          break;
        case "t":
          value += "\t";
          break;
        default:
          return null;
      }
    } else {
      if (character.charCodeAt(0) < 0x20) return null;
      value += character;
    }

    if (value.length > MAX_PROP_VALUE) return null;
  }

  return null;
}

function parseDirectiveLine(
  rawLine: string,
  terminated: boolean,
): OpenUiDirective | null {
  if (rawLine.length > MAX_DIRECTIVE_LINE) return null;

  let line = rawLine.trim();
  if (!line) return null;

  let explicitEnd = false;
  const xmlForm = line.startsWith("<");

  if (xmlForm) {
    if (!line.endsWith(">")) return null;
    line = line.slice(1, -1).trim();

    if (line.endsWith("/")) {
      line = line.slice(0, -1).trimEnd();
    }

    explicitEnd = true;
  }

  const match = /^([A-Za-z][A-Za-z0-9_]*)(?=$|[\s:(])/u.exec(line);
  if (!match) return null;

  const component = match[1]!;
  if (!OPENUI_COMPONENTS.includes(component)) return null;

  line = line.slice(match[0].length).trim();
  if (line.startsWith(":")) {
    line = line.slice(1).trimStart();
  }

  if (line.startsWith("(")) {
    if (xmlForm || !line.endsWith(")")) return null;
    line = line.slice(1, -1).trim();
    explicitEnd = true;
  }

  const props: Record<string, string> = {};
  let count = 0;
  let cursor = 0;
  let lastValueQuoted = false;

  while (cursor < line.length) {
    const keyMatch = /^[A-Za-z_][A-Za-z0-9_-]*/u.exec(line.slice(cursor));
    if (!keyMatch) return null;

    const key = keyMatch[0];
    if (
      key.length > MAX_PROP_NAME ||
      FORBIDDEN_PROP_NAMES.has(key) ||
      Object.prototype.hasOwnProperty.call(props, key)
    ) {
      return null;
    }

    cursor += key.length;
    cursor = skipSpace(line, cursor);

    if (line[cursor] !== "=") return null;
    cursor = skipSpace(line, cursor + 1);

    const parsed = parseValue(line, cursor);
    if (!parsed) return null;

    count += 1;
    if (count > MAX_PROPS) return null;

    props[key] = parsed.value;
    lastValueQuoted = parsed.quoted;
    cursor = parsed.next;

    if (cursor === line.length) break;

    const next = skipSpace(line, cursor);
    const hasSpace = next > cursor;
    cursor = next;

    if (line[cursor] === ",") {
      cursor = skipSpace(line, cursor + 1);
      if (cursor === line.length) return null;
    } else if (!hasSpace) {
      return null;
    }
  }

  if (count === 0) return null;

  // EOF 仅接受语法已显式完成的行，裸值尾部等待下一次增量或换行。
  if (!terminated && !explicitEnd && !lastValueQuoted) {
    return null;
  }

  return { component, props };
}

/**
 * 支持 Component key="value"、Component(...) 和 <Component ... />。
 * 整行原子解析：缺失引号、残缺属性、超限或未知组件均不产生半条指令。
 */
export function parseOpenUiStream(dslText: string): OpenUiDirective[] {
  if (typeof dslText !== "string" || !dslText) return [];

  const directives: OpenUiDirective[] = [];
  let start = 0;

  for (
    let index = 0;
    index <= dslText.length && directives.length < MAX_DIRECTIVES;
    index += 1
  ) {
    const character = dslText[index];
    const eof = index === dslText.length;

    if (!eof && character !== "\r" && character !== "\n") continue;

    if (index - start <= MAX_DIRECTIVE_LINE) {
      const directive = parseDirectiveLine(
        dslText.slice(start, index),
        !eof,
      );
      if (directive) directives.push(directive);
    }

    if (character === "\r" && dslText[index + 1] === "\n") {
      index += 1;
    }

    start = index + 1;
  }

  return directives;
}

function validTarget(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ACTION_TARGET.test(value) &&
    !value.includes("..") &&
    !FORBIDDEN_PROP_NAMES.has(value)
  );
}

function ownProp(
  props: Record<string, string>,
  key: string,
): string | undefined {
  return Object.prototype.hasOwnProperty.call(props, key)
    ? props[key]
    : undefined;
}

function selectTarget(
  props: Record<string, string>,
  keys: readonly string[],
): { key: string; value: string } | null {
  const provided = keys.filter((key) => ownProp(props, key) !== undefined);
  if (provided.length !== 1) return null;

  const key = provided[0]!;
  const value = ownProp(props, key);
  if (!validTarget(value)) return null;

  return { key, value };
}

/**
 * 将白名单按钮转换为纯数据。该函数不会触发 IPC、审批或工具执行。
 * 渲染历史时不得自动调用动作派发器；主进程仍需校验来源、权限并幂等认领。
 */
export function directiveToAction(
  d: OpenUiDirective,
  segmentKey: string,
  occurrence: number,
): OpenUiAction | null {
  if (
    !d ||
    d.component !== "ActionButton" ||
    !d.props ||
    typeof d.props !== "object" ||
    Array.isArray(d.props) ||
    typeof segmentKey !== "string" ||
    !segmentKey.trim() ||
    segmentKey.length > 512 ||
    !Number.isSafeInteger(occurrence) ||
    occurrence < 0
  ) {
    return null;
  }

  const props = d.props;
  const entries = Object.entries(props);

  if (
    entries.length > MAX_PROPS ||
    entries.some(([key, value]) =>
      key.length > MAX_PROP_NAME ||
      FORBIDDEN_PROP_NAMES.has(key) ||
      typeof value !== "string" ||
      value.length > MAX_PROP_VALUE ||
      /^(?:id|actionId|channel|ipc|ipcChannel|command|tool|payload)$/iu.test(key)
    )
  ) {
    return null;
  }

  const type = ownProp(props, "action");
  if (!type || !OPENUI_ACTION_TYPES.includes(type)) return null;

  const payload: Record<string, string> = {};

  switch (type) {
    case "trigger_workflow": {
      const target = selectTarget(props, ["workflowId", "target"]);
      if (!target) return null;
      payload.workflowId = target.value;
      break;
    }

    case "abort_fleet": {
      const target = selectTarget(props, ["fleetId", "target"]);
      if (!target) return null;
      payload.fleetId = target.value;
      break;
    }

    case "emergency_stop": {
      const target = selectTarget(props, ["runId", "scope", "target"]);
      if (!target) return null;

      if (target.key === "scope") {
        if (!["current", "current_run", "all"].includes(target.value)) {
          return null;
        }
        payload.scope = target.value;
      } else {
        payload.runId = target.value;
      }
      break;
    }

    case "open_studio": {
      const target = selectTarget(props, [
        "studioId",
        "tab",
        "panel",
        "target",
      ]);
      if (!target) return null;

      const key = target.key === "target" ? "studioId" : target.key;
      payload[key] = target.value;
      break;
    }

    case "submit_form": {
      const formId = selectTarget(props, ["formId", "target"]);
      if (!formId) return null;
      payload.formId = formId.value;
      break;
    }

    default:
      return null;
  }

  const canonicalPayload = Object.keys(payload)
    .sort()
    .map((key) => [key, payload[key]]);

  const actionId = `openui_${stableHash(JSON.stringify([
    segmentKey,
    occurrence,
    type,
    canonicalPayload,
  ]))}`;

  return { actionId, type, payload };
}
