// Patter v6.1 · 灵枢舰队 · Orca 多智能体指挥舱
// Fleet IPC keeps the original engine/model task schema.
// Catalogue selections are identified separately from execution metadata.

const P6_DIAGRAM_LABELS: Array<{ id: string; label: string }> = [
  { id: "architecture-layers", label: "分层系统架构 (architecture-layers)" },
  { id: "system-flow", label: "系统数据流 (system-flow)" },
  { id: "sequence-lanes", label: "多智能体时序泳道 (sequence-lanes)" },
  { id: "comparison-split", label: "多模型方案对比 (comparison-split)" },
  { id: "quadrant-matrix", label: "决策四象限矩阵 (quadrant-matrix)" },
  { id: "timeline-horizontal", label: "横向演进时间线 (timeline-horizontal)" },
  { id: "funnel-pipeline", label: "工程门禁漏斗 (funnel-pipeline)" },
  { id: "hub-and-spoke", label: "星型总控枢纽 (hub-and-spoke)" },
  { id: "decision-tree", label: "路由决策树 (decision-tree)" },
  { id: "roadmap-milestones", label: "里程碑路线图 (roadmap-milestones)" }
];

const P6_HARNESS_PHASES: Array<{ id: string; label: string; short: string }> = [
  { id: "BRAINSTORMING", label: "方案构思", short: "构思" },
  { id: "WRITING_PLANS", label: "计划拆解", short: "计划" },
  { id: "WORKTREE_SETUP", label: "工作树隔离", short: "隔离" },
  { id: "TDD_IMPLEMENTING", label: "TDD 实作", short: "实作" },
  { id: "CODE_REVIEW", label: "代码审阅", short: "审阅" },
  { id: "VERIFICATION_BEFORE_COMPLETION", label: "证据校验", short: "校验" },
  { id: "COMPLETED", label: "玉润交付", short: "完成" }
];

interface P6FleetTaskInput {
  id: string;
  title: string;
  prompt: string;
  engine: P6FleetEngine;
  modelId?: string;
  dispatchMode: "split" | "race";
  raceGroupId?: string;
  dependsOn?: string[];
}

interface P6FleetLaunchInput {
  goal: string;
  repoRoot: string;
  dispatchMode: "split" | "race";
  shareResults: boolean;
  tasks: P6FleetTaskInput[];
}

interface P6FleetDraft {
  uid: string;
  id: string;
  title: string;
  prompt: string;
  engine: P6FleetEngine;
  modelId: string;
  channelId: string;
  dependsOn: string[];
  enabled: boolean;
}

interface P6FleetModelChoice {
  id: string;
  modelId: string;
  label: string;
  info: P6SourceInfo;
}

function p6WorkerStatusMeta(
  status: string,
  reviewStatus?: string
): { label: string; tone: "ok" | "live" | "warn" | "err" | "muted" } {
  if (reviewStatus === "discarded") return { label: "已丢弃", tone: "muted" };
  if (reviewStatus === "merged") return { label: "已合并", tone: "ok" };
  if (status === "completed") return { label: "已完成", tone: "ok" };
  if (status === "running") return { label: "推演中", tone: "live" };
  if (status === "queued") return { label: "排队中", tone: "muted" };
  if (status === "awaiting_review") {
    if (reviewStatus === "attested") return { label: "已确认待合", tone: "ok" };
    if (reviewStatus === "acp_passed") return { label: "ACP 通过", tone: "ok" };
    if (reviewStatus === "acp_blocked") return { label: "待修订", tone: "warn" };
    return { label: "待审阅", tone: "warn" };
  }
  if (status === "failed") return { label: "执行失败", tone: "err" };
  if (status === "aborted") return { label: "已中止", tone: "muted" };
  return { label: status || "未知", tone: "muted" };
}

function p6ShortTime(iso?: string): string {
  if (!iso) return "";
  const match = String(iso).match(/T(\d{2}:\d{2}:\d{2})/);
  return match ? match[1] : "";
}

function p6RepoBase(repoRoot: string): string {
  const parts = String(repoRoot || "").replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || repoRoot || "未选仓库";
}

function p6BuildDiagramNodesFromText(raw: string): {
  nodes: Array<{ id: string; label: string; sublabel?: string; lane?: string; highlight?: boolean }>;
  edges: Array<{ from: string; to: string; label?: string }>;
} {
  const lines = String(raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 12);

  const effective = lines.length ? lines : [
    "天青水镜主控台 | 统一意图与审批门禁 | 交互层",
    "Orca 舰队编排器 | DAG 分工与多模型赛马 | 编排层",
    "独立 Git Worktree | 每 Worker 专属分支沙箱 | 隔离层",
    "逐行 Diff + ACP 审阅 | 批注退回与审批合并 | 验收层"
  ];

  const nodes = effective.map((line, i) => {
    const segs = line.split(/[|｜]/).map((s) => s.trim());
    return {
      id: `n${i + 1}`,
      label: (segs[0] || `节点 ${i + 1}`).slice(0, 48),
      ...(segs[1] ? { sublabel: segs[1].slice(0, 64) } : {}),
      ...(segs[2] ? { lane: segs[2].slice(0, 24) } : {}),
      ...(i === 1 ? { highlight: true } : {})
    };
  });

  const edges: Array<{ from: string; to: string; label?: string }> = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    edges.push({ from: nodes[i].id, to: nodes[i + 1].id });
  }
  return { nodes, edges };
}

function p6FleetModelChoices(
  engine: P6FleetEngine,
  channels: P6Channel[],
  modelOptions: string[]
): P6FleetModelChoice[] {
  const models = Array.from(new Set([
    ...modelOptions,
    ...channels.map((c) => c.model)
  ].filter((model) => Boolean(model) && !/^antigravity/i.test(model))));

  if (engine !== "native") {
    return [{
      id: engine + ":default", modelId: "", label: p6EngineName(engine) + " · 使用本机默认模型",
      info: { source: p6EngineName(engine), siteName: "本机 CLI", groupName: "", model: "CLI 默认", local: true }
    }, ...models.map((model) => ({
      id: `${engine}:${model}`,
      modelId: model,
      label: `[${p6EngineName(engine)} · 本地执行] ${model}`,
      info: {
        source: p6EngineName(engine),
        siteName: "本机 CLI",
        groupName: "",
        model,
        local: true,
        hint: "由本机 CLI 配置选路"
      }
    }))];
  }

  const choices: P6FleetModelChoice[] = channels.map((channel) => ({
    id: channel.id,
    modelId: channel.model,
    label: p6ChannelOptionLabel(channel),
    info: {
      source: "内置灵枢 Agent",
      siteName: channel.siteName,
      groupName: channel.groupName,
      multiplier: channel.multiplier,
      model: channel.model,
      local: false,
      hint: "目录候选 · 主进程选路"
    }
  }));

  for (const model of models) {
    if (channels.some((channel) => channel.model === model)) continue;
    choices.push({
      id: `native:auto:${model}`,
      modelId: model,
      label: `[内置 Agent · 主进程自动选路] ${model} · 目录未核实`,
      info: {
        source: "内置灵枢 Agent",
        siteName: "主进程自动选路",
        groupName: "分组未回传",
        model,
        local: false,
        hint: "目录未核实"
      }
    });
  }

  if (!channels.some(c => c.keyId && c.callable)) choices.unshift({
    id: "native:auto", modelId: "", label: "自动选路 · 请先配置可用密钥或改选本机 CLI",
    info: { source: "内置灵枢 Agent", siteName: "自动选路", groupName: "", model: "自动", local: false }
  });
  return choices;
}

function p6FleetSourceKey(fleetId: string, taskId: string): string {
  return JSON.stringify([fleetId, taskId]);
}

