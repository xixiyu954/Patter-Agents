/**
 * Patter 淅语 6.2.0 — Superpowers 纪律策略。
 *
 * EngineeringHarnessService 仍是会话、阶段、审批记录及执行证据的唯一事实来源。
 * 本模块只提供纯策略：内置 skill 元数据、意图匹配、bootstrap 和工具门禁。
 * 调用方负责读取独立设置 superpowers.discipline、提供真实 GateState，
 * 并将本模块的门禁与已有门禁合取；本模块放行不代表覆盖已有拒绝。
 *
 * 15 个 skill 的原文由现有 builtin skills 注册机制提供，本模块不复制原文，
 * 不自行调用工具、不推进阶段、不生成审批或验证证据，也不读写任何持久状态。
 */
import type { HarnessPhase } from "./types";

export type DisciplineLevel = "off" | "light" | "standard" | "strict";

export const DISCIPLINE_LEVELS: readonly DisciplineLevel[] = Object.freeze(
  ["off", "light", "standard", "strict"] as const,
);

/**
 * 仅接受设置契约中的精确枚举值。
 * 非法值不得因隐式转换而意外关闭或降低纪律强度。
 */
export function normalizeDiscipline(raw: unknown): DisciplineLevel {
  return DISCIPLINE_LEVELS.find((level) => level === raw) ?? "standard";
}

export interface SuperpowersSkillMeta {
  name: string;
  phase: HarnessPhase | null;
  triggers: readonly string[];
  summary: string;
}

const PHASE_ORDER: readonly HarnessPhase[] = [
  "BRAINSTORMING",
  "WRITING_PLANS",
  "WORKTREE_SETUP",
  "TDD_IMPLEMENTING",
  "CODE_REVIEW",
  "VERIFICATION_BEFORE_COMPLETION",
  "COMPLETED",
];

function defineSkill(
  name: string,
  phase: HarnessPhase | null,
  summary: string,
  ...triggers: string[]
): SuperpowersSkillMeta {
  return Object.freeze({
    name,
    phase,
    triggers: Object.freeze([name, ...triggers]),
    summary,
  });
}

/**
 * phase 为主要适用阶段；null 表示跨阶段适用。
 * 注册顺序同时作为意图评分相同时的稳定排序依据。
 * 每个 skill 的原始注册名也是显式意图触发词。
 */
