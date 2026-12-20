export interface LicenseEntry620 {
  name: string;
  version: string;
  repo: string;
  license: string;
  copyright: string;
  text: string;
}

const palette620 = {
  ink: "#203e38",
  muted: "#506d64",
  accent: "#236b5b",
  border: "#cbded6",
  surface: "#fcfefd",
  soft: "#edf6f1",
  selected: "#e6f4ed",
  selectedBorder: "#78ac99",
  warning: "#775128",
  warningSurface: "#faf4e9",
};

const panelStyle620 = {
  boxSizing: "border-box",
  display: "grid",
  gap: 18,
  minWidth: 0,
  width: "100%",
  padding: 22,
  color: palette620.ink,
  background: "linear-gradient(145deg, #edf6f1 0%, #f8fbf9 100%)",
  border: `1px solid ${palette620.border}`,
  borderRadius: 18,
  boxShadow: "0 4px 18px rgba(37, 87, 70, 0.045)",
  fontFamily: "inherit",
  fontSize: 14,
  lineHeight: 1.65,
};

const headingStyle620 = {
  margin: 0,
  color: palette620.ink,
  fontSize: 20,
  fontWeight: 650,
  lineHeight: 1.4,
  letterSpacing: "0.04em",
};

const cardStyle620 = {
  boxSizing: "border-box",
  minWidth: 0,
  padding: 16,
  background: palette620.surface,
  border: `1px solid ${palette620.border}`,
  borderRadius: 13,
};

const mutedTextStyle620 = {
  margin: 0,
  color: palette620.muted,
  fontSize: 13,
  lineHeight: 1.65,
  overflowWrap: "anywhere",
  whiteSpace: "pre-wrap",
};

const fieldsetStyle620 = {
  boxSizing: "border-box",
  minWidth: 0,
  margin: 0,
  padding: 0,
  border: 0,
};

const legendStyle620 = {
  margin: "0 0 10px",
  padding: 0,
  color: palette620.ink,
  fontSize: 15,
  fontWeight: 600,
};

const controlStyle620 = {
  width: 17,
  height: 17,
  flexShrink: 0,
  margin: 0,
  accentColor: palette620.accent,
  cursor: "pointer",
};

const featureOptions620 = [
  {
    name: "engineeringHarness",
    label: "工程门禁",
    description: "按所选强度对工程任务执行流程检查。",
  },
  {
    name: "openUiCards",
    label: "交互卡",
    description: "使用交互卡片呈现可操作的内容与选项。",
  },
  {
    name: "editorialDiagrams",
    label: "信息图",
    description: "通过信息图展示内容中的结构与关联。",
  },
  {
    name: "unifiedApproval",
    label: "统一审批",
    description: "使用统一的审批界面确认需要授权的操作。",
  },
];

const disciplineOptions620 = [
  { value: "off", label: "关闭" },
  { value: "light", label: "轻度" },
  { value: "standard", label: "标准" },
  { value: "strict", label: "严格" },
];

function optionStyle620(checked: boolean): any {
  return {
    ...cardStyle620,
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "13px 15px",
    cursor: "pointer",
    background: checked ? palette620.selected : palette620.surface,
    border: `1px solid ${
      checked ? palette620.selectedBorder : palette620.border
    }`,
    color: checked ? palette620.accent : palette620.ink,
  };
}

/**
 * 宿主提供 React JSX runtime，不导入 React 或其他依赖。
 * repo 固定按纯文本渲染，不创建外链，不触发任何导航。
 * 许可正文直接作为 pre 的文本子节点，不解析 HTML。
 */
export function createLicenses620View(
  host: any,
  entries: LicenseEntry620[],
): any {
  const { jsx, jsxs } = host;

  function missingLicenseText(): any {
    return jsx("p", {
      role: "alert",
      style: {
        margin: 0,
        padding: "14px 16px",
        borderRadius: 11,
        border: "1px solid #e4d5b7",
        background: palette620.warningSurface,
        color: palette620.warning,
        fontSize: 14,
        fontWeight: 500,
      },
      children: "许可文本未随包分发",
    });
  }

  function renderEntry(entry: LicenseEntry620, index: number): any {
    const hasText =
      typeof entry.text === "string" && entry.text.trim().length > 0;

    return jsxs(
      "article",
      {
        style: {
          ...cardStyle620,
          display: "grid",
          gap: 10,
        },
        children: [
          jsxs("header", {
            style: {
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 9,
              minWidth: 0,
            },
            children: [
              jsx("h3", {
                style: {
                  margin: 0,
                  color: palette620.ink,
                  fontSize: 16,
                  fontWeight: 650,
                  overflowWrap: "anywhere",
                },
                children: entry.name,
              }),
              jsx("span", {
                style: {
                  color: palette620.muted,
                  fontSize: 13,
                  fontVariantNumeric: "tabular-nums",
                  overflowWrap: "anywhere",
                },
                children: entry.version,
              }),
              jsx("span", {
                style: {
                  padding: "2px 10px",
                  border: `1px solid ${palette620.border}`,
                  borderRadius: 999,
                  background: palette620.soft,
                  color: palette620.accent,
                  fontSize: 12,
                  fontWeight: 600,
                  overflowWrap: "anywhere",
                },
                children: entry.license,
              }),
            ],
          }),

          // 仓库地址仅展示原始文本，避免外链跳转及不可信 URL 执行。
          jsx("p", {
            style: {
              ...mutedTextStyle620,
              color: palette620.accent,
              userSelect: "text",
            },
            children: entry.repo,
          }),

          jsx("p", {
            style: mutedTextStyle620,
            children: entry.copyright,
          }),

          hasText
            ? jsx("pre", {
                tabIndex: 0,
                "aria-label": `${entry.name} 许可全文`,
                style: {
                  boxSizing: "border-box",
                  minWidth: 0,
                  maxWidth: "100%",
                  maxHeight: "22rem",
                  margin: "4px 0 0",
                  padding: 14,
                  overflow: "auto",
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                  wordBreak: "normal",
                  border: `1px solid ${palette620.border}`,
                  borderRadius: 10,
                  background: "#f2f7f4",
                  color: "#314d44",
                  fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
                  fontSize: 12.5,
                  lineHeight: 1.7,
                  tabSize: 4,
                  userSelect: "text",
                },
                // 保留原文，不截断、不 trim、不替换版权或许可内容。
                children: entry.text,
              })
            : missingLicenseText(),
        ],
      },
      `${entry.name}:${entry.version}:${index}`,
    );
  }

  return function Licenses620View(_props: {}): any {
    return jsxs("section", {
      "aria-label": "第三方开源许可",
      style: panelStyle620,
      children: [
        jsx("h2", {
          style: headingStyle620,
          children: "第三方开源许可",
        }),

        !Array.isArray(entries) || entries.length === 0
          ? missingLicenseText()
          : jsx("div", {
              style: {
                display: "grid",
                gap: 14,
                minWidth: 0,
              },
              children: entries.map(renderEntry),
            }),
      ],
    });
  };
}

