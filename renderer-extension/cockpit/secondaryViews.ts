// Patter v6.1 · 苏州水镜驾驶舱
// Secondary Dock Views & Drawers
// - P6KanbanPage       四柱任务看板与执行来源标识
// - P6SkillsAgentsPage 百工生态、外部智能体与技能集市
// - P6WorkbenchOpsPage 工作站、连接模式、升级与安全控制
// - P6HistoryDrawer    历史会话抽屉

function createP6SecondaryViews(host: {
  React: HostReact67;
  jsx: HostJsx67;
  jsxs: HostJsx67;
  Fragment: unknown;
}) {
  const { React, jsx, jsxs } = host;

  type P6SecondaryRecord = Record<string, unknown>;

  type P6KanbanChannel = {
    source?: string;
    workerKind?: string;
    agentName?: string;
    agentId?: string;
    local?: boolean;
    siteName?: string;
    groupName?: string;
    multiplier?: number | string;
    model?: string;
    modelId?: string;
    protocol?: string;
    callable?: boolean;
    keyId?: string;
  };

  type P6KanbanSourceValue =
    | P6KanbanChannel
    | string
    | HostElement67
    | null;

  type P6KanbanRoute = {
    agent: string;
    station: string;
    group: string;
    model: string;
    local: boolean;
    label: string;
    protocol: string;
  };

  // 当前提供的宿主片段只展示了视图解构，未展示实际的
  // jsx(P6KanbanPage, ...) 调用。保留原有必需参数，
  // 来源信息采用可选的结构化通道及文本/节点兼容接口。
  type P6KanbanPageProps = {
    tasks: P6Task[];
    defaultModel: string;
    onRefresh: () => void;
    onToast: (msg: string) => void;
    onOpenConversation: (convId?: string) => void;
    onSendToFleet?: (goal: string) => void;

    channel?: P6KanbanChannel | null;
    currentChannel?: P6KanbanChannel | null;
    selectedChannel?: P6KanbanChannel | null;
    defaultChannel?: P6KanbanChannel | null;

    source?: P6KanbanSourceValue;
    currentSource?: P6KanbanSourceValue;
    defaultSource?: P6KanbanSourceValue;
    modelSource?: P6KanbanSourceValue;
    defaultModelSource?: P6KanbanSourceValue;

    sourceLabel?: string;
    sourceText?: string;
    defaultSourceLabel?: string;
    defaultSourceText?: string;
    modelSourceLabel?: string;
    routeLabel?: string;

    defaultAgent?: string;
    defaultSiteName?: string;
    defaultGroupName?: string;

    sourceLine?: HostElement67;
    channelButton?: HostElement67;

    taskSources?: Record<string, P6KanbanSourceValue>;
    sourceForTask?: (task: P6Task) => P6KanbanSourceValue;
    resolveTaskSource?: (task: P6Task) => P6KanbanSourceValue;
    sourceForModel?: (modelId: string) => P6KanbanSourceValue;
  };

  const routeCache = new Map<string, P6KanbanRoute>();
  const routeStoragePrefix = "patter.p6.kanban.route.v1:";

  function asRecord(value: unknown): P6SecondaryRecord {
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? value as P6SecondaryRecord
      : {};
  }

  function firstText(...values: unknown[]): string {
    for (const value of values) {
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  }

  function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  function isHostNode(value: unknown): boolean {
    if (!value || typeof value !== "object") return false;
    const obj = asRecord(value);
    return "type" in obj && "props" in obj;
  }

  function secondaryButton(
    label: string,
    onClick: () => void | Promise<void>,
    modifiers = "p6-btn--sm",
    disabled = false,
    title?: string
  ): HostElement67 {
    return jsx("button", {
      type: "button",
      className: `p6-btn ${modifiers}`,
      disabled,
      title: title || label,
      onClick: () => { void onClick(); },
      children: label
    });
  }

  function secondaryTag(
    label: string,
    muted = false,
    numeric = false
  ): HostElement67 {
    return jsx("span", {
      className: [
        "p6-health-tag",
        muted ? "p6-health-tag--muted" : "",
        numeric ? "p6-num" : ""
      ].filter(Boolean).join(" "),
      title: label,
      children: label
    });
  }

  function routeFromValue(
    value: unknown,
    fallbackModel = ""
  ): P6KanbanRoute {
    const outer = asRecord(value);

    const nestedValue =
      outer.channel ??
      outer.executionChannel ??
      outer.route ??
      outer.modelSource ??
      outer.executionSource ??
      (typeof outer.source === "object" ? outer.source : undefined);

    const nested = asRecord(nestedValue);
    const raw = { ...outer, ...nested };

    const local = raw.local === true || raw.isLocal === true;

    const workerKind = firstText(
      raw.workerKind,
      raw.agentKind,
      raw.executorKind
    );

    const kindLabel =
      workerKind === "api" ? "API 智能体" :
      workerKind === "codex" ? "Codex" :
      workerKind === "antigravity" ? "Antigravity" :
      workerKind;

    const agent = firstText(
      raw.agentName,
      raw.workerName,
      raw.executorName,
      raw.agent,
      raw.source,
      kindLabel
    );

    const station = local
      ? "本地直连"
      : firstText(
          raw.siteName,
          raw.stationName,
          raw.relayName,
          raw.station
        );

    let group = local
      ? "无需中转"
      : firstText(
          raw.groupLabel,
          raw.groupName,
          raw.group
        );

    if (!local && !group && raw.groupName === "") {
      group = "默认分组";
    }

    const multiplier =
      typeof raw.multiplier === "number"
        ? raw.multiplier
        : typeof raw.multiplier === "string" && raw.multiplier.trim()
          ? Number(raw.multiplier)
          : NaN;

    if (
      !local &&
      Number.isFinite(multiplier) &&
      multiplier > 0 &&
      !/[×x]\s*\d/i.test(group)
    ) {
      group = `${group || "默认分组"} ×${multiplier}`;
    }

    const model = firstText(
      raw.modelId,
      raw.model,
      fallbackModel
    );

    const label = firstText(
      typeof value === "string" ? value : "",
      typeof nestedValue === "string" ? nestedValue : "",
      raw.sourceText,
      raw.sourceLabel,
      raw.modelSourceLabel,
      raw.routeLabel,
      raw.label
    );

    return {
      agent,
      station,
      group,
      model,
      local,
      label,
      protocol: firstText(raw.protocol)
    };
  }

  function hasRouteIdentity(route: P6KanbanRoute): boolean {
    return Boolean(
      route.agent ||
      route.station ||
      route.group ||
      route.label ||
      route.local
    );
  }

  function routeDescription(route: P6KanbanRoute): string {
    const fields = [
      `执行智能体：${route.agent || "未记录"}`,
      `中转站：${route.station || "未记录"}`,
      `分组：${route.group || "未记录"}`,
      `模型：${route.model || "未指定"}`
    ];

    if (route.protocol) fields.push(`协议：${route.protocol}`);
    if (route.label) fields.push(`来源：${route.label}`);

    return fields.join(" · ");
  }

  function rememberTaskRoute(
    taskId: string,
    route: P6KanbanRoute
  ): void {
    if (!taskId || !hasRouteIdentity(route)) return;

    // 仅保存展示用快照；不保存密钥、鉴权信息或任务正文。
    const snapshot: P6KanbanRoute = {
      agent: route.agent,
      station: route.station,
      group: route.group,
      model: route.model,
      local: route.local,
      label: route.label,
      protocol: route.protocol
    };

    routeCache.set(taskId, snapshot);

    try {
      window.localStorage.setItem(
        routeStoragePrefix + encodeURIComponent(taskId),
        JSON.stringify(snapshot)
      );
    } catch {
      // 宿主禁用持久化时仍保留当前视图生命周期内的快照。
    }
  }

  function readTaskRoute(
    taskId: string,
    modelId: string
  ): P6KanbanRoute | null {
    let route = routeCache.get(taskId);

    if (!route) {
      try {
        const text = window.localStorage.getItem(
          routeStoragePrefix + encodeURIComponent(taskId)
        );

        if (text) {
          const decoded = asRecord(JSON.parse(text));

          const snapshot: P6KanbanRoute = {
            agent: firstText(decoded.agent),
            station: firstText(decoded.station),
            group: firstText(decoded.group),
            model: firstText(decoded.model),
            local: decoded.local === true,
            label: firstText(decoded.label),
            protocol: firstText(decoded.protocol)
          };

          if (hasRouteIdentity(snapshot)) {
            route = snapshot;
            routeCache.set(taskId, snapshot);
          }
        }
      } catch {
        // 损坏或不可访问的缓存不影响看板读取。
      }
    }

    if (!route) return null;

    // 任务模型已被修改时，不再将旧快照展示为当前来源。
    if (modelId && route.model && modelId !== route.model) {
      return null;
    }

    return {
      ...route,
      model: modelId || route.model
    };
  }

  function forgetTaskRoute(taskId: string): void {
    routeCache.delete(taskId);

    try {
      window.localStorage.removeItem(
        routeStoragePrefix + encodeURIComponent(taskId)
      );
    } catch {
      // 删除任务本身不依赖浏览器缓存。
    }
  }

  function createdTaskId(value: unknown): string {
    if (typeof value === "string") return value.trim();

    const result = asRecord(value);
    const task = asRecord(result.task);
    const data = asRecord(result.data);

    return firstText(
      result.id,
      result.taskId,
      task.id,
      data.id,
      data.taskId
    );
  }

  function renderKanbanRoute(
    route: P6KanbanRoute,
    caption: string,
    compact: boolean,
    providedNode?: HostElement67
  ): HostElement67 {
    const description = routeDescription(route);
    const unconfigured = !hasRouteIdentity(route);

    const onlyLabel = Boolean(
      route.label &&
      !route.station &&
      !route.group &&
      !route.agent
    );

    return jsxs("div", {
      className: [
        "p6-kanban-route",
        compact ? "p6-kanban-route--compact" : "",
        unconfigured ? "p6-kanban-route--unknown" : ""
      ].filter(Boolean).join(" "),
      title: `${caption} · ${description}`,
      children: [
        jsx("span", {
          className: "p6-kanban-route__caption",
          children: caption
        }),

        providedNode != null
          ? jsx("div", {
              className: "p6-kanban-route__provided",
              children: providedNode
            })
          : onlyLabel
            ? jsxs("div", {
                className: "p6-kanban-route__body",
                children: [
                  jsx("span", {
                    className: "p6-kanban-route__summary",
                    title: route.label,
                    children: route.label
                  }),
                  route.model
                    ? jsx("span", {
                        className: "p6-source-model p6-num",
                        title: route.model,
                        children: route.model
                      })
                    : null
                ]
              })
            : jsxs("div", {
                className: "p6-kanban-route__body",
                children: [
                  jsxs("div", {
                    className: `p6-source-line ${compact ? "p6-source-line--compact" : ""}`,
                    children: [
                      jsx("span", {
                        className: [
                          "p6-source-badge",
                          route.local ? "p6-source-badge--local" : "",
                          !route.agent ? "p6-unconfigured" : ""
                        ].filter(Boolean).join(" "),
                        title: `执行智能体：${route.agent || "未记录"}`,
                        children: route.agent || "智能体未记录"
                      }),
                      jsx("span", {
                        className: "p6-source-arrow",
                        "aria-hidden": true,
                        children: "→"
                      }),
                      jsx("span", {
                        className: `p6-source-station ${!route.station ? "p6-unconfigured" : ""}`,
                        title: `中转站：${route.station || "未记录"}`,
                        children: route.station || "中转站未记录"
                      })
                    ]
                  }),

                  jsxs("div", {
                    className: `p6-source-line ${compact ? "p6-source-line--compact" : ""}`,
                    children: [
                      jsx("span", {
                        className: `p6-source-group ${!route.group ? "p6-unconfigured" : ""}`,
                        title: `分组：${route.group || "未记录"}`,
                        children: route.group || "分组未记录"
                      }),
                      jsx("span", {
                        className: "p6-source-arrow",
                        "aria-hidden": true,
                        children: "/"
                      }),
                      jsx("strong", {
                        className: "p6-source-model p6-num",
                        title: `模型：${route.model || "未指定"}`,
                        children: route.model || "未指定模型"
                      })
                    ]
                  })
                ]
              })
      ]
    });
  }

  function P6KanbanPage(
    props: P6KanbanPageProps
  ): HostElement67 {
    const [title, setTitle] = React.useState("");
    const [desc, setDesc] = React.useState("");
    const [effort, setEffort] = React.useState("xhigh");
    const [budgetK, setBudgetK] = React.useState(1_000);
    const [busy, setBusy] = React.useState(false);
    const [busyTaskId, setBusyTaskId] = React.useState("");
    const operationLock = React.useRef(false);

    const bridge = p6Bridge();

    const columns: Array<{
      id: string;
      label: string;
      glyph: string;
    }> = [
      { id: "todo", label: "待办玉简", glyph: "待" },
      { id: "in_progress", label: "灵枢推演中", glyph: "推" },
      { id: "review", label: "待校勘审阅", glyph: "验" },
      { id: "done", label: "玉润已成", glyph: "成" }
    ];

    const defaultSource =
      props.currentChannel ??
      props.selectedChannel ??
      props.defaultChannel ??
      props.channel ??
      props.defaultSource ??
      props.currentSource ??
      props.defaultModelSource ??
      props.modelSource ??
      props.source ??
      props.defaultSourceLabel ??
      props.defaultSourceText ??
      props.sourceLabel ??
      props.sourceText ??
      props.modelSourceLabel ??
      props.routeLabel;

    const defaultRoute = routeFromValue(
      defaultSource,
      props.defaultModel
    );

    if (!defaultRoute.agent) {
      defaultRoute.agent = firstText(props.defaultAgent);
    }

    if (!defaultRoute.station) {
      defaultRoute.station = firstText(props.defaultSiteName);
    }

    if (!defaultRoute.group) {
      defaultRoute.group = firstText(props.defaultGroupName);
    }

    if (!defaultRoute.label) {
      defaultRoute.label = firstText(
        props.defaultSourceLabel,
        props.defaultSourceText,
        props.sourceLabel,
        props.sourceText,
        props.modelSourceLabel,
        props.routeLabel
      );
    }

    const sourceNode =
      props.sourceLine ??
      (isHostNode(defaultSource)
        ? defaultSource as HostElement67
        : undefined);

    const effectiveModel =
      props.defaultModel || defaultRoute.model;

    defaultRoute.model = effectiveModel;

    const resolveCardRoute = (
      task: P6Task
    ): {
      route: P6KanbanRoute;
      caption: string;
      node?: HostElement67;
    } => {
      const modelId = firstText(task.modelId);

      const provided =
        props.taskSources?.[task.id] ??
        props.sourceForTask?.(task) ??
        props.resolveTaskSource?.(task);

      if (provided != null) {
        if (isHostNode(provided)) {
          return {
            route: routeFromValue(null, modelId),
            caption: "执行来源",
            node: provided as HostElement67
          };
        }

        const providedRoute = routeFromValue(provided, modelId);

        if (hasRouteIdentity(providedRoute)) {
          return {
            route: providedRoute,
            caption: "执行来源"
          };
        }
      }

      const taskRoute = routeFromValue(task, modelId);

      if (hasRouteIdentity(taskRoute)) {
        return {
          route: taskRoute,
          caption: "执行来源"
        };
      }

      const snapshot = readTaskRoute(task.id, modelId);

      if (snapshot) {
        return {
          route: snapshot,
          caption: "建卡来源"
        };
      }

      if (modelId && props.sourceForModel) {
        const resolved = props.sourceForModel(modelId);

        if (resolved != null) {
          if (isHostNode(resolved)) {
            return {
              route: routeFromValue(null, modelId),
              caption: "模型匹配来源",
              node: resolved as HostElement67
            };
          }

          const matched = routeFromValue(resolved, modelId);

          if (hasRouteIdentity(matched)) {
            return {
              route: matched,
              caption: "模型匹配来源"
            };
          }
        }
      }

      // 历史任务未携带来源时，不将当前选择器的通道冒充为历史路由。
      return {
        route: routeFromValue(null, modelId),
        caption: "来源未记录"
      };
    };

    const runOperation = async (
      taskId: string,
      operation: () => Promise<void>
    ): Promise<void> => {
      if (operationLock.current) return;

      if (!bridge?.tasks) {
        props.onToast("任务服务尚未连接，请稍后重试");
        return;
      }

      operationLock.current = true;
      setBusy(true);
      setBusyTaskId(taskId);

      try {
        await operation();
      } catch (e) {
        props.onToast(errorText(e));
      } finally {
        operationLock.current = false;
        setBusyTaskId("");
        setBusy(false);
      }
    };

    const createTask = async (): Promise<void> => {
      const nextTitle = title.trim();
      const nextDescription = desc.trim();

      if (!nextTitle) {
        props.onToast("请先填写任务标题");
        return;
      }

      if (!effectiveModel) {
        props.onToast("请先选择可用模型");
        return;
      }

      if (!bridge?.tasks) {
        props.onToast("任务服务尚未连接");
        return;
      }

      const snapshot: P6KanbanRoute = {
        ...defaultRoute,
        model: effectiveModel
      };

      await runOperation("__create__", async () => {
        // 保持既有 tasks.create IPC 合约，不将 UI 通道对象、
        // API Key 或未声明的路由字段直接透传给主进程。
        const created: unknown = await bridge.tasks.create({
          title: nextTitle,
          description: nextDescription,
          priority: 1,
          modelId: effectiveModel,
          reasoningEffort: effort,
          contextBudgetK: budgetK
        });

        const id = createdTaskId(created);

        if (id) {
          rememberTaskRoute(id, snapshot);
        }

        setTitle("");
        setDesc("");
        props.onRefresh();
        props.onToast("已创建任务卡片");
      });
    };

    const moveStatus = async (
      id: string,
      status: string
    ): Promise<void> => {
      if (!bridge?.tasks) return;

      await runOperation(id, async () => {
        await bridge.tasks.update({ id, status });
        props.onRefresh();
        props.onToast(
          status === "done"
            ? "任务已标记完成"
            : status === "review"
              ? "任务已移交校勘"
              : status === "todo"
                ? "任务已重新打开"
                : "任务状态已更新"
        );
      });
    };

    const dispatchTask = async (id: string): Promise<void> => {
      if (!bridge?.tasks) return;

      await runOperation(id, async () => {
        const result = await bridge.tasks.dispatch(id);

        props.onRefresh();
        props.onToast("任务已派发执行");

        if (result?.conversationId) {
          props.onOpenConversation(result.conversationId);
        }
      });
    };

    const deleteTask = async (id: string): Promise<void> => {
      if (!bridge?.tasks) return;

      await runOperation(id, async () => {
        await bridge.tasks.delete(id);
        forgetTaskRoute(id);
        props.onRefresh();
        props.onToast("已删除任务卡片");
      });
    };

    const renderTaskCard = (
      task: P6Task,
      columnId: string
    ): HostElement67 => {
      const resolved = resolveCardRoute(task);
      const pending = busy && busyTaskId === task.id;

      return jsxs("article", {
        className: `p6-site-row p6-kanban-task ${pending ? "is-busy" : ""}`,
        "aria-busy": pending,
        children: [
          jsx("div", {
            className: "p6-kanban-task__title",
            title: task.title,
            children: task.title
          }),

          task.description
            ? jsx("div", {
                className: "p6-kanban-task__description",
                title: task.description,
                children: task.description
              })
            : null,

          renderKanbanRoute(
            resolved.route,
            resolved.caption,
            true,
            resolved.node
          ),

          jsxs("div", {
            className: "p6-kanban-task__meta",
            children: [
              task.reasoningEffort
                ? secondaryTag(
                    p6EffortLabel(task.reasoningEffort),
                    true
                  )
                : null,
              task.contextBudgetK
                ? secondaryTag(
                    p6BudgetLabel(task.contextBudgetK),
                    true,
                    true
                  )
                : null,
              pending ? secondaryTag("处理中") : null
            ]
          }),

          jsxs("div", {
            className: "p6-kanban-task__actions",
            children: [
              columnId === "todo"
                ? secondaryButton(
                    "派发",
                    () => dispatchTask(task.id),
                    "p6-btn--xs p6-btn--primary",
                    busy,
                    "按任务配置派发执行"
                  )
                : null,

              props.onSendToFleet
                ? secondaryButton(
                    "派至舰队",
                    () => {
                      props.onSendToFleet?.(
                        `${task.title}${task.description ? `\n${task.description}` : ""}`
                      );
                    },
                    "p6-btn--xs",
                    busy,
                    "将任务目标送入 Orca 舰队配置器"
                  )
                : null,

              columnId === "in_progress"
                ? secondaryButton(
                    "送审",
                    () => moveStatus(task.id, "review"),
                    "p6-btn--xs",
                    busy
                  )
                : null,

              columnId !== "done"
                ? secondaryButton(
                    "标记已成",
                    () => moveStatus(task.id, "done"),
                    "p6-btn--xs",
                    busy
                  )
                : secondaryButton(
                    "重开",
                    () => moveStatus(task.id, "todo"),
                    "p6-btn--xs",
                    busy
                  ),

              jsx("button", {
                type: "button",
                className: "p6-btn p6-btn--xs p6-btn--ghost p6-kanban-task__delete",
                disabled: busy,
                title: `删除任务：${task.title}`,
                "aria-label": `删除任务：${task.title}`,
                onClick: () => { void deleteTask(task.id); },
                children: "删"
              })
            ]
          })
        ]
      }, task.id);
    };

    return jsxs("div", {
      className: "p6-page p6-kanban-page",
      children: [
        jsxs("section", {
          className: "p6-card p6-kanban-create",
          children: [
            jsxs("div", {
              className: "p6-card__head",
              children: [
                jsxs("div", {
                  className: "p6-card__title",
                  children: [
                    jsx("span", {
                      className: "p6-seal",
                      children: "柱"
                    }),
                    "四柱任务看板 · 多模型并行拆解与派发"
                  ]
                }),

                jsxs("div", {
                  className: "p6-flex-row",
                  children: [
                    secondaryTag(
                      `共 ${props.tasks.length} 项`,
                      true,
                      true
                    ),
                    secondaryButton(
                      "刷新看板",
                      props.onRefresh,
                      "p6-btn--sm",
                      busy
                    )
                  ]
                })
              ]
            }),

            jsxs("div", {
              className: "p6-kanban-create__route",
              children: [
                renderKanbanRoute(
                  defaultRoute,
                  "新任务执行来源",
                  false,
                  sourceNode
                ),

                props.channelButton != null
                  ? jsx("div", {
                      className: "p6-kanban-create__channel",
                      children: props.channelButton
                    })
                  : null
              ]
            }),

            jsxs("div", {
              className: "p6-kanban-create__fields",
              children: [
                jsx("input", {
                  className: "p6-input p6-kanban-create__title",
                  placeholder: "新建任务标题（如：审查支付模块并发竞态）",
                  "aria-label": "任务标题",
                  value: title,
                  disabled: busy,
                  onChange: (e: { target: { value: string } }) => {
                    setTitle(e.target.value);
                  },
                  onKeyDown: (e: {
                    key: string;
                    nativeEvent?: { isComposing?: boolean };
                    preventDefault: () => void;
                  }) => {
                    if (
                      e.key === "Enter" &&
                      !e.nativeEvent?.isComposing &&
                      !busy &&
                      title.trim()
                    ) {
                      e.preventDefault();
                      void createTask();
                    }
                  }
                }),

                jsx("input", {
                  className: "p6-input p6-kanban-create__description",
                  placeholder: "任务详细要求（选填）",
                  "aria-label": "任务详细要求",
                  value: desc,
                  disabled: busy,
                  onChange: (e: { target: { value: string } }) => {
                    setDesc(e.target.value);
                  }
                }),

                jsxs("select", {
                  className: "p6-select",
                  "aria-label": "推理深度",
                  value: effort,
                  disabled: busy,
                  onChange: (e: { target: { value: string } }) => {
                    setEffort(e.target.value);
                  },
                  children: [
                    jsx("option", {
                      value: "xhigh",
                      children: "极深 (xhigh)"
                    }),
                    jsx("option", {
                      value: "high",
                      children: "深入 (high)"
                    }),
                    jsx("option", {
                      value: "medium",
                      children: "均衡 (medium)"
                    }),
                    jsx("option", {
                      value: "low",
                      children: "轻量 (low)"
                    })
                  ]
                }),

                jsxs("select", {
                  className: "p6-select",
                  "aria-label": "上下文预算",
                  value: String(budgetK),
                  disabled: busy,
                  onChange: (e: { target: { value: string } }) => {
                    setBudgetK(Number(e.target.value));
                  },
                  children: [
                    jsx("option", {
                      value: String(1_000),
                      children: "1M 上下文"
                    }),
                    jsx("option", {
                      value: "256",
                      children: "256K"
                    }),
                    jsx("option", {
                      value: "128",
                      children: "128K"
                    }),
                    jsx("option", {
                      value: "32",
                      children: "32K"
                    })
                  ]
                }),

                secondaryButton(
                  busyTaskId === "__create__"
                    ? "正在建卡…"
                    : "+ 落子建卡",
                  createTask,
                  "p6-btn--primary",
                  busy || !title.trim() || !effectiveModel
                )
              ]
            }),

            jsx("div", {
              className: "p6-source-hint",
              children: "建卡保留来源标识与模型配置；实际执行通道以任务服务返回的路由为准。"
            })
          ]
        }),

        jsx("div", {
          className: "p6-grid-4 p6-kanban-grid",
          children: columns.map((column) => {
            const items = props.tasks.filter(
              (task) => task.status === column.id
            );

            return jsxs("section", {
              className: "p6-card p6-kanban-column",
              "data-status": column.id,
              "aria-label": `${column.label}，${items.length} 项`,
              children: [
                jsxs("div", {
                  className: "p6-card__head",
                  children: [
                    jsxs("span", {
                      className: "p6-card__title",
                      children: [
                        jsx("span", {
                          className: "p6-node__glyph",
                          children: column.glyph
                        }),
                        column.label
                      ]
                    }),
                    secondaryTag(
                      String(items.length),
                      false,
                      true
                    )
                  ]
                }),

                jsx("div", {
                  className: "p6-scroll-list p6-kanban-column__list",
                  children: items.length === 0
                    ? jsx("div", {
                        className: "p6-kanban-column__empty",
                        children: "暂无卡片"
                      })
                    : items.map((task) => {
                        return renderTaskCard(task, column.id);
                      })
                })
              ]
            }, column.id);
          })
        })
      ]
    });
  }

  function P6SkillsAgentsPage(props: {
    skills: P6Skill[];
    agents: P6ExternalAgent[];
    onRefresh: () => void;
    onToast: (msg: string) => void;
  }): HostElement67 {
    const [sub, setSub] = React.useState<
      "agents" | "skills" | "hub"
    >("agents");

    const [query, setQuery] = React.useState("");
    const [hubItems, setHubItems] = React.useState<
      Array<Record<string, any>>
    >([]);
    const [importUrl, setImportUrl] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const [hubLoaded, setHubLoaded] = React.useState(false);
    const operationLock = React.useRef(false);
    const mounted = React.useRef(true);

    const bridge = p6Bridge();

    React.useEffect(() => {
      mounted.current = true;

      return () => {
        mounted.current = false;
      };
    }, []);

    const run = async (
      action: () => Promise<void>
    ): Promise<void> => {
      if (operationLock.current) return;

      operationLock.current = true;
      setBusy(true);

      try {
        await action();
      } catch (e) {
        props.onToast(errorText(e));
      } finally {
        operationLock.current = false;
        if (mounted.current) setBusy(false);
      }
    };

    const loadHub = async (q?: string): Promise<void> => {
      if (!bridge?.skillhub) {
        props.onToast("技能集市服务尚未连接");
        return;
      }

      const hub = bridge.skillhub;

      await run(async () => {
        const result = q?.trim()
          ? await hub.search(q.trim(), "all")
          : await hub.listCatalog({});

        const items = Array.isArray(result)
          ? result
          : Array.isArray(result?.items)
            ? result.items
            : [];

        if (mounted.current) {
          setHubItems(items);
          setHubLoaded(true);
        }
      });
    };

    React.useEffect(() => {
      if (sub === "hub" && !hubLoaded && !operationLock.current) {
        void loadHub();
      }
    }, [sub]);

    const installedCount = props.agents.filter(
      (agent) => agent.installed
    ).length;

    const rescanAgents = async (): Promise<void> => {
      if (!bridge?.externalAgents) {
        props.onToast("外部智能体服务尚未连接");
        return;
      }

      const agents = bridge.externalAgents;

      await run(async () => {
        await agents.rescan();
        props.onRefresh();
        props.onToast("已完成本机智能体重新探测");
      });
    };

    const configureAgent = async (
      agent: P6ExternalAgent
    ): Promise<void> => {
      if (!bridge?.externalAgents) {
        props.onToast("外部智能体服务尚未连接");
        return;
      }

      const agents = bridge.externalAgents;

      await run(async () => {
        if (agent.installed) {
          await agents.setEnabled(agent.id, !agent.enabled);
          props.onRefresh();
          props.onToast(
            `${agent.name} 已${agent.enabled ? "停用" : "启用"}`
          );
        } else {
          await agents.launchInstall(agent.id);
          props.onToast(`已在终端启动 ${agent.name} 安装引导`);
        }
      });
    };

    const importFolder = async (): Promise<void> => {
      if (!bridge?.skillhub) {
        props.onToast("本地技能导入服务尚未连接");
        return;
      }

      const hub = bridge.skillhub;

      await run(async () => {
        await hub.importFromFolder();
        props.onRefresh();
      });
    };

    const scanSkills = async (): Promise<void> => {
      if (!bridge?.skills) {
        props.onToast("技能扫描服务尚未连接");
        return;
      }

      const skills = bridge.skills;

      await run(async () => {
        await skills.scan();
        props.onRefresh();
        props.onToast("技能目录已重扫");
      });
    };

    const configureSkill = async (
      skill: P6Skill
    ): Promise<void> => {
      if (!bridge?.skills) {
        props.onToast("技能服务尚未连接");
        return;
      }

      const skills = bridge.skills;

      await run(async () => {
        await skills.setEnabled(skill.id, !skill.enabled);
        props.onRefresh();
        props.onToast(
          `${skill.name} 已${skill.enabled ? "关闭" : "开启"}`
        );
      });
    };

    const importFromUrl = async (): Promise<void> => {
      const url = importUrl.trim();

      if (!url) return;

      if (!bridge?.skillhub) {
        props.onToast("技能集市服务尚未连接");
        return;
      }

      const hub = bridge.skillhub;

      await run(async () => {
        await hub.importFromUrl(url);

        if (mounted.current) setImportUrl("");

        props.onRefresh();
        props.onToast("已从 GitHub 链接导入技能");
      });
    };

    const installHubItem = async (
      item: Record<string, any>
    ): Promise<void> => {
      if (!bridge?.skillhub) {
        props.onToast("技能集市服务尚未连接");
        return;
      }

      if (!item.id) {
        props.onToast("该技能缺少有效标识");
        return;
      }

      const hub = bridge.skillhub;

      await run(async () => {
        await hub.install(item.id);

        if (mounted.current) {
          setHubItems(
            hubItems.map((entry) => {
              return entry.id === item.id
                ? { ...entry, installed: true }
                : entry;
            })
          );
        }

        props.onRefresh();
        props.onToast(
          `已安装技能 ${String(item.name || item.id)}`
        );
      });
    };

    return jsxs("div", {
      className: "p6-page p6-secondary-page",
      children: [
        jsxs("section", {
          className: "p6-card",
          children: [
            jsxs("div", {
              className: "p6-card__head",
              style: { marginBottom: 0 },
              children: [
                jsxs("div", {
                  className: "p6-card__title",
                  children: [
                    jsx("span", {
                      className: "p6-seal",
                      children: "工"
                    }),
                    "百工生态 · 24 项外部智能体与技能集市"
                  ]
                }),

                jsxs("div", {
                  className: "p6-secondary-actions",
                  children: [
                    secondaryButton(
                      `外部智能体 (${installedCount}/${props.agents.length})`,
                      () => setSub("agents"),
                      `p6-btn--sm ${sub === "agents" ? "p6-btn--primary" : ""}`,
                      busy
                    ),
                    secondaryButton(
                      `已装技能 (${props.skills.length})`,
                      () => setSub("skills"),
                      `p6-btn--sm ${sub === "skills" ? "p6-btn--primary" : ""}`,
                      busy
                    ),
                    secondaryButton(
                      "GitHub 技能集市",
                      () => setSub("hub"),
                      `p6-btn--sm ${sub === "hub" ? "p6-btn--primary" : ""}`,
                      busy
                    )
                  ]
                })
              ]
            })
          ]
        }),

        sub === "agents"
          ? jsxs("section", {
              className: "p6-card",
              children: [
                jsxs("div", {
                  className: "p6-card__head",
                  children: [
                    jsx("strong", {
                      children: `本机已检测 ${installedCount} / ${props.agents.length} 项主流编程与桌面智能体`
                    }),
                    secondaryButton(
                      busy ? "处理中…" : "重新扫描本机",
                      rescanAgents,
                      "p6-btn--sm",
                      busy
                    )
                  ]
                }),

                jsx("div", {
                  className: "p6-grid-3",
                  children: props.agents.map((agent) => {
                    return jsxs("article", {
                      className: "p6-site-row",
                      children: [
                        jsxs("div", {
                          className: "p6-site-row__top",
                          children: [
                            jsxs("span", {
                              className: "p6-site-row__name",
                              title: agent.name,
                              children: [
                                jsx("span", {
                                  className: `p6-dot ${agent.installed ? "p6-dot--live" : "p6-dot--muted"}`
                                }),
                                agent.name
                              ]
                            }),

                            secondaryTag(
                              agent.installed
                                ? agent.version
                                  ? `v${agent.version}`
                                  : "已就绪"
                                : "未安装",
                              !agent.installed
                            )
                          ]
                        }),

                        agent.description
                          ? jsx("div", {
                              className: "p6-secondary-description",
                              children: agent.description
                            })
                          : null,

                        jsxs("div", {
                          className: "p6-secondary-actions",
                          children: [
                            secondaryButton(
                              agent.installed
                                ? agent.enabled
                                  ? "已启用"
                                  : "已停用"
                                : "终端安装",
                              () => configureAgent(agent),
                              `p6-btn--xs ${agent.installed && agent.enabled ? "p6-btn--primary" : ""}`,
                              busy
                            ),
                            agent.installed
                              ? jsx("span", {
                                  className: "p6-source-badge p6-source-badge--local",
                                  children: "本机 CLI"
                                })
                              : null
                          ]
                        })
                      ]
                    }, agent.id);
                  })
                }),

                props.agents.length === 0
                  ? jsx("div", {
                      className: "p6-channel-empty",
                      children: "尚未取得智能体清单，可重新扫描本机。"
                    })
                  : null
              ]
            })
          : null,

        sub === "skills"
          ? jsxs("section", {
              className: "p6-card",
              children: [
                jsxs("div", {
                  className: "p6-card__head",
                  children: [
                    jsx("strong", {
                      children: `本地与已安装技能 (${props.skills.length})`
                    }),

                    jsxs("div", {
                      className: "p6-secondary-actions",
                      children: [
                        secondaryButton(
                          "导入本地目录",
                          importFolder,
                          "p6-btn--sm",
                          busy
                        ),
                        secondaryButton(
                          "重新扫描",
                          scanSkills,
                          "p6-btn--sm",
                          busy
                        )
                      ]
                    })
                  ]
                }),

                jsx("div", {
                  className: "p6-grid-3",
                  children: props.skills.map((skill) => {
                    return jsxs("article", {
                      className: "p6-site-row",
                      children: [
                        jsxs("div", {
                          className: "p6-site-row__top",
                          children: [
                            jsx("strong", {
                              className: "p6-secondary-item-title",
                              title: skill.name,
                              children: skill.name
                            }),
                            secondaryButton(
                              skill.enabled ? "已开启" : "已关闭",
                              () => configureSkill(skill),
                              `p6-btn--xs ${skill.enabled ? "p6-btn--primary" : ""}`,
                              busy
                            )
                          ]
                        }),

                        jsx("div", {
                          className: "p6-secondary-description",
                          children: skill.description || "内置/导入技能包"
                        })
                      ]
                    }, skill.id);
                  })
                }),

                props.skills.length === 0
                  ? jsx("div", {
                      className: "p6-channel-empty",
                      children: "暂无本地技能，可导入目录或前往技能集市。"
                    })
                  : null
              ]
            })
          : null,

        sub === "hub"
          ? jsxs("section", {
              className: "p6-card",
              children: [
                jsxs("div", {
                  className: "p6-secondary-search",
                  children: [
                    jsx("input", {
                      className: "p6-input",
                      placeholder: "搜索 GitHub 技能关键词…",
                      "aria-label": "搜索技能",
                      value: query,
                      disabled: busy,
                      onChange: (e: { target: { value: string } }) => {
                        setQuery(e.target.value);
                      },
                      onKeyDown: (e: {
                        key: string;
                        nativeEvent?: { isComposing?: boolean };
                      }) => {
                        if (
                          e.key === "Enter" &&
                          !e.nativeEvent?.isComposing &&
                          !busy
                        ) {
                          void loadHub(query);
                        }
                      }
                    }),

                    secondaryButton(
                      busy ? "处理中…" : "搜索",
                      () => loadHub(query),
                      "p6-btn--primary",
                      busy
                    ),

                    jsx("input", {
                      className: "p6-input",
                      placeholder: "粘贴 GitHub 仓库或 SKILL.md 链接",
                      "aria-label": "技能导入链接",
                      value: importUrl,
                      disabled: busy,
                      onChange: (e: { target: { value: string } }) => {
                        setImportUrl(e.target.value);
                      }
                    }),

                    secondaryButton(
                      "链接导入",
                      importFromUrl,
                      "",
                      busy || !importUrl.trim()
                    )
                  ]
                }),

                jsx("div", {
                  className: "p6-grid-3",
                  children: hubItems.slice(0, 24).map((item, index) => {
                    const name = String(
                      item.name || item.id || "技能"
                    );

                    return jsxs("article", {
                      className: "p6-site-row",
                      children: [
                        jsxs("div", {
                          className: "p6-site-row__top",
                          children: [
                            jsx("strong", {
                              className: "p6-secondary-item-title",
                              title: name,
                              children: name
                            }),
                            secondaryButton(
                              item.installed ? "重装" : "安装",
                              () => installHubItem(item),
                              "p6-btn--xs p6-btn--primary",
                              busy || !item.id
                            )
                          ]
                        }),

                        jsx("div", {
                          className: "p6-secondary-description",
                          children: String(
                            item.description || item.summary || "暂无简介"
                          )
                        })
                      ]
                    }, String(item.id || `hub-${index}`));
                  })
                }),

                busy && !hubLoaded
                  ? jsx("div", {
                      className: "p6-channel-empty",
                      role: "status",
                      children: "正在读取技能集市…"
                    })
                  : null,

                !busy && hubLoaded && hubItems.length === 0
                  ? jsx("div", {
                      className: "p6-channel-empty",
                      children: "暂无匹配技能，请尝试其他关键词。"
                    })
                  : null
              ]
            })
          : null
      ]
    });
  }

  function P6WorkbenchOpsPage(props: {
    ecoStatus: Status67 | null;
    gatewayRunning: boolean;
    gatewayPort: number;
    appVersion: string;
    onRefreshAll: () => void;
    onToast: (msg: string) => void;
  }): HostElement67 {
    const [wsStatus, setWsStatus] = React.useState<
      Record<string, any> | null
    >(null);

    const [workflows, setWorkflows] = React.useState<
      Array<Record<string, any>>
    >([]);

    const [updateState, setUpdateState] = React.useState<
      Record<string, any> | null
    >(null);

    const [netSettings, setNetSettings] = React.useState<
      Record<string, any> | null
    >(null);

    const [busyAction, setBusyAction] = React.useState("");
    const [stopping, setStopping] = React.useState(false);
    const mounted = React.useRef(true);
    const requestSequence = React.useRef(0);
    const operationLock = React.useRef(false);
    const emergencyLock = React.useRef(false);

    const bridge = p6Bridge();

    const loadOps = async (): Promise<void> => {
      if (!bridge) return;

      const sequence = ++requestSequence.current;

      try {
        const [ws, wfs, upd, net] = await Promise.all([
          bridge.workstation?.status?.().catch(() => null),
          bridge.workstation?.listWorkflows?.().catch(() => []),
          bridge.updater?.getState?.().catch(() => null),
          bridge.network?.getSettings?.().catch(() => null)
        ]);

        if (
          !mounted.current ||
          sequence !== requestSequence.current
        ) {
          return;
        }

        setWsStatus(ws || null);
        setWorkflows(Array.isArray(wfs) ? wfs : []);
        setUpdateState(upd || null);
        setNetSettings(net || null);
      } catch (e) {
        if (mounted.current) props.onToast(errorText(e));
      }
    };

    React.useEffect(() => {
      mounted.current = true;
      void loadOps();

      return () => {
        mounted.current = false;
        requestSequence.current += 1;
      };
    }, []);

    const runAction = async (
      name: string,
      action: () => Promise<void>
    ): Promise<void> => {
      if (operationLock.current) return;

      operationLock.current = true;
      setBusyAction(name);

      try {
        await action();
      } catch (e) {
        props.onToast(errorText(e));
      } finally {
        operationLock.current = false;

        if (mounted.current) {
          setBusyAction("");
        }
      }
    };

    // v6.1.1: local gateway entry removed (cloud-direct only).

    const toggleNetwork = async (): Promise<void> => {
      if (!bridge?.network) {
        props.onToast("网络配置服务尚未连接");
        return;
      }

      const network = bridge.network;

      await runAction("network", async () => {
        const nextMode =
          netSettings?.profile === "system"
            ? "direct"
            : "system";

        await network.applyProfile(nextMode);
        await loadOps();

        props.onToast(
          `网络模式已切换为：${nextMode === "system" ? "系统代理" : "直连"}`
        );
      });
    };

    const checkUpdates = async (): Promise<void> => {
      if (!bridge?.updater) {
        props.onToast("升级服务尚未连接");
        return;
      }

      const updater = bridge.updater;

      await runAction("update", async () => {
        await updater.checkForUpdates();
        await loadOps();
        props.onToast("已向云端更新源检查最新版本");
      });
    };

    const openDataFolder = async (): Promise<void> => {
      if (!bridge?.vault) {
        props.onToast("数据目录服务尚未连接");
        return;
      }

      const vault = bridge.vault;

      await runAction("folder", async () => {
        await vault.openDataFolder();
      });
    };

    // 急停不被其他耗时操作的互斥锁阻塞。
    const emergencyStop = async (): Promise<void> => {
      if (emergencyLock.current) return;

      if (!bridge?.workstation) {
        props.onToast("工作站服务尚未连接，无法确认急停状态");
        return;
      }

      const workstation = bridge.workstation;

      emergencyLock.current = true;
      setStopping(true);

      try {
        await workstation.emergencyStop();
        await loadOps();
        props.onRefreshAll();
        props.onToast("已触发工作站全局急停");
      } catch (e) {
        props.onToast(errorText(e));
      } finally {
        emergencyLock.current = false;

        if (mounted.current) {
          setStopping(false);
        }
      }
    };

    const resetEmergencyStop = async (): Promise<void> => {
      if (!bridge?.workstation || emergencyLock.current) return;

      const workstation = bridge.workstation;

      await runAction("reset", async () => {
        await workstation.resetEmergencyStop();
        await loadOps();
        props.onRefreshAll();
        props.onToast("已解除急停锁存");
      });
    };

    const triggerWorkflow = async (
      workflow: Record<string, any>
    ): Promise<void> => {
      if (!bridge?.workstation) {
        props.onToast("工作站服务尚未连接");
        return;
      }

      if (wsStatus?.emergencyStopped || stopping) {
        props.onToast("工作站处于急停状态，无法触发工作流");
        return;
      }

      const workstation = bridge.workstation;

      await runAction(`workflow:${String(workflow.id)}`, async () => {
        await workstation.triggerWorkflow(workflow.id, {});
        await loadOps();
        props.onRefreshAll();

        props.onToast(
          `已触发工作流 ${String(workflow.name || workflow.id)}`
        );
      });
    };

    const busy = Boolean(busyAction);
    const stopped = Boolean(wsStatus?.emergencyStopped);

    return jsxs("div", {
      className: "p6-page p6-secondary-page",
      children: [
        jsxs("div", {
          className: "p6-grid-3",
          children: [
            jsxs("section", {
              className: "p6-card p6-secondary-ops-card",
              children: [
                jsxs("div", {
                  className: "p6-card__title",
                  children: [
                    jsx("span", {
                      className: "p6-seal p6-seal--sm",
                      children: "云"
                    }),
                    "连接模式与代理"
                  ]
                }),

                jsx("div", {
                  className: "p6-secondary-description",
                  children: "当前：纯云端直连（本地网关已移除，不占用本机端口）。"
                }),

                jsxs("div", {
                  className: "p6-secondary-actions",
                  children: [
                    secondaryButton(
                      `网络：${
                        netSettings?.profile === "direct"
                          ? "直连"
                          : netSettings?.profile === "system"
                            ? "系统代理"
                            : "未读取"
                      }`,
                      toggleNetwork,
                      "p6-btn--sm",
                      busy
                    )
                  ]
                })
              ]
            }),

            jsxs("section", {
              className: "p6-card p6-secondary-ops-card",
              children: [
                jsxs("div", {
                  className: "p6-card__title",
                  children: [
                    jsx("span", {
                      className: "p6-seal p6-seal--sm",
                      children: "新"
                    }),
                    `版本与云端差分升级 (v${props.appVersion})`
                  ]
                }),

                jsx("div", {
                  className: "p6-secondary-description",
                  children: updateState?.availableVersion
                    ? `发现新版本 v${String(updateState.availableVersion)}`
                    : "更新源：Cloudflare R2（无损差分增量升级）"
                }),

                jsxs("div", {
                  className: "p6-secondary-actions",
                  children: [
                    secondaryButton(
                      busyAction === "update"
                        ? "检查中…"
                        : "检查云端更新",
                      checkUpdates,
                      "p6-btn--sm p6-btn--primary",
                      busy
                    ),

                    secondaryButton(
                      "打开本地数据目录",
                      openDataFolder,
                      "p6-btn--sm",
                      busy
                    )
                  ]
                })
              ]
            }),

            jsxs("section", {
              className: "p6-card p6-secondary-ops-card",
              children: [
                jsxs("div", {
                  className: "p6-card__title",
                  children: [
                    jsx("span", {
                      className: "p6-seal p6-seal--sm",
                      children: "安"
                    }),
                    "工作站安全与全局急停"
                  ]
                }),

                jsx("div", {
                  className: stopped
                    ? "p6-route-error"
                    : "p6-secondary-description",
                  role: stopped ? "alert" : "status",
                  children: !wsStatus
                    ? "工作站状态尚未读取"
                    : stopped
                      ? "全局急停已锁存，自动工作流与 GUI 动作均已暂停。"
                      : `安全运行中 · 快捷键 ${String(wsStatus.killSwitchAccelerator || "Ctrl+Alt+Shift+F8")}`
                }),

                jsxs("div", {
                  className: "p6-secondary-actions",
                  children: [
                    secondaryButton(
                      stopping ? "急停处理中…" : "触发全局急停",
                      emergencyStop,
                      "p6-btn--sm p6-btn--danger",
                      stopping
                    ),

                    stopped
                      ? secondaryButton(
                          "解除急停",
                          resetEmergencyStop,
                          "p6-btn--sm",
                          busy || stopping
                        )
                      : null
                  ]
                })
              ]
            })
          ]
        }),

        jsxs("div", {
          className: "p6-grid-2",
          children: [
            jsxs("section", {
              className: "p6-card p6-secondary-ops-card",
              children: [
                jsxs("div", {
                  className: "p6-card__head",
                  style: { marginBottom: 0 },
                  children: [
                    jsx("strong", {
                      children: `工作流调度与运行 (${workflows.length})`
                    }),
                    secondaryButton(
                      "刷新",
                      loadOps,
                      "p6-btn--xs",
                      busy
                    )
                  ]
                }),

                workflows.length === 0
                  ? jsx("div", {
                      className: "p6-secondary-description",
                      children: "当前尚未读取到定时或 DAG 工作流。支持 Model / Vision / ACP / IM 生产适配器。"
                    })
                  : workflows.map((workflow) => {
                      const name = String(
                        workflow.name || workflow.id
                      );

                      return jsx("div", {
                        className: "p6-site-row",
                        children: jsxs("div", {
                          className: "p6-site-row__top",
                          children: [
                            jsx("strong", {
                              className: "p6-secondary-item-title",
                              title: name,
                              children: name
                            }),
                            secondaryButton(
                              busyAction === `workflow:${String(workflow.id)}`
                                ? "触发中…"
                                : "立即触发",
                              () => triggerWorkflow(workflow),
                              "p6-btn--xs p6-btn--primary",
                              busy || stopped || stopping || !wsStatus
                            )
                          ]
                        })
                      }, String(workflow.id));
                    }),

                props.ecoStatus
                  ? jsx("div", {
                      className: "p6-secondary-eco-status",
                      children: `生态状态：Design Preset = ${props.ecoStatus.design?.activePresetId || "suzhou"} · Fleet 会话 = ${props.ecoStatus.fleet?.sessions?.length ?? 0} · Harness = ${props.ecoStatus.harness?.phase || "未启动"}`
                    })
                  : null
              ]
            }),

            jsxs("section", {
              className: "p6-card p6-secondary-ops-card",
              children: [
                jsxs("div", {
                  className: "p6-card__title",
                  children: [
                    jsx("span", {
                      className: "p6-seal p6-seal--sm",
                      children: "舰"
                    }),
                    "Orca 多智能体执行底座与安全边界"
                  ]
                }),

                jsx("div", {
                  className: "p6-secondary-description",
                  children: "并行 Worker 由主进程调度，使用独立 Git Worktree 与统一审批门禁。写入操作须遵循审批配置及仓库根目录边界。图谱工坊与六阶段工程门禁请切换至「工程门禁与架构图」页签。"
                }),

                jsxs("div", {
                  className: "p6-secondary-actions",
                  children: [
                    secondaryTag("Git Worktree 隔离"),
                    secondaryTag("单次审批门禁 (tapr-*)"),
                    secondaryTag("ACP 异源交叉审阅"),
                    secondaryTag("司库额度实时护栏")
                  ]
                })
              ]
            })
          ]
        })
      ]
    });
  }

  function P6HistoryDrawer(props: {
    open: boolean;
    conversations: P6Conversation[];
    activeConvId: string;
    onClose: () => void;
    onSelect: (convId: string) => void;
    onNew: () => void;
    onDelete: (convId: string) => void;
  }): HostElement67 | null {
    const [filter, setFilter] = React.useState("");
    const searchRef = React.useRef<HTMLInputElement | null>(null);
    const drawerRef = React.useRef<HTMLElement | null>(null);
    const closeRef = React.useRef(props.onClose);

    closeRef.current = props.onClose;

    React.useEffect(() => {
      if (!props.open) return;

      const previousFocus = document.activeElement as HTMLElement | null;

      searchRef.current?.focus();

      const onKeyDown = (event: KeyboardEvent): void => {
        if (event.defaultPrevented) return;

        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeRef.current();
          return;
        }

        if (event.key !== "Tab") return;

        const drawer = drawerRef.current;
        if (!drawer) return;

        const focusable = Array.from(
          drawer.querySelectorAll<HTMLElement>(
            "button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex='0']"
          )
        ).filter((node) => node.getClientRects().length > 0);

        if (focusable.length === 0) return;

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (
          event.shiftKey &&
          document.activeElement === first
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          document.activeElement === last
        ) {
          event.preventDefault();
          first.focus();
        }
      };

      document.addEventListener("keydown", onKeyDown);

      return () => {
        document.removeEventListener("keydown", onKeyDown);

        if (
          previousFocus?.isConnected &&
          typeof previousFocus.focus === "function"
        ) {
          previousFocus.focus();
        }
      };
    }, [props.open]);

    if (!props.open) return null;

    const normalized = filter.trim().toLowerCase();

    const list = props.conversations.filter((conversation) => {
      if (!normalized) return true;

      return [
        conversation.title || "",
        conversation.model || ""
      ].join(" ").toLowerCase().includes(normalized);
    });

    return jsx("div", {
      className: "p6-drawer-backdrop",
      onClick: (e: Event) => {
        if (e.target === e.currentTarget) {
          props.onClose();
        }
      },

      children: jsxs("aside", {
        ref: drawerRef,
        className: "p6-drawer p6-history-drawer",
        role: "dialog",
        "aria-modal": true,
        "aria-label": "历史玉简会话",
        children: [
          jsxs("div", {
            className: "p6-history-drawer__head",
            children: [
              jsxs("div", {
                className: "p6-card__title",
                children: [
                  jsx("span", {
                    className: "p6-seal p6-seal--sm",
                    children: "简"
                  }),
                  `历史玉简 (${props.conversations.length})`
                ]
              }),

              jsxs("div", {
                className: "p6-flex-row",
                children: [
                  secondaryButton(
                    "+ 新建",
                    () => {
                      props.onNew();
                      props.onClose();
                    },
                    "p6-btn--xs p6-btn--primary"
                  ),

                  secondaryButton(
                    "关闭",
                    props.onClose,
                    "p6-btn--xs"
                  )
                ]
              })
            ]
          }),

          jsx("input", {
            ref: searchRef,
            className: "p6-input",
            placeholder: "筛选历史会话或模型…",
            "aria-label": "筛选历史会话或模型",
            value: filter,
            onChange: (e: { target: { value: string } }) => {
              setFilter(e.target.value);
            }
          }),

          jsx("div", {
            className: "p6-scroll-list p6-history-drawer__list",
            children: list.length === 0
              ? jsx("div", {
                  className: "p6-channel-empty",
                  children: normalized
                    ? "没有匹配的历史会话"
                    : "暂无历史会话"
                })
              : list.map((conversation) => {
                  const selected =
                    conversation.id === props.activeConvId;

                  const name =
                    conversation.title || "未命名会话";

                  const meta = [
                    conversation.model || "gpt-6.3-astra",
                    p6EffortLabel(
                      conversation.reasoningEffort || "xhigh"
                    ),
                    p6BudgetLabel(
                      conversation.contextBudgetK || 1_000
                    )
                  ].join(" · ");

                  return jsxs("div", {
                    className: `p6-site-row p6-history-row ${selected ? "is-active" : ""}`,
                    children: [
                      jsxs("button", {
                        type: "button",
                        className: "p6-history-row__main",
                        "aria-current": selected ? "true" : undefined,
                        title: `${name} · ${meta}`,
                        onClick: () => {
                          props.onSelect(conversation.id);
                          props.onClose();
                        },
                        children: [
                          jsx("strong", {
                            className: "p6-history-row__title",
                            children: name
                          }),

                          jsx("span", {
                            className: "p6-history-row__meta p6-num",
                            children: meta
                          })
                        ]
                      }),

                      jsx("button", {
                        type: "button",
                        className: "p6-btn p6-btn--xs p6-btn--ghost p6-history-row__delete",
                        "aria-label": `删除历史会话：${name}`,
                        title: "删除此会话",
                        onClick: () => {
                          props.onDelete(conversation.id);
                        },
                        children: "删"
                      })
                    ]
                  }, conversation.id);
                })
          })
        ]
      })
    });
  }

  return {
    P6KanbanPage,
    P6SkillsAgentsPage,
    P6WorkbenchOpsPage,
    P6HistoryDrawer
  };
}
