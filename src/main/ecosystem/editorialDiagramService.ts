import type {
  DiagramBrandTokens,
  DiagramCategory,
  EditorialDiagramEdge,
  EditorialDiagramNode,
  EditorialDiagramOutput,
  EditorialDiagramRequest,
} from "./types";

export const PATTER_RU_CELADON_DIAGRAM_TOKENS: Readonly<DiagramBrandTokens> =
  Object.freeze({
    paper: "#f8fbfa",
    surface: "#eef4f2",
    ink: "#182e2c",
    muted: "#4a6461",
    accent: "#2c7a74",
    seal: "#c44d3c",
    hairline: "#c9dcd7",
  });

export const SUPPORTED_DIAGRAM_CATEGORIES = Object.freeze([
  "architecture-layers",
  "system-flow",
  "timeline-horizontal",
  "quadrant-matrix",
  "comparison-split",
  "funnel-pipeline",
  "hub-and-spoke",
  "sequence-lanes",
  "decision-tree",
  "roadmap-milestones",
] as const satisfies readonly DiagramCategory[]);

const TOKEN_NAMES: readonly (keyof DiagramBrandTokens)[] = [
  "paper",
  "surface",
  "ink",
  "muted",
  "accent",
  "seal",
  "hairline",
];

const COLOR = /^#(?:[A-Fa-f0-9]{3}|[A-Fa-f0-9]{6})$/u;
const NODE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u;
const FONT_STACK = "system-ui, -apple-system, BlinkMacSystemFont, sans-serif";

interface Position {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  taper?: boolean;
}

interface DiagramLayout {
  width: number;
  height: number;
  positions: Map<string, Position>;
  background: string[];
  implicitEdges: EditorialDiagramEdge[];
}

function snap4(value: number): number {
  return Math.round(value / 4) * 4;
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "")
    .replace(/[\uD800-\uDFFF]/gu, "\uFFFD")
    .replace(/[\uFFFE\uFFFF]/gu, "\uFFFD")
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&#39;");
}

function requireColor(value: unknown, field: string): string {
  if (typeof value !== "string" || !COLOR.test(value)) {
    throw new Error(`${field} 必须为 #rgb 或 #rrggbb 十六进制颜色`);
  }
  return value;
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = requireColor(hex, "color").slice(1);
  const expanded = clean.length === 3
    ? clean.split("").map((character) => character + character).join("")
    : clean;

  const numeric = Number.parseInt(expanded, 16);
  return [
    (numeric >> 16) & 255,
    (numeric >> 8) & 255,
    numeric & 255,
  ];
}

function channelLuminance(value: number): number {
  const normalized = value / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const [r, g, b] = parseHexColor(hex);
  return (
    0.2126 * channelLuminance(r) +
    0.7152 * channelLuminance(g) +
    0.0722 * channelLuminance(b)
  );
}

export function computeWcagContrastRatio(fg: string, bg: string): number {
  const first = luminance(fg);
  const second = luminance(bg);
  return (Math.max(first, second) + 0.05) /
    (Math.min(first, second) + 0.05);
}

function isCategory(value: string): value is DiagramCategory {
  return (SUPPORTED_DIAGRAM_CATEGORIES as readonly string[]).includes(value);
}

function validateText(
  value: unknown,
  field: string,
  maxLength: number,
  required: boolean,
): void {
  if (value === undefined && !required) return;

  if (
    typeof value !== "string" ||
    value.length > maxLength ||
    (required && !value.trim()) ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(value)
  ) {
    throw new Error(
      `${field} 必须为${required ? "非空" : "有效"}文本，长度上限 ${maxLength}`,
    );
  }
}

