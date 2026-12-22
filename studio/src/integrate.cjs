const esbuild=require('esbuild')
module.exports=function integrate(text,once){
 const code=esbuild.buildSync({entryPoints:['src/HomePlan.jsx'],tsconfigRaw:{compilerOptions:{alwaysStrict:false}},bundle:true,write:false,format:'iife',globalName:'PatterHome',target:'chrome130'}).outputFiles[0].text
 const hook=(find,replacement)=>{text=once(text,find,replacement)}
 const factory='function createP6SuzhouCockpit(host) {'
 hook(factory,code+'\n'+factory+'\n    const HomePlan=PatterHome.create(host.React);')
 hook('btn("+ 新简", handleNewTask, "p6-btn--xs", streaming)',`div("pt-plan-buttons", [
      jsx(HomePlan, {draft,state:savedPlan,setState:setSavedPlan,repo:workspacePath,session:activeConvId,disabled:streaming||busyAction,
        transfer:rows=>handleJumpToFleet(draft,"split",undefined,rows)}),
      btn("+ 新简", handleNewTask, "p6-btn--xs", streaming)
    ])`)
 hook('const handleJumpToFleet = (goalText, mode = "split", channelId) => {','const handleJumpToFleet = (goalText, mode = "split", channelId, planRows) => {')
 hook('goal: goalText.trim(),','goal: goalText.trim(), planRows,')
 hook('const [launcherOpen, setLauncherOpen] = React.useState(false);',`const [launcherOpen, setLauncherOpen] = React.useState(false);
        const [planRows,setPlanRows] = React.useState(null);`)
 hook('setLauncherChannelId(prefill.channelId || "");','setPlanRows(prefill.planRows || null); setLauncherChannelId(prefill.channelId || "");')
 hook('setLauncherGoal(goal);','setPlanRows(null); setLauncherGoal(goal);')
 hook('initialChannelId: launcherChannelId,','initialChannelId: launcherChannelId, initialRows: planRows,')
 hook('onClose: () => setLauncherOpen(false),','onClose: () => { setLauncherOpen(false); setPlanRows(null); },')
 hook('const [splitRows, setSplitRows] = React.useState([',`const [splitRows, setSplitRows] = React.useState(()=>props.initialRows?.length ? props.initialRows.map(r=>{
            const choice=r.engine==="native" ? initialChoice : p6FleetModelChoices(r.engine, props.channels, props.modelOptions)[0];
            return {...makeDraft(r.id,r.title,r.prompt,choice),engine:r.engine,dependsOn:[...r.dependsOn]};
        }) : [`)
 hook('title("舰", "拉起 Orca 多智能体舰队 · 隔离 Git Worktree 并行调度")','title("舰", props.initialRows ? "复核首页计划 · 尚未启动" : "拉起 Orca 多智能体舰队 · 隔离 Git Worktree 并行调度")')
 // Both picker clients in beta.2 use path, but the service returns rootPath.
 const picker='const picked = await p6Bridge()?.workspace?.pickFolder?.();'
 if(text.split(picker).length!==3)throw Error('Expected two workspace pickers')
 text=text.replaceAll(picker,'const choice = await p6Bridge()?.workspace?.pickFolder?.(); const picked = choice && { path:choice.rootPath || choice.path };')
 hook('曲水流觞 · 有效输入 ','有效输入 ')
 hook(' / 额度水位（总额见司库页）',' · 额度水位')
 hook('Patter · 淅语 v${appVersion} — 天青听雨 · 玉兆灵枢','Patter · 淅语   /   规划预览版   ·   独立数据')
 hook('落笔起意，派发任务——Enter 派发，Shift+Enter 换行…','输入任务目标，点「先规划」预览分工。Enter 直接派发，Shift+Enter 换行。')
 hook('input(row.prompt, (value) => patchRow(row.uid, { prompt: value }, false), "该 Worker 专属分工说明…", { disabled: busy })','area(row.prompt, (value) => patchRow(row.uid, { prompt: value }, false), "该 Worker 专属分工说明…", 3, { disabled: busy, "aria-label": row.title + "分工说明" })')
 hook('const [fleetPrefill, setFleetPrefill] = React.useState(null);',`const [fleetPrefill, setFleetPrefill] = React.useState(null);
        const [savedPlan,setSavedPlan]=React.useState(null);`)
 hook('function P6FleetLaunchModal(props) {',`function P6FleetLaunchModal(props) {
        const modalRef=React.useRef(null);
        React.useLayoutEffect(()=>{
            const before=document.activeElement;
            modalRef.current?.querySelector('button:not(:disabled)')?.focus({preventScroll:true});
            return ()=> {
                if(before && before!==document.body && before.isConnected) before.focus({preventScroll:true});
                else document.querySelector('.p6-dock__tab.is-active')?.focus({preventScroll:true});
            };
        },[]);
        const reviewKeys=e=>{
            if(document.querySelector('.p6-approval-drawer')||e.nativeEvent?.isComposing)return;
            if(e.key==='Escape'&&!busy){e.preventDefault();e.stopPropagation();props.onClose();return}
            if(e.key!=='Tab')return;
            const items=[...modalRef.current.querySelectorAll('button,input,select,textarea,[tabindex]')].filter(el=>!el.disabled&&el.tabIndex>=0&&el.getClientRects().length);
            if(items.length && document.activeElement===(e.shiftKey?items[0]:items.at(-1))){
                e.preventDefault(); (e.shiftKey?items.at(-1):items[0]).focus();
            }
        };`)
 hook('"data-testid": "p6-fleet-launch-modal"','"data-testid": "p6-fleet-launch-modal", ref:modalRef, onKeyDown:reviewKeys')
 // When reviewing a home plan an accidental click outside must not discard
 // unsaved work. Leave the quick launcher's dismissal behavior unchanged.
 hook('onClick: (e) => { if (e.target === e.currentTarget && !busy)',`onMouseDown: e => { if (props.initialRows && e.target === e.currentTarget) e.preventDefault(); },
            onClick: (e) => { if (!props.initialRows && e.target === e.currentTarget && !busy)`)
 hook('btn("取消", props.onClose, "p6-btn--sm", busy),\n                    btn(busy ? "等待审批放行中…"'.replaceAll('\\n','\n'),`el("span","pt-fleet-effect", blockReason || (mode==="split" && shareResults ? "将共享前置摘要与文件名 · 不自动合并" : "不共享前置摘要 · 启动后可能产生费用"), {role:blockReason?"alert":"status"}),
                    btn("取消", props.onClose, "p6-btn--sm", busy),
                    btn(busy ? "等待审批放行中…"`)
 hook('el("span", "p6-header__title", "青瓷听雨 · 玉兆灵枢")','el("span", "p6-header__title", "淅语 · Patter")')
 hook('jsx("strong", { style: { fontSize: 18 }, children: "生态 · 苏州" })','jsx("strong", { style: { fontSize: 16 }, children: "工作台概览" })')
hook('const missingNative = !callable.length && activeRows.some(row => row.engine === "native");',`const missingNative = !callable.length && activeRows.some(row => row.engine === "native");
        const blockReason = (props.initialRows && mode==="split" ? PatterHome.validatePlan(activeRows,goal,shareResults) : "")
            || (dependencyError ? "请检查循环或缺失的前置任务" : "")
            || (missingNative ? "缺少内置通道，请配置密钥或改用可用的本机 CLI" : "")
            || (activeRows.some(r=>{const a=r.engine==="codex_cli"?codex:r.engine==="claude_cli"?claude:null;return a && (!a.installed||a.enabled===false)}) ? "所选 CLI 未安装或已停用，请更换执行端" : "")
            || (!repoRoot.trim() ? "请先选择 Git 仓库" : "")
            || (!goal.trim() ? "请填写总目标" : "");`)
 hook('const submit = async () => {\n            if (submitting.current)','const submit = async () => {\n            if (blockReason || submitting.current)')
 hook('busy || dependencyError, { "data-testid": "p6-confirm-launch-fleet"','busy || Boolean(blockReason), { "data-testid": "p6-confirm-launch-fleet"')
 hook('pt621AgentElement("span", "pt-agent-count__text", `智能体 ${ready}/${agents.length}`)','pt621AgentElement("span", "pt-agent-count__text", `可调度 ${ready}/${agents.length}`)')
 hook('`${readyAgents.length}/${agents.length} READY`','`本机就绪 ${readyAgents.length}/${agents.length}`')

 // Loading an old conversation must not undo changes made while the
 // bootstrap IPC reply is in flight. Restore each untouched field separately.
 hook('const [reasoningEffort, setReasoningEffort] = React.useState("xhigh");',`const touched=React.useRef({});
        const [reasoningEffort, loadEffort] = React.useState("xhigh");
        const setReasoningEffort=v=>{touched.current.effort=true;loadEffort(v)};`)
 hook('const [contextBudgetK, setContextBudgetK] = React.useState(1000);',`const [contextBudgetK, loadBudget] = React.useState(1000);
        const setContextBudgetK=v=>{touched.current.budget=true;loadBudget(v)};`)
 hook('const [workspacePath, setWorkspacePath] = React.useState("");',`const [workspacePath, loadRoot] = React.useState("");
        const setWorkspacePath=v=>{touched.current.root=true;loadRoot(v)};`)
 hook('setReasoningEffort(first.reasoningEffort);','if (!touched.current.effort) loadEffort(first.reasoningEffort);')
 hook('setContextBudgetK(first.contextBudgetK);','if (!touched.current.budget) loadBudget(first.contextBudgetK);')
 hook('setWorkspacePath(first.workspacePath || "");','if (!touched.current.root) loadRoot(first.workspacePath || "");')
 require('./studio-hooks.cjs')(hook)
 return text
}