// 每个工厂实例拥有独立的原生单选组名称，避免不同设置视图互相取消选中。
// 此计数器仅分配 DOM 分组名称，不保存或修改任何开关及强度状态。
let disciplineGroupSerial620 = 0;

export function createFeatureSwitches620View(
  host: any,
  input: {
    flags: Record<string, boolean>;
    discipline: string;
    onToggle: (name: string, value: boolean) => void;
    onDiscipline: (level: string) => void;
    restartNote: string;
  },
): any {
  const { jsx, jsxs } = host;
  const groupName = `patter-620-discipline-${++disciplineGroupSerial620}`;

  return function FeatureSwitches620View(_props: {}): any {
    // 每次渲染重新读取调用方提供的数据，不缓存选中值，不维护本地副本。
    const switches = featureOptions620.map((option) => {
      const checked = input.flags[option.name] === true;

      return jsxs(
        "label",
        {
          style: {
            ...optionStyle620(checked),
            alignItems: "flex-start",
          },
          children: [
            jsx("input", {
              type: "checkbox",
              name: option.name,
              checked,
              "aria-label": option.label,
              style: {
                ...controlStyle620,
                marginTop: 3,
              },
              onChange: (event: any): void => {
                input.onToggle(option.name, event.target.checked);
              },
            }),

            jsxs("span", {
              style: {
                display: "grid",
                gap: 3,
                minWidth: 0,
              },
              children: [
                jsx("strong", {
                  style: {
                    fontSize: 14,
                    fontWeight: 600,
                    lineHeight: 1.6,
                  },
                  children: option.label,
                }),
                jsx("span", {
                  style: mutedTextStyle620,
                  children: option.description,
                }),
              ],
            }),
          ],
        },
        option.name,
      );
    });

    const levels = disciplineOptions620.map((option) => {
      const checked = input.discipline === option.value;

      return jsxs(
        "label",
        {
          style: {
            ...optionStyle620(checked),
            padding: "11px 14px",
          },
          children: [
            jsx("input", {
              type: "radio",
              name: groupName,
              value: option.value,
              checked,
              style: controlStyle620,
              onChange: (): void => {
                input.onDiscipline(option.value);
              },
            }),

            jsx("span", {
              style: {
                fontSize: 14,
                fontWeight: checked ? 600 : 400,
              },
              children: option.label,
            }),
          ],
        },
        option.value,
      );
    });

    return jsxs("section", {
      "aria-label": "功能开关",
      style: panelStyle620,
      children: [
        jsx("h2", {
          style: headingStyle620,
          children: "功能开关",
        }),

        jsxs("fieldset", {
          style: fieldsetStyle620,
          children: [
            jsx("legend", {
              style: legendStyle620,
              children: "6.2.0 功能组",
            }),

            jsx("div", {
              style: {
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
                gap: 12,
                minWidth: 0,
              },
              children: switches,
            }),
          ],
        }),

        jsxs("fieldset", {
          style: fieldsetStyle620,
          children: [
            jsx("legend", {
              style: legendStyle620,
              children: "工程门禁强度",
            }),

            jsx("div", {
              style: {
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(min(100%, 105px), 1fr))",
                gap: 10,
                minWidth: 0,
              },
              children: levels,
            }),
          ],
        }),

        // 「开关变更重启后生效」等提示由调用方提供，原样显示，不拼接。
        jsx("p", {
          role: "note",
          style: {
            ...mutedTextStyle620,
            padding: "11px 14px",
            borderLeft: `3px solid ${palette620.selectedBorder}`,
            borderRadius: "0 10px 10px 0",
            background: palette620.soft,
            color: palette620.accent,
          },
          children: input.restartNote,
        }),
      ],
    });
  };
}