function validateRequest(req: EditorialDiagramRequest): DiagramCategory {
  if (!req || !isCategory(req.diagramType)) {
    throw new Error(
      `不支持的 diagramType；支持列表：${SUPPORTED_DIAGRAM_CATEGORIES.join(", ")}`,
    );
  }

  validateText(req.title, "title", 120, true);
  validateText(req.subtitle, "subtitle", 240, false);

  if (
    !Array.isArray(req.nodes) ||
    req.nodes.length < 1 ||
    req.nodes.length > 12
  ) {
    throw new Error("Diagram nodes 数量必须为 1..12");
  }

  const ids = new Set<string>();

  for (const node of req.nodes) {
    if (
      !node ||
      typeof node.id !== "string" ||
      !NODE_ID.test(node.id) ||
      ids.has(node.id)
    ) {
      throw new Error("Diagram node id 格式无效或重复");
    }

    ids.add(node.id);
    validateText(node.label, "node.label", 64, true);
    validateText(node.sublabel, "node.sublabel", 120, false);
    validateText(node.lane, "node.lane", 32, false);

    if (node.highlight !== undefined && typeof node.highlight !== "boolean") {
      throw new Error("node.highlight 必须为布尔值");
    }
  }

  if (req.edges !== undefined && !Array.isArray(req.edges)) {
    throw new Error("Diagram edges 必须为数组");
  }

  const edges = req.edges ?? [];
  if (edges.length > 132) {
    throw new Error("Diagram edges 数量超过 132");
  }

  for (const edge of edges) {
    if (
      !edge ||
      !ids.has(edge.from) ||
      !ids.has(edge.to) ||
      edge.from === edge.to
    ) {
      throw new Error("Diagram edge 引用了不存在的节点或存在自环");
    }
    validateText(edge.label, "edge.label", 64, false);
  }

  if (req.tokens !== undefined) {
    if (
      req.tokens === null ||
      typeof req.tokens !== "object" ||
      Array.isArray(req.tokens)
    ) {
      throw new Error("Diagram tokens 必须为颜色对象");
    }

    for (const [name, value] of Object.entries(req.tokens)) {
      if (!(TOKEN_NAMES as readonly string[]).includes(name)) {
        throw new Error(`未知 Diagram token：${name}`);
      }
      requireColor(value, `tokens.${name}`);
    }
  }

  return req.diagramType;
}

function resolveTokens(
  input: Partial<DiagramBrandTokens> | undefined,
  adjustments: string[],
): DiagramBrandTokens {
  const tokens: DiagramBrandTokens = {
    ...PATTER_RU_CELADON_DIAGRAM_TOKENS,
  };

  for (const key of TOKEN_NAMES) {
    if (input && Object.prototype.hasOwnProperty.call(input, key)) {
      tokens[key] = requireColor(input[key], `tokens.${key}`);
    }
    requireColor(tokens[key], `tokens.${key}`);
  }

  const minimumRatio = (color: string): number =>
    Math.min(
      computeWcagContrastRatio(color, tokens.paper),
      computeWcagContrastRatio(color, tokens.surface),
    );

  const alternatives = ["#000000", "#ffffff"];
  const bestAlternative = (): string =>
    minimumRatio(alternatives[0]!) >= minimumRatio(alternatives[1]!)
      ? alternatives[0]!
      : alternatives[1]!;

  // 当两种背景明暗相反，没有统一的高对比文字颜色时先统一背景。
  if (minimumRatio(bestAlternative()) < 4.5) {
    const previous = tokens.surface;
    tokens.surface = tokens.paper;
    adjustments.push(
      `surface：${previous} → ${tokens.surface}，统一文字背景以满足 WCAG AA`,
    );
  }

  const calibrate = (
    key: "ink" | "muted" | "accent",
    threshold: number,
  ): void => {
    const previous = tokens[key];
    if (minimumRatio(previous) >= threshold) return;

    const replacement = bestAlternative();
    tokens[key] = replacement;
    adjustments.push(
      `${key}：${previous} → ${replacement}，最低对比度已校准至 ${threshold}:1 以上`,
    );
  };

  calibrate("ink", 4.5);
  calibrate("muted", 4.5);
  calibrate("accent", 3);
  return tokens;
}

/**
 * 离线导出的保守检查器。只接受静态图形和简单 HTML 包装，
 * 不作为允许任意第三方 HTML 进入 WebContents 的通用消毒器。
 */
