// Patter v6.1 Unified Approval Gate Controller & Drawer
// Mounts globally inside the Suzhou Cockpit so Fleet launches, Git Worktree creation,
// tool invocations, revisions, ACP reviews, and merges NEVER deadlock waiting for approval.
// Uses exact main-process IPC contract: approvals.list({ status: "pending" }) and
// approvals.decide({ approvalId, decision: "approve" | "reject", reason? }).

function p6ApprovalToolLabel(toolName?: string, actionType?: string): { badge: string; tone: "teal" | "vermilion" | "amber" } {
  const t = String(toolName || actionType || "").toLowerCase();
  if (t.includes("fleet.launch")) return { badge: "启动舰队", tone: "teal" };
  if (t.includes("fleet.revision")) return { badge: "定向修订", tone: "teal" };
  if (t.includes("worktree.create")) return { badge: "隔离 Worktree", tone: "teal" };
  if (t.includes("worktree.attest")) return { badge: "确认 Diff", tone: "amber" };
  if (t.includes("worktree.merge")) return { badge: "合并主分支", tone: "vermilion" };
  if (t.includes("worktree.discard")) return { badge: "丢弃分支", tone: "vermilion" };
  if (t.includes("acp.review")) return { badge: "异源审阅", tone: "teal" };
  if (t.includes("native.plan")) return { badge: "执行计划", tone: "amber" };
  if (t.includes("diagram.export")) return { badge: "导出图谱", tone: "teal" };
  if (t.includes("export")) return { badge: "文件导出", tone: "amber" };
  if (t.includes("command") || t.includes("script")) return { badge: "命令执行", tone: "vermilion" };
  return { badge: "安全审批", tone: "amber" };
}

function p6FormatRemainShort(expiresAt?: string): string {
  if (!expiresAt) return "";
  const diffSec = Math.floor((Date.parse(expiresAt) - Date.now()) / 1000);
  if (!Number.isFinite(diffSec)) return "";
  if (diffSec <= 0) return "即将过期";
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return m > 0 ? `剩余 ${m}分${s}秒` : `剩余 ${s}秒`;
}

