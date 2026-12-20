export const DIAGRAM_TYPE_COUNT = 54;

export interface DiagramTypeMeta {
  id: string;
  file: string;
  label: string;
  patterns: readonly string[];
}

function diagramType(
  id: string,
  label: string,
  ...patterns: string[]
): DiagramTypeMeta {
  return {
    id,
    file: `references/type-${id}.md`,
    label,
    patterns,
  };
}

// 原始清单含 55 个不同 ID。保留 polar，将 quadrant-consultant
// 作为 quadrant 的检索别名，不构造额外的参考文件路径。
export const DIAGRAM_TYPES: readonly DiagramTypeMeta[] = [
  diagramType("architecture", "架构图", "系统架构", "技术架构", "软件架构", "system architecture"),
  diagramType("architecture-delta", "架构演进图", "架构演进", "架构变更", "架构迁移", "architecture diff", "architecture delta"),
  diagramType("axonometric-plan", "轴测平面图", "轴测图", "等轴测", "空间布局", "axonometric", "isometric plan"),
  diagramType("bar", "柱状图", "柱状图", "条形图", "柱形图", "bar chart", "column chart"),
  diagramType("data-flow", "数据流图", "数据流向", "数据流图", "数据流转", "data flow", "dfd"),
  diagramType("db-schema", "数据库结构图", "数据库结构", "数据库模式", "表结构", "database schema", "db schema"),
  diagramType("dependency", "依赖关系图", "依赖关系", "模块依赖", "依赖图", "dependency graph", "dependencies"),
  diagramType("deployment", "部署图", "部署架构", "部署拓扑", "部署图", "deployment diagram", "infrastructure deployment"),
  diagramType("dp-integration", "数据平台集成图", "数据集成", "平台集成", "数据接入", "data integration", "platform integration"),
  diagramType("dp-security-matrix", "数据安全矩阵图", "数据安全矩阵", "权限矩阵", "访问控制矩阵", "security matrix", "access matrix"),
  diagramType("er", "实体关系图", "实体关系", "实体联系", "ER 图", "entity relationship", "erd"),
  diagramType("event-modeling", "事件建模图", "事件建模", "领域事件", "事件风暴", "event modeling", "event storming"),
  diagramType("exploded", "爆炸分解图", "爆炸图", "分解图", "拆解图", "exploded view", "exploded diagram"),
  diagramType("fishbone", "鱼骨图", "鱼骨图", "因果分析", "根因分析", "fishbone", "ishikawa"),
  diagramType("flowchart", "流程图", "流程图", "流程判断", "决策流程", "flowchart", "flow chart"),
  diagramType("gantt", "甘特图", "甘特图", "项目排期", "任务工期", "gantt chart"),
  diagramType("git-graph", "Git 分支图", "Git 分支", "提交历史", "分支合并", "git graph", "commit history"),
  diagramType("heatmap", "热力图", "热力图", "热度分布", "热图", "heatmap", "heat map"),
  diagramType("high-level", "高层概览图", "高层架构", "全局概览", "系统概览", "high level", "system overview"),
  diagramType("it-state", "IT 现状图", "IT 现状", "信息化现状", "IT 全景", "it landscape", "current it state"),
  diagramType("journey", "用户旅程图", "用户旅程", "客户旅程", "体验旅程", "user journey", "customer journey"),
  diagramType("kanban", "看板图", "看板", "任务看板", "敏捷看板", "kanban board"),
  diagramType("layers", "分层图", "分层架构", "层次结构", "分层图", "layered architecture", "layers"),
  diagramType("line", "折线图", "折线图", "趋势曲线", "变化趋势", "line chart", "line graph"),
  diagramType("loop", "循环反馈图", "循环图", "反馈回路", "闭环流程", "feedback loop", "cycle diagram"),
  diagramType("medallion", "奖章架构图", "奖章架构", "金银铜分层", "湖仓分层", "medallion architecture", "bronze silver gold"),
  diagramType("nested", "嵌套结构图", "嵌套结构", "嵌套图", "包含关系", "nested diagram", "nested structure"),
  diagramType("org-chart", "组织架构图", "组织架构", "组织结构", "汇报关系", "org chart", "organization chart"),
  diagramType("packet-structure", "数据包结构图", "数据包结构", "报文格式", "协议字段", "packet structure", "packet format"),
  diagramType("polar", "极坐标图", "极坐标图", "极区图", "玫瑰图", "polar chart", "polar area"),
  diagramType("procedure-chart", "规程图", "操作规程", "程序流程", "作业规程", "procedure chart", "standard operating procedure"),
  diagramType("process", "过程图", "业务过程", "工作流程", "过程模型", "business process", "process diagram"),
  diagramType("pyramid", "金字塔图", "金字塔图", "金字塔结构", "层级金字塔", "pyramid chart"),
  diagramType("quadrant", "四象限图", "四象限", "咨询矩阵", "咨询四象限", "quadrant matrix", "quadrant-consultant"),
  diagramType("radar", "雷达图", "雷达图", "蛛网图", "多维能力", "radar chart", "spider chart"),
  diagramType("requirement-traceability", "需求追溯图", "需求追溯", "需求跟踪", "需求追踪矩阵", "requirement traceability", "traceability matrix"),
  diagramType("sankey", "桑基图", "桑基图", "流量分配", "能量流向", "sankey diagram"),
  diagramType("sbgn", "生物系统图示法图", "生物系统图示法", "生物通路", "信号通路", "sbgn", "systems biology graphical notation"),
  diagramType("scatter", "散点图", "散点图", "散点分布", "相关性分布", "scatter plot", "scatter chart"),
  diagramType("schedule-network", "进度网络图", "进度网络", "关键路径", "工期网络", "schedule network", "critical path"),
  diagramType("sequence", "时序图", "时序图", "序列图", "交互时序", "sequence diagram", "sequence chart"),
  diagramType("service-blueprint", "服务蓝图", "服务蓝图", "服务触点", "前后台服务", "service blueprint"),
  diagramType("state", "状态图", "状态图", "状态机", "状态转移", "state diagram", "state machine"),
  diagramType("steps", "步骤图", "步骤图", "操作步骤", "分步说明", "step by step", "steps diagram"),
  diagramType("story-map", "用户故事地图", "故事地图", "用户故事地图", "故事映射", "story map", "user story mapping"),
  diagramType("swimlane", "泳道图", "泳道图", "跨部门流程", "跨职能流程", "swimlane", "swim lane"),
  diagramType("timeline", "时间轴图", "时间轴", "时间线", "大事记", "timeline", "chronology"),
  diagramType("tree", "树状图", "树状图", "树形结构", "分类树", "tree diagram", "tree structure"),
  diagramType("treemap", "矩形树图", "矩形树图", "树状矩形图", "面积树图", "treemap", "tree map"),
  diagramType("uml-class", "UML 类图", "类图", "类关系", "UML 类图", "class diagram", "uml class"),
  diagramType("unit-grid", "单位网格图", "单位网格", "华夫饼图", "方格占比", "unit grid", "waffle chart"),
  diagramType("venn", "韦恩图", "韦恩图", "维恩图", "集合交集", "venn diagram"),
  diagramType("wardley", "沃德利地图", "沃德利地图", "价值链演进", "战略地图", "wardley map", "wardley mapping"),
  diagramType("waterfall", "瀑布图", "瀑布图", "增减贡献", "盈亏桥图", "waterfall chart", "bridge chart"),
];