export const SUPERPOWERS_SKILLS: readonly SuperpowersSkillMeta[] = Object.freeze([
  defineSkill(
    "brainstorming",
    "BRAINSTORMING",
    "澄清需求与约束，比较备选方案，形成设计并取得用户确认后再实施。",
    "头脑风暴", "需求分析", "需求澄清", "澄清需求", "探索需求",
    "设计方案", "方案设计", "功能设计", "设计", "构思", "创意",
    "新功能", "新增功能", "开发一个", "做一个", "讨论方案",
    "重构", "开发", "实现", "做个", "brainstorm", "refactor", "implement", "design", "ideation", "new feature",
    "feature idea", "explore requirements", "clarify requirements",
  ),
  defineSkill(
    "writing-plans",
    "WRITING_PLANS",
    "将已确认的设计拆为可执行、可测试、可逐项验证的实施计划。",
    "写计划", "写个计划", "编写计划", "制定计划", "实施计划",
    "实现计划", "开发计划", "执行方案", "拆分任务", "任务分解",
    "任务拆解", "分解任务", "计划",
    "write a plan", "write plan", "implementation plan",
    "planning", "plan", "break down tasks", "task breakdown",
  ),
  defineSkill(
    "executing-plans",
    "TDD_IMPLEMENTING",
    "依据已确认的计划分批执行，在检查点核对结果并报告真实阻塞。",
    "执行计划", "实施计划中的", "按计划执行", "按计划实施",
    "执行任务清单", "开始实施", "落实计划", "照计划做",
    "execute plan", "execute the plan", "execute a plan",
    "implement the plan", "follow the plan", "run the plan",
  ),
  defineSkill(
    "dispatching-parallel-agents",
    "TDD_IMPLEMENTING",
    "识别相互独立的任务，明确边界并行派发，再检查冲突与集成结果。",
    "并行代理", "并行智能体", "并行任务", "并行执行", "并行处理",
    "并行开发", "多代理", "分派任务", "独立子任务",
    "parallel agents", "parallel tasks", "dispatch agents",
    "parallelize", "run in parallel", "independent tasks",
  ),
  defineSkill(
    "subagent-driven-development",
    "TDD_IMPLEMENTING",
    "按任务委派子代理实施，逐项核对规格符合性与代码质量。",
    "子代理驱动", "子代理开发", "子代理", "子智能体", "委派开发",
    "委派子任务", "代理驱动开发",
    "subagent", "subagents", "sub agent", "delegate implementation",
    "agent driven development", "delegate tasks",
  ),
  defineSkill(
    "using-git-worktrees",
    "WORKTREE_SETUP",
    "准备隔离的 Git 工作树，检查工作目录安全性与初始测试基线。",
    "工作树", "工作区隔离", "隔离工作区", "隔离开发",
    "创建工作树", "独立工作目录", "git 工作树",
    "worktree", "worktrees", "git worktree", "isolated workspace",
    "isolated checkout", "worktree setup",
  ),
  defineSkill(
    "finishing-a-development-branch",
    "VERIFICATION_BEFORE_COMPLETION",
    "验证开发分支结果，明确合并、保留或清理选项；实际操作仍受授权与门禁约束。",
    "完成分支", "结束分支", "合并分支", "分支收尾", "分支清理",
    "清理工作树", "提交合并请求", "准备合并",
    "finish branch", "finish development", "merge branch",
    "merge the branch", "pull request", "branch cleanup",
  ),
  defineSkill(
    "requesting-code-review",
    "CODE_REVIEW",
    "提交明确的审阅范围、目标与变更证据，请求检查规格符合性及代码质量。",
    "请求审查", "请求审阅", "代码审查", "代码审阅", "代码评审",
    "审查代码", "审阅代码", "检查代码", "帮我 review",
    "code review", "request review", "request a review",
    "review my code", "review the changes", "review the code",
  ),
  defineSkill(
    "receiving-code-review",
    "CODE_REVIEW",
    "理解审阅意见，先核验事实与技术依据，再决定如何响应或修复。",
    "收到审查意见", "收到评审意见", "审查反馈", "审阅反馈",
    "评审反馈", "审查意见", "审阅意见", "评审意见", "回应审查",
    "review feedback", "code review feedback", "review comments",
    "address review", "respond to review", "received feedback",
  ),
  defineSkill(
    "test-driven-development",
    "TDD_IMPLEMENTING",
    "先写失败测试并观察真实 RED，再最小实现至 GREEN，重构后重新验证。",
    "测试驱动", "测试先行", "先写测试", "先写失败测试",
    "红绿重构", "红灯绿灯", "红绿循环", "补回归测试", "写测试",
    "tdd", "test first", "failing test first", "red green refactor",
    "write tests first", "test driven",
  ),
  defineSkill(
    "systematic-debugging",
    "TDD_IMPLEMENTING",
    "先复现问题、收集证据并定位根因，验证假设后再修复和回归测试。",
    "系统化调试", "调试", "排查", "排错", "定位问题", "定位根因",
    "根因分析", "根因", "故障排查", "修复错误", "修复缺陷",
    "报错", "异常", "崩溃", "测试失败", "复现问题", "不工作",
    "debug", "debugging", "bug", "fix a bug", "fix bug",
    "root cause", "troubleshoot", "troubleshooting", "test failure",
    "failing tests", "test failed", "tests failed", "regression", "crash",
  ),
  defineSkill(
    "verification-before-completion",
    "VERIFICATION_BEFORE_COMPLETION",
    "在声称完成前执行适用的验证，读取实际输出与退出状态，并报告证据及局限。",
    "完成前验证", "最终验证", "验证结果", "验证修复", "验证是否通过",
    "验收", "回归验证", "运行测试", "跑测试", "确认完成", "验证",
    "verify", "verification", "verify completion", "final verification",
    "run tests", "run the tests", "check the result", "before completion",
  ),
  defineSkill(
    "using-superpowers",
    null,
    "每次响应和行动前先检查适用 skill，即使适用概率只有 1% 也要先调用。",
    "使用 superpowers", "如何使用 superpowers", "技能纪律",
    "技能选择", "查找技能", "调用技能", "技能工作流",
    "superpowers", "use superpowers", "use a skill", "find a skill",
    "skill selection", "skill workflow",
  ),
  defineSkill(
    "writing-skills",
    null,
    "以可复现的场景编写、测试并改进 skill，验证其触发条件与实际效果。",
    "编写技能", "写技能", "写一个技能", "创建技能", "新增技能",
    "修改技能", "技能开发", "编写 skill", "写 skill", "创建 skill",
    "write a skill", "create a skill", "new skill", "edit a skill",
    "skill authoring", "develop a skill",
  ),
  defineSkill(
    "diagnosing-superpowers",
    null,
    "检查 Superpowers 注册、发现、触发和执行链路，以实际证据定位失效环节。",
    "诊断 superpowers", "superpowers 失效", "superpowers 不生效",
    "技能失效", "技能不生效", "技能未触发", "技能不触发",
    "技能无法加载", "技能诊断", "skill 不生效", "skill 未触发",
    "diagnose superpowers", "superpowers not working",
    "skill not working", "skill not triggering", "skill discovery",
    "skill loading failure",
  ),
]);

