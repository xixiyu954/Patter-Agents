// Patter v6.0 visual centerpiece components:
// 1. P6WaterTank: 100% full-width 曲水流觞 celadon liquid water tank (DESIGN.md §1.3 #4)
// 2. P6MoonGateStage: Center 玉兆灵枢月洞水镜 + 5 live execution nodes (析/寻/分/验/合)
// 3. P6MiniMoonGate: 42px compact water-mirror badge kept visible during conversation reading

function createP6Visuals(host: { React: HostReact67; jsx: HostJsx67; jsxs: HostJsx67; Fragment: unknown }) {
  const { jsx, jsxs } = host;

  function P6WaterTank(props: {
    waterPercent: number | null;
    leftText: string;
    rightLabel: string;
  }): HostElement67 {
    // M25/M26 真实水位：null=待同步空槽、0=完全空槽，禁强制最低 8% 假水位。
    // 波形按 50% 基准面绘制，整组液面用 transform translateY 600ms 平滑涨落。
    const hasWater = typeof props.waterPercent === "number"
      && Number.isFinite(props.waterPercent) && props.waterPercent > 0;
    const pct = hasWater
      ? Math.max(0, Math.min(100, Math.round(props.waterPercent as number)))
      : 0;
    const surfaceY = 55;
    const levelShift = (50 - pct) * 0.62;
    const waveBack = `M0 ${surfaceY + 3} Q 50 ${surfaceY - 5}, 100 ${surfaceY + 3} T 200 ${surfaceY + 3} T 300 ${surfaceY + 3} T 400 ${surfaceY + 3} L 400 170 L 0 170 Z`;
    const waveFront = `M0 ${surfaceY} Q 50 ${surfaceY + 6}, 100 ${surfaceY} T 200 ${surfaceY} T 300 ${surfaceY} T 400 ${surfaceY} L 400 170 L 0 170 Z`;
    const meniscus = `M0 ${surfaceY} Q 50 ${surfaceY + 6}, 100 ${surfaceY} T 200 ${surfaceY} T 300 ${surfaceY} T 400 ${surfaceY}`;

    return jsxs("div", {
      className: `p6-water-tank ${hasWater ? "" : "is-empty"}`,
      role: "progressbar",
      "aria-label": "司库额度水位",
      "aria-valuenow": hasWater ? pct : undefined,
      "aria-valuemin": 0,
      "aria-valuemax": 100,
      children: [
        jsxs("svg", {
          className: "p6-water-tank__svg",
          viewBox: "0 0 200 100",
          preserveAspectRatio: "none",
          "aria-hidden": true,
          children: [
            jsx("defs", {
              children: jsxs("linearGradient", {
                id: "p6WaterGrad",
                x1: "0", y1: "0", x2: "0", y2: "1",
                children: [
                  jsx("stop", { offset: "0%", stopColor: "#3b948d", stopOpacity: "0.42" }),
                  jsx("stop", { offset: "100%", stopColor: "#2c7a74", stopOpacity: "0.62" })
                ]
              })
            }),
            hasWater ? jsxs("g", {
              className: "p6-water-tank__level",
              style: { transform: `translateY(${levelShift}px)` },
              children: [
              jsx("g", {
                className: "p6-wave-track--slow",
                children: jsx("path", { d: waveBack, fill: "rgba(59, 148, 141, 0.22)" })
              }),
              jsx("g", {
                className: "p6-wave-track p6-wave-track--mid",
                children: jsx("path", { d: waveBack, fill: "rgba(59, 148, 141, 0.16)" })
              }),
              jsx("g", {
                className: "p6-wave-track",
                children: [
                  jsx("path", { d: waveFront, fill: "url(#p6WaterGrad)" }),
                  jsx("path", { d: meniscus, fill: "none", stroke: "rgba(255, 255, 255, 0.72)", strokeWidth: "2.2" })
                ]
              }),
              jsx("circle", { className: "p6-bubble", cx: "36", cy: String(Math.min(92, surfaceY + 18)), r: "2.2", fill: "rgba(255,255,255,0.7)" }),
              jsx("circle", { className: "p6-bubble", cx: "112", cy: String(Math.min(92, surfaceY + 22)), r: "1.8", fill: "rgba(255,255,255,0.6)", style: { animationDelay: "1.8s" } }),
              jsx("circle", { className: "p6-bubble", cx: "164", cy: String(Math.min(92, surfaceY + 16)), r: "2", fill: "rgba(255,255,255,0.65)", style: { animationDelay: "3.1s" } }),
              jsx("circle", { className: "p6-bubble", cx: "72", cy: String(Math.min(94, surfaceY + 26)), r: "1.5", fill: "rgba(255,255,255,0.55)", style: { animationDelay: "0.9s" } }),
              jsx("circle", { className: "p6-bubble", cx: "188", cy: String(Math.min(94, surfaceY + 24)), r: "1.6", fill: "rgba(255,255,255,0.5)", style: { animationDelay: "4.2s" } }),
              jsx("circle", { className: "p6-bubble", cx: "18", cy: String(Math.min(94, surfaceY + 30)), r: "1.4", fill: "rgba(255,255,255,0.5)", style: { animationDelay: "2.6s" } }),
              jsx("circle", { className: "p6-bubble", cx: "94", cy: String(Math.min(94, surfaceY + 34)), r: "1.7", fill: "rgba(255,255,255,0.55)", style: { animationDelay: "1.2s" } }),
              jsx("circle", { className: "p6-bubble", cx: "140", cy: String(Math.min(94, surfaceY + 28)), r: "1.3", fill: "rgba(255,255,255,0.5)", style: { animationDelay: "3.8s" } }),
              jsx("circle", { className: "p6-bubble", cx: "56", cy: String(Math.min(96, surfaceY + 38)), r: "1.9", fill: "rgba(255,255,255,0.45)", style: { animationDelay: "0.4s" } }),
              jsx("circle", { className: "p6-bubble", cx: "176", cy: String(Math.min(96, surfaceY + 36)), r: "1.4", fill: "rgba(255,255,255,0.45)", style: { animationDelay: "4.9s" } })
              ]
            }) : null
          ]
        }),
        jsx("span", { className: "p6-water-tank__meta", children: props.leftText }),
        hasWater ? jsx("span", { className: "p6-water-tank__sheen", "aria-hidden": true }) : null,
        jsx("span", { className: "p6-water-tank__badge p6-num", children: props.rightLabel })
      ]
    });
  }

  function P6MiniMoonGate(props: {
    visualState: P6VisualState;
    onClick?: () => void;
  }): HostElement67 {
    const isThinking = props.visualState === "thinking";
    const isDone = props.visualState === "done";
    return jsx("button", {
      type: "button",
      className: `p6-mini-moongate ${isThinking ? "is-thinking" : isDone ? "is-done" : "is-idle"}`,
      onClick: props.onClick,
      title: "点击返回玉兆灵枢月洞视图",
      style: {
        width: 40,
        height: 40,
        padding: 0,
        border: "1px solid var(--p6-border)",
        borderRadius: "50%",
        background: "rgba(255,255,255,0.92)",
        cursor: "pointer",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0
      },
      children: jsxs("svg", {
        width: 34,
        height: 34,
        viewBox: "0 0 64 64",
        "aria-hidden": true,
        children: [
          jsx("circle", { cx: 32, cy: 32, r: 28, fill: "#eef4f2", stroke: "#2c7a74", strokeOpacity: 0.25, strokeWidth: 2 }),
          jsx("circle", { className: "p6-mini-moongate__ring", cx: 32, cy: 32, r: 19, fill: isThinking ? "rgba(44,122,116,0.22)" : isDone ? "rgba(36,138,114,0.2)" : "rgba(59,148,141,0.14)", stroke: "#2c7a74", strokeOpacity: isThinking ? 0.65 : 0.3, strokeWidth: 1.5 }),
          jsx("circle", { cx: 32, cy: 32, r: 7, fill: isDone ? "#248a72" : "#2c7a74" }),
          isDone ? jsx("rect", { className: "p6-seal-stamp-svg", x: 42, y: 42, width: 10, height: 10, rx: 3, fill: "#c44d3c" }) : null
        ]
      })
    });
  }

  function P6MoonGateStage(props: {
    visualState: P6VisualState;
    isPreview: boolean;
    contextBudgetK: number;
    activeModel: string;
    phaseIndex: number; // 0..4 when thinking, 5 when done, -1 when idle
    hasConversation: boolean;
    onOpenConversation: () => void;
    onSelectPreview: (state: P6VisualState | null) => void;
  }): HostElement67 {
    const { visualState, phaseIndex, contextBudgetK, isPreview } = props;
    const isThinking = visualState === "thinking";
    const isDone = visualState === "done";

    const nodes = [
      { cls: "p6-node--n1", glyph: "析", title: "语义拆解", idle: "待命", active: "解析中", done: "已定" },
      { cls: "p6-node--n2", glyph: "寻", title: `${p6BudgetLabel(contextBudgetK)} 寻脉`, idle: "就绪", active: "检索中", done: "命中" },
      { cls: "p6-node--n3", glyph: "分", title: "深链推演", idle: "待发", active: "推演中", done: "完成" },
      { cls: "p6-node--n4", glyph: "验", title: "自治校勘", idle: "待验", active: "校勘中", done: "通过" },
      { cls: "p6-node--n5", glyph: "合", title: "万流归元 · 凝结玉简", idle: "静候", active: "合流中", done: "已成" }
    ];

    const stateStatus = (idx: number) => {
      if (isDone) return { cls: "is-done", text: nodes[idx].done };
      if (isThinking) {
        if (idx < phaseIndex) return { cls: "is-done", text: nodes[idx].done };
        if (idx === phaseIndex) return { cls: "is-active", text: nodes[idx].active };
        return { cls: "", text: nodes[idx].idle };
      }
      return { cls: "", text: nodes[idx].idle };
    };

    const centerTitle = isThinking ? "灵枢推演" : isDone ? "玉润落成" : "静候听雨";
    const centerSub = isThinking
      ? `${props.activeModel} 深度流转`
      : isDone
        ? "推演已结 · 点击阅简"
        : "落笔起意 · 即刻推演";

    return jsxs("div", {
      className: "p6-stage-body",
      children: [
        jsxs("div", {
          className: `p6-moongate-arena ${isThinking ? "is-thinking" : isDone ? "is-done" : "is-idle"}`,
          children: [
            // Connecting subtle orbital silk threads + Central Celadon Moon-Gate Water Mirror
            jsxs("svg", {
              className: "p6-moongate-svg",
              viewBox: "0 0 320 320",
              role: "img",
              "aria-label": `玉兆灵枢月洞水镜：${centerTitle}`,
              onClick: () => {
                if (props.hasConversation) props.onOpenConversation();
              },
              style: { cursor: props.hasConversation ? "pointer" : "default" },
              children: [
                jsxs("defs", {
                  children: [
                    jsxs("radialGradient", {
                      id: "p6MirrorWater",
                      cx: "46%", cy: "40%", r: "58%",
                      children: [
                        jsx("stop", { offset: "0%", stopColor: "#ffffff", stopOpacity: "0.95" }),
                        jsx("stop", { offset: "52%", stopColor: "#e1ece8", stopOpacity: "0.86" }),
                        jsx("stop", { offset: "86%", stopColor: "#b8d7d1", stopOpacity: "0.78" }),
                        jsx("stop", { offset: "100%", stopColor: "#2c7a74", stopOpacity: "0.28" })
                      ]
                    }),
                    jsxs("radialGradient", {
                      id: "p6VortexGlow",
                      cx: "50%", cy: "50%", r: "50%",
                      children: [
                        jsx("stop", { offset: "0%", stopColor: "#2c7a74", stopOpacity: isThinking ? "0.28" : "0.14" }),
                        jsx("stop", { offset: "65%", stopColor: "#3b948d", stopOpacity: isThinking ? "0.14" : "0.06" }),
                        jsx("stop", { offset: "100%", stopColor: "#f8fbfa", stopOpacity: "0" })
                      ]
                    })
                  ]
                }),
                // Outer porcelain Moon-Gate bezel
                jsx("circle", { cx: 160, cy: 160, r: 144, fill: "rgba(255,255,255,0.72)", stroke: "rgba(44,122,116,0.16)", strokeWidth: 2 }),
                jsx("circle", { cx: 160, cy: 160, r: 132, fill: "url(#p6MirrorWater)", stroke: "rgba(44,122,116,0.22)", strokeWidth: 1.5 }),
                jsx("circle", { className: "p6-moongate-halo", cx: 160, cy: 160, r: 140, fill: "none", stroke: "rgba(59,148,141,0.45)", strokeWidth: 10 }),
                jsx("circle", { className: "p6-moongate-halo p6-moongate-halo--outer", cx: 160, cy: 160, r: 150, fill: "none", stroke: "rgba(44,122,116,0.35)", strokeWidth: 1.6, strokeDasharray: "3 9" }),
                // Five radial silk filaments connecting to constellation nodes
                jsx("path", { d: "M160 160 C 110 112, 72 80, 34 48", fill: "none", stroke: "#2c7a74", strokeOpacity: isThinking ? 0.34 : 0.16, strokeWidth: 1.3 }),
                jsx("path", { d: "M160 160 C 210 120, 250 96, 290 72", fill: "none", stroke: "#2c7a74", strokeOpacity: isThinking ? 0.34 : 0.16, strokeWidth: 1.3 }),
                jsx("path", { d: "M160 160 C 106 188, 66 206, 28 228", fill: "none", stroke: "#2c7a74", strokeOpacity: isThinking ? 0.38 : 0.16, strokeWidth: 1.3 }),
                jsx("path", { d: "M160 160 C 214 190, 254 212, 292 238", fill: "none", stroke: "#2c7a74", strokeOpacity: isThinking ? 0.34 : 0.16, strokeWidth: 1.3 }),
                jsx("path", { d: "M160 160 C 160 218, 160 258, 160 302", fill: "none", stroke: "#2c7a74", strokeOpacity: isDone ? 0.45 : 0.18, strokeWidth: 1.4 }),
                // Concentric ripples & ink swirl
                jsx("circle", { cx: 160, cy: 160, r: 106, fill: "url(#p6VortexGlow)", className: "p6-ripple-pulse" }),
                jsx("circle", { className: "p6-moongate-dashring", cx: 160, cy: 160, r: 92, fill: "none", stroke: "#2c7a74", strokeOpacity: isThinking ? 0.28 : 0.15, strokeWidth: 1.2, strokeDasharray: "6 8" }),
                jsx("circle", { cx: 160, cy: 160, r: 64, fill: "rgba(248,251,250,0.45)", stroke: "#3b948d", strokeOpacity: 0.35, strokeWidth: 1.2 }),
                // Rotating constellation orbit particles
                jsxs("g", {
                  className: isThinking ? "p6-orbit-active" : "p6-orbit-slow",
                  children: [
                    jsx("path", { d: "M 76 160 A 84 84 0 0 1 206 90", fill: "none", stroke: "#2c7a74", strokeOpacity: isThinking ? 0.55 : 0.25, strokeWidth: 2, strokeLinecap: "round" }),
                    jsx("path", { d: "M 244 160 A 84 84 0 0 1 114 230", fill: "none", stroke: "#3b948d", strokeOpacity: isThinking ? 0.5 : 0.22, strokeWidth: 1.8, strokeLinecap: "round" }),
                    jsx("circle", { cx: 206, cy: 90, r: 4, fill: "#2c7a74" }),
                    jsx("circle", { cx: 114, cy: 230, r: 3.5, fill: "#3b948d" }),
                    jsx("circle", { cx: 92, cy: 122, r: 2.5, fill: "#2c7a74", fillOpacity: 0.65 }),
                    jsx("circle", { cx: 224, cy: 196, r: 2.5, fill: "#c44d3c", fillOpacity: isThinking || isDone ? 0.85 : 0.35 })
                  ]
                }),
                // Center calligraphy-inspired state inscription
                jsx("text", {
                  className: "p6-moongate-title",
                  x: 160, y: 156,
                  textAnchor: "middle",
                  fill: "#182e2c",
                  fontSize: "20",
                  fontWeight: "700",
                  letterSpacing: "0.14em",
                  children: centerTitle
                }),
                jsx("text", {
                  x: 160, y: 179,
                  textAnchor: "middle",
                  fill: "#4a6461",
                  fontSize: "11",
                  children: centerSub.length > 22 ? centerSub.slice(0, 21) + "…" : centerSub
                }),
                // Vermilion "成" seal on true completion
                isDone ? jsx("circle", { className: "p6-done-droplet", cx: 160, cy: 74, r: 5.5, fill: "#2c7a74" }) : null,
                isDone ? jsx("circle", { className: "p6-done-ripple", cx: 160, cy: 160, r: 70, fill: "none", stroke: "rgba(44,122,116,0.5)", strokeWidth: 1.6 }) : null,
                isDone ? jsx("circle", { className: "p6-done-ripple p6-done-ripple--2", cx: 160, cy: 160, r: 70, fill: "none", stroke: "rgba(59,148,141,0.45)", strokeWidth: 1.4 }) : null,
                isDone ? jsx("circle", { className: "p6-done-ripple p6-done-ripple--3", cx: 160, cy: 160, r: 70, fill: "none", stroke: "rgba(196,77,60,0.4)", strokeWidth: 1.2 }) : null,
                isDone ? jsxs("g", {
                  className: "p6-seal-stamp-svg",
                  transform: "translate(206, 198)",
                  children: [
                    jsx("rect", { width: 22, height: 22, rx: 5, fill: "#c44d3c" }),
                    jsx("text", { x: 11, y: 15.5, textAnchor: "middle", fill: "#ffffff", fontSize: 12, fontWeight: 700, children: "成" })
                  ]
                }) : null
              ]
            }),

            // 5 Live Constellation Nodes
            ...nodes.map((node, idx) => {
              const st = stateStatus(idx);
              return jsxs("div", {
                className: `p6-node ${node.cls} ${st.cls}`,
                children: [
                  jsx("span", { className: "p6-node__glyph", children: node.glyph }),
                  jsx("span", { style: { fontWeight: 600 }, children: node.title }),
                  jsx("span", { className: "p6-node__state", children: st.text })
                ]
              }, node.glyph);
            })
          ]
        }),

        // Bottom 3-State Visual Preview Bar (DESIGN.md: strictly visual preview, never mutates real Agent state!)
        jsxs("div", {
          className: "p6-stage-states",
          role: "group",
          "aria-label": "水镜三态预演（纯视觉，不影响真实任务状态）",
          children: [
            ([
              ["idle", "静候听雨"],
              ["thinking", "灵枢推演"],
              ["done", "玉润落成"]
            ] as Array<[P6VisualState, string]>).map(([id, label]) =>
              jsx("button", {
                type: "button",
                className: `p6-btn p6-btn--sm ${visualState === id ? "p6-btn--primary" : "p6-btn--ghost"}`,
                onClick: () => props.onSelectPreview(isPreview && visualState === id ? null : id),
                title: "点击预演水镜三态（仅视觉演示，不改动真实任务）",
                children: label
              }, id)
            ),
            isPreview ? jsx("span", {
              style: { fontSize: 10.5, color: "var(--p6-muted)", padding: "0 8px" },
              children: "视觉预演"
            }) : null
          ]
        })
      ]
    });
  }

  return { P6WaterTank, P6MiniMoonGate, P6MoonGateStage };
}
