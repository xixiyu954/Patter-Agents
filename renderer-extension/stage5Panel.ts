type HostElement = unknown;

interface ReactHost {
  useState<T>(
    initial: T
  ): [
    T,
    (value: T | ((previous: T) => T)) => void
  ];

  useEffect(
    effect: () => void | (() => void),
    dependencies: readonly unknown[]
  ): void;

  useRef<T>(initial: T): { current: T };
}

interface HostBindings {
  React: ReactHost;

  jsx: (
    type: unknown,
    props: Record<string, unknown>,
    key?: string
  ) => HostElement;

  jsxs: (
    type: unknown,
    props: Record<string, unknown>,
    key?: string
  ) => HostElement;

  Fragment: unknown;
}

interface Capability {
  available: boolean;
  reason: string;
}

interface StudioStatus {
  enabled: boolean;
  schedulerReady: boolean;
  emergencyStopped: boolean;
  accelerator: string;
  paused: boolean;

  capabilities: {
    scheduler: Capability;
    scripts: Capability;
    gui: Capability;
    hud: Capability;
    im: Capability;
  };
}

interface WorkflowView {
  id: string;
  name: string;
  enabled: boolean;
}

interface ArtifactView {
  name: string;
  sizeBytes: number;
}

interface RunView {
  runId: string;
  workflowId: string;
  status: string;
  summary: string;
  artifacts: ArtifactView[];
}

interface StepView {
  nodeId: string;
  nodeType: string;
  status: string;
  output: string;
  durationMs: number;
}

interface GuiPolicy {
  allowedProcesses: string[];
}

interface WorkstationApi {
  status(): Promise<StudioStatus>;
  listWorkflows(): Promise<WorkflowView[]>;
  listRuns(limit: number): Promise<RunView[]>;
  listStepLogs(runId: string): Promise<StepView[]>;

  setWorkflowEnabled(
    id: string,
    enabled: boolean
  ): Promise<unknown>;

  triggerWorkflow(
    id: string,
    runtimeInput?: string
  ): Promise<unknown>;

  cancelRun(runId: string): Promise<unknown>;

  getGuiPolicy(): Promise<GuiPolicy>;
  updateGuiPolicy(policy: GuiPolicy): Promise<unknown>;

  emergencyStop(): Promise<unknown>;
  resetEmergencyStop(): Promise<unknown>;

  onState(
    callback: () => void
  ): () => void;
}

interface StudioWindow {
  patter?: {
    workstation?: WorkstationApi;
  };
}

interface ViewModel {
  workflows: WorkflowView[];
  runs: RunView[];
  policy: GuiPolicy;
}

const EMPTY: ViewModel = {
  workflows: [],
  runs: [],
  policy: {
    allowedProcesses: [],
  },
};

const colors = {
  surface: "var(--pt-surface, #f8faf8)",
  panel: "var(--pt-panel, #ffffff)",
  text: "var(--pt-text, #20342e)",
  muted: "var(--pt-text-secondary, #64736d)",
  line: "var(--pt-border, #dae4df)",
  accent: "var(--pt-primary, #176b55)",
  danger: "var(--pt-danger, #b93838)",
};

const box = {
  padding: "12px",
  borderRadius: "12px",
  border: `1px solid ${colors.line}`,
  background: colors.panel,
  marginBottom: "12px",
};

const row = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "8px",
  margin: "7px 0",
};

const muted = {
  color: colors.muted,
  fontSize: "12px",
  lineHeight: 1.6,
};

const statusText: Record<string, string> = {
  queued: "等待认领",
  running: "运行中",
  awaiting_approval: "等待审批",
  completed: "完成",
  failed: "失败",
  aborted: "已中止",
  approved: "已批准",
  rejected: "已拒绝",
};

function displayStatus(value: string): string {
  return statusText[value] ?? value;
}

function safeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return "操作失败，请检查主进程审计记录。";
  }

  const code = error.message.match(
    /\b(?:APPROVAL_[A-Z_]+|WORKSPACE_BUSY|AUTOMATION_NOT_READY|GATE_REVOKED|WORKFLOW_DISABLED|STAGE5_[A-Z_]+|NATIVE_MODEL_NOT_WIRED|INVALID_[A-Z_]+|TERMINAL_WRITE_FAILED)\b/
  );

  return code
    ? `操作未完成：${code[0]}`
    : "操作失败，请检查权限、运行状态与审计记录。";
}