const MAX_INTENT_LENGTH = 4096;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_COLLISION_PAIRS = 20;
const MAX_COLLISION_CANDIDATES = 8000000;

function normalizeIntent(value: string): string {
  return value.toLowerCase().replace(/[\s_-]+/g, " ").trim();
}

function hasSemanticTerm(intent: string, term: string): boolean {
  if (term.length === 0) return false;

  const leftBoundary = /[a-z0-9]/.test(term.charAt(0));
  const rightBoundary = /[a-z0-9]/.test(term.charAt(term.length - 1));
  let cursor = 0;

  while (cursor < intent.length) {
    const at = intent.indexOf(term, cursor);
    if (at < 0) return false;

    const end = at + term.length;
    const leftOk =
      !leftBoundary || at === 0 || !/[a-z0-9]/.test(intent.charAt(at - 1));
    const rightOk =
      !rightBoundary ||
      end === intent.length ||
      !/[a-z0-9]/.test(intent.charAt(end));

    if (leftOk && rightOk) return true;
    cursor = at + 1;
  }

  return false;
}

export function matchDiagramTypes(
  intent: string,
  limit: number = 3,
): DiagramTypeMeta[] {
  if (typeof intent !== "string") return [];

  const query = normalizeIntent(intent.slice(0, MAX_INTENT_LENGTH));
  if (!query) return [];

  const requested =
    typeof limit === "number" && limit === limit ? Math.floor(limit) : 3;
  const count = Math.max(1, Math.min(5, requested));
  const ranked: Array<{
    meta: DiagramTypeMeta;
    score: number;
    order: number;
  }> = [];

  for (let order = 0; order < DIAGRAM_TYPES.length; order += 1) {
    const meta = DIAGRAM_TYPES[order]!;
    const terms = [meta.id, meta.label, ...meta.patterns];
    const seen: string[] = [];
    let strongest = 0;
    let hits = 0;

    for (let i = 0; i < terms.length; i += 1) {
      const term = normalizeIntent(terms[i]!);
      if (seen.indexOf(term) >= 0) continue;
      seen.push(term);

      if (!hasSemanticTerm(query, term)) continue;

      // 精确匹配优先，其次比较语义短语长度；重复同义词不重复计分。
      const exact = query === term ? 10000 : 0;
      const sourceWeight = i === 0 ? 3 : i === 1 ? 2 : 1;
      const weight = exact + term.length * 10 + sourceWeight;
      strongest = Math.max(strongest, weight);
      hits += 1;
    }

    if (hits > 0) {
      ranked.push({
        meta,
        score: strongest + Math.min(6, hits - 1),
        order,
      });
    }
  }

  ranked.sort((a, b) => b.score - a.score || a.order - b.order);
  return ranked.slice(0, count).map((item) => item.meta);
}

export interface DiagramCheckResult {
  ok: boolean;
  violations: string[];
  warnings: string[];
  stats: {
    bytes: number;
    svgCount: number;
    textCount: number;
    rectCount: number;
  };
}

type Attributes = { [name: string]: string | undefined };

interface MarkupTag {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  attrs: Attributes;
  start: number;
  end: number;
}

interface DiagramRect {
  x: number;
  y: number;
  right: number;
  bottom: number;
  area: number;
}

interface SvgScope {
  viewArea: number | null;
  rects: DiagramRect[];
}

interface CollisionState {
  pairs: number;
  candidates: number;
  truncated: boolean;
}

function isSurrogatePair(value: string, index: number): boolean {
  const first = value.charCodeAt(index);
  const second = value.charCodeAt(index + 1);
  return (
    first >= 0xd800 &&
    first <= 0xdbff &&
    second >= 0xdc00 &&
    second <= 0xdfff
  );
}

// 与 UTF-8 编码的字节数一致；孤立代理项按替换字符的 3 字节计。
function utf8ByteLength(value: string): number {
  let bytes = 0;

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);

    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (isSurrogatePair(value, i)) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }

  return bytes;
}

function unicodeScalar(code: number): string {
  if (
    !isFinite(code) ||
    code <= 0 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return "\ufffd";
  }

  if (code <= 0xffff) return String.fromCharCode(code);

  const value = code - 0x10000;
  return String.fromCharCode(
    0xd800 + (value >> 10),
    0xdc00 + (value & 0x3ff),
  );
}

const ASCII_ENTITIES: Readonly<{ [name: string]: string | undefined }> = {
  amp: "&",
  apos: "'",
  quot: "\"",
  lt: "<",
  gt: ">",
  colon: ":",
  semi: ";",
  sol: "/",
  bsol: "\\",
  tab: "\t",
  newline: "\n",
  nbsp: "\u00a0",
  lpar: "(",
  rpar: ")",
  commat: "@",
  comma: ",",
  period: ".",
  ast: "*",
  num: "#",
  equals: "=",
  lowbar: "_",
  grave: "`",
};