function createP6OrcaFleetView(host: P6HostRuntime) {
  const { React, jsx, jsxs } = host;
  const { el, div, btn, input, area, pick, title, badges } = createP6ChannelKit(host);
  const { P6DiffReviewer } = createP6DiffReviewer(host);

  function P6FleetLaunchModal(props: {
    initialGoal: string;
    initialRepo: string;
    initialMode: "split" | "race";
    initialChannelId?: string;
    modelOptions: string[];
    channels: P6Channel[];
    agents: P6ExternalAgent[];
    analytics: P6QuotaAnalytics | null;
    onClose: () => void;
    onLaunch: (payload: P6FleetLaunchInput, hints: Record<string, P6SourceInfo>) => Promise<void>;
  }): HostElement67 {
    const nativeOptions = p6FleetModelChoices("native", props.channels, props.modelOptions);
    const callable = nativeOptions.filter(o => props.channels.some(c => c.id === o.id && c.keyId && c.callable));
    const initialChoice = callable.find(o => o.id === props.initialChannelId) || callable[0] || nativeOptions[0];
    const secondChoice = callable.find(o => o.modelId !== initialChoice?.modelId) || initialChoice;
    const thirdChoice = callable.find(o => o.modelId !== initialChoice?.modelId && o.modelId !== secondChoice?.modelId) || secondChoice;
    const [shareResults, setShareResults] = React.useState(false);

    const makeDraft = (
      id: string,
      rowTitle: string,
      prompt: string,
      choice: P6FleetModelChoice | undefined,
      enabled = true
    ): P6FleetDraft => ({
      uid: id,
      id,
      title: rowTitle,
      prompt,
      engine: "native",
      modelId: choice?.modelId || "",
      channelId: choice?.id || "",
      dependsOn: [],
      enabled
    });

    const [mode, setMode] = React.useState<"split" | "race">(props.initialMode);
    const [repoRoot, setRepoRoot] = React.useState(props.initialRepo);
    const [goal, setGoal] = React.useState(props.initialGoal);
    const [busy, setBusy] = React.useState(false);
    const [errText, setErrText] = React.useState("");
    const [racePrompt, setRacePrompt] = React.useState(props.initialGoal);
    const rowCounter = React.useRef(3);
    const submitting = React.useRef(false);

    const [splitRows, setSplitRows] = React.useState<P6FleetDraft[]>([
      makeDraft(
        "core",
        "核心逻辑与接口实现",
        "在隔离 Worktree 中完成核心模块设计与代码实现，保持代码清晰与类型安全。",
        initialChoice
      ),
      makeDraft(
        "verify",
        "单测与边界自检",
        "补充边界测试用例与文档说明，核验所有改动无回归风险。",
        secondChoice
      )
    ]);

    const [raceRows, setRaceRows] = React.useState<P6FleetDraft[]>([
      makeDraft("racer_1", "一号方案", "", initialChoice),
      makeDraft("racer_2", "二号方案", "", secondChoice),
      makeDraft("racer_3", "三号方案", "", thirdChoice, false)
    ]);

    const codex = p6AgentByKind(props.agents, "codex");
    const claude = p6AgentByKind(props.agents, "claude");

    const engineChoices: P6Choice[] = [
      ["native", "内置 Native Agent（中转 API）"],
      ["codex_cli", `本机 Codex CLI · ${codex?.installed ? "已安装" : codex ? "未安装" : "未检测"}`],
      ["claude_cli", `本机 Claude Code CLI · ${claude?.installed ? "已安装" : claude ? "未安装" : "未检测"}`]
    ];

    const activeRows = mode === "split" ? splitRows : raceRows.filter((r) => r.enabled);
    const workerCount = activeRows.length;
    // A stage is the earliest possible start, not a barrier between unrelated tasks.
    const completed = new Set<string>();
    const stages: string[] = [];
    while (completed.size < activeRows.length) {
      const ready = activeRows.filter(row => !completed.has(row.uid)
        && (mode === "race" || row.dependsOn.every(uid => completed.has(uid))));
      if (!ready.length) break;
      ready.forEach(row => completed.add(row.uid));
      stages.push(ready.map(row => row.id.trim() || "未命名").join(" + "));
    }
    const dependencyError = completed.size < activeRows.length;
    const missingNative = !callable.length && activeRows.some(row => row.engine === "native");

    const pickRepo = async () => {
      try {
        const picked = await p6Bridge()?.workspace?.pickFolder?.();
        if (picked?.path) {
          setRepoRoot(String(picked.path));
          setErrText("");
        }
      } catch (e) { setErrText(p6StatusText(e)); }
    };

    const patchRow = (uid: string, patch: Partial<P6FleetDraft>, race: boolean) => {
      const update = (prev: P6FleetDraft[]) => prev.map((row) =>
        row.uid === uid ? { ...row, ...patch } : row
      );
      setErrText("");
      if (race) setRaceRows(update);
      else setSplitRows(update);
    };

    const [previousRows, setPreviousRows] = React.useState<P6FleetDraft[] | null>(null);
    const applyTemplate = (kind: "dev" | "research" | "debug") => {
      const task = (id: string, title: string, prompt: string, dependsOn: string[] = [], choice = initialChoice) =>
        ({ ...makeDraft(id, title, prompt + " 在最终摘要中写明依据、结论与尚未验证的事项。", choice), dependsOn });
      setPreviousRows(splitRows);
      setErrText("");
      setSplitRows(kind === "dev" ? [
        task("design", "接口设计", "只读分析仓库。列出接口约定、边界条件和可验证的验收标准。"),
        task("build", "功能实现", "按约定实现最小改动，说明改动文件与自检结果。", ["design"]),
        task("tests", "测试设计", "在独立分支按约定编写测试，标出依赖实现的用例。不要修改业务代码。", ["design"], secondChoice),
        task("review", "交付核对", "核对实现和测试的摘要，输出待合并顺序、缺口与复验命令。看不到其他工作树的代码，不宣称已审阅实际差异。", ["build","tests"], thirdChoice)
      ] : kind === "research" ? [
        task("evidence", "资料整理", "只读查找项目资料，按来源路径归纳论据与限制。"),
        task("counter", "独立复核", "独立查找反例、证据缺口和替代解释。", [], secondChoice),
        task("editor", "汇总成稿", "对照两份结论和原始资料，区分事实、推断与分歧，输出带出处的报告。", ["evidence","counter"], thirdChoice)
      ] : [
        task("repro", "复现定位", "寻找最小复现步骤，记录输入、预期与实际现象。"),
        task("trace", "调用链排查", "只读跟踪可能出错的调用链，列出证据和待排除原因。", [], secondChoice),
        task("fix", "修复验证", "结合证据修复根因并增加回归测试，报告实测结果。", ["repro","trace"])
      ]);
    };

    const addSplitRow = () => {
      if (splitRows.length >= 6) return;
      const uid = `wk${rowCounter.current++}`;
      setSplitRows((prev) => [...prev, makeDraft(
        uid,
        `分工任务 ${prev.length + 1}`,
        "请在隔离 Worktree 中完成该子模块改动并给出改动摘要。",
        initialChoice
      )]);
    };

    const removeRow = (uid: string) => {
      setErrText("");
      setSplitRows((prev) => prev
        .filter((row) => row.uid !== uid)
        .map((row) => ({ ...row, dependsOn: row.dependsOn.filter(d => d !== uid) })));
    };

    const changeEngine = (row: P6FleetDraft, engine: P6FleetEngine, race: boolean) => {
      const choices = p6FleetModelChoices(engine, props.channels, props.modelOptions);
      const choice = engine === "native" ? initialChoice : choices[0];
      patchRow(row.uid, {
        engine,
        channelId: choice?.id || "",
        modelId: choice?.modelId || ""
      }, race);
    };

    const renderSourceControls = (row: P6FleetDraft, race: boolean) => {
      const options = p6FleetModelChoices(row.engine, props.channels, props.modelOptions);
      const selected = options.find((o) => o.id === row.channelId);
      const choices: P6Choice[] = options.map((o) => [o.id, o.label]);
      if (!selected) {
        choices.unshift([row.channelId, `[原通道已变更] ${row.modelId} · 请重新选择`, true]);
      }

      const currentAgent = row.engine === "codex_cli" ? codex : row.engine === "claude_cli" ? claude : undefined;
      const unavailable = row.engine !== "native" && Boolean(currentAgent && (!currentAgent.installed || currentAgent.enabled === false));

      return div("p6-fleet-source-controls", [
        div("p6-fleet-source-controls__inputs", [
          pick(`执行智能体：${row.title}`, row.engine, engineChoices,
            (value) => changeEngine(row, value as P6FleetEngine, race),
            { disabled: busy, className: "p6-select p6-engine-select" }),
          pick(`模型与来源：${row.title}`, row.channelId, choices, (value) => {
            const next = options.find((o) => o.id === value);
            if (next) patchRow(row.uid, { channelId: next.id, modelId: next.modelId }, race);
          }, { disabled: busy || options.length === 0, className: "p6-select p6-model-source-select" })
        ]),
        selected ? badges(selected.info, true) : el("span", "p6-channel-warning", "通道目录已更新，请重新选择模型。"),
        unavailable ? el("span", "p6-channel-warning", "请先前往百工技能安装或启用此 CLI。") : null
      ]);
    };

    const submit = async () => {
      if (submitting.current) return;
      setErrText("");
      const cleanRepo = repoRoot.trim();
      const cleanGoal = goal.trim();

      if (!cleanRepo) { setErrText("请先选择一个本地 Git 仓库目录。"); return; }
      if (!cleanGoal) { setErrText("请填写本次舰队的总目标。"); return; }
      if (mode === "race" && activeRows.length < 2) {
        setErrText("多模型赛马至少需要勾选 2 位参赛 Worker。");
        return;
      }

      const ids = new Set<string>();
      const rowsByUid = new Map(activeRows.map((row) => [row.uid, row]));

      for (const row of activeRows) {
        const id = row.id.trim();
        if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(id)) {
          setErrText("Worker ID 以字母或数字开头，只能包含字母、数字、下划线或连字符，最长 32 位。");
          return;
        }
        if (ids.has(id)) {
          setErrText(`Worker ID 重复：${id}`);
          return;
        }
        ids.add(id);
      }
      if (dependencyError) {
        setErrText("检测到循环依赖或前置任务不存在，请检查任务顺序。");
        return;
      }

      const tasks: P6FleetTaskInput[] = [];
      const hints: Record<string, P6SourceInfo> = Object.create(null);
      const raceGroupId = `race_${Date.now().toString(36)}`;

      for (const row of activeRows) {
        const options = p6FleetModelChoices(row.engine, props.channels, props.modelOptions);
        const choice = options.find((o) => o.id === row.channelId);
        const agent = row.engine === "codex_cli" ? codex : row.engine === "claude_cli" ? claude : undefined;

        if (!choice) {
          setErrText(`请为「${row.title}」重新选择有效模型。`);
          return;
        }
        if (agent && (!agent.installed || agent.enabled === false)) {
          setErrText(`「${row.title}」所选的 ${agent.name} 未安装或已停用。`);
          return;
        }

        const id = row.id.trim();
        const dependencies = row.dependsOn.map(uid => rowsByUid.get(uid)!.id.trim());
        hints[id] = choice.info;

        tasks.push({
          id,
          title: mode === "race"
            ? `${row.title} · ${choice.modelId || choice.info.model}`
            : row.title.trim() || id,
          prompt: mode === "race"
            ? racePrompt.trim() || cleanGoal
            : `${cleanGoal}\n\n[本 Worker 专属分工：${row.title.trim() || id}]\n${row.prompt.trim() || cleanGoal}`,
          engine: row.engine,
          ...(choice.modelId ? { modelId: choice.modelId } : {}),
          dispatchMode: mode,
          ...(mode === "race" ? { raceGroupId } : {}),
          ...(mode === "split" && dependencies.length ? { dependsOn: dependencies } : {})
        });
      }

      submitting.current = true;
      setBusy(true);
      try {
        await props.onLaunch({ goal: cleanGoal, repoRoot: cleanRepo, dispatchMode: mode, shareResults: mode === "split" && shareResults, tasks }, hints);
        props.onClose();
      } catch (e) {
        setErrText(p6StatusText(e));
      } finally {
        submitting.current = false;
        setBusy(false);
      }
    };

    return jsx("div", {
      className: "p6-modal-backdrop",
      onClick: (e: Event) => { if (e.target === e.currentTarget && !busy) props.onClose(); },
      children: div("p6-modal p6-modal--wide p6-fleet-launch-modal", [
        div("p6-modal__head", [
          title("舰", "拉起 Orca 多智能体舰队 · 隔离 Git Worktree 并行调度"),
          btn("关闭", props.onClose, "p6-btn--xs", busy)
        ]),

        div("p6-mode-switch", ([
          ["split", "分工舰队 (Split Roles DAG)", "按模块拆分独立角色，支持前置依赖与逐分支审阅。"],
          ["race", "多模型赛马 (Fan-Out Racing)", "同一赛题交给 2–3 个 Worker 并行实现，比较 Diff 后择优合并。"]
        ] as Array<["split" | "race", string, string]>).map(([id, label, description]) =>
          jsxs("button", {
            type: "button",
            className: `p6-mode-card ${mode === id ? "is-active" : ""}`,
            "aria-pressed": mode === id,
            disabled: busy,
            onClick: () => setMode(id),
            children: [el("strong", "", label), el("span", "", description)]
          }, id)
        )),

        div("p6-form-row", [
          el("label", "p6-label", "本地 Git 仓库目录（每个 Worker 使用独立分支与 Worktree）"),
          div("p6-flex-row", [
            input(repoRoot, setRepoRoot, "选择 Git 仓库或粘贴本地路径…", {
              className: "p6-input p6-num",
              disabled: busy,
              style: { flex: "1 1 240px", minWidth: 0 }
            }),
            btn("选择 Git 仓库", pickRepo, "p6-btn--sm", busy)
          ])
        ]),

        div("p6-form-row", [
          el("label", "p6-label", "舰队总目标"),
          area(goal, setGoal, "例：完成用户认证模块改造、并发测试与前端异常提示…", 2, { disabled: busy })
        ]),

        div("p6-fleet-routing-notice", [
          el("strong", "", dependencyError ? "检测到循环依赖或前置任务不存在" : "预计执行顺序 · " + stages.join(" → ")),
          el("span", "", "最多同时执行 3 项。内置 Agent 按模型选路，站点和倍率以实际调用为准。本机 CLI 使用自己的配置与权限。"),
          missingNative ? el("span", "p6-channel-warning", "未检测到可调用的内置通道。请配置密钥，或在下方选择已启用的本机 CLI。") : null
        ]),

        mode === "split" ? div("p6-fleet-builder", [
          div("p6-card__head", [
            el("strong", "", `分工 Worker 编排 (${splitRows.length}/6)`),
            btn("+ 增加 Worker", addSplitRow, "p6-btn--xs", busy || splitRows.length >= 6)
          ]),
          div("p6-fleet-presets", [
            el("strong", "", "套用分工"),
            btn("研发交付", () => applyTemplate("dev"), "p6-btn--xs", busy),
            btn("调研成稿", () => applyTemplate("research"), "p6-btn--xs", busy),
            btn("故障排查", () => applyTemplate("debug"), "p6-btn--xs", busy),
            codex?.installed && codex.enabled !== false
              ? btn("全用 Codex", () => splitRows.forEach(row => changeEngine(row, "codex_cli", false)), "p6-btn--xs", busy) : null,
            claude?.installed && claude.enabled !== false
              ? btn("全用 Claude", () => splitRows.forEach(row => changeEngine(row, "claude_cli", false)), "p6-btn--xs", busy) : null,
            previousRows ? btn("撤销套用", () => { setSplitRows(previousRows); setPreviousRows(null); }, "p6-btn--xs", busy) : null
          ]),
          el("label", "p6-handoff-option", [
            jsx("input", { type: "checkbox", checked: shareResults, disabled: busy,
              onChange: (e: { target: { checked: boolean } }) => setShareResults(e.target.checked) }),
            el("span", "", shareResults
              ? "已开启成果交接 · 直接后续模型或 CLI 会收到前置摘要与文件名，可能含项目内容。各分支仍需独立审阅。"
              : "开启成果交接 · 当前仅按顺序执行。勾选后传递前置摘要与文件名，不合并代码。")
          ]),
          div("p6-fleet-builder__list p6-fleet-builder__list--sources", splitRows.map((row) =>
            div("p6-builder-row p6-builder-row--sources", [
              div("p6-builder-row__identity", [
                input(row.id, (value) => patchRow(row.uid, { id: value }, false), "Worker ID", {
                  className: "p6-input p6-num",
                  disabled: busy,
                  maxLength: 32
                }),
                input(row.title, (value) => patchRow(row.uid, { title: value }, false), "角色标题", { disabled: busy }),
                el("span", "p6-dep-label", row.dependsOn.length ? "等待 " + row.dependsOn.length + " 项" : "可并行"),
                splitRows.length > 1
                  ? btn("删除", () => removeRow(row.uid), "p6-btn--xs p6-btn--ghost", busy)
                  : null
              ]),
              splitRows.length > 1 ? div("p6-fleet-presets", [
                el("span", "", "前置任务（多选）"),
                ...splitRows.filter(other => other.uid !== row.uid).map(other => {
                  const selected = row.dependsOn.includes(other.uid);
                  return jsx("button", {
                    type: "button", className: "p6-dependency", disabled: busy, "aria-pressed": selected,
                    title: other.title, children: (selected ? "✓ " : "") + (other.id || other.title),
                    onClick: () => patchRow(row.uid, { dependsOn: selected
                      ? row.dependsOn.filter(uid => uid !== other.uid) : [...row.dependsOn, other.uid] }, false)
                  }, other.uid);
                })
              ]) : null,
              renderSourceControls(row, false),
              input(row.prompt, (value) => patchRow(row.uid, { prompt: value }, false),
                "该 Worker 专属分工说明…", { disabled: busy })
            ], {}, row.uid)
          ))
        ]) : div("p6-fleet-builder", [
          el("label", "p6-label", "统一赛题提示词（所有参赛 Worker 收到相同需求）"),
          area(racePrompt, setRacePrompt, "留空则使用舰队总目标…", 2, { disabled: busy }),
          div("p6-race-grid p6-race-grid--sources", raceRows.map((row) =>
            div(`p6-race-card ${row.enabled ? "is-on" : ""}`, [
              el("label", "p6-flex-row", [
                jsx("input", {
                  type: "checkbox",
                  checked: row.enabled,
                  disabled: busy,
                  onChange: (e: { target: { checked: boolean } }) =>
                    patchRow(row.uid, { enabled: e.target.checked }, true)
                }),
                el("strong", "", row.title)
              ]),
              renderSourceControls(row, true)
            ], {}, row.uid)
          ))
        ]),

        div("p6-launch-guard", [
          el("span", "p6-source-hint p6-num",
            `司库成本护栏：可用额度 ${p6FmtUsd(props.analytics?.totalBalanceUsd)} · 本次 ${workerCount} 个隔离 Worktree · ${props.analytics?.settings?.autoRelayFailover ? "429 自动容灾已开启" : "429 自动容灾未开启"}`),
          errText ? el("div", "p6-channel-warning", errText, { role: "alert" }) : null
        ]),

        div("p6-modal__foot", [
          btn("取消", props.onClose, "p6-btn--sm", busy),
          btn(busy ? "等待审批放行中…" : `起航舰队 · ${workerCount} 个隔离 Worktree`,
            submit, "p6-btn--primary", busy || dependencyError, { "data-testid": "p6-confirm-launch-fleet" })
        ])
      ], {
        role: "dialog",
        "aria-modal": true,
        "aria-label": "拉起 Orca 多智能体舰队",
        "data-testid": "p6-fleet-launch-modal"
      })
    });
  }

  function P6OrcaFleetPage(props: {
    ecoStatus: Status67 | null;
    analytics: P6QuotaAnalytics | null;
    sites: P6Site[];
    keys: P6ApiKey[];
    groups: P6Group[];
    offers: P6Offer[];
    agents: P6ExternalAgent[];
    selectedChannel: P6Channel;
    fleetSources: Map<string, P6SourceInfo>;
    modelOptions: string[];
    workspacePath: string;
    gatewayRunning: boolean;
    gatewayPort: number;
    appVersion: string;
    pendingApprovalCount: number;
    prefill: P6RoutePrefill | null;
    onConsumePrefill: () => void;
    onOpenApprovals: () => void;
    onEnterApprovalOp: () => void;
    onLeaveApprovalOp: () => void;
    onRefreshAll: () => void;
    onToast: (msg: string) => void;
    renderOpsTab: () => HostElement67;
  }): HostElement67 {
    const [subTab, setSubTab] = React.useState<"orca" | "harness" | "ops">("orca");
    const [sessions, setSessions] = React.useState<P6FleetSession[]>([]);
    const [reportId, setReportId] = React.useState("");
    const [retrying, setRetrying] = React.useState(false);
    const [selectedFleetId, setSelectedFleetId] = React.useState("");
    const [focusedWorkerId, setFocusedWorkerId] = React.useState("");
    const [splitLayout, setSplitLayout] = React.useState<"1up" | "2up" | "2x2">("2up");
    const [inspectorOpen, setInspectorOpen] = React.useState(true);
    const [inspectorTab, setInspectorTab] = React.useState<"diff" | "design">("diff");
    const [workerBodyTab, setWorkerBodyTab] = React.useState<Record<string, "logs" | "summary">>({});
    const [acpResults, setAcpResults] = React.useState<Record<string, P6AcpReviewResult>>({});
    const [busyReview, setBusyReview] = React.useState("");

    const [launcherOpen, setLauncherOpen] = React.useState(false);
    const [launcherMode, setLauncherMode] = React.useState<"split" | "race">("split");
    const [launcherGoal, setLauncherGoal] = React.useState("");
    const [launcherRepo, setLauncherRepo] = React.useState(props.workspacePath || "");
    const [launcherChannelId, setLauncherChannelId] = React.useState("");

    const [previewUrl, setPreviewUrl] = React.useState("http://localhost:5173");
    const [previewLoadedUrl, setPreviewLoadedUrl] = React.useState("");
    const [previewNote, setPreviewNote] = React.useState("");

    const [harness, setHarness] = React.useState<Record<string, any> | null>(null);
    const [harnessGoal, setHarnessGoal] = React.useState("");
    const [harnessBusy, setHarnessBusy] = React.useState(false);
    const [evidenceCommand, setEvidenceCommand] = React.useState("");
    const [evidenceExit, setEvidenceExit] = React.useState("");
    const [evidenceSummary, setEvidenceSummary] = React.useState("");
    const [harnessNote, setHarnessNote] = React.useState("");
    const [diagType, setDiagType] = React.useState("architecture-layers");
    const [diagTitle, setDiagTitle] = React.useState("Patter × Orca 多智能体舰队协同架构");
    const [diagNodesText, setDiagNodesText] = React.useState(
      "天青水镜主控台 | 统一意图与审批门禁 | 交互层\nOrca 舰队编排器 | DAG 分工与多模型赛马 | 编排层\n独立 Git Worktree | 每 Worker 专属分支沙箱 | 隔离层\n逐行 Diff + ACP 审阅 | 批注退回与审批合并 | 验收层"
    );
    const [diagOut, setDiagOut] = React.useState<{
      diagramId: string;
      svg: string;
      wcagAaPassed?: boolean;
      title: string;
    } | null>(null);
    const [diagBusy, setDiagBusy] = React.useState(false);

    const bridge = p6Bridge();
    const syncSeq = React.useRef(0);
    const mounted = React.useRef(true);
    const reviewLock = React.useRef(false);
    const lastPrefill = React.useRef(0);
    const catalogRef = React.useRef<{ data: P6ChannelData; channels: P6Channel[] } | null>(null);

    if (!catalogRef.current
      || catalogRef.current.data.sites !== props.sites
      || catalogRef.current.data.keys !== props.keys
      || catalogRef.current.data.groups !== props.groups
      || catalogRef.current.data.offers !== props.offers) {
      const data: P6ChannelData = {
        sites: props.sites,
        keys: props.keys,
        groups: props.groups,
        offers: props.offers,
        agents: props.agents
      };
      catalogRef.current = { data, channels: p6CloudChannels(data) };
    }

    const channels = catalogRef.current.channels;

    const syncFleetAndHarness = async () => {
      if (!bridge?.ecosystem) return;
      const seq = ++syncSeq.current;
      const [fleetResult, harnessResult] = await Promise.all([
        p6Quiet(() => bridge.ecosystem.fleetList?.()),
        p6Quiet(async () => ({
          value: await bridge.ecosystem.harnessGet?.()
        }))
      ]);

      if (!mounted.current || seq !== syncSeq.current) return;
      if (Array.isArray(fleetResult?.sessions)) {
        setSessions([...fleetResult.sessions].reverse());
      }
      if (harnessResult) setHarness(harnessResult.value ?? null);
    };

    React.useEffect(() => {
      mounted.current = true;
      void syncFleetAndHarness();

      const unsub = bridge?.ecosystem?.onState?.((state: Status67) => {
        if (!mounted.current) return;
        if (state?.fleet && Array.isArray(state.fleet.sessions)) {
          syncSeq.current++;
          setSessions([...(state.fleet.sessions as unknown as P6FleetSession[])].reverse());
        }
        if (state && "harness" in state) {
          setHarness((state.harness as Record<string, any>) ?? null);
        }
      });

      const timer = window.setInterval(() => {
        if (!document.hidden) void syncFleetAndHarness();
      }, 2500);

      return () => {
        mounted.current = false;
        syncSeq.current++;
        try { unsub?.(); } catch {}
        window.clearInterval(timer);
      };
    }, []);

    React.useEffect(() => {
      const prefill = props.prefill;
      if (!prefill || !prefill.nonce || lastPrefill.current === prefill.nonce) return;
      lastPrefill.current = prefill.nonce;
      setSubTab("orca");
      setLauncherMode(prefill.mode || "split");
      setLauncherGoal(prefill.goal || "");
      setLauncherRepo(prefill.repoRoot || props.workspacePath || "");
      setLauncherChannelId(prefill.channelId || "");
      setLauncherOpen(true);
      props.onConsumePrefill();
    }, [props.prefill?.nonce]);

    React.useEffect(() => {
      if (props.workspacePath && !launcherRepo) setLauncherRepo(props.workspacePath);
    }, [props.workspacePath]);

    const activeSession = sessions.find((s) => s.fleetId === selectedFleetId) || sessions[0] || null;
    const allWorkers = activeSession?.workers || [];
    const focusedWorker = allWorkers.find((w) => w.workerId === focusedWorkerId) || allWorkers[0] || null;

    React.useEffect(() => {
      if (activeSession && activeSession.fleetId !== selectedFleetId) {
        setSelectedFleetId(activeSession.fleetId);
      }
      if (!allWorkers.some((w) => w.workerId === focusedWorkerId)) {
        setFocusedWorkerId(allWorkers[0]?.workerId || "");
      }
    }, [activeSession?.fleetId, allWorkers.map((w) => w.workerId).join("|")]);

    const workerKey = (worker: P6FleetWorker) =>
      p6FleetSourceKey(activeSession?.fleetId || "", worker.workerId);

    const workerSource = (worker: P6FleetWorker): P6SourceInfo => {
      const remembered = props.fleetSources.get(
        p6FleetSourceKey(activeSession?.fleetId || "", worker.taskId)
      );
      const record = worker as P6FleetWorker & P6RouteRecord;
      const info = p6DescribeSource(record, channels, remembered, worker.engine);

      if (record.siteId || record.siteName) {
        return {
          ...info,
          hint: record.groupName || record.groupId
            ? undefined
            : info.groupName === "分组未回传" ? undefined : "分组按目录匹配"
        };
      }

      if (worker.engine === "native" && !remembered && !info.hint) {
        return { ...info, hint: "实际选路未回传" };
      }

      return info;
    };

    const withApprovalOp = async <T,>(fn: () => Promise<T>): Promise<T> => {
      props.onEnterApprovalOp();
      try {
        return await fn();
      } finally {
        props.onLeaveApprovalOp();
      }
    };

    const handleLaunchFleet = async (
      payload: P6FleetLaunchInput,
      hints: Record<string, P6SourceInfo>
    ) => {
      if (!bridge?.ecosystem?.fleetLaunch) throw new Error("Fleet IPC 不可用");
      const res: any = await withApprovalOp<any>(() => bridge.ecosystem.fleetLaunch(payload));
      const fleetId = String(res?.fleetId || res?.session?.fleetId || "");

      if (fleetId) {
        for (const task of payload.tasks) {
          const hint = hints[task.id];
          if (hint) props.fleetSources.set(p6FleetSourceKey(fleetId, task.id), hint);
        }
        setSelectedFleetId(fleetId);
        setFocusedWorkerId("");
      }

      await syncFleetAndHarness();
      props.onToast(`舰队已起航（${payload.tasks.length} 个隔离 Worktree），请在审批门禁处理待审批操作`);
    };

    const handleRetry = async () => {
      if (!activeSession?.canRetry || retrying) return;
      setRetrying(true);
      try {
        const res: any = await withApprovalOp<any>(() => bridge.ecosystem.fleetLaunch({ retryOf: activeSession.fleetId }));
        if (res?.fleetId) {
          setSelectedFleetId(res.fleetId);
          setFocusedWorkerId("");
          setReportId("");
        }
        await syncFleetAndHarness();
        props.onToast("已重新安排未成功的任务。原工作树仍保留，重试会使用新分支。");
      } catch (err) { props.onToast(p6StatusText(err)); }
      finally { setRetrying(false); }
    };

    const handleAbortFleet = async () => {
      if (!activeSession || !bridge?.ecosystem?.fleetAbort) return;
      try {
        await bridge.ecosystem.fleetAbort(activeSession.fleetId);
        await syncFleetAndHarness();
        props.onToast("已中止当前舰队全部运行中的 Worker");
      } catch (e) { props.onToast(p6StatusText(e)); }
    };

    const handleAnnotate = async (filePath: string, lineNumber: number, comment: string) => {
      if (!activeSession || !focusedWorker || !bridge?.ecosystem?.fleetAnnotate) return;
      try {
        await bridge.ecosystem.fleetAnnotate({
          fleetId: activeSession.fleetId,
          workerId: focusedWorker.workerId,
          filePath,
          lineNumber,
          comment
        });
        await syncFleetAndHarness();
        props.onToast(`已记录第 ${lineNumber} 行审阅批注`);
      } catch (e) { props.onToast(p6StatusText(e)); }
    };

    const handleRevision = async (target?: P6FleetWorker) => {
      const worker = target || focusedWorker;
      if (!activeSession || !worker || !bridge?.ecosystem?.fleetRevision || reviewLock.current) return;
      reviewLock.current = true;
      setBusyReview("revision");

      try {
        await withApprovalOp(() => bridge.ecosystem.fleetRevision({
          fleetId: activeSession.fleetId,
          workerId: worker.workerId
        }));
        const id = workerKey(worker);
        setAcpResults((prev) => {
          const copy = { ...prev };
          delete copy[id];
          return copy;
        });
        await syncFleetAndHarness();
        props.onToast(`已携逐行批注退回 ${worker.title} 进行定向修订`);
      } catch (e) {
        props.onToast(p6StatusText(e));
      } finally {
        reviewLock.current = false;
        setBusyReview("");
      }
    };

    const handleReviewAction = async (
      action: "collect" | "acp_review" | "attest" | "merge" | "discard",
      extra?: Record<string, unknown>,
      target?: P6FleetWorker
    ) => {
      const worker = target || focusedWorker;
      if (!activeSession || !worker || !bridge?.ecosystem?.fleetReview || reviewLock.current) return;
      reviewLock.current = true;
      setBusyReview(action);
      const id = workerKey(worker);

      try {
        const res: any = await withApprovalOp<any>(() => bridge.ecosystem.fleetReview({
          fleetId: activeSession.fleetId,
          workerId: worker.workerId,
          action,
          ...(extra || {})
        }));

        if (action === "acp_review" && res) {
          setAcpResults((prev) => ({ ...prev, [id]: res as P6AcpReviewResult }));
          props.onToast(res.passed
            ? `异源 AI 审阅（${res.reviewerModel}）通过`
            : `异源 AI 审阅发现 ${res.blockingIssues?.length ?? 0} 项意见，可采纳为批注`);
        } else if (action === "collect") {
          props.onToast(`已刷新 Diff（${res?.changedFiles?.length ?? 0} 个变更文件）`);
        } else if (action === "attest") {
          props.onToast("已确认完整 Diff 审阅，可继续执行主分支合并");
        } else if (action === "merge") {
          props.onToast(`已合并分支 ${worker.branchName || worker.title}`);
        } else if (action === "discard") {
          props.onToast(`已丢弃隔离分支 ${worker.branchName || worker.title}`);
        }
        await syncFleetAndHarness();
      } catch (e) {
        props.onToast(p6StatusText(e));
      } finally {
        reviewLock.current = false;
        setBusyReview("");
      }
    };

    const maxPanes = splitLayout === "1up" ? 1 : splitLayout === "2up" ? 2 : 4;
    const visibleWorkers = allWorkers.length <= maxPanes
      ? allWorkers
      : [
          ...(focusedWorker ? [focusedWorker] : []),
          ...allWorkers.filter((worker) => worker.workerId !== focusedWorker?.workerId)
        ].slice(0, maxPanes);

    const runningCount = allWorkers.filter((w) => w.status === "running" || w.status === "queued").length;
    const reviewCount = allWorkers.filter((w) => w.status === "awaiting_review").length;

    const openQuickLauncher = (mode: "split" | "race", goal = "", channelId = "") => {
      setLauncherMode(mode);
      setLauncherGoal(goal);
      setLauncherRepo(props.workspacePath || activeSession?.repoRoot || launcherRepo);
      setLauncherChannelId(channelId || (!props.selectedChannel.local ? props.selectedChannel.id : ""));
      setLauncherOpen(true);
    };

    const runHarnessAction = async (fn: () => Promise<unknown>, okMsg: string) => {
      if (harnessBusy) return;
      setHarnessBusy(true);
      try {
        await fn();
        await syncFleetAndHarness();
        setHarnessNote("");
        props.onToast(okMsg);
      } catch (e) {
        props.onToast(p6StatusText(e));
      } finally {
        setHarnessBusy(false);
      }
    };

    const generateDiagram = async () => {
      if (!bridge?.ecosystem?.diagramGenerate) {
        props.onToast("图谱生成服务不可用");
        return;
      }
      setDiagBusy(true);
      try {
        const built = p6BuildDiagramNodesFromText(diagNodesText);
        const cleanTitle = diagTitle.trim() || "系统架构图";
        const out = await bridge.ecosystem.diagramGenerate({
          title: cleanTitle,
          subtitle: "Patter 天青水镜 · 无脚本矢量图谱",
          diagramType: diagType,
          nodes: built.nodes,
          edges: built.edges
        });

        if (!out?.svg) throw new Error("图谱服务未返回 SVG");
        setDiagOut({
          diagramId: String(out.diagramId || ""),
          svg: String(out.svg),
          wcagAaPassed: typeof out.contrastReport?.wcagAaPassed === "boolean"
            ? out.contrastReport.wcagAaPassed
            : undefined,
          title: cleanTitle
        });
        props.onToast("已生成矢量架构图");
      } catch (e) {
        props.onToast(p6StatusText(e));
      } finally {
        setDiagBusy(false);
      }
    };

    const exportDiagram = async (format: "svg" | "html") => {
      if (!diagOut?.diagramId || !bridge?.ecosystem?.diagramExport) return;
      setDiagBusy(true);
      try {
        const res: any = await withApprovalOp<any>(() => bridge.ecosystem.diagramExport({
          diagramId: diagOut.diagramId,
          format
        }));
        if (res?.ok) props.onToast(`已导出 ${format.toUpperCase()} 至 ${res.path}`);
      } catch (e) {
        props.onToast(p6StatusText(e));
      } finally {
        setDiagBusy(false);
      }
    };

    const loadPreview = (value: string) => {
      try {
        const parsed = new URL(value.trim());
        if (!["http:", "https:"].includes(parsed.protocol)
          || !["localhost", "127.0.0.1"].includes(parsed.hostname)
          || parsed.username || parsed.password) {
          throw new Error("仅允许本机 localhost / 127.0.0.1 预览地址");
        }
        setPreviewUrl(parsed.href);
        setPreviewLoadedUrl(parsed.href);
      } catch (e) {
        props.onToast(`设计预览地址无效：${p6StatusText(e)}`);
      }
    };

    const renderDesign = () => div("p6-design-mode", [
      div("p6-flex-row", [
        input(previewUrl, setPreviewUrl, "本机开发预览地址", {
          className: "p6-input p6-num",
          style: { flex: "1 1 160px", minWidth: 0 },
          onKeyDown: (e: KeyboardEvent) => {
            if (e.key === "Enter") loadPreview(previewUrl);
          }
        }),
        btn("加载预览", () => loadPreview(previewUrl), "p6-btn--sm p6-btn--primary")
      ]),
      div("p6-flex-row", [
        ["http://localhost:5173", "Vite :5173"],
        ["http://localhost:3000", "Next/React :3000"],
        ["http://localhost:4173", "Preview :4173"]
      ].map(([url, label]) => btn(label, () => loadPreview(url), "", false, {
        className: "p6-chip p6-num"
      }, url))),
      div("p6-design-frame-wrap", previewLoadedUrl ? jsx("iframe", {
        className: "p6-design-iframe",
        src: previewLoadedUrl,
        title: "Orca Design Mode 预览",
        sandbox: "allow-scripts allow-forms",
        referrerPolicy: "no-referrer"
      }) : div("p6-diff-empty", [
        el("strong", "", "Orca Design Mode · 本机实时视觉预览"),
        el("span", "p6-source-hint", "连接本机开发端口，对照前端 Worker 的隔离工作区验图，并将视觉意见派回舰队。")
      ])),
      area(previewNote, setPreviewNote, "描述视觉或布局精修需求，例如：收敛顶部间距、优化按钮反馈…"),
      btn("将视觉意见派至舰队 →", () => {
        openQuickLauncher("split", `[Design Mode 视觉精修 · ${previewLoadedUrl || previewUrl}]\n${previewNote.trim()}`);
      }, "p6-btn--sm p6-btn--primary", !previewNote.trim())
    ]);

    const renderRail = () => el("aside", "p6-card p6-orca-rail", [
      div("p6-card__head", [
        el("strong", "", `Worktree 分支树 (${allWorkers.length})`),
        btn("刷新", syncFleetAndHarness, "p6-btn--xs")
      ]),

      sessions.length ? div("p6-orca-session-list", sessions.map((session) =>
        jsxs("button", {
          type: "button",
          className: `p6-orca-session-item ${activeSession?.fleetId === session.fleetId ? "is-active" : ""}`,
          onClick: () => {
            setSelectedFleetId(session.fleetId);
            setFocusedWorkerId(session.workers[0]?.workerId || "");
          },
          children: [
            div("p6-flex-row", [
              el("span", "p6-health-tag", session.dispatchMode === "race" ? "赛马" : "分工"),
              el("span", "p6-source-hint p6-num", p6RepoBase(session.repoRoot))
            ]),
            div("p6-orca-session-item__goal", session.goal)
          ]
        }, session.fleetId)
      )) : null,

      div("p6-orca-tree", !activeSession
        ? div("p6-channel-empty", [
            el("strong", "", "暂无舰队分支"),
            el("span", "", "启动舰队后，每个 Worker 的独立工作树、执行来源与审阅状态将在此呈现。")
          ])
        : allWorkers.map((worker) => {
            const meta = p6WorkerStatusMeta(worker.status, worker.reviewStatus);
            const focused = focusedWorker?.workerId === worker.workerId;
            const noteCount = (worker.annotations || []).filter((a) => !a.stale).length;

            return jsxs("button", {
              type: "button",
              className: `p6-tree-worker p6-tree-worker--sources ${focused ? "is-focused" : ""}`,
              "aria-pressed": focused,
              onClick: () => {
                setFocusedWorkerId(worker.workerId);
                setInspectorOpen(true);
                setInspectorTab("diff");
              },
              children: [
                div("p6-tree-worker__identity", [
                  el("strong", "", worker.title),
                  el("span", `p6-worker-pill p6-worker-pill--${meta.tone}`, meta.label)
                ]),
                badges(workerSource(worker), true),
                div("p6-tree-branch p6-num", worker.branchName || "待建分支", {
                  title: worker.worktreePath || worker.branchName || ""
                }),
                div("p6-flex-row p6-source-hint p6-num", [
                  el("span", "", `${worker.changedFiles?.length ?? 0} 文件`),
                  noteCount ? el("span", "p6-channel-warning", `${noteCount} 批注`) : null,
                  worker.revisionNumber ? el("span", "", `修订 #${worker.revisionNumber}`) : null
                ])
              ]
            }, worker.workerId);
          }))
    ], { "aria-label": "舰队会话与隔离工作树" });

    const renderWorker = (worker: P6FleetWorker) => {
      const meta = p6WorkerStatusMeta(worker.status, worker.reviewStatus);
      const focused = focusedWorker?.workerId === worker.workerId;
      const key = workerKey(worker);
      const bodyMode = workerBodyTab[key] || "logs";
      const logs = Array.isArray(worker.logs) ? worker.logs : [];
      const freshNotes = (worker.annotations || []).filter((a) => !a.stale).length;

      return el("article", `p6-card p6-worker-pane ${focused ? "is-focused" : ""}`, [
        div("p6-worker-pane__head p6-worker-pane__head--sources", [
          div("p6-worker-pane__identity", [
            div("p6-flex-row", [
              el("strong", "", worker.title),
              el("span", `p6-worker-pill p6-worker-pill--${meta.tone}`, meta.label)
            ]),
            badges(workerSource(worker)),
            div("p6-flex-row p6-source-hint p6-num", [
              el("span", "", `分支：${worker.branchName || "未分配"}`),
              worker.revisionNumber ? el("span", "p6-channel-ready", `第 ${worker.revisionNumber} 轮修订`) : null,
              worker.blockedBy?.length ? el("span", "", `等待：${worker.blockedBy.join("、")}`) : worker.dependsOn?.length ? el("span", "", "前置 " + worker.dependsOn.join("、")) : null
            ])
          ]),
          div("p6-seg", ([
            ["logs", `日志 (${logs.length})`],
            ["summary", "摘要"]
          ] as Array<["logs" | "summary", string]>).map(([id, label]) =>
            jsx("button", {
              type: "button",
              className: `p6-seg__btn ${bodyMode === id ? "is-active" : ""}`,
              onClick: (e: Event) => {
                e.stopPropagation();
                setWorkerBodyTab((prev) => ({ ...prev, [key]: id }));
              },
              children: label
            }, id)
          ), { style: { width: "auto", flexShrink: 0 } })
        ]),

        bodyMode === "logs" ? div("p6-worker-logs",
          logs.length === 0 ? div("p6-log-line p6-log-line--info", [
            el("span", "p6-log-time p6-num", p6ShortTime(worker.updatedAt)),
            el("span", "p6-log-text", p6StatusText(worker.summary || "等待执行输出…"))
          ]) : logs.map((entry) =>
            div(`p6-log-line p6-log-line--${entry.level}`, [
              el("span", "p6-log-time p6-num", p6ShortTime(entry.at)),
              el("span", "p6-log-text", p6StatusText(entry.text))
            ], {}, `${worker.workerId}-log-${entry.seq}`)
          )
        ) : div("p6-worker-summary", [
          div("", worker.summary || "暂无执行摘要", { style: { whiteSpace: "pre-wrap" } }),
          worker.worktreePath ? div("p6-source-hint p6-num", `隔离目录：${worker.worktreePath}`, {
            style: { marginTop: 8, wordBreak: "break-all" }
          }) : null
        ]),

        div("p6-worker-pane__foot", [
          div("p6-worker-files", (worker.changedFiles || []).length === 0
            ? el("span", "p6-source-hint", "尚无文件改动")
            : (worker.changedFiles || []).slice(0, 4).map((path) =>
                el("span", "p6-file-chip p6-num", path.split(/[\\/]/).pop() || path, { title: path }, path)
              )),
          div("p6-flex-row", [
            btn(`审阅 Diff (${worker.changedFiles?.length ?? 0})`, () => {
              setFocusedWorkerId(worker.workerId);
              setInspectorTab("diff");
              setInspectorOpen(true);
            }, "p6-btn--xs p6-btn--primary"),
            freshNotes > 0 && worker.status === "awaiting_review"
              ? btn(`修订 (${freshNotes}注)`, () => handleRevision(worker), "p6-btn--xs", Boolean(busyReview))
              : null
          ])
        ])
      ], {
        "data-worker-id": worker.workerId,
        onClick: () => setFocusedWorkerId(worker.workerId)
      }, worker.workerId);
    };

    const renderWelcome = () => div("p6-orca-welcome", [
      div("p6-orca-welcome__hero", [
        el("span", "p6-vertical-seal", "孤舟并进"),
        div("", [
          div("p6-hero-sub", "Orca Agentic Development Environment × 天青水镜司库护栏"),
          el("h2", "", "多智能体隔离 Worktree 舰队指挥舱"),
          el("p", "p6-source-description", "每个 Worker 使用独立 Git Worktree，支持实时日志分屏、逐行 Diff 批注、定向修订、ACP 交叉评审与审批合并。")
        ])
      ]),
      div("p6-grid-2", [
        div("p6-card p6-starter-card", [
          title("分", "分工舰队 (Split Roles DAG)"),
          el("p", "p6-source-description", "将工程拆分为核心实现、界面与验证等角色，分别选择执行智能体和模型，设置前置依赖。"),
          btn("+ 启动分工舰队", () => openQuickLauncher("split"), "p6-btn--primary")
        ]),
        div("p6-card p6-starter-card", [
          title("赛", "多模型赛马 (Fan-Out Racing)"),
          el("p", "p6-source-description", "使用相同任务要求与独立工作树并行验证不同方案，对照各自执行来源和 Diff，择优合并。"),
          btn("+ 启动多模型赛马", () => openQuickLauncher("race"), "p6-btn--primary")
        ])
      ])
    ]);

    const renderReport = (session: P6FleetSession) => {
      const owners = new Map<string, Set<string>>();
      for (const worker of session.workers) {
        if (worker.reviewStatus === "discarded") continue;
        for (const name of worker.changedFiles || []) {
          const file = name.replace(/\\/g, "/");
          const ids = owners.get(file) || new Set<string>();
          ids.add(worker.taskId);
          owners.set(file, ids);
        }
      }
      const overlaps = [...owners].filter(([, ids]) => ids.size > 1);
      const report = [
        "舰队交付报告 · " + session.goal,
        session.fleetId + " · " + session.updatedAt,
        session.retryOf ? "重试来源 " + session.retryOf : "",
        session.shareResults ? "已开启前置成果交接，分支未自动合并。" : "未开启前置成果交接。",
        overlaps.length ? "多分支涉及相同文件，合并前需复核" : "当前文件清单未发现重叠。请逐项审阅实际差异。",
        ...overlaps.map(([file, ids]) => file + "  ·  " + [...ids].join("、")),
        ...session.workers.map(worker => [
          "",
          worker.taskId + " · " + worker.title + " · " + p6WorkerStatusMeta(worker.status, worker.reviewStatus).label,
          p6EngineName(worker.engine) + " · " + (worker.resolvedModelId || worker.modelId || "默认模型") + " · " + (worker.branchName || "尚未创建分支"),
          "前置任务  " + (worker.dependsOn?.join("、") || "无"),
          "涉及文件  " + (worker.changedFiles?.join("、") || "无记录"),
          p6StatusText(worker.summary || "尚未返回摘要")
        ].join("\n"))
      ].join("\n").replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/g, "[REDACTED]");
      const saveReport = () => {
        const a = document.createElement("a");
        const href = URL.createObjectURL(new Blob(["\ufeff", report], { type: "text/plain;charset=utf-8" }));
        a.href = href;
        a.download = "Patter-" + session.fleetId.replace(/[^a-zA-Z0-9_-]/g, "_") + ".txt";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 30000);
      };
      return div("p6-fleet-report", [
        div("p6-fleet-presets", [
          el("strong", "", "共 " + session.workers.length + " 项 · " + owners.size + " 个文件 · " + overlaps.length + " 个重叠"),
          btn("导出文本", saveReport, "p6-btn--xs"),
          el("span", "", "包含项目摘要与文件名，分享前请检查内容。")
        ]),
        el("pre", "", report)
      ]);
    };

    const renderCenter = () => el("section", "p6-orca-center", [
      div("p6-orca-center__bar", [
        div("p6-flex-row", [
          el("strong", "p6-orca-active-goal", activeSession
            ? `${activeSession.dispatchMode === "race" ? "赛马场" : "分工舰队"}：${activeSession.goal}`
            : "Orca 并行分屏工作区"),
          activeSession ? el("span", "p6-health-tag p6-num", `运行 ${runningCount} · 待审 ${reviewCount}`) : null
        ]),
        div("p6-flex-row", [
          div("p6-seg", ([
            ["1up", "单屏"],
            ["2up", "双屏"],
            ["2x2", "四宫格"]
          ] as Array<["1up" | "2up" | "2x2", string]>).map(([id, label]) =>
            jsx("button", {
              type: "button",
              className: `p6-seg__btn ${splitLayout === id ? "is-active" : ""}`,
              onClick: () => setSplitLayout(id),
              children: label
            }, id)
          ), { style: { width: "auto" } }),
          activeSession?.canRetry ? btn(retrying ? "重试中…" : "重试未成功项", handleRetry, "p6-btn--xs", retrying) : null,
          activeSession ? btn(reportId === activeSession.fleetId ? "返回分屏" : "交付报告",
            () => setReportId(reportId === activeSession.fleetId ? "" : activeSession.fleetId), "p6-btn--xs") : null,
          btn(inspectorOpen ? "收起审阅栏" : "展开 Diff/预览",
            () => setInspectorOpen((old) => !old), "p6-btn--xs")
        ])
      ]),
      !activeSession ? renderWelcome() : reportId === activeSession.fleetId ? renderReport(activeSession)
        : div(`p6-split-grid p6-split-grid--${splitLayout}`, visibleWorkers.length
            ? visibleWorkers.map(renderWorker)
            : div("p6-channel-empty", "舰队正在规划 Worker…"))
    ], { "aria-label": "多智能体并行分屏" });

    const renderInspector = () => {
      const result = focusedWorker ? acpResults[workerKey(focusedWorker)] : null;
      const currentAcp = result && focusedWorker?.diffHash && result.diffHash
        && result.diffHash !== focusedWorker.diffHash
        ? null
        : result || null;

      return el("aside", "p6-card p6-orca-inspector", [
        div("p6-card__head", [
          div("p6-seg", ([
            ["diff", "逐行 Diff 与批注"],
            ["design", "设计预览 (Design)"]
          ] as Array<["diff" | "design", string]>).map(([id, label]) =>
            jsx("button", {
              type: "button",
              className: `p6-seg__btn ${inspectorTab === id ? "is-active" : ""}`,
              onClick: () => setInspectorTab(id),
              children: label
            }, id)
          ), { style: { width: "auto" } }),
          btn("收起", () => setInspectorOpen(false), "p6-btn--xs p6-btn--ghost")
        ]),

        focusedWorker ? div("p6-inspector-source", [
          div("p6-flex-row", [
            el("strong", "", focusedWorker.title),
            el("span", "p6-source-hint", focusedWorker.branchName || "待建分支")
          ]),
          badges(workerSource(focusedWorker)),
          focusedWorker.resolvedModelId && focusedWorker.modelId
            && focusedWorker.resolvedModelId !== focusedWorker.modelId
            ? el("span", "p6-source-hint", `请求模型：${focusedWorker.modelId} · 实际模型：${focusedWorker.resolvedModelId}`)
            : null
        ]) : null,

        inspectorTab === "diff" ? jsx(P6DiffReviewer, {
          fleetId: activeSession?.fleetId || "",
          worker: focusedWorker,
          acpResult: currentAcp,
          busyAction: busyReview,
          onAnnotate: handleAnnotate,
          onRevision: () => handleRevision(),
          onRefreshDiff: () => handleReviewAction("collect"),
          onAcpReview: () => handleReviewAction("acp_review"),
          onAttest: () => handleReviewAction("attest"),
          onMerge: (commitMessage: string) => handleReviewAction("merge", { commitMessage }),
          onDiscard: () => handleReviewAction("discard")
        }, focusedWorker ? workerKey(focusedWorker) : "empty-reviewer") : renderDesign()
      ], { "aria-label": "审阅与设计预览栏" });
    };

    const renderHarness = () => {
      const phase = String(harness?.phase || "");
      const curIdx = P6_HARNESS_PHASES.findIndex((p) => p.id === phase);
      const evidence = Array.isArray(harness?.evidence) ? harness!.evidence : [];
      const branchName = focusedWorker?.branchName || allWorkers[0]?.branchName || "";

      const transition = (action: string, success: string, extra: Record<string, unknown> = {}) =>
        runHarnessAction(() => bridge!.ecosystem.harnessTransition({ action, ...extra }), success);

      const renderPhaseAction = () => {
        if (phase === "BRAINSTORMING") {
          return btn("1. 批准设计定稿", () => transition(
            "approveDesign", "已批准设计方案，进入计划拆解", { note: harnessNote.trim() || "方案已定稿" }
          ), "p6-btn--sm p6-btn--primary", harnessBusy);
        }
        if (phase === "WRITING_PLANS") {
          return btn("2. 批准执行计划", () => transition(
            "approvePlan", "已批准执行计划", { note: harnessNote.trim() || "计划已拆解" }
          ), "p6-btn--sm p6-btn--primary", harnessBusy);
        }
        if (phase === "WORKTREE_SETUP") {
          return div("p6-flex-row", [
            el("span", "p6-source-hint", branchName ? `隔离分支：${branchName}` : "请先选择已创建分支的 Worker"),
            btn("3. 标记 Worktree 就绪", () => transition(
              "markWorktreeReady", "已登记隔离 Worktree 就绪", { branchName }
            ), "p6-btn--sm p6-btn--primary", harnessBusy || !branchName)
          ]);
        }
        if (phase === "TDD_IMPLEMENTING") {
          return btn("4. 记录 TDD 红灯", () => transition(
            "recordTddRed", "已记录 TDD 红灯", { note: harnessNote.trim() }
          ), "p6-btn--sm p6-btn--primary", harnessBusy || !harnessNote.trim());
        }
        if (phase === "CODE_REVIEW") {
          return btn("5. 确认审阅通过", () => transition(
            "markReviewPassed", "已确认代码审阅通过", { note: harnessNote.trim() || "人工确认代码审阅通过" }
          ), "p6-btn--sm p6-btn--primary", harnessBusy);
        }
        if (phase === "VERIFICATION_BEFORE_COMPLETION") {
          const validExit = /^-?\d+$/.test(evidenceExit.trim()) && Number.isSafeInteger(Number(evidenceExit));
          return div("p6-harness-evidence", [
            el("span", "p6-source-hint", "请填写实际执行过的验证命令、真实退出码及结果摘要。此处只登记证据，不会自动执行命令。"),
            div("p6-flex-row", [
              input(evidenceCommand, setEvidenceCommand, "实际验证命令"),
              input(evidenceExit, setEvidenceExit, "实际退出码", { inputMode: "numeric" }),
              input(evidenceSummary, setEvidenceSummary, "真实验证结果摘要")
            ]),
            div("p6-flex-row", [
              btn("登记验证证据", () => runHarnessAction(async () => {
                await bridge!.ecosystem.harnessEvidence({
                  command: evidenceCommand.trim(),
                  exitCode: Number(evidenceExit),
                  summary: evidenceSummary.trim()
                });
                setEvidenceCommand("");
                setEvidenceExit("");
                setEvidenceSummary("");
              }, "已登记验证证据"), "p6-btn--sm",
              harnessBusy || !validExit || !evidenceCommand.trim() || !evidenceSummary.trim()),
              btn("6. 验讫交付", () => transition("complete", "工程门禁已完成交付"),
                "p6-btn--sm p6-btn--primary", harnessBusy || evidence.length === 0)
            ])
          ]);
        }
        return phase === "COMPLETED" ? el("span", "p6-channel-ready", "已完成交付") : null;
      };

      return div("p6-page", [
        el("section", "p6-card p6-harness-card", [
          div("p6-card__head", [
            title("门", "工程门禁 (Engineering Harness) · 六阶段交付治理"),
            harness ? btn("结束门禁", () => transition(
              "disable", "已关闭当前工程门禁会话", { note: "用户关闭门禁" }
            ), "p6-btn--xs p6-btn--ghost", harnessBusy) : null
          ]),

          div("p6-harness-track", P6_HARNESS_PHASES.map((item, idx) => {
            const done = curIdx > idx || phase === "COMPLETED";
            const active = curIdx === idx && phase !== "COMPLETED";
            return div(`p6-harness-step ${done ? "is-done" : ""} ${active ? "is-active" : ""}`, [
              el("span", "p6-harness-step__idx p6-num", done ? "✓" : String(idx + 1)),
              el("span", "p6-harness-step__lbl", item.label)
            ], {}, item.id);
          })),

          !harness ? div("p6-flex-row", [
            input(harnessGoal, setHarnessGoal, "输入工程交付目标，启动设计、计划、隔离、TDD、审阅与验证门禁…", {
              style: { flex: "1 1 280px" }
            }),
            btn("启动工程门禁", () => runHarnessAction(
              () => bridge!.ecosystem.harnessInit({
                goal: harnessGoal.trim(),
                workspaceRoot: props.workspacePath || undefined
              }),
              "已初始化六阶段工程门禁"
            ), "p6-btn--primary", harnessBusy || !harnessGoal.trim())
          ]) : div("p6-harness-evidence", [
            div("p6-flex-row", [
              el("strong", "", `目标：${harness.goal || ""}`),
              el("span", "p6-source-hint p6-num", `阶段：${phase} · 证据：${evidence.length} 条`)
            ]),
            ["BRAINSTORMING", "WRITING_PLANS", "TDD_IMPLEMENTING", "CODE_REVIEW"].includes(phase)
              ? input(harnessNote, setHarnessNote,
                  phase === "TDD_IMPLEMENTING" ? "填写实际观察到的失败用例及结果（必填）" : "审批或审阅说明（选填）")
              : null,
            renderPhaseAction()
          ])
        ]),

        el("section", "p6-card p6-diagram-card", [
          div("p6-card__head", [
            title("图", "Editorial Diagrams · 十类矢量架构图工坊"),
            diagOut ? div("p6-flex-row", [
              el("span", diagOut.wcagAaPassed ? "p6-channel-ready" : "p6-source-hint",
                diagOut.wcagAaPassed === true ? "WCAG AA 通过"
                  : diagOut.wcagAaPassed === false ? "对比度未通过" : "对比度未回传"),
              btn("导出 SVG", () => exportDiagram("svg"), "p6-btn--xs", diagBusy || !diagOut.diagramId),
              btn("导出 HTML", () => exportDiagram("html"), "p6-btn--xs", diagBusy || !diagOut.diagramId)
            ]) : null
          ]),
          div("p6-grid-2", [
            div("p6-harness-evidence", [
              div("p6-flex-row", [
                pick("选择图谱版式", diagType, P6_DIAGRAM_LABELS.map((item) => [item.id, item.label]), setDiagType,
                  { style: { flex: "1 1 200px" } }),
                input(diagTitle, setDiagTitle, "图谱标题", { style: { flex: "1 1 200px" } })
              ]),
              el("label", "p6-label", "节点定义（每行一个节点：节点名 | 副标题 | 泳道分层）"),
              area(diagNodesText, setDiagNodesText, "输入节点定义", 5, { className: "p6-input p6-num" }),
              btn(diagBusy ? "生成中…" : "生成无脚本矢量架构图", generateDiagram, "p6-btn--primary", diagBusy, {
                "data-testid": "p6-generate-diagram-btn",
                style: { alignSelf: "flex-start" }
              })
            ]),
            div("p6-diagram-preview", diagOut?.svg ? jsx("img", {
              alt: diagOut.title,
              style: { width: "100%", height: "auto", display: "block" },
              src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(diagOut.svg)}`
            }) : div("p6-diff-empty", "选择专业版式并生成矢量架构图，预览后可经审批导出 SVG / HTML。"))
          ])
        ])
      ]);
    };

    return div("p6-orca-root", [
      div("p6-orca-topbar", [
        div("p6-flex-row", [
          title("舰", "灵枢舰队 · Orca 指挥舱"),
          div("p6-seg", ([
            ["orca", `多智能体分屏 (${sessions.length})`],
            ["harness", "工程门禁与架构图"],
            ["ops", "工作流与安全"]
          ] as Array<["orca" | "harness" | "ops", string]>).map(([id, label]) =>
            jsx("button", {
              type: "button",
              className: `p6-seg__btn ${subTab === id ? "is-active" : ""}`,
              style: { padding: "0 10px" },
              "aria-pressed": subTab === id,
              onClick: () => setSubTab(id),
              children: label
            }, id)
          ), { style: { width: "auto" } })
        ]),

        div("p6-orca-guardrail", [
          el("span", "p6-pill p6-num", [
            "司库护栏 ",
            el("strong", "", p6FmtUsd(props.analytics?.totalBalanceUsd)),
            " · 今日省 ",
            el("strong", "", p6FmtCny(props.analytics?.todaySavingCny))
          ], { title: "实时掌握多智能体额度与容灾状态" }),
          props.pendingApprovalCount > 0
            ? btn(`处理待审批 (${props.pendingApprovalCount})`, props.onOpenApprovals, "p6-btn--sm p6-btn--danger")
            : null,
          subTab === "orca" ? div("p6-flex-row", [
            btn("+ 拉起新舰队", () => openQuickLauncher("split"), "p6-btn--sm p6-btn--primary", false, {
              "data-testid": "p6-open-fleet-launcher"
            }),
            btn("多模型赛马", () => openQuickLauncher("race"), "p6-btn--sm"),
            activeSession && runningCount > 0
              ? btn("全舰中止", handleAbortFleet, "p6-btn--sm p6-btn--danger")
              : null
          ]) : null
        ])
      ]),

      subTab === "orca" ? div(`p6-orca-grid ${inspectorOpen ? "" : "is-inspector-collapsed"}`, [
        renderRail(),
        renderCenter(),
        inspectorOpen ? renderInspector() : null
      ]) : null,

      subTab === "harness" ? renderHarness() : null,
      subTab === "ops" ? props.renderOpsTab() : null,

      launcherOpen ? jsx(P6FleetLaunchModal, {
        initialGoal: launcherGoal,
        initialRepo: launcherRepo,
        initialMode: launcherMode,
        initialChannelId: launcherChannelId,
        modelOptions: props.modelOptions,
        channels,
        agents: props.agents,
        analytics: props.analytics,
        onClose: () => setLauncherOpen(false),
        onLaunch: handleLaunchFleet
      }) : null
    ], { "data-testid": "p6-orca-fleet-page" });
  }

  return { P6OrcaFleetPage };
}