function createP6ApprovalGate(host: { React: HostReact67; jsx: HostJsx67; jsxs: HostJsx67; Fragment: unknown }) {
  const { React, jsx, jsxs } = host;

  function useP6ApprovalController(onToast: (msg: string) => void) {
    const [pending, setPending] = React.useState<P6PendingApproval[]>([]);
    const [drawerOpen, setDrawerOpen] = React.useState(false);
    const [decidingIds, setDecidingIds] = React.useState<string[]>([]);
    const [activeOpsCount, setActiveOpsCount] = React.useState(0);
    const [focusId, setFocusId] = React.useState<string>("");

    const seenIdsRef = React.useRef<Set<string>>(new Set());
    const refreshingRef = React.useRef(false);
    const dirtyRef = React.useRef(false);
    const activeOpsRef = React.useRef(0);
    const autoOpenSuppressedRef = React.useRef(false);

    const refresh = async () => {
      const bridge = p6Bridge();
      if (!bridge?.approvals?.list) return;
      dirtyRef.current = true;
      if (refreshingRef.current) return;
      refreshingRef.current = true;
      try {
        while (dirtyRef.current) {
          dirtyRef.current = false;
          const res = await bridge.approvals.list({ status: "pending", limit: 40 });
          const rows: P6PendingApproval[] = Array.isArray(res)
            ? res.filter((r: P6PendingApproval) => r && typeof r.id === "string" && r.status === "pending")
            : [];
          setPending(rows);

          let hasBrandNew = false;
          for (const row of rows) {
            if (!seenIdsRef.current.has(row.id)) {
              seenIdsRef.current.add(row.id);
              hasBrandNew = true;
            }
          }
          if (hasBrandNew && rows.length > 0 && !autoOpenSuppressedRef.current) {
            setDrawerOpen(true);
            setFocusId(rows[0].id);
          }
          if (rows.length === 0) {
            autoOpenSuppressedRef.current = false;
          }
        }
      } catch {
        // Ignore transient polling failures; keep last known pending list.
      } finally {
        refreshingRef.current = false;
      }
    };

    const enterActiveMode = () => {
      activeOpsRef.current += 1;
      autoOpenSuppressedRef.current = false;
      setActiveOpsCount(activeOpsRef.current);
      window.setTimeout(() => { void refresh(); }, 80);
      window.setTimeout(() => { void refresh(); }, 350);
    };

    const leaveActiveMode = () => {
      activeOpsRef.current = Math.max(0, activeOpsRef.current - 1);
      setActiveOpsCount(activeOpsRef.current);
      void refresh();
    };

    const decide = async (approvalId: string, decision: "approve" | "reject", reason?: string) => {
      const bridge = p6Bridge();
      if (!bridge?.approvals?.decide) return;
      if (decidingIds.includes(approvalId)) return;
      setDecidingIds((prev) => [...prev, approvalId]);
      try {
        const res = await bridge.approvals.decide({
          approvalId,
          decision,
          ...(reason ? { reason } : {})
        });
        if (res && res.ok === false) {
          onToast(String(res.message || "审批处理未生效"));
        } else {
          onToast(String(res?.message || (decision === "approve" ? "已批准执行" : "已拒绝本次请求")));
        }
      } catch (err) {
        onToast(`审批操作失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setDecidingIds((prev) => prev.filter((id) => id !== approvalId));
        await refresh();
        window.setTimeout(() => { void refresh(); }, 250);
      }
    };

    React.useEffect(() => {
      void refresh();
      const bridge = p6Bridge();
      const unsub = bridge?.onRunEvent?.((evt: Record<string, any>) => {
        const t = String(evt?.eventType || evt?.type || "");
        if (t.includes("approval")) {
          void refresh();
        }
      });
      const onFocus = () => { void refresh(); };
      window.addEventListener("focus", onFocus);
      return () => {
        try { unsub?.(); } catch {}
        window.removeEventListener("focus", onFocus);
      };
    }, []);

    React.useEffect(() => {
      const fast = activeOpsCount > 0 || pending.length > 0 || drawerOpen;
      const ms = fast ? 1000 : 4500;
      const timer = window.setInterval(() => {
        if (!document.hidden) void refresh();
      }, ms);
      return () => window.clearInterval(timer);
    }, [activeOpsCount, pending.length, drawerOpen]);

    return {
      pending,
      drawerOpen,
      decidingIds,
      focusId,
      openDrawer: (targetId?: string) => {
        autoOpenSuppressedRef.current = false;
        if (targetId) setFocusId(targetId);
        setDrawerOpen(true);
        void refresh();
      },
      closeDrawer: () => {
        autoOpenSuppressedRef.current = true;
        setDrawerOpen(false);
      },
      refresh,
      decide,
      enterActiveMode,
      leaveActiveMode
    };
  }

  function P6ApprovalPill(props: {
    count: number;
    hasHighRisk: boolean;
    onClick: () => void;
  }): HostElement67 {
    const active = props.count > 0;
    return jsxs("button", {
      type: "button",
      className: `p6-approval-pill ${active ? "is-pending" : ""} ${props.hasHighRisk ? "is-high" : ""}`,
      onClick: props.onClick,
      "data-testid": "p6-approval-pill",
      title: active ? `有 ${props.count} 项待审批操作，点击打开审阅抽屉` : "当前无待审批阻塞项",
      children: [
        jsx("span", { className: `p6-dot ${active ? "p6-dot--warn" : "p6-dot--live"}` }),
        jsx("span", {
          className: "p6-num",
          children: active ? `待审批 (${props.count})` : "审批畅通"
        })
      ]
    });
  }

  function P6ApprovalDrawer(props: {
    open: boolean;
    pending: P6PendingApproval[];
    decidingIds: string[];
    focusId: string;
    onClose: () => void;
    onRefresh: () => void;
    onDecide: (approvalId: string, decision: "approve" | "reject", reason?: string) => void;
  }): HostElement67 | null {
    const [expandedIds, setExpandedIds] = React.useState<string[]>([]);
    if (!props.open) return null;

    const toggleExpand = (id: string) => {
      setExpandedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    };

    return jsx("div", {
      className: "p6-approval-overlay",
      role: "dialog",
      "aria-label": "统一安全审批门禁",
      "data-testid": "p6-approval-drawer",
      children: jsxs("aside", {
        className: "p6-approval-drawer",
        children: [
          jsxs("div", {
            className: "p6-approval-drawer__head",
            children: [
              jsxs("div", {
                className: "p6-card__title",
                children: [
                  jsx("span", { className: "p6-seal", children: "批" }),
                  jsxs("span", {
                    children: [
                      "统一审批门禁",
                      props.pending.length > 0 ? ` · ${props.pending.length} 项待确认` : ""
                    ]
                  })
                ]
              }),
              jsxs("div", {
                style: { display: "flex", gap: 6 },
                children: [
                  jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: props.onRefresh, children: "刷新" }),
                  jsx("button", { type: "button", className: "p6-btn p6-btn--xs", onClick: props.onClose, children: "收起" })
                ]
              })
            ]
          }),

          jsx("div", {
            className: "p6-approval-drawer__sub",
            children: "所有舰队启动、Git Worktree 创建、文件改动、异源审阅与主分支合并均由本机单次审批放行，无全局盲批。"
          }),

          jsx("div", {
            className: "p6-approval-drawer__body",
            children: props.pending.length === 0 ? jsxs("div", {
              className: "p6-approval-empty",
              children: [
                jsx("div", { style: { fontSize: 14, fontWeight: 600, color: "var(--p6-ink)", marginBottom: 4 }, children: "当前无待审批请求" }),
                jsx("div", { style: { fontSize: 12, color: "var(--p6-muted)" }, children: "当 Orca 舰队启动、创建 Worktree、调用工具或合并代码时，审批卡会实时浮现于此。" })
              ]
            }) : props.pending.map((item) => {
              const toolName = item.payload?.toolName || item.actionType || "tool.execute";
              const meta = p6ApprovalToolLabel(toolName, item.actionType);
              const busy = props.decidingIds.includes(item.id);
              const expanded = expandedIds.includes(item.id) || props.pending.length <= 2;
              const isFocused = item.id === props.focusId;
              const remain = p6FormatRemainShort(item.expiresAt);
              return jsxs("article", {
                className: `p6-approval-card ${isFocused ? "is-focused" : ""} p6-approval-card--${meta.tone}`,
                "data-approval-id": item.id,
                children: [
                  jsxs("div", {
                    className: "p6-approval-card__top",
                    children: [
                      jsx("span", { className: `p6-approval-badge p6-approval-badge--${meta.tone}`, children: meta.badge }),
                      jsx("span", { className: "p6-num", style: { fontSize: 11, color: "var(--p6-muted)" }, children: remain || toolName })
                    ]
                  }),
                  jsx("div", {
                    className: "p6-approval-card__title",
                    children: item.payload?.requesterLabel || toolName
                  }),
                  item.targetDisplay ? jsxs("div", {
                    className: "p6-approval-card__target",
                    children: [
                      jsx("span", { className: "p6-approval-kv", children: "目标" }),
                      jsx("code", { className: "p6-num", children: item.targetDisplay })
                    ]
                  }) : null,
                  item.payload?.riskNotice ? jsx("div", {
                    className: "p6-approval-card__risk",
                    children: item.payload.riskNotice
                  }) : null,
                  item.payload?.previewSnippet ? jsxs("div", {
                    style: { display: "flex", flexDirection: "column", gap: 4 },
                    children: [
                      jsx("button", {
                        type: "button",
                        className: "p6-btn p6-btn--xs p6-btn--ghost",
                        style: { alignSelf: "flex-start" },
                        onClick: () => toggleExpand(item.id),
                        children: expanded ? "收起请求详情" : "查看请求详情"
                      }),
                      expanded ? jsx("pre", {
                        className: "p6-approval-pre p6-num",
                        children: item.payload.previewSnippet
                      }) : null
                    ]
                  }) : null,
                  jsxs("div", {
                    className: "p6-approval-card__actions",
                    children: [
                      jsx("button", {
                        type: "button",
                        className: "p6-btn p6-btn--sm",
                        style: { color: "var(--p6-vermilion)", borderColor: "rgba(196,77,60,0.34)" },
                        disabled: busy,
                        "data-action": "reject",
                        onClick: () => props.onDecide(item.id, "reject", "用户在驾驶舱审批门禁拒绝"),
                        children: busy ? "处理中…" : "拒绝本次"
                      }),
                      jsx("button", {
                        type: "button",
                        className: "p6-btn p6-btn--sm p6-btn--primary",
                        disabled: busy,
                        "data-action": "approve",
                        onClick: () => props.onDecide(item.id, "approve"),
                        children: busy ? "放行中…" : "批准执行"
                      })
                    ]
                  })
                ]
              }, item.id);
            })
          })
        ]
      })
    });
  }

  return { useP6ApprovalController, P6ApprovalPill, P6ApprovalDrawer };
}