export interface IntentMatch {
  skill: string;
  score: number;
  reason: string;
}

/**
 * 英文词两侧保留空格作为边界，避免 bug 命中 debug 等子串；
 * 中文保留连续文本匹配能力，同时兼容中英文紧邻输入。
 * 空白、连字符、下划线及其他标点统一视为分隔符。
 */
function intentKey(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[a-z0-9]+/g, " $& ")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
}

interface IntentRule {
  key: string;
  label: string;
  weight: number;
}

const INTENT_INDEX = SUPERPOWERS_SKILLS.map(({ name, triggers }) => {
  const seen = new Set<string>();
  const rules: IntentRule[] = [];

  for (const trigger of triggers) {
    const key = intentKey(trigger);
    const bare = key.trim();

    if (!bare || seen.has(key)) {
      continue;
    }

    seen.add(key);

    const phrase = bare.includes(" ") || /[\u3400-\u9fff]{4}/u.test(bare);
    const weight = trigger === name ? 100 : phrase ? 50 : 25;

    rules.push({ key, label: trigger, weight });
  }

  return { skill: name, rules };
});

/**
 * 确定性评分：
 * - 显式注册名（含等价分隔符）100 分；
 * - 多词短语或至少四个连续汉字的关键词 50 分；
 * - 其他关键词 25 分；
 * - 取最高基础分，每个额外的不同命中加 5 分，最多加 20 分。
 *
 * 相同关键词重复出现不累加；总分封顶 100。
 * ES2022 稳定排序保证同分时维持技能目录顺序。
 */
export function matchSuperpowersIntent(
  text: string,
  limit?: number,
): IntentMatch[] {
  if (typeof text !== "string" || !text.trim()) {
    return [];
  }

  const take =
    typeof limit === "number" && !Number.isNaN(limit)
      ? Math.max(1, Math.min(5, Math.trunc(limit)))
      : 3;

  const input = intentKey(text);
  const matches: IntentMatch[] = [];

  for (const { skill, rules } of INTENT_INDEX) {
    const hits: string[] = [];
    let best = 0;

    for (const rule of rules) {
      if (input.includes(rule.key)) {
        hits.push(rule.label);
        best = Math.max(best, rule.weight);
      }
    }

    if (hits.length === 0) {
      continue;
    }

    const bonus = Math.min(4, hits.length - 1) * 5;
    matches.push({
      skill,
      score: Math.min(100, best + bonus),
      reason: `命中关键词：${hits.slice(0, 3).join("、")}`,
    });
  }

  matches.sort((a, b) => b.score - a.score);
  return matches.slice(0, take);
}

export interface GateTool {
  name: string;
  riskLevel?: string;
  source?: string;
}

export interface GateState {
  phase: HarnessPhase;
  designApproved: boolean;
  planApproved: boolean;
  worktreeReady: boolean;
  tddRedObserved: boolean;
  reviewPassed: boolean;
}

const HARNESS_STEPS = [
  [
    "harness_brainstorm",
    "澄清目标、范围、约束和验收条件，形成可供用户确认的设计。",
  ],
  [
    "harness_approve_design",
    "仅在用户明确确认设计后记录确认；不得代替用户批准。",
  ],
  [
    "harness_approve_plan",
    "设计确认后编写可测试的实施计划，仅在用户明确确认计划后记录确认。",
  ],
  [
    "harness_setup_worktree",
    "准备隔离工作树，核实实际结果，等待服务确认进入实施阶段。",
  ],
  [
    "harness_record_tdd_cycle",
    "据实记录测试失败、最小实现和测试通过的循环；不得补造 RED 或 GREEN。",
  ],
  [
    "harness_complete_session",
    "仅在审阅通过且完成前验证证据齐备后请求结束会话；以服务实际结果为准。",
  ],
] as const;

export const HARNESS_TOOL_NAMES: readonly string[] = Object.freeze(
  HARNESS_STEPS.map(([name]) => name),
);