export function createStage5Panel(host: HostBindings) {
  const { React, jsx, jsxs, Fragment } = host;

  return function Stage5Panel(): HostElement {
    const api = (
      window as unknown as StudioWindow
    ).patter?.workstation;

    const [status, setStatus] =
      React.useState<StudioStatus | null>(null);

    const [model, setModel] = React.useState<ViewModel>(EMPTY);

    const [open, setOpen] = React.useState(false);
    const [busy, setBusy] = React.useState(false);
    const [loading, setLoading] = React.useState(true);

    const [error, setError] = React.useState("");
    const [actionError, setActionError] = React.useState("");

    const [processName, setProcessName] = React.useState("");
    const [selected, setSelected] = React.useState("");

    const [logs, setLogs] = React.useState<StepView[]>([]);

    const [revision, setRevision] = React.useState(0);

    const alive = React.useRef(false);
    const busyRef = React.useRef(false);

    const refresh = (): void => {
      setRevision((previous) => previous + 1);
    };

    React.useEffect(() => {
      alive.current = true;
      const onOtherDrawer = (event: Event): void => {
        const detail = (event as CustomEvent)?.detail;
        if (detail && detail !== "stage5") setOpen(false);
      };
      if (typeof window !== "undefined") {
        window.addEventListener("patter:drawer-open", onOtherDrawer);
      }
      return () => {
        alive.current = false;
        if (typeof window !== "undefined") {
          window.removeEventListener("patter:drawer-open", onOtherDrawer);
        }
      };
    }, []);

    React.useEffect(() => {
      if (!api) return;

      let cancelled = false;
      let inFlight = false;
      let again = false;

      const load = async (): Promise<void> => {
        if (cancelled) return;

        if (inFlight) {
          again = true;
          return;
        }

        inFlight = true;

        try {
          const next = await api.status();

          if (cancelled) return;

          setStatus(next);

          if (next.enabled !== true) {
            setModel(EMPTY);
            setLogs([]);
            setError("");
            return;
          }

          const [workflows, runs, policy] = await Promise.all([
            api.listWorkflows(),
            api.listRuns(20),
            api.getGuiPolicy(),
          ]);

          if (cancelled) return;

          setModel({ workflows, runs, policy });
          setError("");
        } catch (reason) {
          if (!cancelled) {
            setError(safeError(reason));
          }
        } finally {
          inFlight = false;

          if (!cancelled) {
            setLoading(false);

            if (again) {
              again = false;
              void load();
            }
          }
        }
      };

      void load();

      const timer = window.setInterval(() => {
        if (!document.hidden) void load();
      }, 8000);

      const unsubscribe = api.onState(() => {
        void load();
      });

      return () => {
        cancelled = true;
        window.clearInterval(timer);

        if (typeof unsubscribe === "function") {
          unsubscribe();
        }
      };
    }, [api, revision]);

    const currentRun =
      model.runs.find((run) => run.runId === selected) ??
      model.runs[0];

    const selectedRunId = currentRun?.runId ?? "";
    const selectedStatus = currentRun?.status ?? "";

    React.useEffect(() => {
      if (
        !api ||
        !status?.enabled ||
        !selectedRunId ||
        !open
      ) {
        return;
      }

      let cancelled = false;

      setLogs([]);

      void api.listStepLogs(selectedRunId)
        .then((items) => {
          if (!cancelled) setLogs(items);
        })
        .catch((reason: unknown) => {
          if (!cancelled) setError(safeError(reason));
        });

      return () => {
        cancelled = true;
      };
    }, [
      api,
      status?.enabled,
      selectedRunId,
      selectedStatus,
      revision,
      open,
    ]);

    const perform = async (
      operation: () => Promise<unknown>
    ): Promise<void> => {
      if (busyRef.current) return;

      busyRef.current = true;

      setBusy(true);
      setActionError("");

      try {
        await operation();

        if (alive.current) refresh();
      } catch (reason) {
        if (alive.current) {
          setActionError(safeError(reason));
        }
      } finally {
        busyRef.current = false;

        if (alive.current) setBusy(false);
      }
    };

    const stopImmediately = (): void => {
      if (!api) return;

      // 急停不得排在普通操作或审批之后。
      void api.emergencyStop()
        .then(() => {
          if (alive.current) refresh();
        })
        .catch((reason: unknown) => {
          if (alive.current) {
            setActionError(safeError(reason));
          }
        });
    };

    // 宿主未注入、或明确 disabled 时不输出任何 DOM。
    if (!api || status?.enabled !== true) return null;

    const button = (
      text: string,
      onClick: () => void,
      disabled = false,
      danger = false,
      key?: string
    ): HostElement => jsx("button", {
      type: "button",
      disabled,
      onClick,

      style: {
        border: `1px solid ${
          danger ? colors.danger : colors.line
        }`,

        background: danger ? colors.danger : colors.panel,
        color: danger ? "#fff" : colors.text,

        borderRadius: "8px",
        padding: "6px 10px",

        fontSize: "12px",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
      },

      children: text,
    }, key);

    const heading = (text: string): HostElement =>
      jsx("h3", {
        style: {
          margin: "0 0 8px",
          fontSize: "14px",
          fontWeight: 650,
        },
        children: text,
      });

    const hint = (text: string): HostElement =>
      jsx("div", {
        style: muted,
        children: text,
      });

    const policy = model.policy.allowedProcesses;

    const updatePolicy = (names: string[]): void => {
      void perform(async () => {
        await api.updateGuiPolicy({
          allowedProcesses: names,
        });

        if (alive.current) setProcessName("");
      });
    };

    const workflows = model.workflows.map((workflow) =>
      jsxs("div", {
        style: {
          ...row,
          paddingBottom: "8px",
          borderBottom: `1px solid ${colors.line}`,
        },

        children: [
          jsx("span", {
            style: {
              flex: "1 1 140px",
              overflowWrap: "anywhere",
            },

            children: workflow.name,
          }),

          hint(workflow.enabled ? "已启用" : "已停用"),

          button(
            workflow.enabled ? "停用" : "启用",
            () => {
              void perform(() =>
                api.setWorkflowEnabled(
                  workflow.id,
                  !workflow.enabled
                )
              );
            },
            busy
          ),

          button(
            "立即运行",
            () => {
              void perform(() =>
                api.triggerWorkflow(workflow.id)
              );
            },

            busy ||
            !workflow.enabled ||
            !status.schedulerReady ||
            status.emergencyStopped
          ),
        ],
      }, workflow.id)
    );

    const runs = model.runs.map((run) => {
      const active = [
        "queued",
        "running",
        "awaiting_approval",
      ].includes(run.status);

      return jsxs("div", {
        style: row,

        children: [
          button(
            `${run.workflowId} · ${displayStatus(run.status)}`,
            () => setSelected(run.runId)
          ),

          active
            ? button("取消运行", () => {
                void api.cancelRun(run.runId)
                  .then(() => {
                    if (alive.current) refresh();
                  })
                  .catch((reason: unknown) => {
                    if (alive.current) {
                      setActionError(safeError(reason));
                    }
                  });
              })
            : null,
        ],
      }, run.runId);
    });

    const artifacts = (currentRun?.artifacts ?? []).map(
      (artifact, index) =>
        jsx("div", {
          style: {
            ...muted,
            overflowWrap: "anywhere",
          },

          children:
            `${artifact.name} · ${artifact.sizeBytes} 字节`,
        }, `${index}:${artifact.name}`)
    );

    const stepRows = logs.map((step, index) =>
      jsxs("div", {
        style: {
          margin: "8px 0",
          paddingLeft: "10px",
          borderLeft: `2px solid ${colors.line}`,
        },

        children: [
          jsx("div", {
            children:
              `${step.nodeId} · ${step.nodeType} · ` +
              `${displayStatus(step.status)} · ` +
              `${step.durationMs}ms`,
          }),

          hint(step.output),
        ],
      }, `${index}:${step.nodeId}`)
    );

    const allowedRows = policy.map((name) =>
      jsxs("div", {
        style: row,

        children: [
          jsx("code", { children: name }),

          button("移除", () => {
            updatePolicy(
              policy.filter((item) => item !== name)
            );
          }, busy),
        ],
      }, name)
    );

    const capabilities = status.capabilities;

    const capabilityText = (
      name: string,
      capability: Capability
    ): HostElement =>
      hint(
        `${name}：${
          capability.available
            ? "可用"
            : `不可用（${capability.reason}）`
        }`
      );

    const studio = jsxs("section", {
      style: box,

      children: [
        heading("Workflow Studio"),

        hint(
          status.schedulerReady
            ? "调度器已就绪"
            : "调度器未就绪，不能启动新运行。"
        ),

        hint("受信任工作区不会免除脚本、GUI 或审批节点的逐次确认。"),

        workflows.length
          ? workflows
          : hint("暂无工作流。"),

        heading("最近运行"),

        runs.length ? runs : hint("暂无运行记录。"),
      ],
    });

    const drawer = jsxs("section", {
      style: box,

      children: [
        heading("Artifact Drawer"),

        currentRun
          ? jsxs(Fragment, {
              children: [
                hint(currentRun.runId),
                hint(currentRun.summary),

                artifacts.length
                  ? artifacts
                  : hint("本次运行未记录产物。"),

                heading("步骤日志"),

                stepRows.length
                  ? stepRows
                  : hint("暂无步骤日志。"),
              ],
            })
          : hint("选择运行后查看产物及步骤日志。"),

        hint("当前版本不提供检查点回滚。"),
      ],
    });

    const safety = jsxs("section", {
      style: box,

      children: [
        heading("安全中心"),

        capabilityText("调度", capabilities.scheduler),
        capabilityText("本地脚本", capabilities.scripts),
        capabilityText("GUI 自动化", capabilities.gui),
        capabilityText("HUD", capabilities.hud),

        hint(
          `急停组合：${status.accelerator || "未注册"}`
        ),

        hint(
          status.emergencyStopped
            ? "急停已锁存，解除需要逐次审批。"
            : "急停未锁存。"
        ),

        jsxs("div", {
          style: row,

          children: [
            button("立即急停", stopImmediately, false, true),

            button("审批并解除急停", () => {
              void perform(() => api.resetEmergencyStop());
            }, busy || !status.emergencyStopped),
          ],
        }),

        heading("GUI 进程白名单"),

        allowedRows.length
          ? allowedRows
          : hint("白名单为空，不允许 GUI 目标进程。"),

        jsxs("div", {
          style: row,

          children: [
            jsx("input", {
              value: processName,
              maxLength: 128,
              placeholder: "例如 notepad.exe",

              onChange: (
                event: { target: { value: string } }
              ) => setProcessName(event.target.value),

              style: {
                flex: "1 1 140px",
                minWidth: "100px",

                background: colors.surface,
                color: colors.text,

                border: `1px solid ${colors.line}`,
                borderRadius: "8px",
                padding: "7px",
              },
            }),

            button("申请加入", () => {
              const name = processName.trim().toLowerCase();

              if (!name) return;

              updatePolicy(
                Array.from(new Set([...policy, name]))
              );
            }, busy || !processName.trim()),
          ],
        }),

        hint("白名单扩增需要单次审批，移除不会新增执行权限。"),

        jsx("p", {
          style: {
            ...muted,
            color: colors.danger,
          },

          children:
            "本地脚本不是操作系统沙箱。解释器使用当前用户权限，" +
            "外部副作用可能无法撤销。",
        }),

        hint(
          status.capabilities.im.available
            ? "IM 远程桥已就绪（企微/飞书/Telegram 官方签名验真 + 防重放），仅触发已映射工作流。"
            : status.capabilities.im.reason === "IM_CHANNEL_NOT_CONFIGURED"
              ? "IM 协议层已接线，尚未配置企微/飞书/Telegram 机器人凭据与白名单，当前拒绝远端触发。"
              : status.capabilities.im.reason === "IM_DISABLED"
                ? "IM 协议层已接线（企微/飞书/Telegram），imRemoteBridge 开关默认关闭，需配置凭据后开启。"
                : "IM 远程桥尚未接通，不接受远程执行指令。"
        ),
      ],
    });

    return jsxs("div", {
      className: "p6-suppress-legacy",
      "data-patter-stage5": "workstation",

      style: {
        position: "fixed",
        right: "18px",
        bottom: "18px",
        zIndex: 800,

        color: colors.text,
        fontSize: "13px",
      },

      children: [
        open
          ? jsxs("aside", {
              "aria-label": "淅语工作站",

              style: {
                width: "min(460px, calc(100vw - 36px))",
                maxHeight: "min(780px, calc(100vh - 92px))",

                overflowY: "auto",
                padding: "14px",
                marginBottom: "10px",

                background: colors.surface,

                border: `1px solid ${colors.line}`,
                borderRadius: "16px",
                boxShadow: "0 12px 48px rgba(0,0,0,.15)",
              },

              children: [
                jsxs("div", {
                  style: {
                    ...row,
                    justifyContent: "space-between",
                  },

                  children: [
                    heading("淅语 · 工作站"),

                    button("刷新", refresh, busy),
                    button("关闭", () => setOpen(false)),
                  ],
                }),

                loading ? hint("正在读取工作站状态…") : null,

                error || actionError
                  ? jsx("div", {
                      role: "alert",

                      style: {
                        color: colors.danger,
                        padding: "8px 0",
                      },

                      children: actionError || error,
                    })
                  : null,

                studio,
                drawer,
                safety,
              ],
            })
          : null,

        jsxs("div", {
          style: {
            ...row,
            justifyContent: "flex-end",
          },

          children: [
            button(
              status.emergencyStopped ? "急停已锁存" : "急停",
              stopImmediately,
              false,
              true
            ),

            button(
              open ? "收起工作站" : "工作站",
              () => setOpen((previous) => {
                const next = !previous;
                if (next && typeof window !== "undefined") {
                  try { window.dispatchEvent(new CustomEvent("patter:drawer-open", { detail: "stage5" })); } catch { /* ignore */ }
                }
                return next;
              })
            ),
          ],
        }),
      ],
    });
  };
}