function decodeReferences(value: string): string {
  if (value.indexOf("&") < 0) return value;

  return value.replace(
    /&(?:#(x[0-9a-f]{1,8}|[0-9]{1,10});?|(amp|apos|quot|lt|gt|colon|semi|sol|bsol|tab|newline|nbsp|lpar|rpar|commat|comma|period|ast|num|equals|lowbar|grave);)/gi,
    (
      original: string,
      numeric: string | undefined,
      named: string | undefined,
    ): string => {
      if (numeric !== undefined) {
        const hexadecimal = numeric.charAt(0).toLowerCase() === "x";
        const code = hexadecimal
          ? parseInt(numeric.slice(1), 16)
          : parseInt(numeric, 10);
        return unicodeScalar(code);
      }

      if (named !== undefined) {
        const decoded = ASCII_ENTITIES[named.toLowerCase()];
        return decoded === undefined ? original : decoded;
      }

      return original;
    },
  );
}

function isMarkupSpace(code: number): boolean {
  return (
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0x20
  );
}

function skipMarkupSpace(source: string, start: number): number {
  let index = start;

  while (
    index < source.length &&
    isMarkupSpace(source.charCodeAt(index))
  ) {
    index += 1;
  }

  return index;
}

function readNameEnd(source: string, start: number): number {
  let index = start;
  const maximum = Math.min(source.length, start + 256);

  while (
    index < maximum &&
    /[A-Za-z0-9_:.-]/.test(source.charAt(index))
  ) {
    index += 1;
  }

  return index;
}

// 单向扫描属性，不以跨标签的正则查找属性或标签结束位置。
// 对重复属性、残缺引号、异常分隔符等歧义输入直接拒绝。
function readMarkupTag(source: string, start: number): MarkupTag | null {
  let index = start + 1;
  const closing = source.charAt(index) === "/";
  if (closing) index += 1;

  if (!/[A-Za-z]/.test(source.charAt(index))) return null;

  const nameStart = index;
  index = readNameEnd(source, index);
  const name = source.slice(nameStart, index).toLowerCase();
  const attrs = Object.create(null) as Attributes;

  while (index < source.length) {
    const beforeSpace = index;
    index = skipMarkupSpace(source, index);

    const character = source.charAt(index);
    const selfClosing =
      character === "/" && source.charAt(index + 1) === ">";

    if (character === ">" || selfClosing) {
      if (closing && selfClosing) return null;

      return {
        name,
        closing,
        selfClosing,
        attrs,
        start,
        end: index + (selfClosing ? 2 : 1),
      };
    }

    if (closing || index === beforeSpace) return null;

    const attrStart = index;
    index = readNameEnd(source, index);
    if (index === attrStart) return null;

    const attrName = source.slice(attrStart, index).toLowerCase();
    if (attrs[attrName] !== undefined) return null;

    const equals = skipMarkupSpace(source, index);
    let value = "";

    if (source.charAt(equals) === "=") {
      index = skipMarkupSpace(source, equals + 1);
      const quote = source.charAt(index);

      if (quote === "\"" || quote === "'") {
        const valueStart = index + 1;
        const valueEnd = source.indexOf(quote, valueStart);
        if (valueEnd < 0) return null;

        value = source.slice(valueStart, valueEnd);
        index = valueEnd + 1;
      } else {
        const valueStart = index;

        while (index < source.length) {
          const current = source.charAt(index);
          if (
            current === ">" ||
            isMarkupSpace(source.charCodeAt(index))
          ) {
            break;
          }

          if (
            current === "\"" ||
            current === "'" ||
            current === "<" ||
            current === "=" ||
            current === "`"
          ) {
            return null;
          }

          index += 1;
        }

        if (index === valueStart) return null;
        value = source.slice(valueStart, index);
      }

      // 避免超长数字实体的前导零绕过有界实体解码。
      if (/&#(?:[xX][0-9a-fA-F]{9}|[0-9]{11})/.test(value)) {
        return null;
      }
    }

    attrs[attrName] = decodeReferences(value);
  }

  return null;
}

function isRawTextElement(name: string): boolean {
  return (
    name === "style" ||
    name === "script" ||
    name === "title" ||
    name === "textarea" ||
    name === "xmp" ||
    name === "noembed" ||
    name === "noframes" ||
    name === "noscript"
  );
}

/**
 * 仅接受本模块能够无歧义识别的静态标记子集。
 * visit 返回 false 时提前结束，供首个 SVG 的原文提取使用。
 */
function walkMarkup(
  source: string,
  visit: (tag: MarkupTag) => boolean,
  text?: (value: string, rawElement: string) => void,
): string | null {
  let cursor = 0;
  let rawElement = "";

  while (cursor < source.length) {
    const next = source.indexOf("<", cursor);
    const textEnd = next < 0 ? source.length : next;

    if (text !== undefined && textEnd > cursor) {
      text(source.slice(cursor, textEnd), rawElement);
    }

    if (next < 0) break;

    if (!rawElement && source.slice(next, next + 4) === "<!--") {
      const end = source.indexOf("-->", next + 4);
      if (end < 0) return "HTML 注释未闭合";

      const body = source.slice(next + 4, end);

      if (
        body.charAt(0) === ">" ||
        body.slice(0, 2) === "->" ||
        body.indexOf("--!>") >= 0 ||
        body.indexOf("<!--") >= 0
      ) {
        return "HTML 注释边界存在歧义";
      }

      cursor = end + 3;
      continue;
    }

    if (!rawElement && source.charAt(next + 1) === "!") {
      const end = source.indexOf(">", next + 2);
      if (end < 0 || end - next > 256) {
        return "禁止或无法解析 DOCTYPE / ENTITY 声明";
      }

      const declaration = source.slice(next, end + 1);

      // 放行普通 HTML/SVG 文档类型，不接受外部 DTD、内部子集或实体。
      if (
        !/^<!doctype[\t\n\f\r ]{1,64}(?:html|svg)[\t\n\f\r ]{0,64}>$/i.test(
          declaration,
        )
      ) {
        return "禁止 DOCTYPE 外部声明、ENTITY 或其他未支持的声明";
      }

      cursor = end + 1;
      continue;
    }

    const tag = readMarkupTag(source, next);
    if (tag === null) {
      return "HTML/SVG 标签或属性格式非法，无法安全解析";
    }

    if (rawElement) {
      if (!tag.closing || tag.name !== rawElement) {
        return "原始文本元素中存在未转义的标记或异常闭合";
      }
      rawElement = "";
    }

    if (!visit(tag)) return null;

    if (
      !tag.closing &&
      !tag.selfClosing &&
      isRawTextElement(tag.name)
    ) {
      rawElement = tag.name;
    }

    cursor = tag.end;
  }

  return rawElement ? "原始文本元素未闭合" : null;
}

function localName(name: string): string {
  return name.slice(name.lastIndexOf(":") + 1);
}

function compactValue(value: string): string {
  return value.toLowerCase().replace(/[\u0000-\u0020\u007f]/g, "");
}

// CSS 注释采用单向查找，避免未闭合注释引发反复回溯。
function removeCssComments(value: string): string {
  let open = value.indexOf("/*");
  if (open < 0) return value;

  const pieces: string[] = [];
  let cursor = 0;

  while (open >= 0) {
    const close = value.indexOf("*/", open + 2);
    if (close < 0) break;

    pieces.push(value.slice(cursor, open));
    cursor = close + 2;
    open = value.indexOf("/*", cursor);
  }

  pieces.push(value.slice(cursor));
  return pieces.join("");
}

function decodeCssEscapes(value: string): string {
  if (value.indexOf("\\") < 0) return value;

  return value.replace(
    /\\(?:([0-9a-fA-F]{1,6})(?:\r\n|[\t\n\f\r ])?|(\r\n|[\s\S]))/g,
    (
      original: string,
      hexadecimal: string | undefined,
      escaped: string | undefined,
    ): string => {
      if (hexadecimal !== undefined) {
        return unicodeScalar(parseInt(hexadecimal, 16));
      }

      if (escaped === undefined) return original;

      if (
        escaped === "\r\n" ||
        escaped === "\r" ||
        escaped === "\n" ||
        escaped === "\f"
      ) {
        return "";
      }

      return escaped;
    },
  );
}

const REMOTE_URL = /(?:https?:|[\\/]{2})/i;
const REMOTE_CSS_URL =
  /(?:url\(|@import|image-set\()["']?(?:https?:|[\\/]{2})/i;
const GOOGLE_FONT_WORDS =
  /(?:google[-_]?fonts?|fonts\.(?:googleapis|gstatic|google)\.com)/i;

function isResourceAttribute(name: string): boolean {
  return (
    name === "src" ||
    name === "href" ||
    name === "srcset" ||
    name === "poster" ||
    name === "background" ||
    name === "action" ||
    name === "formaction" ||
    name === "ping" ||
    name === "cite" ||
    name === "manifest" ||
    name === "base" ||
    name === "imagesrcset" ||
    name === "longdesc"
  );
}

function hasGoogleFontFamily(name: string, value: string): boolean {
  if (!GOOGLE_FONT_WORDS.test(value)) return false;
  if (name === "font-family") return true;
  if (value.indexOf("font-family:") < 0) return false;

  const declarations = value.split(/[;{}]/);

  for (let i = 0; i < declarations.length; i += 1) {
    const declaration = declarations[i]!;
    const at = declaration.indexOf("font-family:");

    if (
      at >= 0 &&
      GOOGLE_FONT_WORDS.test(declaration.slice(at + 12))
    ) {
      return true;
    }
  }

  return false;
}

function inspectResourceValue(
  name: string,
  value: string,
  reject: (message: string) => void,
  warn: (message: string) => void,
): void {
  if (value.length === 0) return;

  const directResource = isResourceAttribute(name);

  function inspect(compact: string): void {
    if (compact.indexOf("javascript:") >= 0) {
      reject("禁止 javascript: URL");
    }

    if (directResource && REMOTE_URL.test(compact)) {
      reject("禁止属性引用远程资源");
    }

    if (
      REMOTE_CSS_URL.test(compact) ||
      (compact.indexOf("image-set(") >= 0 && REMOTE_URL.test(compact))
    ) {
      reject("禁止 CSS @import / url() 等远程资源引用");
    }

    if (hasGoogleFontFamily(name, compact)) {
      warn("font-family 含 Google Fonts 外链字样，请使用离线系统字体栈");
    }
  }

  // 同时检查原值及 CSS 规范化结果，不能只检查去注释后的字符串。
  inspect(compactValue(value));

  const hasEscapes = value.indexOf("\\") >= 0;
  const hasComments = value.indexOf("/*") >= 0;

  if (hasEscapes) {
    inspect(compactValue(decodeCssEscapes(value)));
  }

  if (hasComments) {
    const withoutComments = removeCssComments(value);
    inspect(compactValue(decodeCssEscapes(withoutComments)));
  }
}

const SVG_NUMBER =
  /^[+-]?(?:[0-9]{1,128}(?:\.[0-9]{0,128})?|\.[0-9]{1,128})(?:[eE][+-]?[0-9]{1,6})?$/;

function parseSvgNumber(value: string): number | null {
  if (value.length > 272 || !SVG_NUMBER.test(value)) return null;

  const number = Number(value);
  return isFinite(number) ? number : null;
}

function parseViewBoxArea(value: string): number | null {
  if (value.length === 0 || value.length > 1200) return null;

  // SVG 的 comma-wsp 分隔形式；不吞掉连续逗号或空字段。
  const normalized = value
    .replace(/[\t\n\r ]{1,1200}/g, " ")
    .trim()
    .replace(/ ?, ?/g, " ");

  const fields = normalized.split(" ");
  if (fields.length !== 4) return null;

  const x = parseSvgNumber(fields[0]!);
  const y = parseSvgNumber(fields[1]!);
  const width = parseSvgNumber(fields[2]!);
  const height = parseSvgNumber(fields[3]!);

  if (
    x === null ||
    y === null ||
    width === null ||
    height === null ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }

  return width * height;
}

function parseRectLength(value: string | undefined): number | null {
  if (value === undefined || value.length > 300) return null;

  const normalized = value.trim().replace(/px$/i, "");
  return parseSvgNumber(normalized);
}

function readDiagramRect(
  attrs: Attributes,
  viewArea: number,
): DiagramRect | null {
  const x = attrs["x"] === undefined ? 0 : parseRectLength(attrs["x"]);
  const y = attrs["y"] === undefined ? 0 : parseRectLength(attrs["y"]);
  const width = parseRectLength(attrs["width"]);
  const height = parseRectLength(attrs["height"]);

  if (
    x === null ||
    y === null ||
    width === null ||
    height === null ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }

  const area = width * height;
  const right = x + width;
  const bottom = y + height;

  if (
    !isFinite(area) ||
    !isFinite(right) ||
    !isFinite(bottom) ||
    area <= 0 ||
    right <= x ||
    bottom <= y ||
    area > viewArea * 0.6
  ) {
    return null;
  }

  return { x, y, right, bottom, area };
}

/**
 * 同一 SVG 坐标域内按较稀疏的轴做扫描线粗检。
 * 仅处理属性给出的单位数值/px，不推断 CSS 布局、百分比或 transform。
 */
function countRectCollisions(
  rects: DiagramRect[],
  state: CollisionState,
): void {
  if (
    rects.length < 2 ||
    state.pairs >= MAX_COLLISION_PAIRS ||
    state.truncated
  ) {
    return;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let sumWidth = 0;
  let sumHeight = 0;

  for (let i = 0; i < rects.length; i += 1) {
    const rect = rects[i]!;
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.right);
    maxY = Math.max(maxY, rect.bottom);
    sumWidth += rect.right - rect.x;
    sumHeight += rect.bottom - rect.y;
  }

  const vertical =
    (maxY - minY) * sumWidth > (maxX - minX) * sumHeight;

  rects.sort(
    vertical
      ? (a, b) => a.y - b.y || a.x - b.x
      : (a, b) => a.x - b.x || a.y - b.y,
  );

  for (let i = 0; i < rects.length; i += 1) {
    const a = rects[i]!;

    for (let j = i + 1; j < rects.length; j += 1) {
      const b = rects[j]!;

      if (vertical ? b.y >= a.bottom : b.x >= a.right) break;

      // 对退化布局设置独立计算预算，不能让主进程无限制地做平方级比较。
      if (state.candidates >= MAX_COLLISION_CANDIDATES) {
        state.truncated = true;
        return;
      }
      state.candidates += 1;

      const overlapWidth =
        Math.min(a.right, b.right) - Math.max(a.x, b.x);
      if (overlapWidth <= 0) continue;

      const overlapHeight =
        Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
      if (overlapHeight <= 0) continue;

      const overlapArea = overlapWidth * overlapHeight;
      if (overlapArea > Math.min(a.area, b.area) * 0.3) {
        state.pairs += 1;
        if (state.pairs >= MAX_COLLISION_PAIRS) return;
      }
    }
  }
}

function isForbiddenElement(name: string): boolean {
  return (
    name === "script" ||
    name === "iframe" ||
    name === "object" ||
    name === "embed" ||
    name === "form"
  );
}

function inspectTagSafety(
  tag: MarkupTag,
  reject: (message: string) => void,
  warn: (message: string) => void,
): void {
  const element = localName(tag.name);

  if (isForbiddenElement(element)) {
    reject(`禁止 <${element}> 元素`);
  }

  if (tag.closing) return;

  if (element === "plaintext") {
    reject("禁止改变后续标记解析方式的 plaintext 元素");
  }

  if (element === "meta") {
    const httpEquiv = tag.attrs["http-equiv"];
    if (
      httpEquiv !== undefined &&
      compactValue(httpEquiv) === "refresh"
    ) {
      reject("禁止 meta refresh 自动跳转");
    }
  }

  const names = Object.keys(tag.attrs);

  for (let i = 0; i < names.length; i += 1) {
    const name = names[i]!;

    // 命名空间是标识符，不是网络资源。
    if (name === "xmlns" || name.indexOf("xmlns:") === 0) continue;

    const key = localName(name);
    const value = tag.attrs[name]!;
    if (key.indexOf("on") === 0) {
      reject("禁止 on* 事件属性");
    }

    if (key === "srcdoc") {
      reject("禁止 srcdoc 内嵌文档");
    }

    if (value.indexOf("\ufffd") >= 0) {
      reject("属性包含 U+FFFD 替换字符或非法字符引用");
    }

    inspectResourceValue(key, value, reject, warn);
  }

  // 防止 SMIL 在运行时把普通属性改写成资源地址或事件处理器。
  if (
    element === "set" ||
    element === "animate" ||
    element === "animatetransform" ||
    element === "animatemotion" ||
    element === "animatecolor"
  ) {
    const target = localName(
      compactValue(tag.attrs["attributename"] || ""),
    );

    if (
      isResourceAttribute(target) ||
      target === "style" ||
      target.indexOf("on") === 0
    ) {
      reject("禁止动态改写资源地址、样式或事件属性");
    }
  }
}

export function checkEditorialDiagramHtml(
  html: string,
): DiagramCheckResult {
  const source = typeof html === "string" ? html : "";
  const result: DiagramCheckResult = {
    ok: false,
    violations: [],
    warnings: [],
    stats: {
      bytes: utf8ByteLength(source),
      svgCount: 0,
      textCount: 0,
      rectCount: 0,
    },
  };

  function reject(message: string): void {
    if (result.violations.indexOf(message) < 0) {
      result.violations.push(message);
    }
  }

  function warn(message: string): void {
    if (result.warnings.indexOf(message) < 0) {
      result.warnings.push(message);
    }
  }

  // 除线性 UTF-8 字节计数外，任何标记解析或正则处理均在限长后进行。
  if (result.stats.bytes > MAX_HTML_BYTES) {
    reject("HTML 超过 2 MB（2097152 UTF-8 字节）");
    return result;
  }

  if (source.length === 0 || source.trim().length === 0) {
    reject("HTML 为空");
    return result;
  }

  if (source.indexOf("\ufffd") >= 0) {
    reject("包含 U+FFFD 替换字符");
  }

  if (source.indexOf("\u0000") >= 0) {
    reject("包含非法 NUL 字符");
  }

  const scopes: SvgScope[] = [];
  const collisions: CollisionState = {
    pairs: 0,
    candidates: 0,
    truncated: false,
  };

  let unmatchedSvg = false;
  let hasTitle = false;
  let textDepth = 0;
  let currentTextLength = 0;
  let longText = false;

  const parseError = walkMarkup(
    source,
    (tag: MarkupTag): boolean => {
      inspectTagSafety(tag, reject, warn);

      if (tag.closing) {
        if (tag.name === "svg") {
          const scope = scopes.pop();

          if (scope === undefined) {
            unmatchedSvg = true;
          } else {
            countRectCollisions(scope.rects, collisions);
          }
        } else if (tag.name === "text" && textDepth > 0) {
          textDepth -= 1;
        }

        return true;
      }

      if (
        tag.selfClosing &&
        scopes.length === 0 &&
        isRawTextElement(tag.name)
      ) {
        reject("HTML 原始文本元素不能使用自闭合写法");
      }

      if (tag.name === "title") {
        hasTitle = true;
      }

      if (tag.name === "svg") {
        result.stats.svgCount += 1;

        const viewBox = tag.attrs["viewbox"];
        let viewArea: number | null = null;

        if (viewBox === undefined) {
          reject("svg 缺少 viewBox 属性");
        } else {
          viewArea = parseViewBoxArea(viewBox);

          if (viewArea === null) {
            reject("svg viewBox 非法：必须包含 4 个有限数值，且宽高均大于 0");
          }
        }

        // XML 自闭合 SVG 同时完成一次打开与关闭。
        if (!tag.selfClosing) {
          scopes.push({ viewArea, rects: [] });
        }

        return true;
      }

      if (tag.name === "text") {
        result.stats.textCount += 1;

        if (!tag.selfClosing) {
          if (textDepth === 0) currentTextLength = 0;
          textDepth += 1;
        }
      }

      if (tag.name === "rect") {
        result.stats.rectCount += 1;
        const scope = scopes[scopes.length - 1];

        if (
          scope !== undefined &&
          scope.viewArea !== null &&
          collisions.pairs < MAX_COLLISION_PAIRS &&
          !collisions.truncated
        ) {
          const rect = readDiagramRect(tag.attrs, scope.viewArea);
          if (rect !== null) scope.rects.push(rect);
        }
      }

      return true;
    },
    (value: string, rawElement: string): void => {
      if (rawElement === "style") {
        inspectResourceValue("style", value, reject, warn);

        if (value.indexOf("&") >= 0) {
          if (/&#(?:[xX][0-9a-fA-F]{9}|[0-9]{11})/.test(value)) {
            reject("CSS 含无法安全解析的超长字符引用");
          } else {
            const decoded = decodeReferences(value);
            if (decoded !== value) {
              inspectResourceValue("style", decoded, reject, warn);
            }
          }
        }

        return;
      }

      // 普通文本中的 URL 只作为内容，不按资源地址检查。
      if (rawElement || textDepth === 0 || longText) return;

      const content = decodeReferences(value);

      if (content.indexOf("\ufffd") >= 0) {
        reject("text 包含 U+FFFD 替换字符或非法字符引用");
      }

      // 累计同一个 text 下的直接文本与各 tspan 文本，按 Unicode 码点计。
      for (let i = 0; i < content.length; i += 1) {
        if (isSurrogatePair(content, i)) i += 1;
        currentTextLength += 1;

        if (currentTextLength > 80) {
          longText = true;
          break;
        }
      }
    },
  );

  if (parseError !== null) reject(parseError);

  if (result.stats.svgCount === 0) {
    reject("缺少 <svg> 元素");
  }

  if (unmatchedSvg || scopes.length > 0) {
    reject("svg 未闭合或开闭顺序、数量不匹配");
  }

  if (result.stats.textCount > 120) {
    warn(`text 元素数为 ${result.stats.textCount}，超过 120，建议拆分图表`);
  }

  if (longText) {
    warn("单个 text 的文本长度超过 80 个字符，可能发生文字溢出");
  }

  if (!hasTitle) {
    warn("缺少 <title>，建议补充可访问性标题");
  }

  if (collisions.pairs > 0) {
    const capped = collisions.pairs >= MAX_COLLISION_PAIRS;
    const suffix = capped ? "，已达统计上限 20 对" : "";

    warn(
      `rect 碰撞 ${collisions.pairs} 对${suffix}：重叠面积超过较小矩形的 30%`,
    );
  }

  if (collisions.truncated) {
    warn("rect 碰撞候选对超过计算预算，粗检未覆盖全部候选对");
  }

  result.ok = result.violations.length === 0;
  return result;
}

/**
 * 返回第一个完整 SVG 的原始源码，包括内部嵌套 SVG。
 * 不做净化；调用方必须先检查 checkEditorialDiagramHtml(html).ok。
 */
export function extractDiagramSvg(html: string): string | null {
  if (
    typeof html !== "string" ||
    html.length === 0 ||
    html.length > MAX_HTML_BYTES ||
    utf8ByteLength(html) > MAX_HTML_BYTES
  ) {
    return null;
  }

  let start = -1;
  let end = -1;
  let depth = 0;

  walkMarkup(html, (tag: MarkupTag): boolean => {
    if (tag.name !== "svg") return true;

    if (tag.closing) {
      if (depth === 0) return true;

      depth -= 1;
      if (depth === 0) {
        end = tag.end;
        return false;
      }

      return true;
    }

    if (depth === 0) start = tag.start;

    if (tag.selfClosing) {
      if (depth === 0) {
        end = tag.end;
        return false;
      }

      return true;
    }

    depth += 1;
    return true;
  });

  if (start < 0 || end <= start || depth !== 0) return null;
  return html.slice(start, end);
}

export function buildDiagramSkinPrompt(): string {
  return [
    "【Patter 淅语 6.2.0｜Diagram Design｜青瓷皮肤】",
    "依据所选图表类型的本地参考，手写一个自包含、可离线打开的 HTML 文档，主体使用内嵌 SVG。只输出完整 HTML 源码，不输出 Markdown 围栏、设计解释或占位内容。",
    "",
    "一、汝窑天青视觉令牌",
    "在 SVG 内部的 style 中声明本图使用的 CSS 变量，保证独立导出时样式仍然完整：",
    "--ru-paper: #F7F9F7；背景，微暖瓷白。",
    "--ru-surface: #FFFFFF；节点与信息卡片底色。",
    "--ru-tianqing: #407875；汝窑天青，全图唯一强调色。",
    "--ru-tint: #E3EFEC；天青浅底，只用于分组或重点节点。",
    "--ru-ink: #243A39；标题、正文和关键数字。",
    "--ru-muted: #526B69；次级说明与箭头文字。",
    "--ru-line: #A8BFBA；常规边框、分隔线与辅助线。",
    "保持留白与克制，使用同一色相的深浅层次，不使用其他高饱和强调色、渐变、阴影、发光、滤镜或装饰性纹理。",
    "",
    "二、排版与几何",
    '字体栈：system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif。仅使用设备已有字体，不引入 Web Font。',
    "所有主要坐标、间距和尺寸遵循 4px 网格。常规边框与连接线为 1px 细线，端点圆润；节点圆角保持统一。主体文字建议 14–16px，标题 20–24px，注释不小于 12px。",
    "优先采用清晰、稳定的阅读方向。单图主要节点 ≤9、箭头 ≤12；复杂内容按语义拆分，不为塞入画布而缩小文字或删改事实。",
    "预留至少 24px 画布安全边距，节点内边距至少 12px。根据实际文字长度给节点留足空间，长文本使用显式 tspan 分行；禁止依赖 SVG text 自动折行。",
    "节点不得相互遮挡，箭头尽量正交，避免穿过节点、标签或其他箭头。箭头终点应停在节点边界，箭头标记使用 SVG 内部 defs/marker。",
    "",
    "三、结构、安全与导出",
    '必须包含完整的 <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" role="img">…</svg>；示例尺寸可按内容调整，但每个 SVG 的 viewBox 都必须有 4 个有限数值，宽高必须为正。',
    "SVG 内提供有意义的 title 和 desc。必要的样式、图形定义、箭头标记全部保留在 SVG 内，内部引用使用 url(#id) 或 href=\"#id\"。",
    "禁止 script、事件属性、javascript:、iframe、object、embed、form、外部 DTD、ENTITY、远程图片、远程字体、外部样式表、CSS @import 和远程 URL。不得依赖网络、脚本、运行时布局或外部文件。",
    "不得编造数据、比例、时间、单位、因果关系或引用；缺失信息应明确标注，不要使用乱码或替换字符。",
    "交付前核对 viewBox、闭合标签、文字边界、节点碰撞、箭头方向与可读性。HTML 应能直接离线查看；首个完整 SVG 应可原样独立保存为 .svg，并可通过浏览器打印或导出 PDF。不要在文档中添加脚本式导出按钮。",
  ].join("\n");
}

/**
 * 无副作用的内置回归检查。返回失败项；空数组表示全部通过。
 */
export function runDiagram620SelfTests(): string[] {
  const failures: string[] = [];

  function expect(condition: boolean, message: string): void {
    if (!condition) failures.push(message);
  }

  function rejects(html: string, fragment: string): boolean {
    const result = checkEditorialDiagramHtml(html);

    return (
      !result.ok &&
      result.violations.some((item) => item.indexOf(fragment) >= 0)
    );
  }

  function warns(result: DiagramCheckResult, fragment: string): boolean {
    return result.warnings.some((item) => item.indexOf(fragment) >= 0);
  }

  const ids = Object.create(null) as { [id: string]: boolean | undefined };
  let unique = true;
  let validMetadata = true;

  for (let i = 0; i < DIAGRAM_TYPES.length; i += 1) {
    const meta = DIAGRAM_TYPES[i]!;

    if (ids[meta.id] === true) unique = false;
    ids[meta.id] = true;

    if (
      !meta.id ||
      !meta.label ||
      meta.file !== `references/type-${meta.id}.md` ||
      meta.patterns.length < 2 ||
      meta.patterns.length > 5 ||
      meta.patterns.some((pattern) => !pattern.trim())
    ) {
      validMetadata = false;
    }
  }

  expect(DIAGRAM_TYPE_COUNT === 54, "类型数量常量应为 54");
  expect(
    DIAGRAM_TYPES.length === DIAGRAM_TYPE_COUNT,
    "类型目录必须恰好包含 54 项",
  );
  expect(unique && Object.keys(ids).length === 54, "类型 ID 必须唯一");
  expect(validMetadata, "类型元数据、参考文件路径或关键词数量非法");
  expect(ids["polar"] === true, "类型目录缺少 polar");
  expect(ids["waterfall"] === true, "类型目录缺少 waterfall");

  const sequence = matchDiagramTypes("请画一张客户端与服务端交互的时序图");
  const flowchart = matchDiagramTypes("Draw a flowchart for approval");
  const sequenceEnglish = matchDiagramTypes("SEQUENCE DIAGRAM");
  const flowchartChinese = matchDiagramTypes("审批流程图");

  expect(
    sequence.length > 0 && sequence[0]!.id === "sequence",
    "中文时序图匹配失败",
  );
  expect(
    sequenceEnglish.length > 0 && sequenceEnglish[0]!.id === "sequence",
    "英文 sequence 匹配失败",
  );
  expect(
    flowchart.length > 0 && flowchart[0]!.id === "flowchart",
    "英文 flowchart 匹配失败",
  );
  expect(
    flowchartChinese.length > 0 && flowchartChinese[0]!.id === "flowchart",
    "中文流程图匹配失败",
  );
  expect(matchDiagramTypes(" \n\t ").length === 0, "空意图应返回空数组");
  expect(
    matchDiagramTypes("sequence flowchart timeline", 0).length === 1,
    "limit 下限钳制失败",
  );
  expect(
    matchDiagramTypes(
      "sequence flowchart timeline radar waterfall gantt sankey",
      99,
    ).length === 5,
    "limit 上限钳制失败",
  );
  expect(
    !matchDiagramTypes("timeline").some((meta) => meta.id === "line"),
    "英文匹配不应将 timeline 子串误判为 line",
  );

  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" ' +
    'xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 320 180">' +
    "<title>安全示例</title>" +
    "<style>text { font-family: system-ui, sans-serif; }</style>" +
    '<defs><marker id="arrow"></marker></defs>' +
    '<rect x="12" y="16" width="80" height="40" fill="#ffffff"/>' +
    '<text x="20" y="40">淅语</text>' +
    '<path d="M 92 36 L 144 36" marker-end="url(#arrow)"/>' +
    "</svg>";

  const safeHtml =
    '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    "<title>离线图表</title></head><body>" +
    svg +
    "</body></html>";

  const safe = checkEditorialDiagramHtml(safeHtml);
  expect(safe.ok, "安全 HTML 应通过校验");
  expect(safe.violations.length === 0, "安全 HTML 不应产生拒绝项");
  expect(
    safe.stats.svgCount === 1 &&
      safe.stats.textCount === 1 &&
      safe.stats.rectCount === 1,
    "安全 HTML 的元素计数错误",
  );
  expect(safe.warnings.length === 0, "安全 HTML 不应产生警告");
  expect(
    checkEditorialDiagramHtml("A中\uD83D\uDE00").stats.bytes === 8,
    "UTF-8 字节统计错误",
  );

  expect(rejects("", "为空"), "空 HTML 应被拒绝");
  expect(rejects("<div>无图</div>", "缺少 <svg>"), "无 SVG 应被拒绝");
  expect(
    rejects(svg + "<ScRiPt>alert(1)</ScRiPt>", "script"),
    "script 应被拒绝",
  );
  expect(
    rejects(svg.replace("<svg ", '<svg onLoad = "run()" '), "事件属性"),
    "on* 事件属性应被拒绝",
  );
  expect(
    rejects(svg.replace("</svg>", '<a href="javascript:void(0)"/></svg>'), "javascript:"),
    "javascript: URL 应被拒绝",
  );
  expect(
    rejects(svg.replace("</svg>", '<a href="java&#x73;cript:run()"/></svg>'), "javascript:"),
    "实体编码的 javascript: URL 应被拒绝",
  );
  expect(
    rejects(svg + '<img src="https://example.invalid/image.png">', "远程"),
    "远程 src 应被拒绝",
  );
  expect(
    rejects(svg.replace("</svg>", '<image xlink:href="//example.invalid/a"/></svg>'), "远程"),
    "远程 xlink:href 应被拒绝",
  );
  expect(
    rejects(svg + '<style>@import "https://example.invalid/a.css";</style>', "远程"),
    "远程 CSS @import 应被拒绝",
  );
  expect(
    rejects(svg + '<style>.x{fill:url( "//example.invalid/a" )}</style>', "远程"),
    "远程 CSS url() 应被拒绝",
  );
  expect(
    rejects(svg + '<style>.x{fill:u\\72l(https://example.invalid/a)}</style>', "远程"),
    "CSS 转义的远程 url() 应被拒绝",
  );
  expect(
    rejects(svg.replace('<rect ', '<rect fill="url(https://example.invalid/a)" ').replace(' fill="#ffffff"', ''), "远程"),
    "SVG 属性中的远程 url() 应被拒绝",
  );
  expect(
    checkEditorialDiagramHtml(
      svg.replace("淅语", "https://example.invalid/ 仅作文字说明"),
    ).ok,
    "纯文本提及 URL 不应被拒绝",
  );

  const forbidden = ["iframe", "object", "embed", "form"];
  for (let i = 0; i < forbidden.length; i += 1) {
    const name = forbidden[i]!;

    expect(
      rejects(svg + `<${name}></${name}>`, `<${name}>`),
      `${name} 应被拒绝`,
    );
  }

  expect(
    rejects("<svg><title>无视口</title></svg>", "缺少 viewBox"),
    "缺失 viewBox 应被拒绝",
  );
  expect(
    rejects('<svg viewBox="0 0 100"></svg>', "viewBox 非法"),
    "非四数 viewBox 应被拒绝",
  );
  expect(
    rejects('<svg viewBox="0 0 0 100"></svg>', "viewBox 非法"),
    "零宽度 viewBox 应被拒绝",
  );
  expect(
    rejects('<svg viewBox="0 0 100 -1"></svg>', "viewBox 非法"),
    "负高度 viewBox 应被拒绝",
  );
  expect(
    rejects('<svg viewBox="0 0 NaN 100"></svg>', "viewBox 非法"),
    "非有限 viewBox 应被拒绝",
  );
  expect(
    rejects('<svg viewBox="0,,0,100,100"></svg>', "viewBox 非法"),
    "空字段 viewBox 应被拒绝",
  );
  expect(
    checkEditorialDiagramHtml(
      '<svg viewBox="-5, -2, 1e2, 100"><title>视口</title></svg>',
    ).ok,
    "合法逗号分隔及科学计数法 viewBox 应通过",
  );
  expect(
    rejects('<svg viewBox="0 0 10 10">', "未闭合"),
    "未闭合 SVG 应被拒绝",
  );
  expect(
    rejects('</svg><svg viewBox="0 0 10 10">', "未闭合"),
    "开闭数量相同但顺序错误的 SVG 应被拒绝",
  );
  expect(
    rejects(svg.replace("淅语", "\ufffd"), "U+FFFD"),
    "U+FFFD 应被拒绝",
  );
  expect(
    rejects('<!DOCTYPE svg [<!ENTITY test "value">]>' + svg, "ENTITY"),
    "DOCTYPE ENTITY 声明应被拒绝",
  );
  expect(
    rejects(svg.replace('viewBox="0 0 320 180"', 'viewBox="0 0 320 180'), "格式非法"),
    "异常属性引号应被拒绝",
  );

  const overlap =
    '<svg viewBox="0 0 200 200"><title>碰撞</title>' +
    '<rect x="0" y="0" width="200" height="200"/>' +
    '<rect x="10" y="10" width="40" height="40"/>' +
    '<rect x="20" y="20" width="40" height="40"/>' +
    "</svg>";

  const overlapResult = checkEditorialDiagramHtml(overlap);
  expect(
    overlapResult.ok && warns(overlapResult, "rect 碰撞 1 对"),
    "矩形碰撞应只警告，且应排除大容器",
  );

  const thresholdResult = checkEditorialDiagramHtml(
    '<svg viewBox="0 0 200 200"><title>阈值</title>' +
    '<rect width="100" height="10"/>' +
    '<rect x="70" width="100" height="10"/>' +
    "</svg>",
  );
  expect(
    thresholdResult.ok && !warns(thresholdResult, "rect 碰撞"),
    "重叠面积等于 30% 时不应计为碰撞",
  );

  const cappedResult = checkEditorialDiagramHtml(
    '<svg viewBox="0 0 200 200"><title>碰撞上限</title>' +
    new Array(8).join('<rect width="20" height="20"/>') +
    "</svg>",
  );
  expect(
    cappedResult.ok && warns(cappedResult, "rect 碰撞 20 对"),
    "碰撞统计应限制为 20 对",
  );

  const independentSvg =
    '<svg viewBox="0 0 100 100"><title>独立坐标域</title>' +
    '<rect width="20" height="20"/></svg>';
  const independentResult = checkEditorialDiagramHtml(
    independentSvg + independentSvg,
  );
  expect(
    independentResult.ok && !warns(independentResult, "rect 碰撞"),
    "不同 SVG 之间不应计算矩形碰撞",
  );

  const warningResult = checkEditorialDiagramHtml(
    '<svg viewBox="0 0 200 200">' +
    '<style>text{font-family:"Google Fonts",sans-serif}</style>' +
    new Array(122).join("<text/>") +
    "<text><tspan>" +
    new Array(42).join("字") +
    "</tspan><tspan>" +
    new Array(42).join("字") +
    "</tspan></text></svg>",
  );
  expect(warningResult.ok, "警告项不应使 HTML 校验失败");
  expect(warns(warningResult, "超过 120"), "text 数量警告缺失");
  expect(warns(warningResult, "超过 80"), "单 text 长度警告缺失");
  expect(warns(warningResult, "<title>"), "无标题警告缺失");
  expect(warns(warningResult, "Google Fonts"), "Google Fonts 警告缺失");

  expect(extractDiagramSvg(safeHtml) === svg, "首个 SVG 原文提取失败");
  expect(
    extractDiagramSvg(safeHtml + independentSvg) === svg,
    "多个 SVG 时应只提取第一个",
  );

  const nested =
    '<svg viewBox="0 0 100 100" aria-label="a > b">' +
    '<svg viewBox="0 0 20 20"><title>嵌套</title></svg></svg>';
  expect(
    extractDiagramSvg("<!-- <svg></svg> -->" + nested) === nested,
    "嵌套 SVG、注释或属性内大于号处理失败",
  );
  expect(
    extractDiagramSvg('<svg viewBox="0 0 100 100">') === null,
    "不完整 SVG 不应被提取",
  );
  expect(extractDiagramSvg("<div></div>") === null, "无 SVG 应返回 null");
  expect(
    extractDiagramSvg('<svg viewBox="0 0 10 10"/>') ===
      '<svg viewBox="0 0 10 10"/>',
    "自闭合 SVG 提取失败",
  );

  const oversized = new Array(Math.floor(MAX_HTML_BYTES / 3) + 2).join("图");
  expect(rejects(oversized, "2 MB"), "超过 2 MB 的多字节 HTML 应被拒绝");
  expect(extractDiagramSvg(oversized) === null, "超限输入不应执行 SVG 提取");

  const prompt = buildDiagramSkinPrompt();
  expect(prompt.length > 0 && prompt.length <= 2500, "皮肤提示词长度不合规");
  expect(
    prompt.indexOf("汝窑天青") >= 0 &&
      prompt.indexOf("viewBox") >= 0 &&
      prompt.indexOf("4px") >= 0 &&
      prompt.indexOf("≤9") >= 0 &&
      prompt.indexOf("≤12") >= 0 &&
      prompt.indexOf("导出") >= 0,
    "皮肤提示词缺少必要约束",
  );

  return failures;
}