export function assertDiagramExportSafe(
  content: string,
  kind: "svg" | "html",
): { safe: boolean; violations: string[] } {
  const violations = new Set<string>();

  if (
    typeof content !== "string" ||
    !content.trim() ||
    (kind !== "svg" && kind !== "html")
  ) {
    return { safe: false, violations: ["导出内容或类型无效"] };
  }

  const svgTags = new Set<string>([
    "svg",
    "g",
    "rect",
    "line",
    "circle",
    "ellipse",
    "path",
    "polygon",
    "polyline",
    "text",
    "tspan",
    "title",
    "desc",
    "defs",
    "clippath",
  ]);

  const htmlTags = new Set<string>([
    "html",
    "head",
    "meta",
    "title",
    "body",
  ]);

  if (kind === "svg" && !/^\s*<svg(?:\s|>)/iu.test(content)) {
    violations.add("缺少 SVG 根元素");
  }

  if (kind === "html" && !/<html(?:\s|>)/iu.test(content)) {
    violations.add("缺少 HTML 根元素");
  }

  if (/<!ENTITY\b|<!\[CDATA\[|<\?|<!--/iu.test(content)) {
    violations.add("禁止实体声明、处理指令、CDATA 或隐藏标记");
  }

  if (/<\s*\/?\s*(?:[\w.-]+:)?script\b/iu.test(content)) {
    violations.add("禁止 script");
  }
  if (/<\s*\/?\s*(?:[\w.-]+:)?foreignObject\b/iu.test(content)) {
    violations.add("禁止 foreignObject");
  }
  if (/<\s*\/?\s*(?:[\w.-]+:)?iframe\b/iu.test(content)) {
    violations.add("禁止 iframe");
  }

  const tags = content.match(/<[^>]*>/gu) ?? [];
  const remainingText = content.replace(/<[^>]*>/gu, "");

  if (remainingText.includes("<") || tags.length === 0) {
    violations.add("标记不完整或无法解析");
  }

  for (const tag of tags) {
    if (/^<!doctype\s+html\s*>$/iu.test(tag) && kind === "html") {
      continue;
    }

    const nameMatch = /^<\s*(\/?)\s*([A-Za-z][\w:.-]*)(?=\s|\/?>)/u
      .exec(tag);

    if (!nameMatch) {
      violations.add("存在不支持的标记");
      continue;
    }

    const name = nameMatch[2]!.toLowerCase();
    if (!svgTags.has(name) && !(kind === "html" && htmlTags.has(name))) {
      violations.add(`禁止元素：${name}`);
    }

    if (/\s+on[\w:.-]*\s*=/iu.test(tag)) {
      violations.add("禁止 on* 事件属性");
    }

    if (/javascript\s*:|vbscript\s*:/iu.test(tag)) {
      violations.add("禁止 javascript: 或脚本协议");
    }

    if (/url\s*\(/iu.test(tag)) {
      violations.add("禁止 url() 资源引用");
    }

    if (/@import\b/iu.test(tag)) {
      violations.add("禁止 @import");
    }

    if (nameMatch[1] === "/") {
      if (!/^<\/\s*[A-Za-z][\w:.-]*\s*>$/u.test(tag)) {
        violations.add("结束标签格式无效");
      }
      continue;
    }

    const body = tag
      .slice(nameMatch[0].length, -1)
      .replace(/\/\s*$/u, "");

    let cursor = 0;
    const names = new Set<string>();
    const attribute =
      /\s+([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/uy;

    while (cursor < body.length) {
      if (!body.slice(cursor).trim()) break;

      attribute.lastIndex = cursor;
      const match = attribute.exec(body);
      if (!match) {
        violations.add("存在未加引号、畸形或无法解析的属性");
        break;
      }

      cursor = attribute.lastIndex;
      const key = match[1]!.toLowerCase();
      const value = match[2] ?? match[3] ?? "";

      if (names.has(key)) {
        violations.add("禁止重复属性");
      }
      names.add(key);

      if (/^on/iu.test(key)) {
        violations.add("禁止 on* 事件属性");
      }

      if (
        key === "src" ||
        key === "srcset" ||
        key === "href" ||
        key === "xlink:href" ||
        key.endsWith(":href")
      ) {
        if (!/^#[A-Za-z_][A-Za-z0-9_.-]*$/u.test(value)) {
          violations.add("禁止 href/src 外部资源引用");
        }
      }

      if (
        key === "style" ||
        key === "srcdoc" ||
        key === "http-equiv" ||
        key === "formaction" ||
        key === "action" ||
        key === "poster" ||
        key === "data" ||
        key === "xml:base"
      ) {
        violations.add(`禁止主动内容属性：${key}`);
      }

      if (key === "xmlns") {
        if (value !== "http://www.w3.org/2000/svg") {
          violations.add("未知 XML 命名空间");
        }
      } else if (
        /(?:https?:|ftp:|file:|data:|javascript:|vbscript:|\/\/)/iu.test(value)
      ) {
        violations.add("禁止外部引用或主动协议");
      }

      if (
        /[\\<\u0000-\u001F]/u.test(value) ||
        /&(?:#|[A-Za-z])/u.test(value) ||
        /url\s*\(|@import/iu.test(value)
      ) {
        violations.add("禁止属性内编码绕过、CSS 转义或资源引用");
      }
    }
  }

  // style 在离线方言之外，仍单独报告其资源引用类型。
  const styles = content.match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/giu) ?? [];
  for (const style of styles) {
    if (/url\s*\(/iu.test(style)) violations.add("禁止 url() 资源引用");
    if (/@import\b/iu.test(style)) violations.add("禁止 @import");
    if (/javascript\s*:/iu.test(style)) violations.add("禁止 javascript:");
  }

  return {
    safe: violations.size === 0,
    violations: [...violations],
  };
}

function line(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  dashed = false,
  weight = 1,
): string {
  return `<line x1="${snap4(x1)}" y1="${snap4(y1)}" ` +
    `x2="${snap4(x2)}" y2="${snap4(y2)}" ` +
    `stroke="${color}" stroke-width="${weight}"` +
    (dashed ? ' stroke-dasharray="4 4"' : "") +
    " />";
}

function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  radius = 8,
  strokeWidth = 1,
): string {
  return `<rect x="${snap4(x)}" y="${snap4(y)}" ` +
    `width="${snap4(w)}" height="${snap4(h)}" rx="${snap4(radius)}" ` +
    `fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`;
}

function text(
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  maxWidth: number,
  anchor: "start" | "middle" | "end" = "start",
  weight = 400,
): string {
  const estimated = Array.from(value).reduce(
    (total, character) =>
      total + (character.charCodeAt(0) > 255 ? size : size * 0.62),
    0,
  );

  const fit = estimated > maxWidth
    ? ` textLength="${snap4(maxWidth)}" lengthAdjust="spacingAndGlyphs"`
    : "";

  return `<text x="${snap4(x)}" y="${snap4(y)}" ` +
    `text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" ` +
    `fill="${color}"${fit}>${escapeXml(value)}</text>`;
}

function circle(x: number, y: number, radius: number, fill: string): string {
  return `<circle cx="${snap4(x)}" cy="${snap4(y)}" ` +
    `r="${snap4(radius)}" fill="${fill}" />`;
}

function createLayout(
  category: DiagramCategory,
  nodes: EditorialDiagramNode[],
  edges: EditorialDiagramEdge[],
  tokens: DiagramBrandTokens,
): DiagramLayout {
  const count = nodes.length;
  const positions = new Map<string, Position>();
  const background: string[] = [];
  const implicitEdges: EditorialDiagramEdge[] = [];

  const pad = 48;
  const top = 128;
  const cardWidth = 248;
  const cardHeight = 96;
  const pitchX = 304;
  const pitchY = 140;

  let width = 800;
  let height = 400;

  const place = (
    node: EditorialDiagramNode,
    x: number,
    y: number,
    w = cardWidth,
    h = cardHeight,
    taper = false,
  ): void => {
    const normalized = {
      x: snap4(x),
      y: snap4(y),
      w: snap4(w),
      h: snap4(h),
    };

    positions.set(node.id, {
      ...normalized,
      cx: snap4(normalized.x + normalized.w / 2),
      cy: snap4(normalized.y + normalized.h / 2),
      taper,
    });
  };

  const chain = (): void => {
    for (let index = 1; index < count; index += 1) {
      implicitEdges.push({
        from: nodes[index - 1]!.id,
        to: nodes[index]!.id,
      });
    }
  };

  switch (category) {
    case "architecture-layers": {
      width = 880;
      height = top + count * 124 + 48;

      nodes.forEach((node, index) => {
        const y = top + index * 124;
        background.push(
          rect(pad, y, 40, cardHeight, tokens.surface, tokens.hairline),
          text(
            String(index + 1).padStart(2, "0"),
            pad + 20,
            y + 52,
            12,
            tokens.muted,
            32,
            "middle",
          ),
        );
        place(node, pad + 56, y, width - pad * 2 - 56);
      });

      chain();
      break;
    }

    case "system-flow": {
      width = Math.max(720, pad * 2 + (count - 1) * pitchX + cardWidth);
      height = 336;
      const occupied = (count - 1) * pitchX + cardWidth;
      const start = (width - occupied) / 2;

      nodes.forEach((node, index) => {
        place(node, start + index * pitchX, top + 24);
      });

      chain();
      break;
    }

    case "timeline-horizontal": {
      width = Math.max(720, pad * 2 + count * pitchX);
      height = 412;

      const axisY = 292;
      const start = (width - count * pitchX) / 2;

      background.push(
        line(pad, axisY, width - pad, axisY, tokens.accent, false, 2),
      );

      nodes.forEach((node, index) => {
        const cx = snap4(start + index * pitchX + pitchX / 2);
        place(node, cx - cardWidth / 2, top);

        background.push(
          line(cx, top + cardHeight, cx, axisY, tokens.accent, true),
          circle(cx, axisY, 8, tokens.accent),
          text(
            `T${index + 1}`,
            cx,
            axisY + 32,
            12,
            tokens.muted,
            96,
            "middle",
          ),
        );
      });
      break;
    }

    case "quadrant-matrix": {
      const rowCount = Math.ceil(count / 4);
      const cellWidth = 376;
      const cellHeight = 56 + rowCount * 116;
      width = pad * 2 + cellWidth * 2;
      height = top + cellHeight * 2 + 64;

      for (let quadrant = 0; quadrant < 4; quadrant += 1) {
        const x = pad + (quadrant % 2) * cellWidth;
        const y = top + Math.floor(quadrant / 2) * cellHeight;

        background.push(
          rect(
            x,
            y,
            cellWidth,
            cellHeight,
            tokens.paper,
            tokens.hairline,
            0,
          ),
          text(
            `Q${quadrant + 1}`,
            x + 20,
            y + 28,
            12,
            tokens.muted,
            80,
            "start",
            600,
          ),
        );
      }

      background.push(
        line(
          width / 2,
          top,
          width / 2,
          top + 2 * cellHeight,
          tokens.accent,
          false,
          2,
        ),
        line(
          pad,
          top + cellHeight,
          width - pad,
          top + cellHeight,
          tokens.accent,
          false,
          2,
        ),
      );

      nodes.forEach((node, index) => {
        const quadrant = index % 4;
        const slot = Math.floor(index / 4);
        const x = pad + (quadrant % 2) * cellWidth;
        const y = top + Math.floor(quadrant / 2) * cellHeight;
        place(node, x + 20, y + 40 + slot * 116, cellWidth - 40);
      });
      break;
    }

    case "comparison-split": {
      width = 920;
      const rows = Math.ceil(count / 2);
      height = top + 64 + rows * 124 + 48;
      const columnWidth = (width - pad * 2 - 40) / 2;

      background.push(
        line(width / 2, top, width / 2, height - 48, tokens.accent, true),
      );

      for (let column = 0; column < 2; column += 1) {
        const x = pad + column * (columnWidth + 40);
        background.push(
          rect(x, top, columnWidth, 36, tokens.surface, tokens.hairline),
          text(
            column === 0 ? "A" : "B",
            x + columnWidth / 2,
            top + 24,
            14,
            tokens.ink,
            100,
            "middle",
            600,
          ),
        );
      }

      nodes.forEach((node, index) => {
        const x = pad + (index % 2) * (columnWidth + 40);
        const y = top + 56 + Math.floor(index / 2) * 124;
        place(node, x, y, columnWidth);
      });
      break;
    }

    case "funnel-pipeline": {
      width = 960;
      height = top + count * 124 + 48;
      const maxWidth = width - 2 * pad;
      const minWidth = 312;

      nodes.forEach((node, index) => {
        const ratio = count === 1 ? 0 : index / (count - 1);
        const w = snap4(maxWidth - (maxWidth - minWidth) * ratio);
        const y = top + index * 124;
        place(node, (width - w) / 2, y, w, cardHeight, true);
      });

      chain();
      break;
    }

    case "hub-and-spoke": {
      const spokeCount = count - 1;
      const radiusX = Math.max(352, snap4(spokeCount * 64));
      const radiusY = Math.max(208, snap4(spokeCount * 32));

      width = 2 * radiusX + cardWidth + pad * 2;
      height = top + 2 * radiusY + cardHeight + 64;

      const cx = width / 2;
      const cy = top + radiusY + cardHeight / 2;
      const hub = nodes[0]!;

      place(hub, cx - cardWidth / 2, cy - cardHeight / 2);

      for (let index = 0; index < spokeCount; index += 1) {
        const node = nodes[index + 1]!;
        const angle = -Math.PI / 2 + 2 * Math.PI * index / spokeCount;
        const x = cx + radiusX * Math.cos(angle);
        const y = cy + radiusY * Math.sin(angle);

        place(node, x - cardWidth / 2, y - cardHeight / 2);
        implicitEdges.push({ from: hub.id, to: node.id });
      }

      background.push(
        `<ellipse cx="${snap4(cx)}" cy="${snap4(cy)}" ` +
          `rx="${radiusX}" ry="${radiusY}" fill="none" ` +
          `stroke="${tokens.hairline}" stroke-dasharray="4 4" />`,
      );
      break;
    }

    case "sequence-lanes": {
      const laneNames = [...new Set(
        nodes.map((node) => node.lane?.trim() || "默认泳道"),
      )];

      width = Math.max(720, pad * 2 + laneNames.length * pitchX);
      height = top + 72 + count * 116 + 64;
      const start = (width - laneNames.length * pitchX) / 2;

      laneNames.forEach((lane, index) => {
        const cx = start + index * pitchX + pitchX / 2;
        background.push(
          rect(
            cx - cardWidth / 2,
            top,
            cardWidth,
            40,
            tokens.surface,
            tokens.hairline,
          ),
          text(
            lane,
            cx,
            top + 28,
            13,
            tokens.ink,
            cardWidth - 24,
            "middle",
            600,
          ),
          line(cx, top + 40, cx, height - 48, tokens.accent, true),
        );
      });

      nodes.forEach((node, index) => {
        const lane = node.lane?.trim() || "默认泳道";
        const column = laneNames.indexOf(lane);
        const x = start + column * pitchX + (pitchX - cardWidth) / 2;
        place(node, x, top + 64 + index * 116);
      });

      chain();
      break;
    }

    case "decision-tree": {
      const depths = new Map<string, number>();

      if (edges.length === 0) {
        nodes.forEach((node, index) => {
          depths.set(node.id, Math.floor(Math.log2(index + 1)));
          if (index > 0) {
            const parent = nodes[Math.floor((index - 1) / 2)]!;
            implicitEdges.push({ from: parent.id, to: node.id });
          }
        });
      } else {
        const incoming = new Set(edges.map((edge) => edge.to));
        const queue = nodes
          .filter((node) => !incoming.has(node.id))
          .map((node) => node.id);

        for (const id of queue) depths.set(id, 0);

        // 非树输入仍做确定性、有限的分层，不对环进行无限递归。
        for (;;) {
          while (queue.length > 0) {
            const id = queue.shift()!;
            const depth = depths.get(id) ?? 0;

            for (const edge of edges) {
              if (edge.from === id && !depths.has(edge.to)) {
                depths.set(edge.to, depth + 1);
                queue.push(edge.to);
              }
            }
          }

          const unvisited = nodes.find((node) => !depths.has(node.id));
          if (!unvisited) break;

          depths.set(unvisited.id, 0);
          queue.push(unvisited.id);
        }
      }

      const rows = new Map<number, EditorialDiagramNode[]>();

      for (const node of nodes) {
        const depth = depths.get(node.id) ?? 0;
        const row = rows.get(depth) ?? [];
        row.push(node);
        rows.set(depth, row);
      }

      const maximumColumns = Math.max(
        1,
        ...[...rows.values()].map((row) => row.length),
      );

      width = Math.max(720, pad * 2 + maximumColumns * pitchX);
      height = top + rows.size * (pitchY + 16) + 48;

      for (const [depth, row] of rows) {
        const start = (width - row.length * pitchX) / 2;
        row.forEach((node, index) => {
          const x = start + index * pitchX + (pitchX - cardWidth) / 2;
          place(node, x, top + depth * (pitchY + 16));
        });
      }
      break;
    }

    case "roadmap-milestones": {
      width = Math.max(720, pad * 2 + count * pitchX);
      height = 552;

      const axisY = 320;
      const start = (width - count * pitchX) / 2;

      background.push(
        line(pad, axisY, width - pad, axisY, tokens.accent, false, 2),
      );

      nodes.forEach((node, index) => {
        const cx = snap4(start + index * pitchX + pitchX / 2);
        const above = index % 2 === 0;
        const y = above ? 156 : 388;
        const stemEnd = above ? y + cardHeight : y;

        place(node, cx - cardWidth / 2, y);
        background.push(
          line(cx, stemEnd, cx, axisY, tokens.accent),
          `<polygon points="${cx},${axisY - 12} ` +
            `${cx + 12},${axisY} ${cx},${axisY + 12} ` +
            `${cx - 12},${axisY}" fill="${tokens.accent}" />`,
          text(
            `M${index + 1}`,
            cx,
            above ? axisY + 36 : axisY - 24,
            12,
            tokens.muted,
            96,
            "middle",
          ),
        );
      });
      break;
    }
  }

  return {
    width: snap4(width),
    height: snap4(height),
    positions,
    background,
    implicitEdges,
  };
}

function renderNode(
  node: EditorialDiagramNode,
  box: Position,
  tokens: DiagramBrandTokens,
): string {
  const stroke = node.highlight ? tokens.accent : tokens.hairline;
  const fill = node.highlight ? tokens.surface : tokens.paper;
  const strokeWidth = node.highlight ? 2 : 1;

  const shape = box.taper
    ? `<polygon points="${box.x},${box.y} ` +
      `${box.x + box.w},${box.y} ` +
      `${box.x + box.w - 20},${box.y + box.h} ` +
      `${box.x + 20},${box.y + box.h}" ` +
      `fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}" />`
    : rect(box.x, box.y, box.w, box.h, fill, stroke, 8, strokeWidth);

  const inset = box.taper ? 32 : 16;
  const maxWidth = box.w - inset * 2;
  const x = box.x + inset;

  return [
    "<g>",
    shape,
    node.lane
      ? text(node.lane, x, box.y + 20, 11, tokens.muted, maxWidth)
      : "",
    text(
      node.label,
      x,
      box.y + (node.lane ? 48 : 40),
      15,
      tokens.ink,
      maxWidth,
      "start",
      600,
    ),
    node.sublabel
      ? text(
          node.sublabel,
          x,
          box.y + 76,
          12,
          tokens.muted,
          maxWidth,
        )
      : "",
    "</g>",
  ].filter(Boolean).join("");
}

function renderEdge(
  edge: EditorialDiagramEdge,
  positions: Map<string, Position>,
  tokens: DiagramBrandTokens,
): string {
  const from = positions.get(edge.from);
  const to = positions.get(edge.to);

  if (!from || !to) {
    throw new Error("Diagram 布局未生成全部节点坐标");
  }

  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;

  if (dx === 0 && dy === 0) return "";

  const boundaryScale = (box: Position): number =>
    Math.min(
      dx === 0 ? Number.POSITIVE_INFINITY : (box.w / 2) / Math.abs(dx),
      dy === 0 ? Number.POSITIVE_INFINITY : (box.h / 2) / Math.abs(dy),
    );

  const startScale = boundaryScale(from);
  const endScale = boundaryScale(to);

  const x1 = snap4(from.cx + dx * startScale);
  const y1 = snap4(from.cy + dy * startScale);
  const x2 = snap4(to.cx - dx * endScale);
  const y2 = snap4(to.cy - dy * endScale);

  const distance = Math.hypot(dx, dy);
  const ux = dx / distance;
  const uy = dy / distance;

  const leftX = snap4(x2 - ux * 12 - uy * 4);
  const leftY = snap4(y2 - uy * 12 + ux * 4);
  const rightX = snap4(x2 - ux * 12 + uy * 4);
  const rightY = snap4(y2 - uy * 12 - ux * 4);

  const label = edge.label
    ? text(
        edge.label,
        (x1 + x2) / 2,
        (y1 + y2) / 2 - 8,
        11,
        tokens.muted,
        152,
        "middle",
      )
    : "";

  return [
    "<g>",
    line(x1, y1, x2, y2, tokens.accent, false, 2),
    `<polygon points="${x2},${y2} ${leftX},${leftY} ` +
      `${rightX},${rightY}" fill="${tokens.accent}" />`,
    label,
    "</g>",
  ].join("");
}

export class EditorialDiagramService {
  generate(req: EditorialDiagramRequest): EditorialDiagramOutput {
    const category = validateRequest(req);
    const adjustments: string[] = [];
    const tokens = resolveTokens(req.tokens, adjustments);

    const edges = req.edges ?? [];
    const layout = createLayout(category, req.nodes, edges, tokens);
    const { width, height, positions } = layout;

    const effectiveEdges = edges.length > 0 ? edges : layout.implicitEdges;

    const edgeGraphics = effectiveEdges.map((edge) =>
      renderEdge(edge, positions, tokens)
    );

    const nodeGraphics = req.nodes.map((node) => {
      const position = positions.get(node.id);
      if (!position) {
        throw new Error(`缺少节点布局：${node.id}`);
      }
      return renderNode(node, position, tokens);
    });

    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" ` +
        `viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" ` +
        `font-family="${FONT_STACK}" role="img">`,
      `<title>${escapeXml(req.title)}</title>`,
      rect(0, 0, width, height, tokens.paper, tokens.paper, 0),
      line(48, 24, width - 48, 24, tokens.hairline),
      rect(48, 40, 4, 24, tokens.seal, tokens.seal, 0),
      text(req.title, 64, 60, 20, tokens.ink, width - 320, "start", 700),
      req.subtitle
        ? text(req.subtitle, 64, 88, 12, tokens.muted, width - 128)
        : "",
      text(
        category.toUpperCase(),
        width - 48,
        56,
        11,
        tokens.muted,
        216,
        "end",
        600,
      ),
      ...layout.background,
      ...edgeGraphics,
      ...nodeGraphics,
      line(48, height - 24, width - 48, height - 24, tokens.hairline),
      "</svg>",
    ].filter(Boolean).join("\n");

    const standaloneHtml = [
      "<!doctype html>",
      '<html lang="zh-CN">',
      "<head>",
      '<meta charset="utf-8" />',
      `<title>${escapeXml(req.title)}</title>`,
      "</head>",
      `<body>${svg}</body>`,
      "</html>",
    ].join("\n");

    const svgCheck = assertDiagramExportSafe(svg, "svg");
    const htmlCheck = assertDiagramExportSafe(standaloneHtml, "html");

    if (!svgCheck.safe || !htmlCheck.safe) {
      const violations = [
        ...new Set([...svgCheck.violations, ...htmlCheck.violations]),
      ];
      throw new Error(`Diagram 导出安全检查失败：${violations.join("；")}`);
    }

    const inkOnPaper = computeWcagContrastRatio(tokens.ink, tokens.paper);
    const mutedOnPaper = computeWcagContrastRatio(tokens.muted, tokens.paper);
    const accentOnPaper = computeWcagContrastRatio(tokens.accent, tokens.paper);

    const wcagAaPassed =
      inkOnPaper >= 4.5 &&
      mutedOnPaper >= 4.5 &&
      accentOnPaper >= 3 &&
      computeWcagContrastRatio(tokens.ink, tokens.surface) >= 4.5 &&
      computeWcagContrastRatio(tokens.muted, tokens.surface) >= 4.5 &&
      computeWcagContrastRatio(tokens.accent, tokens.surface) >= 3;

    return {
      diagramType: category,
      svg,
      standaloneHtml,
      contrastReport: {
        inkOnPaper,
        mutedOnPaper,
        accentOnPaper,
        wcagAaPassed,
        adjustments,
      },
    };
  }
}
