'use strict'
// Keep original submit, task/order validation, explicit decisions and one-shot IPC.
module.exports=hook=>{
 hook('callable: agent.installed,\n        hint: agent.installed ? "零中转消耗" : "未安装"','callable: agent.installed && agent.enabled !== false,\n        hint: agent.installed ? agent.enabled===false ? "已停用" : "本机 CLI 可联网计费" : "未安装"')
 hook('callable: channel.callable && agent.installed,','callable: channel.callable && agent.installed && agent.enabled !== false,')
 const create='PatterHome.createOperations(host.React,PatterHome.BridgeIcon(host.React))'
 hook('initialGoal: launcherGoal,','initialGoal: launcherGoal,onOpenApprovals:props.onOpenApprovals,')
 hook('night:props.studioNight,theme:props.studioTheme,modalRef,reviewKeys,rows:activeRows,goal,repoRoot,','night:props.studioNight,theme:props.studioTheme,modalRef,reviewKeys,rows:activeRows,goal,repoRoot,onOpenApprovals:props.onOpenApprovals,')
 const fleet='function createP6OrcaFleetView(host) {'
 hook(fleet,fleet+' const {Launch}='+create+';')
 const gate='function createP6ApprovalGate(host) {'
 hook(gate,gate+' const {Approvals}='+create+';')
 const backdrop='return jsx("div", {\n            className: "p6-modal-backdrop",\n            onMouseDown: e =>'
 hook(backdrop,`return jsx(Launch,{
            night:props.studioNight,onOpenApprovals:props.onOpenApprovals,modalRef,mode,setMode,splitRows,raceRows,racePrompt,setRacePrompt,
            budgetPanel,codex,claude,workerCount,errText,setErrText,busy,blockReason,goal,setGoal,repoRoot,setRepoRoot,pickRepo,
            failover:props.analytics?.settings?.autoRelayFailover,stages,dependencyError,shareResults,setShareResults,
            choices:row=>p6FleetModelChoices(row.engine,props.channels,props.modelOptions),
            previousRows,undo:()=>{setSplitRows(previousRows);setPreviousRows(null)},applyTemplate,changeEngine,
            patchRow,removeRow,addSplitRow,submit,onClose:props.onClose
        });
        `+backdrop)
 hook('jsx(P6ApprovalDrawer, {','jsx(P6ApprovalDrawer, {night:studioNight,')
 const overlay='return jsx("div", {\n            className: "p6-approval-overlay",'
 hook(overlay,'return jsx(Approvals,{...props,label:p6ApprovalToolLabel,remaining:p6FormatRemainShort});\n        '+overlay)
 // Carry the exact group through the picker, never silently broaden a stale selection.
 const site='const [modalSiteId, setModalSiteId] = React.useState("");'
 hook(site,site+'\n        const [modalGroupId,setModalGroupId]=React.useState("");')
 hook('const openModal = (mode, siteId = "") => {','const openModal = (mode, siteId = "", groupId = "") => {setModalGroupId(groupId||"");')
 hook('onAddKey: (siteId) => openModal("key", siteId)','onAddKey: (siteId,groupId) => openModal("key", siteId, groupId)')
 hook('initialSiteId: modalSiteId,','initialSiteId: modalSiteId,initialGroupId:modalGroupId,')
 hook('setTargetGroupId("");\n            setErr("");\n        }, [props.mode, props.initialSiteId]);',
      'setTargetGroupId(props.initialGroupId||"");\n            setErr("");\n        }, [props.mode, props.initialSiteId,props.initialGroupId]);')
}
