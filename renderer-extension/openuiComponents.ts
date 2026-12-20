export interface PatterOpenUiHost {
  React: any;
  jsx: any;
  jsxs: any;
  Fragment: any;
}

export const PATTER_OPENUI_COMPONENT_NAMES: readonly string[] = Object.freeze([
  "SectionHeader",
  "MetricCard",
  "ChecklistGroup",
  "DataTable",
  "FormInput",
  "FormTextarea",
  "FormSelect",
  "ProgressBar",
  "ActionButton",
  "StatusBadge",
  "BarChart",
  "LineChart",
  "FlexLayout",
  "GridLayout",
]);

export function createPatterOpenUiLibrary(
  host: PatterOpenUiHost,
  vendor: any,
): { library: any; componentNames: readonly string[] } {
  if (
    typeof host?.jsx !== "function" ||
    typeof host?.jsxs !== "function" ||
    typeof host?.React?.useState !== "function" ||
    typeof host?.React?.useEffect !== "function"
  ) {
    throw new Error("Patter OpenUI：宿主 React 或 JSX 运行时不可用。");
  }

  if (
    !vendor?.z ||
    typeof vendor.defineComponent !== "function" ||
    typeof vendor.createLibrary !== "function" ||
    typeof vendor.useTriggerAction !== "function"
  ) {
    throw new Error("Patter OpenUI：组件库依赖不完整。");
  }

  const { jsx, jsxs } = host;
  const z = vendor.z;

  type Fields = Record<string, unknown>;

  type RenderArgs = {
    props?: unknown;
    renderNode?: (node: any) => any;
  };

  type ChartPoint = {
    label: string;
    value: number;
  };

  const colors = {
    primary: "#7fb3a3",
    accent: "#376e60",
    ink: "#22302c",
    muted: "#6b7a74",
    line: "rgba(90,120,110,.25)",
    surface: "rgba(255,255,255,.55)",
    wash: "rgba(127,179,163,.13)",
    vermilion: "#b5452f",
    amber: "#b07d2b",
  };

  const border = `1px solid ${colors.line}`;

  const baseStyle = {
    boxSizing: "border-box",
    minWidth: 0,
    fontFamily: "inherit",
    color: colors.ink,
    lineHeight: 1.5,
    overflowWrap: "anywhere",
  };

  const panelStyle = {
    ...baseStyle,
    padding: 14,
    border,
    borderRadius: 12,
    backgroundColor: colors.surface,
  };

  const mutedStyle = {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 1.5,
  };

  const controlStyle = {
    ...baseStyle,
    display: "block",
    width: "100%",
    padding: "9px 11px",
    border,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,.72)",
    fontSize: 14,
    outlineOffset: 2,
    accentColor: colors.primary,
  };

  const numericStyle = {
    fontVariantNumeric: "tabular-nums",
  };

  function fields(value: unknown): Fields {
    return value !== null && typeof value === "object" && !Array.isArray(value)
      ? (value as Fields)
      : {};
  }

  function text(value: unknown): string {
    return typeof value === "string" ? value : "";
  }

  function nonBlank(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
  }

  function finite(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
  }

  function stringArray(value: unknown): value is string[] {
    if (!Array.isArray(value)) return false;
    for (const item of value) {
      if (typeof item !== "string") return false;
    }
    return true;
  }

  function bounded(
    value: unknown,
    fallback: number,
    minimum: number,
    maximum: number,
  ): number {
    return finite(value)
      ? Math.min(maximum, Math.max(minimum, value))
      : fallback;
  }

  function empty(message = "暂无数据"): any {
    return jsx("div", {
      style: {
        ...baseStyle,
        ...mutedStyle,
        padding: "16px 12px",
        border,
        borderRadius: 10,
        backgroundColor: colors.surface,
        textAlign: "center",
      },
      children: message,
    });
  }

  function labeledControl(
    label: string,
    control: any,
    required = false,
  ): any {
    return jsxs("label", {
      style: {
        ...baseStyle,
        display: "flex",
        flexDirection: "column",
        gap: 6,
      },
      children: [
        jsxs("span", {
          style: { fontSize: 13, fontWeight: 600 },
          children: [
            label,
            required
              ? jsx("span", {
                  "aria-hidden": true,
                  style: { color: colors.vermilion },
                  children: " *",
                })
              : null,
          ],
        }),
        control,
      ],
    });
  }

  // 表单只保存本地编辑值，不隐式写入宿主或触发动作。
  function useLocalField(name: unknown, seed: unknown) {
    const fieldName = text(name);
    const initialValue = text(seed);
    const [value, setValue] = host.React.useState(initialValue);

    host.React.useEffect(() => {
      setValue(initialValue);
    }, [fieldName, initialValue]);

    return {
      name: fieldName,
      value,
      onChange: (event: any) => {
        const next = event?.currentTarget?.value ?? event?.target?.value;
        if (typeof next === "string") {
          setValue(next);
        }
      },
    };
  }

  const SectionHeader = vendor.defineComponent({
    name: "SectionHeader",
    props: z.object({
      title: z.string().describe("分区主标题"),
      subtitle: z.string().optional().describe("分区副标题或补充说明"),
    }).describe("分区标题参数"),
    description: "展示带有可选副标题的分区标题，用于组织页面内容。",
    component: ({ props }: RenderArgs) => {
      const { title, subtitle } = fields(props);
      if (!nonBlank(title)) return empty("暂无标题");

      return jsxs("header", {
        style: {
          ...baseStyle,
          padding: "3px 0 3px 12px",
          borderLeft: `3px solid ${colors.primary}`,
        },
        children: [
          jsx("h2", {
            style: {
              margin: 0,
              fontSize: 18,
              fontWeight: 650,
              lineHeight: 1.4,
              letterSpacing: ".02em",
            },
            children: title,
          }),
          nonBlank(subtitle)
            ? jsx("p", {
                style: { ...mutedStyle, margin: "4px 0 0" },
                children: subtitle,
              })
            : null,
        ],
      });
    },
  });

  const MetricCard = vendor.defineComponent({
    name: "MetricCard",
    props: z.object({
      label: z.string().describe("指标名称"),
      value: z.union([
        z.string().describe("文本形式的指标值"),
        z.number().describe("数值形式的指标值"),
      ]).describe("指标值，可以是字符串或数字"),
      unit: z.string().optional().describe("指标单位，例如次、项或毫秒"),
      trend: z.enum(["up", "down", "flat"]).optional()
        .describe("变化趋势：up 上升、down 下降、flat 持平"),
    }).describe("指标卡片参数"),
    description: "展示单个关键指标、可选单位和变化趋势，不推算未提供的指标。",
    component: ({ props }: RenderArgs) => {
      const { label, value, unit, trend } = fields(props);

      if (!nonBlank(label) || (!nonBlank(value) && !finite(value))) {
        return empty();
      }

      const trendInfo =
        trend === "up"
          ? { symbol: "↑", label: "上升", color: colors.accent }
          : trend === "down"
            ? { symbol: "↓", label: "下降", color: colors.vermilion }
            : trend === "flat"
              ? { symbol: "→", label: "持平", color: colors.muted }
              : null;

      return jsxs("div", {
        style: {
          ...panelStyle,
          display: "flex",
          flexDirection: "column",
          gap: 6,
        },
        children: [
          jsx("div", {
            style: { ...mutedStyle, fontSize: 13 },
            children: label,
          }),
          jsxs("div", {
            style: {
              display: "flex",
              alignItems: "baseline",
              flexWrap: "wrap",
              gap: 7,
            },
            children: [
              jsx("strong", {
                style: {
                  ...numericStyle,
                  fontSize: 28,
                  fontWeight: 650,
                  lineHeight: 1.25,
                },
                children: value,
              }),
              nonBlank(unit)
                ? jsx("span", {
                    style: { ...mutedStyle, fontSize: 13 },
                    children: unit,
                  })
                : null,
              trendInfo
                ? jsx("span", {
                    role: "img",
                    "aria-label": trendInfo.label,
                    title: trendInfo.label,
                    style: {
                      color: trendInfo.color,
                      fontSize: 18,
                      fontWeight: 600,
                    },
                    children: trendInfo.symbol,
                  })
                : null,
            ],
          }),
        ],
      });
    },
  });

  const ChecklistGroup = vendor.defineComponent({
    name: "ChecklistGroup",
    props: z.object({
      items: z.array(
        z.object({
          id: z.string().describe("清单项唯一标识"),
          label: z.string().describe("清单项名称"),
          checked: z.boolean().optional().describe("初始是否选中"),
          description: z.string().optional().describe("清单项补充说明"),
        }).describe("单个清单项"),
      ).describe("可逐项勾选的清单项数组"),
    }).describe("清单组参数"),
    description: "展示可交互清单，使用清单项标识保存本地勾选状态。",
    component: function ChecklistGroupView({ props }: RenderArgs) {
      const [overrides, setOverrides] = host.React.useState(
        new Map<string, boolean>(),
      );

      const source = fields(props).items;
      if (!Array.isArray(source) || source.length === 0) {
        return empty("暂无清单项");
      }

      const seen = new Set<string>();
      const items: {
        id: string;
        label: string;
        checked: boolean;
        description: string;
      }[] = [];

      for (const raw of source) {
        const { id, label, checked, description } = fields(raw);
        if (
          !nonBlank(id) ||
          !nonBlank(label) ||
          seen.has(id) ||
          (checked !== undefined && typeof checked !== "boolean")
        ) {
          return empty("清单数据不可用");
        }

        seen.add(id);
        items.push({
          id,
          label,
          checked: checked === true,
          description: text(description),
        });
      }

      return jsx("div", {
        role: "group",
        "aria-label": "清单",
        style: { ...panelStyle, padding: "2px 14px" },
        children: items.map((item, index) => {
          const checked = overrides.get(item.id) ?? item.checked;

          return jsxs("label", {
            style: {
              display: "flex",
              alignItems: "flex-start",
              gap: 10,
              padding: "11px 0",
              borderTop: index === 0 ? undefined : border,
              cursor: "pointer",
            },
            children: [
              jsx("input", {
                type: "checkbox",
                checked,
                onChange: () => {
                  setOverrides((previous: Map<string, boolean>) => {
                    const next = new Map(previous);
                    next.set(
                      item.id,
                      !(previous.get(item.id) ?? item.checked),
                    );
                    return next;
                  });
                },
                style: {
                  width: 16,
                  height: 16,
                  margin: "3px 0 0",
                  flexShrink: 0,
                  accentColor: colors.primary,
                  cursor: "pointer",
                },
              }),
              jsxs("span", {
                style: { minWidth: 0, flex: 1 },
                children: [
                  jsx("span", {
                    style: {
                      display: "block",
                      fontSize: 14,
                      color: checked ? colors.muted : colors.ink,
                      textDecoration: checked ? "line-through" : "none",
                    },
                    children: item.label,
                  }),
                  nonBlank(item.description)
                    ? jsx("span", {
                        style: {
                          ...mutedStyle,
                          display: "block",
                          marginTop: 3,
                        },
                        children: item.description,
                      })
                    : null,
                ],
              }),
            ],
          }, item.id);
        }),
      });
    },
  });

  const DataTable = vendor.defineComponent({
    name: "DataTable",
    props: z.object({
      columns: z.array(
        z.string().describe("列标题"),
      ).describe("按展示顺序排列的列标题数组"),
      rows: z.array(
        z.array(
          z.string().describe("单元格文本"),
        ).describe("与列标题一一对应的一行数据"),
      ).describe("二维字符串数组，每行单元格数量应与列数一致"),
    }).describe("数据表格参数"),
    description: "展示有列标题的二维文本表格，宽表格支持横向滚动。",
    component: ({ props }: RenderArgs) => {
      const { columns, rows } = fields(props);

      if (
        !stringArray(columns) ||
        columns.length === 0 ||
        !Array.isArray(rows) ||
        rows.length === 0
      ) {
        return empty("暂无表格数据");
      }

      for (const row of rows) {
        if (!stringArray(row) || row.length !== columns.length) {
          return empty("表格数据不可用");
        }
      }

      const cellStyle = {
        padding: "10px 12px",
        textAlign: "left",
        verticalAlign: "top",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
      };

      return jsx("div", {
        style: {
          ...panelStyle,
          padding: 0,
          overflowX: "auto",
          maxWidth: "100%",
        },
        children: jsxs("table", {
          style: {
            ...baseStyle,
            ...numericStyle,
            width: "100%",
            borderCollapse: "collapse",
            fontSize: 13,
          },
          children: [
            jsx("thead", {
              style: { backgroundColor: colors.wash },
              children: jsx("tr", {
                children: columns.map((column, index) =>
                  jsx("th", {
                    scope: "col",
                    style: {
                      ...cellStyle,
                      minWidth: 80,
                      fontWeight: 600,
                    },
                    children: column,
                  }, index),
                ),
              }),
            }),
            jsx("tbody", {
              children: rows.map((row: string[], rowIndex: number) =>
                jsx("tr", {
                  children: row.map((cell, columnIndex) =>
                    jsx("td", {
                      style: { ...cellStyle, borderTop: border },
                      children: cell,
                    }, columnIndex),
                  ),
                }, rowIndex),
              ),
            }),
          ],
        }),
      });
    },
  });

  const FormInput = vendor.defineComponent({
    name: "FormInput",
    props: z.object({
      name: z.string().describe("输入字段名称"),
      label: z.string().describe("输入框标签"),
      placeholder: z.string().optional().describe("未输入内容时的提示文字"),
      value: z.string().optional().describe("输入框初始文本"),
      required: z.boolean().optional().describe("是否为必填字段"),
    }).describe("单行输入框参数"),
    description: "提供带标签的单行文本输入框，编辑内容由本地受控状态保存。",
    component: function FormInputView({ props }: RenderArgs) {
      const p = fields(props);
      const field = useLocalField(p.name, p.value);

      if (
        !nonBlank(p.name) ||
        !nonBlank(p.label) ||
        (p.value !== undefined && typeof p.value !== "string") ||
        (p.required !== undefined && typeof p.required !== "boolean")
      ) {
        return empty("输入字段不可用");
      }

      return labeledControl(
        p.label,
        jsx("input", {
          ...field,
          type: "text",
          required: p.required === true,
          placeholder: text(p.placeholder),
          style: controlStyle,
        }),
        p.required === true,
      );
    },
  });

  const FormTextarea = vendor.defineComponent({
    name: "FormTextarea",
    props: z.object({
      name: z.string().describe("多行文本字段名称"),
      label: z.string().describe("多行输入框标签"),
      placeholder: z.string().optional().describe("未输入内容时的提示文字"),
      rows: z.number().optional().describe("初始可见行数，默认 4 行"),
    }).describe("多行输入框参数"),
    description: "提供可纵向调整大小的多行文本输入框，编辑内容仅保存在本地。",
    component: function FormTextareaView({ props }: RenderArgs) {
      const p = fields(props);
      const field = useLocalField(p.name, "");

      if (!nonBlank(p.name) || !nonBlank(p.label)) {
        return empty("多行输入字段不可用");
      }

      return labeledControl(
        p.label,
        jsx("textarea", {
          ...field,
          placeholder: text(p.placeholder),
          rows: Math.floor(bounded(p.rows, 4, 1, 32)),
          style: { ...controlStyle, resize: "vertical" },
        }),
      );
    },
  });

  const FormSelect = vendor.defineComponent({
    name: "FormSelect",
    props: z.object({
      name: z.string().describe("选择字段名称"),
      label: z.string().describe("下拉选择框标签"),
      options: z.array(
        z.string().describe("选项文本及对应的值"),
      ).describe("可供选择的字符串数组"),
      value: z.string().optional().describe("初始选中值，应为选项之一"),
    }).describe("下拉选择框参数"),
    description: "从给定字符串选项中选择一个值，选择结果仅保存在本地。",
    component: function FormSelectView({ props }: RenderArgs) {
      const p = fields(props);
      const field = useLocalField(p.name, p.value);
      const options = p.options;

      if (!nonBlank(p.name) || !nonBlank(p.label)) {
        return empty("选择字段不可用");
      }

      if (
        !stringArray(options) ||
        options.length === 0 ||
        options.some((option) => !nonBlank(option))
      ) {
        return empty("暂无可选项");
      }

      if (
        p.value !== undefined &&
        (typeof p.value !== "string" || !options.includes(p.value))
      ) {
        return empty("初始选项不可用");
      }

      const selected = options.includes(field.value) ? field.value : "";

      return labeledControl(
        p.label,
        jsxs("select", {
          ...field,
          value: selected,
          style: { ...controlStyle, cursor: "pointer" },
          children: [
            jsx("option", {
              value: "",
              disabled: true,
              children: "请选择",
            }),
            options.map((option, index) =>
              jsx("option", {
                value: option,
                children: option,
              }, index),
            ),
          ],
        }),
      );
    },
  });

  const ProgressBar = vendor.defineComponent({
    name: "ProgressBar",
    props: z.object({
      value: z.number().describe("进度百分比，展示时限制在 0 到 100 之间"),
      label: z.string().optional().describe("进度条说明文字"),
    }).describe("进度条参数"),
    description: "展示百分比进度和可选标签，超出范围的数值会被钳制。",
    component: ({ props }: RenderArgs) => {
      const { value, label } = fields(props);
      if (!finite(value)) return empty("暂无进度数据");

      const percent = Math.max(0, Math.min(100, value));
      const caption = text(label);

      return jsxs("div", {
        style: {
          ...baseStyle,
          display: "flex",
          flexDirection: "column",
          gap: 7,
        },
        children: [
          jsxs("div", {
            style: {
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 12,
              fontSize: 13,
            },
            children: [
              jsx("span", { children: caption }),
              jsx("span", {
                style: {
                  ...numericStyle,
                  fontWeight: 600,
                  color: colors.accent,
                  flexShrink: 0,
                },
                children: `${percent}%`,
              }),
            ],
          }),
          jsx("div", {
            role: "progressbar",
            "aria-label": nonBlank(caption) ? caption : "进度",
            "aria-valuemin": 0,
            "aria-valuemax": 100,
            "aria-valuenow": percent,
            style: {
              height: 10,
              borderRadius: 8,
              backgroundColor: "rgba(90,120,110,.13)",
              overflow: "hidden",
            },
            children: jsx("div", {
              style: {
                width: `${percent}%`,
                height: "100%",
                borderRadius: 8,
                backgroundColor: colors.primary,
              },
            }),
          }),
        ],
      });
    },
  });

  const actionTypes = [
    "trigger_workflow",
    "abort_fleet",
    "emergency_stop",
    "open_studio",
    "submit_form",
  ];

  const actionVariants = ["primary", "secondary", "danger"];

  const ActionButton = vendor.defineComponent({
    name: "ActionButton",
    props: z.object({
      label: z.string().describe("按钮显示文字，也是动作触发时的标签"),
      action: z.enum(actionTypes).describe(
        "动作类型：trigger_workflow 触发工作流、abort_fleet 中止舰队、emergency_stop 紧急停止、open_studio 打开工作台、submit_form 提交表单",
      ),
      workflowId: z.string().optional().describe("目标工作流标识，仅在明确提供时传递"),
      fleetId: z.string().optional().describe("目标舰队标识，仅在明确提供时传递"),
      scope: z.string().optional().describe("动作作用域，仅在明确提供时传递"),
      formId: z.string().optional().describe("表单标识，submit_form 时必填"),
      variant: z.enum(actionVariants).optional()
        .describe("按钮样式：primary 主按钮、secondary 次按钮、danger 危险操作"),
    }).describe("动作按钮参数"),
    description: "仅在用户点击时，通过宿主动作通道发送允许的动作类型及显式提供的参数。",
    component: function ActionButtonView({ props }: RenderArgs) {
      const triggerAction = vendor.useTriggerAction();
      const p = fields(props);
      const { label, action, variant } = p;

      if (
        typeof triggerAction !== "function" ||
        !nonBlank(label) ||
        !nonBlank(action) ||
        !actionTypes.includes(action) ||
        (variant !== undefined &&
          (typeof variant !== "string" || !actionVariants.includes(variant)))
      ) {
        return empty("操作不可用");
      }

      const params: Record<string, string> = {};
      for (const key of ["workflowId", "fleetId", "scope", "formId"]) {
        const value = p[key];
        if (value === undefined) continue;
        if (!nonBlank(value)) return empty("操作参数不可用");
        params[key] = value;
      }

      const appearance = variant ?? (
        action === "emergency_stop" || action === "abort_fleet"
          ? "danger"
          : "primary"
      );

      const buttonColors =
        appearance === "danger"
          ? {
              backgroundColor: colors.vermilion,
              borderColor: colors.vermilion,
              color: "#ffffff",
            }
          : appearance === "secondary"
            ? {
                backgroundColor: colors.surface,
                borderColor: colors.line,
                color: colors.ink,
              }
            : {
                backgroundColor: colors.primary,
                borderColor: colors.primary,
                color: colors.ink,
              };

      return jsx("button", {
        type: "button",
        onClick: () => {
          triggerAction(label, undefined, {
            type: action,
            params,
          });
        },
        style: {
          ...baseStyle,
          ...buttonColors,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          maxWidth: "100%",
          minHeight: 38,
          padding: "8px 16px",
          borderWidth: 1,
          borderStyle: "solid",
          borderRadius: 9,
          fontSize: 14,
          fontWeight: 600,
          lineHeight: 1.4,
          whiteSpace: "normal",
          cursor: "pointer",
          outlineOffset: 3,
        },
        children: label,
      });
    },
  });

  const StatusBadge = vendor.defineComponent({
    name: "StatusBadge",
    props: z.object({
      label: z.string().describe("状态徽标显示文字"),
      status: z.enum(["info", "success", "warning", "error"]).optional()
        .describe("状态类型：info 信息、success 成功、warning 警告、error 错误"),
    }).describe("状态徽标参数"),
    description: "用文字、色点和浅色背景展示信息、成功、警告或错误状态。",
    component: ({ props }: RenderArgs) => {
      const { label, status } = fields(props);
      if (!nonBlank(label)) return empty("暂无状态");

      let foreground: string;
      let background: string;

      switch (status) {
        case "success":
          foreground = colors.accent;
          background = "rgba(127,179,163,.19)";
          break;
        case "warning":
          foreground = colors.amber;
          background = "rgba(176,125,43,.11)";
          break;
        case "error":
          foreground = colors.vermilion;
          background = "rgba(181,69,47,.10)";
          break;
        case "info":
        case undefined:
          foreground = "#506b64";
          background = "rgba(90,120,110,.10)";
          break;
        default:
          return empty("状态不可用");
      }

      return jsxs("span", {
        style: {
          ...baseStyle,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          maxWidth: "100%",
          padding: "3px 9px",
          border: `1px solid ${colors.line}`,
          borderRadius: 8,
          backgroundColor: background,
          color: foreground,
          fontSize: 12,
          fontWeight: 600,
        },
        children: [
          jsx("span", {
            "aria-hidden": true,
            style: {
              width: 6,
              height: 6,
              flexShrink: 0,
              borderRadius: "50%",
              backgroundColor: "currentColor",
            },
          }),
          jsx("span", { children: label }),
        ],
      });
    },
  });

  function chartProps() {
    return z.object({
      title: z.string().optional().describe("图表标题"),
      data: z.array(
        z.object({
          label: z.string().describe("数据点的横轴标签"),
          value: z.number().describe("数据点的有限数值"),
        }).describe("带标签和数值的数据点"),
      ).describe("按横轴展示顺序排列的数据点数组"),
    }).describe("图表参数");
  }

  function renderChart(
    rawProps: unknown,
    kind: "bar" | "line",
  ): any {
    const p = fields(rawProps);
    const title = text(p.title);
    const isBar = kind === "bar";
    const chartName = isBar ? "柱状图" : "折线图";

    if (!Array.isArray(p.data) || p.data.length === 0) {
      return empty("暂无图表数据");
    }

    const points: ChartPoint[] = [];
    let minimum = isBar ? 0 : Number.POSITIVE_INFINITY;
    let maximum = isBar ? 0 : Number.NEGATIVE_INFINITY;

    for (const raw of p.data) {
      const { label, value } = fields(raw);
      if (!nonBlank(label) || !finite(value)) {
        return empty("图表数据不可用");
      }

      const displayValue = isBar ? Math.max(0, value) : value;
      points.push({ label, value: displayValue });
      minimum = Math.min(minimum, displayValue);
      maximum = Math.max(maximum, displayValue);
    }

    if (points.length === 0) return empty("暂无图表数据");

    const width = Math.max(288, points.length * 84 + 16);
    const height = 184;
    const top = 28;
    const bottom = 148;
    const plotHeight = bottom - top;
    const slot = (width - 16) / points.length;
    const barWidth = Math.min(44, slot * 0.56);

    // 极端正负数相减可能溢出，先同比例缩放再计算纵轴位置。
    const divisor = Number.isFinite(maximum - minimum) ? 1 : 2;
    const lower = minimum / divisor;
    const upper = maximum / divisor;
    const range = upper - lower;

    function yFor(value: number): number {
      if (range === 0) {
        return isBar ? bottom : (top + bottom) / 2;
      }

      const ratio = (value / divisor - lower) / range;
      return bottom - Math.min(1, Math.max(0, ratio)) * plotHeight;
    }

    const coordinates = points.map((point, index) => ({
      ...point,
      x: 8 + (index + 0.5) * slot,
      y: yFor(point.value),
    }));

    const polylinePoints = coordinates
      .map((point) => `${point.x},${point.y}`)
      .join(" ");

    const guideLines = [0, 0.5, 1].map((fraction, index) => {
      const y = top + fraction * plotHeight;

      return jsx("line", {
        x1: 8,
        x2: width - 8,
        y1: y,
        y2: y,
        stroke: colors.line,
        strokeWidth: 1,
        strokeDasharray: fraction === 1 ? undefined : "4 5",
        vectorEffect: "non-scaling-stroke",
      }, index);
    });

    const marks = coordinates.map((point, index) => {
      const labelCharacters = Array.from(point.label);
      const shortLabel = labelCharacters.length > 6
        ? `${labelCharacters.slice(0, 5).join("")}…`
        : point.label;
      const valueText = String(point.value);
      const valueWidth = Math.min(74, slot - 8);

      return jsxs("g", {
        children: [
          jsx("title", {
            children: `${point.label}：${valueText}`,
          }),
          isBar
            ? jsx("rect", {
                x: point.x - barWidth / 2,
                y: point.y,
                width: barWidth,
                height: Math.max(0, bottom - point.y),
                rx: 4,
                fill: colors.primary,
              })
            : jsx("circle", {
                cx: point.x,
                cy: point.y,
                r: 4.5,
                fill: "#ffffff",
                stroke: colors.accent,
                strokeWidth: 2,
              }),
          jsx("text", {
            x: point.x,
            y: point.y - 10,
            textAnchor: "middle",
            fontSize: 11,
            fontWeight: 600,
            fill: colors.ink,
            textLength: valueText.length > 10 ? valueWidth : undefined,
            lengthAdjust: valueText.length > 10
              ? "spacingAndGlyphs"
              : undefined,
            children: valueText,
          }),
          jsx("text", {
            x: point.x,
            y: bottom + 22,
            textAnchor: "middle",
            fontSize: 11,
            fill: colors.muted,
            children: shortLabel,
          }),
        ],
      }, index);
    });

    return jsxs("figure", {
      style: {
        ...panelStyle,
        margin: 0,
        maxWidth: "100%",
      },
      children: [
        nonBlank(title)
          ? jsx("figcaption", {
              style: {
                marginBottom: 8,
                fontSize: 14,
                fontWeight: 600,
              },
              children: title,
            })
          : null,
        jsx("div", {
          style: {
            width: "100%",
            maxWidth: "100%",
            overflowX: "auto",
          },
          children: jsxs("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            role: "img",
            "aria-label": nonBlank(title) ? `${title}，${chartName}` : chartName,
            viewBox: `0 0 ${width} ${height}`,
            preserveAspectRatio: "xMidYMid meet",
            style: {
              ...numericStyle,
              display: "block",
              width: "100%",
              minWidth: width,
              maxWidth: Math.round(width * 1.5),
              height: "auto",
              margin: "0 auto",
              fontFamily: "inherit",
            },
            children: [
              jsx("title", {
                children: nonBlank(title) ? title : chartName,
              }),
              jsx("g", {
                "aria-hidden": true,
                children: guideLines,
              }),
              !isBar && coordinates.length > 1
                ? jsx("polyline", {
                    points: polylinePoints,
                    fill: "none",
                    stroke: colors.primary,
                    strokeWidth: 2.5,
                    strokeLinecap: "round",
                    strokeLinejoin: "round",
                  })
                : null,
              jsx("g", { children: marks }),
            ],
          }),
        }),
      ],
    });
  }

  const BarChart = vendor.defineComponent({
    name: "BarChart",
    props: chartProps(),
    description: "使用纯 SVG 展示带标签的柱状图，负值按零展示，空数据展示空状态。",
    component: ({ props }: RenderArgs) => renderChart(props, "bar"),
  });

  const LineChart = vendor.defineComponent({
    name: "LineChart",
    props: chartProps(),
    description: "使用纯 SVG 展示折线和数据圆点，支持负值、单个数据点及相同数值序列。",
    component: ({ props }: RenderArgs) => renderChart(props, "line"),
  });

  function renderLayout(
    { props, renderNode }: RenderArgs,
    grid: boolean,
  ): any {
    const p = fields(props);
    const children = p.children;

    if (
      !Array.isArray(children) ||
      children.length === 0 ||
      typeof renderNode !== "function"
    ) {
      return empty("暂无内容");
    }

    const gap = bounded(p.gap, 12, 0, 96);
    const columns = Math.floor(bounded(p.columns, 2, 1, 12));
    const row = !grid && p.direction === "row";

    const layoutStyle = grid
      ? {
          ...baseStyle,
          display: "grid",
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          alignItems: "stretch",
          gap,
          width: "100%",
        }
      : {
          ...baseStyle,
          display: "flex",
          flexDirection: row ? "row" : "column",
          flexWrap: row ? "wrap" : "nowrap",
          alignItems: "stretch",
          gap,
          width: "100%",
        };

    const rendered: any[] = [];

    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (child === null || child === undefined) continue;

      let content: any;
      try {
        // 子节点由 OpenUI Renderer 求值，不能直接作为普通 React children 使用。
        content = renderNode(child);
      } catch {
        content = empty("内容不可用");
      }

      if (
        content === null ||
        content === undefined ||
        typeof content === "boolean"
      ) {
        continue;
      }

      rendered.push(
        jsx("div", {
          style: {
            minWidth: 0,
            maxWidth: "100%",
            flex: row ? "1 1 160px" : undefined,
          },
          children: content,
        }, index),
      );
    }

    if (rendered.length === 0) return empty("暂无内容");

    return jsx("div", {
      style: layoutStyle,
      children: rendered,
    });
  }

  // OpenUI-Lang 使用位置参数，布局的 children 必须位于首位，
  // 以便使用 FlexLayout([a, b]) 和 GridLayout([a, b])。
  const FlexLayout = vendor.defineComponent({
    name: "FlexLayout",
    props: z.object({
      children: z.array(z.any()).describe("按展示顺序排列的子组件引用数组"),
      direction: z.enum(["row", "column"]).optional()
        .describe("排列方向：row 横向排列、column 纵向排列，默认纵向"),
      gap: z.number().optional().describe("子组件间距，单位像素，默认 12"),
    }).describe("弹性布局参数"),
    description: "按横向或纵向排列子组件，默认纵向排列，可作为页面根布局。",
    component: (args: RenderArgs) => renderLayout(args, false),
  });

  const GridLayout = vendor.defineComponent({
    name: "GridLayout",
    props: z.object({
      children: z.array(z.any()).describe("按行排列的子组件引用数组"),
      columns: z.number().optional().describe("网格列数，默认 2 列，范围 1 到 12"),
      gap: z.number().optional().describe("网格间距，单位像素，默认 12"),
    }).describe("网格布局参数"),
    description: "将子组件按顺序放入等宽网格，适合并排展示指标卡片等内容。",
    component: (args: RenderArgs) => renderLayout(args, true),
  });

  const components = [
    SectionHeader,
    MetricCard,
    ChecklistGroup,
    DataTable,
    FormInput,
    FormTextarea,
    FormSelect,
    ProgressBar,
    ActionButton,
    StatusBadge,
    BarChart,
    LineChart,
    FlexLayout,
    GridLayout,
  ];

  if (
    components.length !== PATTER_OPENUI_COMPONENT_NAMES.length ||
    components.some((component) => component == null)
  ) {
    throw new Error("Patter OpenUI：组件定义不完整，拒绝创建组件库。");
  }

  const library = vendor.createLibrary({
    components,
    root: "FlexLayout",
  });

  if (library == null) {
    throw new Error("Patter OpenUI：组件库创建失败。");
  }

  return {
    library,
    componentNames: PATTER_OPENUI_COMPONENT_NAMES,
  };
}

export function patterOpenUiExampleDsl(): string {
  return [
    'root = FlexLayout([heading, metric, chart, launch])',
    'heading = SectionHeader("工作流概览", "示例数据 · 最近三日")',
    'metric = MetricCard("完成任务", 48, "项", "up")',
    'chart = BarChart("每日完成任务", [{"label":"周一","value":12},{"label":"周二","value":16},{"label":"周三","value":20}])',
    'launch = ActionButton("运行示例工作流", "trigger_workflow", "demo-workflow")',
  ].join("\n");
}
