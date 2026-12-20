// Patter v6.0 Dual-Layer Treasury & Per-Relay Quota Pool Views:
// 1. P6QuotaCard: Compact right-column cockpit card (Total Pool + Per-Relay Pool rows)
// 2. P6TreasuryPage: Full-screen Dual-Layer Quota Pool & Relay Management Command Center

function createP6QuotaViews(host: { React: HostReact67; jsx: HostJsx67; jsxs: HostJsx67; Fragment: unknown }) {
  const { React, jsx, jsxs } = host;
  const { P6RollingNumber } = createP6Motion(host);

  function P6QuickAddModal(props: {
    mode: "site" | "key" | "calibrate" | null;
    sites: P6Site[];
    groups?: P6Group[];
    initialSiteId: string;
    onClose: () => void;
    onDone: (msg: string) => void;
  }): HostElement67 | null {
    const [siteName, setSiteName] = React.useState("");
    const [baseUrl, setBaseUrl] = React.useState("https://");
    const [panelKind, setPanelKind] = React.useState("sub2api");
    const [paidCny, setPaidCny] = React.useState("2");
    const [receivedUsd, setReceivedUsd] = React.useState("30");

    const [targetSiteId, setTargetSiteId] = React.useState(props.initialSiteId || props.sites[0]?.id || "");
    const [targetGroupId, setTargetGroupId] = React.useState("");
    const [keyLabel, setKeyLabel] = React.useState("主用密钥");
    const [apiKey, setApiKey] = React.useState("");

    const [calUsd, setCalUsd] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const [err, setErr] = React.useState("");

    React.useEffect(() => {
      const sid = props.initialSiteId || props.sites[0]?.id || "";
      setTargetSiteId(sid);
      const found = props.sites.find((s) => s.id === sid);
      setCalUsd(found && typeof found.balanceUsd === "number" ? String(found.balanceUsd) : "");
      setTargetGroupId("");
      setErr("");
    }, [props.mode, props.initialSiteId]);

    if (!props.mode) return null;
    const bridge = p6Bridge();

    const submit = async () => {
      if (!bridge) return;
      setBusy(true);
      setErr("");
      try {
        if (props.mode === "site") {
          if (!siteName.trim()) throw new Error("请填写中转站名称");
          await bridge.sites.add({
            name: siteName.trim(),
            baseUrl: baseUrl.trim().replace(/\/+$/, ""),
            panelKind,
            paidCny: Number(paidCny) >= 0 ? Number(paidCny) : undefined,
            receivedUsd: Number(receivedUsd) > 0 ? Number(receivedUsd) : undefined
          });
          props.onDone(`已添加中转站「${siteName.trim()}」`);
        } else if (props.mode === "key") {
          if (!targetSiteId) throw new Error("请先选择所属中转站");
          if (apiKey.trim().length < 8) throw new Error("请输入完整的 API Key（至少 8 位）");
          await bridge.keys.add({
            siteId: targetSiteId,
            groupId: targetGroupId || null,
            label: keyLabel.trim() || "主用密钥",
            apiKey: apiKey.trim()
          });
          setApiKey("");
          props.onDone("已通过本机 DPAPI 加密保存 API 密钥");
        } else if (props.mode === "calibrate") {
          const val = Number(calUsd);
          if (!targetSiteId || !Number.isFinite(val) || val < 0) throw new Error("请输入合法的非负美元余额");
          await bridge.sites.update(targetSiteId, {
            balanceUsd: val,
            balanceUpdatedAt: new Date().toISOString()
          });
          props.onDone(`已手工校准站点余额为 $${val.toFixed(2)}`);
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    };

    const title = props.mode === "site"
      ? "新增中转站与首购成本"
      : props.mode === "key"
        ? "加密添加 API 密钥（Windows DPAPI）"
        : "手工校准单站余额";

    return jsx("div", {
      className: "p6-modal-backdrop",
      onClick: (e: Event) => { if (e.target === e.currentTarget) props.onClose(); },
      children: jsxs("div", {
        className: "p6-modal",
        role: "dialog",
        "aria-label": title,
        children: [
          jsxs("div", {
            style: { display: "flex", justifyContent: "space-between", alignItems: "center" },
            children: [
              jsxs("div", {
                className: "p6-card__title",
                children: [jsx("span", { className: "p6-seal p6-seal--sm", children: "库" }), title]
              }),
              jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: props.onClose, children: "关闭" })
            ]
          }),
          err ? jsx("div", { style: { color: "var(--p6-vermilion)", fontSize: 12.5 }, role: "alert", children: err }) : null,

          props.mode === "site" ? jsxs("div", {
            style: { display: "grid", gap: 10 },
            children: [
              jsxs("label", {
                style: { display: "grid", gap: 4, fontSize: 12 },
                children: [
                  "站点名称",
                  jsx("input", { className: "p6-input", value: siteName, placeholder: "如：Auto-Code / DeepSeek / 自建中转", onChange: (e: { target: { value: string } }) => setSiteName(e.target.value) })
                ]
              }),
              jsxs("label", {
                style: { display: "grid", gap: 4, fontSize: 12 },
                children: [
                  "站点根地址（不含 /v1）",
                  jsx("input", { className: "p6-input", value: baseUrl, placeholder: "https://vip.auto-code.net", onChange: (e: { target: { value: string } }) => setBaseUrl(e.target.value) })
                ]
              }),
              jsxs("div", {
                className: "p6-grid-3",
                children: [
                  jsxs("label", {
                    style: { display: "grid", gap: 4, fontSize: 12 },
                    children: [
                      "面板类型",
                      jsxs("select", {
                        className: "p6-select",
                        value: panelKind,
                        onChange: (e: { target: { value: string } }) => setPanelKind(e.target.value),
                        children: [
                          jsx("option", { value: "sub2api", children: "Sub2API" }),
                          jsx("option", { value: "new-api", children: "New-API" }),
                          jsx("option", { value: "one-api", children: "One-API" }),
                          jsx("option", { value: "generic-openai", children: "通用 OpenAI" })
                        ]
                      })
                    ]
                  }),
                  jsxs("label", {
                    style: { display: "grid", gap: 4, fontSize: 12 },
                    children: [
                      "实付人民币 (¥)",
                      jsx("input", { className: "p6-input p6-num", value: paidCny, onChange: (e: { target: { value: string } }) => setPaidCny(e.target.value) })
                    ]
                  }),
                  jsxs("label", {
                    style: { display: "grid", gap: 4, fontSize: 12 },
                    children: [
                      "到账美元 ($)",
                      jsx("input", { className: "p6-input p6-num", value: receivedUsd, onChange: (e: { target: { value: string } }) => setReceivedUsd(e.target.value) })
                    ]
                  })
                ]
              })
            ]
          }) : null,

          props.mode === "key" ? jsxs("div", {
            style: { display: "grid", gap: 10 },
            children: [
              jsxs("label", {
                style: { display: "grid", gap: 4, fontSize: 12 },
                children: [
                  "所属中转站",
                  jsx("select", {
                    className: "p6-select",
                    value: targetSiteId,
                    onChange: (e: { target: { value: string } }) => { setTargetSiteId(e.target.value); setTargetGroupId(""); },
                    children: props.sites.map((s) => jsx("option", { value: s.id, children: `${s.name} (${s.baseUrl || "无域名"})` }, s.id))
                  })
                ]
              }),
              jsxs("label", {
                style: { display: "grid", gap: 4, fontSize: 12 },
                children: [
                  "所属分组（可选）",
                  jsx("select", {
                    className: "p6-select",
                    value: targetGroupId,
                    onChange: (e: { target: { value: string } }) => setTargetGroupId(e.target.value),
                    children: [
                      jsx("option", { value: "", children: "不指定分组（同站通用，推荐）" }, "__none__"),
                      ...Array.from(new Map(
                        (props.groups || [])
                          .filter((g) => g.siteId === targetSiteId)
                          .map((g) => [g.groupName.trim().toLowerCase(), g] as const)
                      ).values()).map((g) => jsx("option", {
                        value: g.id,
                        children: `${g.groupName}${typeof g.multiplier === "number" && !/\d+(?:\.\d+)?\s*x$/i.test(g.groupName.trim()) ? ` · ${g.multiplier}x` : ""}`
                      }, g.id))
                    ]
                  }),
                  jsx("span", {
                    style: { fontSize: 11.5, color: "var(--p6-muted)" },
                    children: "不指定时这把密钥对该站所有分组通道生效；指定后优先匹配该分组。"
                  })
                ]
              }),
              jsxs("label", {
                style: { display: "grid", gap: 4, fontSize: 12 },
                children: [
                  "密钥备注名",
                  jsx("input", { className: "p6-input", value: keyLabel, placeholder: "如：GPT-6.3 Astra 主力", onChange: (e: { target: { value: string } }) => setKeyLabel(e.target.value) })
                ]
              }),
              jsxs("label", {
                style: { display: "grid", gap: 4, fontSize: 12 },
                children: [
                  "API Key（仅存本机 DPAPI 密文库，绝不上传）",
                  jsx("input", { className: "p6-input p6-num", type: "password", value: apiKey, placeholder: "sk-...", onChange: (e: { target: { value: string } }) => setApiKey(e.target.value) })
                ]
              })
            ]
          }) : null,

          props.mode === "calibrate" ? jsxs("div", {
            style: { display: "grid", gap: 10 },
            children: [
              jsxs("label", {
                style: { display: "grid", gap: 4, fontSize: 12 },
                children: [
                  "校准中转站",
                  jsx("select", {
                    className: "p6-select",
                    value: targetSiteId,
                    onChange: (e: { target: { value: string } }) => setTargetSiteId(e.target.value),
                    children: props.sites.map((s) => jsx("option", { value: s.id, children: s.name }, s.id))
                  })
                ]
              }),
              jsxs("label", {
                style: { display: "grid", gap: 4, fontSize: 12 },
                children: [
                  "当前真实剩余美元余额 ($ USD)",
                  jsx("input", { className: "p6-input p6-num", value: calUsd, placeholder: "例如 30.00", onChange: (e: { target: { value: string } }) => setCalUsd(e.target.value) })
                ]
              }),
              jsx("div", {
                style: { fontSize: 11.5, color: "var(--p6-muted)" },
                children: "提示：若中转站仅配置 API Key 且未开放余额查询接口，可在此直接对齐官网控制台显示的真实余额，不会清除历史消费明细。"
              })
            ]
          }) : null,

          jsxs("div", {
            style: { display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 },
            children: [
              jsx("button", { type: "button", className: "p6-btn", onClick: props.onClose, children: "取消" }),
              jsx("button", { type: "button", className: "p6-btn p6-btn--primary", disabled: busy, onClick: () => { void submit(); }, children: busy ? "保存中…" : "确认保存" })
            ]
          })
        ]
      })
    });
  }

  function P6QuotaCard(props: {
    analytics: P6QuotaAnalytics | null;
    sites: P6Site[];
    busy: boolean;
    onInspectAll: () => void;
    onSyncSite: (siteId: string) => void;
    onOpenTreasury: () => void;
    onOpenAddSite: () => void;
    onOpenAddKey: (siteId: string) => void;
    onOpenCalibrate: (siteId: string) => void;
  }): HostElement67 {
    const pools = props.analytics?.pools ?? [];
    const onlineCount = pools.filter((p) => p.enabledKeyCount > 0 || p.hasLoginSession).length;
    const totalUsd = props.analytics?.totalBalanceUsd ?? 0;
    const todaySaving = props.analytics?.todaySavingCny ?? 0;
    const assetCny = props.analytics?.verifiableAssetCny ?? 0;
    const showSaving = todaySaving > 0.001;

    return jsxs("section", {
      className: "p6-card",
      "aria-label": "司库额度池",
      children: [
        jsxs("div", {
          className: "p6-card__head",
          children: [
            jsxs("div", {
              className: "p6-card__title",
              children: [
                jsx("span", { className: "p6-seal", children: "库" }),
                jsx("span", { children: "司库 · 额度池" })
              ]
            }),
            jsxs("div", {
              style: { display: "flex", alignItems: "center", gap: 5 },
              children: [
                jsx("span", { className: "p6-health-tag p6-num", children: `${onlineCount}/${pools.length} 就绪` }),
                jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: props.onOpenAddSite, title: "新增中转站", children: "+ 站点" }),
                jsx("button", { type: "button", className: "p6-btn p6-btn--xs p6-btn--ghost", onClick: props.onOpenTreasury, title: "进入双层司库总控台", children: "详情 ↗" })
              ]
            })
          ]
        }),

        // Layer 1: Total Pool KPI summary
        jsxs("div", {
          className: "p6-kpi-row",
          children: [
            jsxs("div", {
              className: "p6-kpi",
              children: [
                jsx("div", { className: "p6-kpi__label", children: "总可用余额" }),
                jsx("div", { className: "p6-kpi__val p6-kpi__val--accent p6-num", children: jsx(P6RollingNumber, { value: totalUsd, format: (n: number) => p6FmtUsd(n) }) })
              ]
            }),
            jsxs("div", {
              className: "p6-kpi",
              children: [
                jsx("div", { className: "p6-kpi__label", children: showSaving ? "今日已省" : "可核实资产" }),
                jsx("div", {
                  className: `p6-kpi__val p6-num ${showSaving ? "p6-kpi__val--vermilion" : ""}`,
                  children: jsx(P6RollingNumber, { value: showSaving ? todaySaving : assetCny, format: (n: number) => p6FmtCny(n) })
                })
              ]
            })
          ]
        }),

        // Layer 2: Per-Relay Site Quota Pool List
        jsxs("div", {
          className: "p6-scroll-list",
          children: [
            pools.length === 0 ? jsx("div", {
              style: { padding: "18px 8px", textAlign: "center", color: "var(--p6-muted)", fontSize: 12 },
              children: "暂无中转站，点击右上「+ 站点」接入你的第一个中转站"
            }) : pools.map((pool) => {
              const hw = p6HealthWord(pool);
              const pct = pool.balanceRatio !== null ? Math.max(6, Math.min(100, Math.round(pool.balanceRatio * 100))) : 50;
              return jsxs("div", {
                className: "p6-site-row",
                children: [
                  jsxs("div", {
                    className: "p6-site-row__top",
                    children: [
                      jsxs("span", {
                        className: "p6-site-row__name",
                        children: [
                          jsx("span", { className: `p6-dot ${hw.tone === "ok" ? "p6-dot--live" : hw.tone === "warn" ? "p6-dot--warn" : "p6-dot--muted"}` }),
                          jsx("span", { style: { overflow: "hidden", textOverflow: "ellipsis" }, children: pool.siteName })
                        ]
                      }),
                      jsxs("span", {
                        className: "p6-site-row__bal p6-num",
                        children: [
                          jsx(P6RollingNumber, { value: pool.balanceUsd, format: (n: number) => p6FmtUsd(n) }),
                          jsx("span", {
                            className: `p6-health-tag ${hw.tone === "warn" ? "p6-health-tag--warn" : hw.tone === "muted" ? "p6-health-tag--muted" : ""}`,
                            children: hw.label
                          })
                        ]
                      })
                    ]
                  }),
                  jsx("div", {
                    className: "p6-water-mini",
                    children: jsx("div", { className: "p6-water-mini__fill", style: { width: `${pct}%` } })
                  }),
                  jsxs("div", {
                    className: "p6-site-row__sub",
                    children: [
                      jsx("span", {
                        className: "p6-num",
                        children: `${pool.enabledKeyCount} Key · ¥${pool.unitPriceCnyPerUsd.toFixed(2)}/官$`
                      }),
                      jsxs("span", {
                        style: { display: "inline-flex", gap: 4 },
                        children: [
                          jsx("button", { type: "button", className: "p6-chip", style: { height: 20, padding: "0 6px", fontSize: 10.5 }, onClick: () => props.onOpenAddKey(pool.siteId), children: "密钥" }),
                          jsx("button", { type: "button", className: "p6-chip", style: { height: 20, padding: "0 6px", fontSize: 10.5 }, onClick: () => props.onSyncSite(pool.siteId), children: "同步" }),
                          jsx("button", { type: "button", className: "p6-chip", style: { height: 20, padding: "0 6px", fontSize: 10.5 }, onClick: () => props.onOpenCalibrate(pool.siteId), children: "校准" })
                        ]
                      })
                    ]
                  })
                ]
              }, pool.siteId);
            })
          ]
        }),

        jsx("button", {
          type: "button",
          className: "p6-btn",
          style: { width: "100%", marginTop: 9, flexShrink: 0 },
          disabled: props.busy,
          onClick: props.onInspectAll,
          children: props.busy ? "全站巡检测速中…" : "全站巡检与容灾测速"
        })
      ]
    });
  }

  function P6TreasuryPage(props: {
    analytics: P6QuotaAnalytics | null;
    sites: P6Site[];
    keys: P6ApiKey[];
    lots: P6Lot[];
    groups: P6Group[];
    busy: boolean;
    onRefresh: () => void;
    onInspectAll: () => void;
    onSyncSite: (siteId: string) => void;
    onProbeSite: (siteId: string) => void;
    onOpenLogin: (siteId: string) => void;
    onTestKey: (keyId: string) => void;
    onDeleteKey: (keyId: string) => void;
    onDeleteSite: (siteId: string, name: string) => void;
    onOpenAddSite: () => void;
    onOpenAddKey: (siteId: string) => void;
    onOpenCalibrate: (siteId: string) => void;
    onUpdatePoolSettings: (patch: Record<string, unknown>) => void;
    onAddLot: (siteId: string, paidCny: number, receivedUsd: number, note: string) => void;
  }): HostElement67 {
    const [lotSiteId, setLotSiteId] = React.useState("");
    const [lotCny, setLotCny] = React.useState("2");
    const [lotUsd, setLotUsd] = React.useState("30");
    const [lotNote, setLotNote] = React.useState("");

    const a = props.analytics;
    const pools = a?.pools ?? [];
    const trend = a?.dailyTrend ?? [];
    const maxTrend = Math.max(0.01, ...trend.map((d) => Math.max(d.officialCny, d.paidCny)));
    const poolSettings = a?.settings;

    return jsxs("div", {
      className: "p6-page",
      children: [
        // Top Header Banner
        jsxs("div", {
          className: "p6-card",
          children: [
            jsxs("div", {
              className: "p6-card__head",
              style: { marginBottom: 12 },
              children: [
                jsxs("div", {
                  className: "p6-card__title",
                  children: [
                    jsx("span", { className: "p6-seal", children: "库" }),
                    jsx("span", { style: { fontSize: 16 }, children: "双层司库 · 总额度池与各中转站独立额度池" })
                  ]
                }),
                jsxs("div", {
                  style: { display: "flex", gap: 8, flexWrap: "wrap" },
                  children: [
                    jsx("button", { type: "button", className: "p6-btn p6-btn--primary", onClick: props.onOpenAddSite, children: "+ 新增中转站" }),
                    jsx("button", { type: "button", className: "p6-btn", onClick: () => props.onOpenAddKey(props.sites[0]?.id || ""), children: "+ 加密添加 API Key" }),
                    jsx("button", { type: "button", className: "p6-btn", disabled: props.busy, onClick: props.onInspectAll, children: props.busy ? "巡检中…" : "全站巡检" }),
                    jsx("button", { type: "button", className: "p6-btn p6-btn--ghost", onClick: props.onRefresh, children: "刷新" })
                  ]
                })
              ]
            }),

            // Layer 1: Total Quota Pool 4-KPI Row
            jsxs("div", {
              className: "p6-grid-4",
              children: [
                jsxs("div", {
                  className: "p6-kpi",
                  children: [
                    jsx("div", { className: "p6-kpi__label", children: "总司库可用美元" }),
                    jsx("div", { className: "p6-kpi__val p6-kpi__val--accent p6-num", children: jsx(P6RollingNumber, { value: a?.totalBalanceUsd ?? 0, format: (n: number) => p6FmtUsd(n) }) }),
                    jsx("div", { style: { fontSize: 11, color: "var(--p6-muted)", marginTop: 3 }, children: `覆盖 ${a?.balanceSiteCount ?? 0} 个计费中转站` })
                  ]
                }),
                jsxs("div", {
                  className: "p6-kpi",
                  children: [
                    jsx("div", { className: "p6-kpi__label", children: "可核实实付资产" }),
                    jsx("div", { className: "p6-kpi__val p6-num", children: jsx(P6RollingNumber, { value: a?.verifiableAssetCny ?? 0, format: (n: number) => p6FmtCny(n) }) }),
                    jsx("div", { style: { fontSize: 11, color: "var(--p6-muted)", marginTop: 3 }, children: `按实际充值批次单价折算` })
                  ]
                }),
                jsxs("div", {
                  className: "p6-kpi",
                  children: [
                    jsx("div", { className: "p6-kpi__label", children: "今日已省 / 今日实付" }),
                    jsx("div", { className: "p6-kpi__val p6-kpi__val--vermilion p6-num", children: jsx(P6RollingNumber, { value: a?.todaySavingCny ?? 0, format: (n: number) => p6FmtCny(n) }) }),
                    jsx("div", { style: { fontSize: 11, color: "var(--p6-muted)", marginTop: 3 }, className: "p6-num", children: `实付 ${p6FmtCny(a?.todayPaidCny ?? 0, 3)} · 节省 ${a?.todaySavingPercent ?? 0}%` })
                  ]
                }),
                jsxs("div", {
                  className: "p6-kpi",
                  children: [
                    jsx("div", { className: "p6-kpi__label", children: "近 7 日总省 / 今日调用" }),
                    jsx("div", { className: "p6-kpi__val p6-num", children: jsx(P6RollingNumber, { value: a?.total7dSavingCny ?? 0, format: (n: number) => p6FmtCny(n) }) }),
                    jsx("div", { style: { fontSize: 11, color: "var(--p6-muted)", marginTop: 3 }, className: "p6-num", children: `今日 ${a?.todayCalls ?? 0} 次 · ${(a?.todayTokens ?? 0).toLocaleString()} tok` })
                  ]
                })
              ]
            }),

            // Failover Strategy & 7-Day Trend Bar
            jsxs("div", {
              className: "p6-grid-2",
              style: { marginTop: 12 },
              children: [
                // 7-day trend mini chart
                jsxs("div", {
                  style: { padding: "10px 12px", borderRadius: 14, border: "1px solid var(--p6-border)", background: "rgba(255,255,255,0.7)" },
                  children: [
                    jsx("div", { style: { fontSize: 12, fontWeight: 600, marginBottom: 8 }, children: "近 7 日实付 vs 官价节省趋势" }),
                    jsx("div", {
                      style: { display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6, alignItems: "end", height: 74 },
                      children: trend.map((d) => {
                        const offH = Math.max(6, Math.round((d.officialCny / maxTrend) * 52));
                        const paidH = Math.max(4, Math.round((d.paidCny / maxTrend) * 52));
                        return jsxs("div", {
                          style: { display: "flex", flexDirection: "column", alignItems: "center", gap: 3 },
                          title: `${d.date}: 实付 ¥${d.paidCny.toFixed(3)} / 官价 ¥${d.officialCny.toFixed(3)} (${d.calls} 次)`,
                          children: [
                            jsxs("div", {
                              style: { display: "flex", alignItems: "flex-end", gap: 2, height: 54 },
                              children: [
                                jsx("div", { style: { width: 8, height: offH, borderRadius: 4, background: "rgba(44,122,116,0.22)" } }),
                                jsx("div", { style: { width: 8, height: paidH, borderRadius: 4, background: "var(--p6-primary)" } })
                              ]
                            }),
                            jsx("span", { style: { fontSize: 10, color: "var(--p6-muted)" }, className: "p6-num", children: d.label })
                          ]
                        }, d.date);
                      })
                    })
                  ]
                }),
                // Auto-Failover Controls
                jsxs("div", {
                  style: { padding: "10px 12px", borderRadius: 14, border: "1px solid var(--p6-border)", background: "rgba(255,255,255,0.7)", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 8 },
                  children: [
                    jsx("div", { style: { fontSize: 12, fontWeight: 600 }, children: "429 / 断线自动容灾与选路策略" }),
                    jsxs("div", {
                      style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" },
                      children: [
                        jsx("button", {
                          type: "button",
                          className: `p6-btn p6-btn--sm ${poolSettings?.autoKeyFailover ? "p6-btn--primary" : ""}`,
                          onClick: () => props.onUpdatePoolSettings({ autoKeyFailover: !poolSettings?.autoKeyFailover }),
                          children: `同站备用 Key 切换：${poolSettings?.autoKeyFailover ? "开" : "关"}`
                        }),
                        jsx("button", {
                          type: "button",
                          className: `p6-btn p6-btn--sm ${poolSettings?.autoRelayFailover ? "p6-btn--primary" : ""}`,
                          onClick: () => props.onUpdatePoolSettings({ autoRelayFailover: !poolSettings?.autoRelayFailover }),
                          children: `跨中转站容灾：${poolSettings?.autoRelayFailover ? "开" : "关"}`
                        })
                      ]
                    }),
                    jsxs("div", {
                      style: { display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: "var(--p6-muted)" },
                      children: [
                        "调度偏好：",
                        (["balanced", "cost", "latency", "priority"]).map((st) =>
                          jsx("button", {
                            type: "button",
                            className: `p6-btn p6-btn--xs ${poolSettings?.strategy === st ? "p6-btn--primary" : ""}`,
                            onClick: () => props.onUpdatePoolSettings({ strategy: st }),
                            children: st === "balanced" ? "均衡" : st === "cost" ? "最省钱" : st === "latency" ? "最低延迟" : "按优先级"
                          }, st)
                        )
                      ]
                    })
                  ]
                })
              ]
            })
          ]
        }),

        // Layer 2: Dedicated Per-Relay-Site Quota Pool Cards Matrix
        jsxs("div", {
          className: "p6-grid-2",
          children: pools.map((pool) => {
            const hw = p6HealthWord(pool);
            const pct = pool.balanceRatio !== null ? Math.max(5, Math.min(100, Math.round(pool.balanceRatio * 100))) : 50;
            const siteKeys = props.keys.filter((k) => k.siteId === pool.siteId);
            const siteLots = props.lots.filter((l) => l.siteId === pool.siteId);
            const siteGroups = props.groups.filter((g) => g.siteId === pool.siteId);
            const isLotEditing = lotSiteId === pool.siteId;

            return jsxs("section", {
              className: "p6-card",
              style: { gap: 10 },
              children: [
                jsxs("div", {
                  className: "p6-card__head",
                  style: { marginBottom: 0 },
                  children: [
                    jsxs("div", {
                      style: { display: "flex", flexDirection: "column", minWidth: 0 },
                      children: [
                        jsxs("div", {
                          style: { display: "flex", alignItems: "center", gap: 8 },
                          children: [
                            jsx("span", { className: `p6-dot ${hw.tone === "ok" ? "p6-dot--live" : "p6-dot--warn"}` }),
                            jsx("strong", { style: { fontSize: 15 }, children: pool.siteName }),
                            jsx("span", { className: `p6-health-tag ${hw.tone === "warn" ? "p6-health-tag--warn" : ""}`, children: hw.label }),
                            jsx("span", { className: "p6-health-tag p6-health-tag--muted", children: pool.panelKind })
                          ]
                        }),
                        jsx("div", { style: { fontSize: 11.5, color: "var(--p6-muted)", marginTop: 2 }, children: pool.baseUrl || "未配置域名" })
                      ]
                    }),
                    jsxs("div", {
                      style: { textAlign: "right" },
                      children: [
                        jsx("div", { style: { fontSize: 20, fontWeight: 700, color: "var(--p6-primary)" }, className: "p6-num", children: p6FmtUsd(pool.balanceUsd) }),
                        jsx("div", { style: { fontSize: 11, color: "var(--p6-muted)" }, className: "p6-num", children: `折合 ${pool.estimatedBalanceCny !== null ? p6FmtCny(pool.estimatedBalanceCny) : "--"} · ¥${pool.unitPriceCnyPerUsd.toFixed(3)}/官$` })
                      ]
                    })
                  ]
                }),

                // Site Water Level Bar
                jsxs("div", {
                  style: { display: "flex", alignItems: "center", gap: 8 },
                  children: [
                    jsx("div", {
                      className: "p6-water-mini",
                      style: { height: 7 },
                      children: jsx("div", { className: "p6-water-mini__fill", style: { width: `${pct}%` } })
                    }),
                    jsx("span", { className: "p6-num", style: { fontSize: 11, color: "var(--p6-muted)", whiteSpace: "nowrap" }, children: `水位 ${pct}% · 并发 ${pool.userConcurrency}` })
                  ]
                }),

                // Action Row
                jsxs("div", {
                  style: { display: "flex", gap: 6, flexWrap: "wrap" },
                  children: [
                    jsx("button", { type: "button", className: "p6-btn p6-btn--xs p6-btn--primary", onClick: () => props.onOpenAddKey(pool.siteId), children: "+ 填 API Key" }),
                    jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: () => props.onSyncSite(pool.siteId), children: "同步余额" }),
                    jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: () => props.onOpenLogin(pool.siteId), children: "网页登录" }),
                    jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: () => props.onProbeSite(pool.siteId), children: "测速探测" }),
                    jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: () => props.onOpenCalibrate(pool.siteId), children: "手工校准" }),
                    jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: () => setLotSiteId(isLotEditing ? "" : pool.siteId), children: "+ 记充值" }),
                    jsx("button", { type: "button", className: "p6-btn p6-btn--xs p6-btn--ghost", style: { color: "var(--p6-vermilion)" }, onClick: () => props.onDeleteSite(pool.siteId, pool.siteName), children: "删站" })
                  ]
                }),

                // Inline Add Purchase Lot Box
                isLotEditing ? jsxs("div", {
                  style: { padding: 10, borderRadius: 12, background: "rgba(238,244,242,0.8)", border: "1px solid var(--p6-border)", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" },
                  children: [
                    jsx("input", { className: "p6-input p6-num", style: { width: 82 }, placeholder: "实付¥", value: lotCny, onChange: (e: { target: { value: string } }) => setLotCny(e.target.value) }),
                    jsx("input", { className: "p6-input p6-num", style: { width: 82 }, placeholder: "到账$", value: lotUsd, onChange: (e: { target: { value: string } }) => setLotUsd(e.target.value) }),
                    jsx("input", { className: "p6-input", style: { flex: 1, minWidth: 110 }, placeholder: "备注（如：活动充 2 送 30）", value: lotNote, onChange: (e: { target: { value: string } }) => setLotNote(e.target.value) }),
                    jsx("button", {
                      type: "button",
                      className: "p6-btn p6-btn--xs p6-btn--primary",
                      onClick: () => {
                        const c = Number(lotCny);
                        const u = Number(lotUsd);
                        if (Number.isFinite(c) && c >= 0 && Number.isFinite(u) && u > 0) {
                          props.onAddLot(pool.siteId, c, u, lotNote.trim());
                          setLotSiteId("");
                          setLotNote("");
                        }
                      },
                      children: "入账"
                    })
                  ]
                }) : null,

                // Site Keys List
                jsxs("div", {
                  style: { display: "flex", flexDirection: "column", gap: 5 },
                  children: [
                    jsx("div", { style: { fontSize: 11.5, fontWeight: 600, color: "var(--p6-muted)" }, children: `已绑 API 密钥 (${siteKeys.length})` }),
                    siteKeys.length === 0 ? jsx("div", {
                      style: { fontSize: 11.8, color: "var(--p6-vermilion)", padding: "6px 8px", borderRadius: 10, background: "rgba(196,77,60,0.06)" },
                      children: "尚未绑定可用 API 密钥，点击上方「+ 填 API Key」加密存入即可调用"
                    }) : siteKeys.map((k) =>
                      jsxs("div", {
                        style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, padding: "5px 9px", borderRadius: 10, background: "rgba(255,255,255,0.85)", border: "1px solid var(--p6-border)", fontSize: 12 },
                        children: [
                          jsxs("span", {
                            style: { display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0 },
                            children: [
                              jsx("span", { className: `p6-dot ${k.lastTestOk === false ? "p6-dot--warn" : "p6-dot--live"}` }),
                              jsx("strong", { children: k.label }),
                              jsx("span", { className: "p6-num", style: { color: "var(--p6-muted)", fontSize: 11 }, children: k.keyTail })
                            ]
                          }),
                          jsxs("span", {
                            style: { display: "inline-flex", gap: 4 },
                            children: [
                              jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: () => props.onTestKey(k.id), children: "测活" }),
                              jsx("button", { type: "button", className: "p6-btn p6-btn--xs p6-btn--ghost", style: { color: "var(--p6-vermilion)" }, onClick: () => props.onDeleteKey(k.id), children: "删除" })
                            ]
                          })
                        ]
                      }, k.id)
                    )
                  ]
                }),

                // Groups & Lots compact footer
                jsxs("div", {
                  style: { display: "flex", justifyContent: "space-between", fontSize: 11.2, color: "var(--p6-muted)", paddingTop: 6, borderTop: "1px solid rgba(44,122,116,0.1)" },
                  children: [
                    jsx("span", { children: `分组倍率：${siteGroups.length} 组 · 充值批次：${siteLots.length} 笔` }),
                    jsx("span", { className: "p6-num", children: `近7日实付 ${p6FmtCny(pool.spend7dCny, 3)}` })
                  ]
                })
              ]
            }, pool.siteId);
          })
        })
      ]
    });
  }

  return { P6QuickAddModal, P6QuotaCard, P6TreasuryPage };
}
