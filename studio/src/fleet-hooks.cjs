'use strict'
// Reuse the host's actions, review gates and launch dialog in the shared workspace.
module.exports = (hook,replaceRange) => {
  // Board squads submit one ready subset at a time through the existing
  // platform approval dialog. Receipt metadata stays in the renderer.
  hook('onConsumePrefill: () => setFleetPrefill(null),',
       'onConsumePrefill: () => setFleetPrefill(null), onSquadReturn:()=>navigate("kanban"),')
  hook('setLauncherRepo(prefill.repoRoot || props.workspacePath || "");',
       'setLauncherRepo(prefill.planRows?.[0]?.reviewPrefs?.repoRoot ?? (prefill.planRows?.[0]?.squad?.repo || prefill.repoRoot || props.workspacePath || ""));')
  hook('onStudioReturn:props.onStudioReturn,',
       'onStudioReturn:planRows?.[0]?.squad ? props.onSquadReturn : props.onStudioReturn,')
  hook('const handleLaunchFleet = async (payload, hints) => {',
       'const handleLaunchFleet = async (payload, hints, confirmation) => {')
  hook('const res = await withApprovalOp(() => bridge.ecosystem.fleetLaunch(payload));\n            const fleetId = String(res?.fleetId || res?.session?.fleetId || "");',
       'const {fleetId,squadTicket}=await props.reviewFlow.submit({...confirmation,payload},{bridge,withApprovalOp});')
  hook('if (fleetId) {\n                for (const task of payload.tasks) {',
       'if (fleetId) {\n                if(squadTicket){try{ await PatterHome.squad.launched(squadTicket,fleetId,payload,patch=>bridge.tasks.update(patch));props.onRefreshAll?.(); }catch{props.onToast("已启动，请在舰队核对关联状态，勿重复提交");}}\n                for (const task of payload.tasks) {')
  const anchor='div("p6-fleet-routing-notice", ['
  hook('const blockReason = reviewIssue',`const budgetPanel=div("p6-fleet-routing-notice pt-work-budget", [
                  el("strong","","计划工时　"+planned+" / "+Math.round(minuteLimit)+" 分钟"),
                  teamPlan ? el("span","","全组预算 · 在看板调整") : jsxs("label",{children:["预算（小时） ",jsx("input",{type:"number",min:.25,max:960,step:.25,value:workLimit,placeholder:String(minuteLimit/60),disabled:busy,"data-testid":"fleet-hours",onChange:e=>setWorkLimit(e.target.value)})]}),
                  teamPlan ? null : jsxs("label",{children:["每人（分钟） ",jsx("input",{type:"number",min:1,max:57600,value:eachMinutes,disabled:busy,"data-testid":"fleet-minutes",onChange:e=>setEachMinutes(e.target.value)})]}),
                  el("small","","超额不能送审 · 仅估算，不自动停机")
                ]);
        const blockReason = reviewIssue`)
  hook(anchor,'budgetPanel, '+anchor)
  const reviewer = 'const { P6DiffReviewer } = createP6DiffReviewer(host);'
  hook(reviewer, reviewer + '\n    const Fleet = PatterHome.createFleet(host.React);')
  hook('const [splitLayout, setSplitLayout] = React.useState("2up");',
    'const [splitLayout, setSplitLayout] = React.useState("1up");')
  // One observer owns polling and cancels in-flight updates on unmount.
  replaceRange("const syncFleetAndHarness = async () => {","React.useEffect(() => {\n            const prefill = props.prefill;",`
        const monitor = React.useRef(null);
        const [fleetStale, setFleetStale] = React.useState(false);
        const syncFleetAndHarness = () => monitor.current?.refresh(true);
        React.useEffect(() => {
            mounted.current = true;
            const connection = Fleet.observe(bridge?.ecosystem, document, setSessions, setHarness, setFleetStale);
            monitor.current = connection;
            return () => {
                monitor.current = null;
                connection.close();
                mounted.current = false;
            };
        }, []);
        `)
  replaceRange('const renderRail = () => el("aside", "p6-card p6-orca-rail", [','const renderReport = (session) => {')
  replaceRange('const renderCenter = () => el("section", "p6-orca-center", [','const renderInspector = () => {')
  replaceRange('return el("aside", "p6-card p6-orca-inspector", [','inspectorTab === "diff" ? jsx(P6DiffReviewer, {')
  hook('inspectorTab === "diff" ? jsx(P6DiffReviewer, {','return jsx(P6DiffReviewer, {')
  replaceRange(': renderDesign()\n            ], { "aria-label": "审阅与设计预览栏" });','const renderHarness = () => {',';\n        };\n        ')
  hook('const files = worker ? p6ParseUnifiedDiff(worker.diffText, worker.changedFiles || []) : [];',
    'const files = React.useMemo(() => worker ? p6ParseUnifiedDiff(worker.diffText, worker.changedFiles || []) : [], [worker?.diffText,worker?.changedFiles]);')

  replaceRange('return div("p6-orca-root", [','launcherOpen ? jsx(P6FleetLaunchModal, {','const dialog = ')
  const endPage = '], { "data-testid": "p6-orca-fleet-page" });'
  hook(endPage, `;

        return jsx(Fleet, {
            sessions, activeSession, focusedWorker, runningCount, reviewCount, retrying, fleetStale,
            workerSource, splitLayout, setSplitLayout, subTab, setSubTab,
            renderHarness, renderReport, renderDesign, renderInspector, openQuickLauncher,
            workspace: props.workspacePath, workspaceSlot:props.workspaceSlot,
            onPlan: props.bridgePlan, onConfig: props.bridgeConfig, onBoard: props.onSquadReturn,
            approvals: props.pendingApprovalCount, openApprovals: props.onOpenApprovals,
            retry: handleRetry, abort: handleAbortFleet, refresh: () => monitor.current?.refresh(),
            select: (session,worker) => {
                setSelectedFleetId(session.fleetId);
                setFocusedWorkerId(worker?.workerId || "");
            },
            configure: worker => pt621FleetConfigureButton(worker, { agents: props.agents, channels }),
            status: worker => p6WorkerStatusMeta(worker.status, worker.reviewStatus),
            engine: p6EngineName, repoBase: p6RepoBase, time: p6ShortTime, statusText: p6StatusText,
            dialog
        });`)
}