function toolKey(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

/**
 * 风险标签不能覆盖明确的写工具名。
 * 去掉命名空间分隔符及不同命名风格之间的分隔符，
 * 统一识别 write_file、writeFile、workspace.applyPatch 等形态。
 */
function hasWorkspaceWriteName(name: string): boolean {
  const flat = name.toLowerCase().replace(/[^a-z0-9]/g, "");

  return (
    /(?:write(?:to|text|binary)?|edit|patch|append(?:to)?|delete|create|save|update|remove|rename|move|copy|replace(?:in)?)file/.test(flat) ||
    /apply(?:patch|diff|edits?)/.test(flat) ||
    /(?:create|delete|remove|rename|move|copy)(?:directory|folder)/.test(flat) ||
    /^(?:write|edit|multiedit|notebookedit|patch|filewrite|fileedit|filepatch|filedelete|filecreate)$/.test(flat)
  );
}

/**
 * 工具轨门禁不依赖意图匹配结果：关键词未命中不能绕过写门禁。
 *
 * light 只检查设计和计划双确认，command_exec 同样属于写操作。
 * standard/strict 在前三个阶段均阻止写操作（含 command_exec）。
 * 后续阶段以 Harness 的真实 phase 为准，不自行推导阶段或修改状态。
 * 尤其不能用尚未观察到 RED 作为禁止编写首个失败测试的条件。
 */
export function disciplineGateDecision(
  level: DisciplineLevel,
  state: GateState | null,
  tool: GateTool,
): { allowed: boolean; reason?: string } {
  const discipline = normalizeDiscipline(level);

  if (discipline === "off" || state === null) {
    return { allowed: true };
  }

  const name = typeof tool.name === "string" ? tool.name : "";

  // 只豁免约定的工具名及前缀，不对子串或任意命名空间进行豁免。
  if (
    name.startsWith("harness_") ||
    name === "generate_editorial_diagram" ||
    name.startsWith("diagram_")
  ) {
    return { allowed: true };
  }

  const risk = toolKey(tool.riskLevel);
  const writeByName = hasWorkspaceWriteName(name);

  if (risk === "read_only" && !writeByName) {
    return { allowed: true };
  }

  const command = risk === "command_exec";
  const declaredExternal = risk === "external_side_effect";
  const declaredWorkspace = risk === "workspace_write";

  // 未知或缺失风险标签的 MCP 工具不能按只读处理。
  // 在区分写入类别的阶段，同时考虑其工作区写入和外部副作用风险。
  const opaqueMcp =
    toolKey(tool.source) === "mcp" &&
    risk !== "read_only" &&
    !declaredWorkspace &&
    !command &&
    !declaredExternal;

  const workspaceWrite = writeByName || declaredWorkspace || opaqueMcp;
  const externalEffect = declaredExternal || opaqueMcp;

  if (!workspaceWrite && !command && !externalEffect) {
    // 不属于契约定义的写操作；其他工具权限仍由已有门禁处理。
    return { allowed: true };
  }

  const deny = (reason: string): { allowed: boolean; reason: string } => ({
    allowed: false,
    reason: `[Superpowers/${discipline}/${state.phase}] ${reason}`,
  });

  if (discipline === "light") {
    if (state.designApproved !== true || state.planApproved !== true) {
      return deny(
        "设计与计划尚未全部获得用户明确确认，禁止写入、执行命令及产生外部副作用。",
      );
    }

    return { allowed: true };
  }

  switch (state.phase) {
    case "BRAINSTORMING":
      return deny(
        "当前处于需求与设计阶段，禁止写操作及命令执行。请先完成设计并取得用户确认。",
      );

    case "WRITING_PLANS":
      return deny(
        "当前处于计划编写阶段，禁止写操作及命令执行。请先完成实施计划并取得用户确认。",
      );

    case "WORKTREE_SETUP":
      return deny(
        "工作树准备阶段禁止普通写操作及命令执行。请通过 harness_setup_worktree 准备工作树，等待阶段实际推进。",
      );

    case "TDD_IMPLEMENTING":
      if (discipline === "strict" && externalEffect) {
        return deny(
          "严格模式在 TDD 实施阶段禁止外部副作用；请先完成实施、测试与审阅。",
        );
      }

      return { allowed: true };

    case "CODE_REVIEW":
      if (workspaceWrite) {
        return deny(
          "代码审阅阶段禁止修改工作区。可执行审阅和测试命令；如需修复，应先由 Harness 恢复到可实施阶段。",
        );
      }

      if (
        discipline === "strict" &&
        externalEffect &&
        state.reviewPassed !== true
      ) {
        return deny(
          "严格模式在审阅实际通过前禁止外部副作用，不得以进入审阅阶段代替审阅通过。",
        );
      }

      return { allowed: true };

    case "VERIFICATION_BEFORE_COMPLETION":
      if (workspaceWrite || externalEffect) {
        return deny(
          "完成前验证阶段禁止修改工作区及产生外部副作用，仅可执行适用的验证命令和只读检查。",
        );
      }

      return { allowed: true };

    case "COMPLETED":
      return deny(
        "会话已经完成，禁止继续写入、执行命令或产生外部副作用。",
      );

    default:
      return deny("无法识别当前 Harness 阶段，已失败关闭所有写操作。");
  }
}

function skillNamesForPhase(phase: HarnessPhase | null): string {
  return SUPERPOWERS_SKILLS
    .filter((skill) => skill.phase === phase)
    .map((skill) => skill.name)
    .join("、");
}

const PHASE_SKILL_MAP: readonly string[] = Object.freeze([
  ...PHASE_ORDER.map((phase) =>
    phase === "COMPLETED"
      ? "- COMPLETED → 终态；不再执行写操作，不自行重开或推进会话。"
      : `- ${phase} → ${skillNamesForPhase(phase)}`,
  ),
  `- 跨阶段 → ${skillNamesForPhase(null)}`,
]);

const BOOTSTRAP_MAX_LENGTH = 6000;

function bootstrapDescription(
  skill: SuperpowersSkillMeta,
  descriptions: Readonly<Record<string, string>> | undefined,
  maxLength: number,
): string {
  const supplied =
    descriptions && Object.hasOwn(descriptions, skill.name)
      ? descriptions[skill.name]
      : undefined;

  const cleaned =
    typeof supplied === "string"
      ? supplied.replace(/\s+/gu, " ").trim()
      : "";

  const text = cleaned || skill.summary;

  if (text.length <= maxLength) {
    return text;
  }

  if (maxLength <= 0) {
    return "";
  }

  // 按 UTF-16 长度控制预算，截断时不留下孤立的高代理项。
  const prefix = text
    .slice(0, maxLength - 1)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd();

  return `${prefix}…`;
}

export function buildSuperpowersBootstrap(input: {
  level: DisciplineLevel;
  phase: HarnessPhase | null;
  skillDescriptions?: Readonly<Record<string, string>>;
}): string {
  const level = normalizeDiscipline(input.level);

  if (level === "off") {
    return "";
  }

  const phase =
    input.phase === null
      ? "无活动会话"
      : PHASE_ORDER.includes(input.phase)
        ? input.phase
        : "未知阶段（停止推进）";

  const title =
    `【Superpowers 6.2.0｜superpowers.discipline=${level}｜当前阶段：${phase}】`;

  const discipline =
    "using-superpowers：先查 skill 再行动。理解请求和发起工具调用前都要检查适用技能；即使只有 1% 的可能适用，也必须先调用对应 skill，阅读并遵循其原文。";

  if (level === "light") {
    return [
      title,
      discipline,
      "活动会话中，设计与计划均须用户明确确认；双确认前禁止写入、命令执行及外部副作用。",
      `Harness 工具：${HARNESS_TOOL_NAMES.join("、")}。`,
      "仅据真实工具结果推进；缺少确认或执行失败时停止，不得伪造证据或声称完成。",
    ].join("\n");
  }

  const head = [
    title,
    discipline,
    "双轨检查：根据用户意图发现候选技能，并在每次调用工具前重新核对技能与阶段门禁。意图匹配只是提示，不能代替技能调用、用户批准或实际授权。",
    "流程技能优先于实施技能。出现失败或意外结果时，先使用 systematic-debugging 收集证据、定位根因，不凭猜测修改。",
    "【内置技能目录：15 项】",
  ].join("\n") + "\n";

  const tailLines = [
    "【阶段 → skill】",
    ...PHASE_SKILL_MAP,
    "【Harness 工具与推进规则】",
    ...HARNESS_STEPS.map(
      ([name, rule], index) => `${index + 1}. ${name}：${rule}`,
    ),
    "严格按上述阶段顺序推进。以 EngineeringHarnessService 实际返回的阶段、审批及证据为准；不得自行切换阶段或用文字声明代替工具调用。",
    "实施时先编写失败测试并亲自观察 RED，再做最小实现至 GREEN，最后重构并复验。未真正运行的测试不得记为通过。",
    "审阅时核对规格和代码质量，验证反馈的技术依据；需要修改时不得在审阅或验证阶段绕过写门禁。",
    "完成前重新运行适用的验证，读取真实输出与退出状态，说明未验证项。只有服务实际进入 COMPLETED 才可报告会话完成。",
    "【工具纪律】",
    "BRAINSTORMING、WRITING_PLANS、WORKTREE_SETUP 禁止普通写操作和 command_exec；TDD_IMPLEMENTING 可实施及测试。",
    "CODE_REVIEW 禁止工作区写入；VERIFICATION_BEFORE_COMPLETION 禁止工作区写入及外部副作用。两阶段均允许适用的审阅或验证命令，不得借命令绕过写门禁。",
    "COMPLETED 禁止一切普通写操作。只读工具、harness_*、generate_editorial_diagram 和 diagram_* 可用于其约定用途，不得借豁免绕过纪律。",
  ];

  if (level === "strict") {
    tailLines.push(
      "【严格模式附加纪律】",
      "不得跳步，不得自述完成。每次推进都必须有真实审批和相应执行证据；不得把准备执行、已经尝试或工具调用请求当作成功结果。",
      "TDD_IMPLEMENTING 阶段及审阅实际通过前，禁止 external_side_effect；不得提前发布、推送或触发其他外部副作用。",
    );
  }

  tailLines.push(
    "【失败关闭】",
    "技能不可用、调用失败、阶段不明、用户尚未确认、门禁拒绝或证据不足时，停止受影响的操作并说明阻塞及所需条件。不得伪造工具返回、审批、测试、审阅或完成状态。",
  );

  const tail = tailLines.join("\n");

  // 先预留全部固定内容和每个技能名称，再均分描述预算。
  // 禁止对最终 bootstrap 整体截断，以免丢失后部阶段规则或失败关闭说明。
  const catalogOverhead = SUPERPOWERS_SKILLS.reduce(
    (size, skill) => size + `- ${skill.name}：\n`.length,
    0,
  );

  const descriptionBudget = Math.max(
    0,
    Math.floor(
      (BOOTSTRAP_MAX_LENGTH - head.length - tail.length - catalogOverhead) /
        SUPERPOWERS_SKILLS.length,
    ),
  );

  const catalog = SUPERPOWERS_SKILLS.map((skill) => {
    const description = bootstrapDescription(
      skill,
      input.skillDescriptions,
      descriptionBudget,
    );

    return `- ${skill.name}：${description}\n`;
  }).join("");

  return head + catalog + tail;
}

/**
 * 零依赖、无 I/O 的显式自检入口。
 * 不在模块导入时自动执行；返回空数组表示所有断言通过。
 */
export function runSuperpowers620SelfTests(): string[] {
  const failures: string[] = [];

  function check(condition: boolean, label: string): void {
    if (!condition) {
      failures.push(label);
    }
  }

  for (const level of DISCIPLINE_LEVELS) {
    check(
      normalizeDiscipline(level) === level,
      `normalize: 合法值 ${level}`,
    );
  }

  const invalidLevels: unknown[] = [
    undefined, null, false, true, 0, 1, "", "unknown", "OFF", " off ", {}, [],
  ];

  for (const [index, value] of invalidLevels.entries()) {
    check(
      normalizeDiscipline(value) === "standard",
      `normalize: 非法值 #${index} 应回退 standard`,
    );
  }

  check(
    SUPERPOWERS_SKILLS.length === 15 &&
      new Set(SUPERPOWERS_SKILLS.map((skill) => skill.name)).size === 15,
    "skills: 必须有 15 个互不重复的注册名",
  );

  check(
    HARNESS_TOOL_NAMES.length === 6 &&
      new Set(HARNESS_TOOL_NAMES).size === 6,
    "harness: 必须有 6 个互不重复的推进工具名",
  );

  for (const skill of SUPERPOWERS_SKILLS) {
    check(
      skill.triggers.some((trigger) => /[\u3400-\u9fff]/u.test(trigger)) &&
        skill.triggers.some((trigger) => /[a-z]/i.test(trigger)) &&
        skill.summary.trim().length > 0,
      `skills: ${skill.name} 缺少双语触发词或摘要`,
    );

    check(
      matchSuperpowersIntent(skill.name, 1)[0]?.skill === skill.name,
      `intent: 显式技能名 ${skill.name}`,
    );
  }

  check(
    matchSuperpowersIntent("").length === 0 &&
      matchSuperpowersIntent(" \n\t ").length === 0,
    "intent: 空文本应返回空数组",
  );

  check(
    matchSuperpowersIntent("先头脑风暴，讨论新功能的设计方案")[0]?.skill ===
      "brainstorming",
    "intent: 中文 brainstorming",
  );

  check(
    matchSuperpowersIntent("Let's BRAINSTORM a new feature.")[0]?.skill ===
      "brainstorming",
    "intent: 英文 brainstorming 及大小写归一",
  );

  check(
    matchSuperpowersIntent("测试失败了，请排查这个 bug 的根因")[0]?.skill ===
      "systematic-debugging",
    "intent: 中文 debugging",
  );

  check(
    matchSuperpowersIntent("Please debug the failing tests.")[0]?.skill ===
      "systematic-debugging",
    "intent: 英文 debugging",
  );

  check(
    matchSuperpowersIntent("debugger").length === 0,
    "intent: 英文关键词不得匹配无关词内子串",
  );

  const allNames = SUPERPOWERS_SKILLS.map((skill) => skill.name).join(" ");
  const firstMatch = matchSuperpowersIntent(allNames, 5);

  check(
    matchSuperpowersIntent(allNames, 0).length === 1 &&
      matchSuperpowersIntent(allNames, -10).length === 1 &&
      matchSuperpowersIntent(allNames, 2.9).length === 2 &&
      matchSuperpowersIntent(allNames, 99).length === 5 &&
      matchSuperpowersIntent(allNames, Number.NaN).length === 3,
    "intent: limit 钳制、取整与默认值",
  );

  check(
    JSON.stringify(firstMatch) ===
      JSON.stringify(matchSuperpowersIntent(allNames, 5)) &&
      firstMatch[0]?.skill === "brainstorming" &&
      firstMatch.every(
        (match) =>
          match.score > 0 &&
          match.score <= 100 &&
          match.reason.length > 0,
      ),
    "intent: 确定性评分、稳定排序及命中理由",
  );

  function stateAt(phase: HarnessPhase): GateState {
    const index = PHASE_ORDER.indexOf(phase);

    return {
      phase,
      designApproved: index >= 1,
      planApproved: index >= 2,
      worktreeReady: index >= 3,
      tddRedObserved: index >= 4,
      reviewPassed: index >= 5,
    };
  }

  // 测试夹具只描述工具元数据，不调用或声明任何实际注册 API。
  // W = 工作区写入，C = 命令，E = 外部副作用。
  // 各字符串包含该阶段、该强度应放行的写操作类别。
  const matrix: ReadonlyArray<
    readonly [phase: HarnessPhase, light: string, standard: string, strict: string]
  > = [
    ["BRAINSTORMING", "", "", ""],
    ["WRITING_PLANS", "", "", ""],
    ["WORKTREE_SETUP", "WCE", "", ""],
    ["TDD_IMPLEMENTING", "WCE", "WCE", "WC"],
    ["CODE_REVIEW", "WCE", "CE", "C"],
    ["VERIFICATION_BEFORE_COMPLETION", "WCE", "C", "C"],
    ["COMPLETED", "WCE", "", ""],
  ];

  const probes: ReadonlyArray<readonly [string, GateTool]> = [
    ["W", { name: "fixture", riskLevel: "workspace_write" }],
    ["C", { name: "fixture", riskLevel: "command_exec" }],
    ["E", { name: "fixture", riskLevel: "external_side_effect" }],
    ["W", { name: "write_file", riskLevel: "read_only" }],
    ["W", { name: "workspace.applyPatch" }],
    ["W", { name: "workspace.writeFile", riskLevel: "command_exec" }],
    ["C", { name: "fixture", riskLevel: "command_exec", source: "mcp" }],
  ];

  const exemptNames = [
    ...HARNESS_TOOL_NAMES,
    "generate_editorial_diagram",
    "diagram_fixture",
  ];

  for (const [phase, light, standard, strict] of matrix) {
    const state = stateAt(phase);
    const expected: Record<DisciplineLevel, string> = {
      off: "WCE",
      light,
      standard,
      strict,
    };

    for (const level of DISCIPLINE_LEVELS) {
      const label = `${level}/${phase}`;

      for (const [category, tool] of probes) {
        const decision = disciplineGateDecision(level, state, tool);
        const shouldAllow = expected[level].includes(category);

        check(
          decision.allowed === shouldAllow &&
            (decision.allowed || Boolean(decision.reason?.trim())),
          `gate: ${label} ${tool.name}/${tool.riskLevel ?? "未标注"}/${category}`,
        );
      }

      check(
        disciplineGateDecision(level, state, {
          name: "fixture",
          riskLevel: "read_only",
        }).allowed &&
          disciplineGateDecision(level, state, {
            name: "fixture",
            riskLevel: "read_only",
            source: "mcp",
          }).allowed,
        `gate: ${label} 只读工具应放行`,
      );

      for (const name of exemptNames) {
        check(
          disciplineGateDecision(level, state, {
            name,
            riskLevel: "external_side_effect",
          }).allowed,
          `gate: ${label} 推进或图示工具 ${name} 应豁免`,
        );
      }

      check(
        disciplineGateDecision(level, null, {
          name: "delete_file",
          riskLevel: "workspace_write",
        }).allowed,
        `gate: ${level} 无会话应放行`,
      );
    }
  }

  const start = stateAt("BRAINSTORMING");
  const implementing = stateAt("TDD_IMPLEMENTING");
  const reviewing = stateAt("CODE_REVIEW");
  const verifying = stateAt("VERIFICATION_BEFORE_COMPLETION");
  const completed = stateAt("COMPLETED");

  const writeNames = [
    "write_file",
    "edit_file",
    "patch_file",
    "apply_diff",
    "apply_patch",
    "delete_file",
    "create_file",
    "workspace.applyPatch",
    "workspace.writeFile",
    "workspace.editFile",
  ];

  for (const name of writeNames) {
    check(
      !disciplineGateDecision("standard", start, {
        name,
        riskLevel: "read_only",
      }).allowed,
      `gate: 写工具名不得被 read_only 覆盖：${name}`,
    );
  }

  check(
    !disciplineGateDecision(
      "light",
      { ...start, designApproved: false, planApproved: true },
      { name: "write_file" },
    ).allowed &&
      !disciplineGateDecision(
        "light",
        { ...start, designApproved: true, planApproved: false },
        { name: "write_file" },
      ).allowed &&
      disciplineGateDecision(
        "light",
        { ...start, designApproved: true, planApproved: true },
        { name: "write_file" },
      ).allowed,
    "gate: light 必须同时确认设计和计划，且不额外设阶段门",
  );

  check(
    !disciplineGateDecision(
      "standard",
      { ...start, designApproved: true, planApproved: true },
      { name: "write_file" },
    ).allowed,
    "gate: standard 不得因审批标志提前绕过阶段门",
  );

  check(
    disciplineGateDecision(
      "strict",
      { ...implementing, tddRedObserved: false },
      { name: "write_file" },
    ).allowed,
    "gate: 不得拦死首个失败测试的编写",
  );

  check(
    disciplineGateDecision(
      "strict",
      { ...reviewing, reviewPassed: true },
      { name: "fixture", riskLevel: "external_side_effect" },
    ).allowed,
    "gate: strict 审阅实际通过后的 CODE_REVIEW 外部副作用判断",
  );

  const opaqueMcp: GateTool = { name: "fixture", source: "mcp" };

  check(
    !disciplineGateDecision("light", start, opaqueMcp).allowed &&
      !disciplineGateDecision("standard", reviewing, opaqueMcp).allowed &&
      !disciplineGateDecision("standard", verifying, opaqueMcp).allowed &&
      !disciplineGateDecision("strict", implementing, opaqueMcp).allowed &&
      !disciplineGateDecision("standard", completed, {
        ...opaqueMcp,
        riskLevel: "unknown",
      }).allowed &&
      disciplineGateDecision("off", completed, opaqueMcp).allowed,
    "gate: 未知风险的 MCP 工具必须按写操作保守处理",
  );

  check(
    !disciplineGateDecision("standard", completed, {
      name: "fixture.harness_brainstorm",
      riskLevel: "workspace_write",
    }).allowed,
    "gate: 非约定命名空间不得利用 harness_ 子串获得豁免",
  );

  const offBootstrap = buildSuperpowersBootstrap({
    level: "off",
    phase: "COMPLETED",
  });

  const lightBootstrap = buildSuperpowersBootstrap({
    level: "light",
    phase: null,
  });

  const standardBootstrap = buildSuperpowersBootstrap({
    level: "standard",
    phase: "TDD_IMPLEMENTING",
  });

  const strictBootstrap = buildSuperpowersBootstrap({
    level: "strict",
    phase: "CODE_REVIEW",
  });

  check(offBootstrap === "", "bootstrap: off 必须返回空字符串");

  check(
    lightBootstrap.length > 0 &&
      lightBootstrap.length < standardBootstrap.length &&
      HARNESS_TOOL_NAMES.every((name) => lightBootstrap.includes(name)),
    "bootstrap: light 应为包含全部推进工具的精简版",
  );

  check(
    standardBootstrap.length <= BOOTSTRAP_MAX_LENGTH &&
      standardBootstrap.includes("1%") &&
      standardBootstrap.includes("失败关闭") &&
      standardBootstrap.includes("当前阶段：TDD_IMPLEMENTING") &&
      SUPERPOWERS_SKILLS.every((skill) =>
        standardBootstrap.includes(`- ${skill.name}：${skill.summary}`),
      ) &&
      PHASE_ORDER.every((phase) => standardBootstrap.includes(phase)) &&
      HARNESS_TOOL_NAMES.every((name) => standardBootstrap.includes(name)),
    "bootstrap: standard 目录、阶段、推进工具、纪律及长度",
  );

  check(
    strictBootstrap.length <= BOOTSTRAP_MAX_LENGTH &&
      strictBootstrap.includes("不得跳步") &&
      strictBootstrap.includes("不得自述完成") &&
      strictBootstrap.includes("external_side_effect"),
    "bootstrap: strict 附加纪律",
  );

  const descriptions: Record<string, string> = {};

  for (const skill of SUPERPOWERS_SKILLS) {
    descriptions[skill.name] = `自定义描述 ${"验证内容".repeat(2000)}`;
  }

  descriptions["writing-plans"] = " \n\t ";

  const longBootstrap = buildSuperpowersBootstrap({
    level: "standard",
    phase: "VERIFICATION_BEFORE_COMPLETION",
    skillDescriptions: descriptions,
  });

  const planSkill = SUPERPOWERS_SKILLS.find(
    (skill) => skill.name === "writing-plans",
  );

  check(
    longBootstrap.length <= BOOTSTRAP_MAX_LENGTH &&
      longBootstrap.includes("- brainstorming：自定义描述") &&
      planSkill !== undefined &&
      longBootstrap.includes(`- writing-plans：${planSkill.summary}`) &&
      SUPERPOWERS_SKILLS.every((skill) =>
        longBootstrap.includes(`- ${skill.name}：`),
      ) &&
      longBootstrap.includes("【失败关闭】") &&
      HARNESS_TOOL_NAMES.every((name) => longBootstrap.includes(name)),
    "bootstrap: 超长描述预算、空白回退及末尾纪律完整性",
  );

  return failures;
}
