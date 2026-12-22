'use strict'
// Keep all IPC and native state owned by the original application.
module.exports=hook=>{
 hook('const HomePlan=PatterHome.create(host.React);','const HomePlan=PatterHome.create(host.React), {Studio}=PatterHome.createStudio(host.React);')
 hook('const [activeTab, setActiveTab] = React.useState("cockpit");', String.raw`const [activeTab, setActiveTab] = React.useState("cockpit");
        const [studioEnabled,setStudioEnabled]=React.useState(()=>PatterHome.read("mode","studio")==="studio");
        const [studioNight,setStudioNight]=React.useState(()=>PatterHome.read("theme","day")==="night");
        const [studioPlan,setStudioPlan]=React.useState(null);
        const [studioStage,setStudioStage]=React.useState("compose");
        const studioMode=use=>{PatterHome.persist("mode",use?"studio":"classic");setStudioEnabled(use);setStudioStage("compose");if(use)backToLingshu()};
        const studioTheme=()=>{PatterHome.persist("theme",studioNight?"day":"night");setStudioNight(!studioNight)};
        const studioPick=async()=>{
            if(runRef.current)return;
            try{
                const picked=await p6Bridge()?.workspace?.pickFolder?.();
                const root=picked?.rootPath||picked?.path;
                if(root){setWorkspacePath(String(root));if(root!==workspacePath){setStudioPlan(null);setStudioStage("compose")}}
            }catch(e){showToast(p6StatusText(e))}
        };`)
 hook('const dockTabs = [',String.raw`const studioSurface=studioEnabled&&activeTab==="cockpit"&&!isReading;
        const studioPanel=studioSurface?jsx(Studio,{
          draft,setDraft,repo:workspacePath,session:activeConvId,getReply:()=>messages.findLast(m=>m.sender==='assistant'&&!m.streaming)?.content||'',channel:selectedChannel,source:p6SourceText(selectedChannel),expanded:Boolean(channelAnchor),
          disabled:streaming||busyAction,streaming,ready:!!(dataReady&&activeConvId),plan:studioPlan,setPlan:setStudioPlan,stage:studioStage,setStage:setStudioStage,
          night:studioNight,toggleTheme:studioTheme,newTask:handleNewTask,pick:studioPick,history:openTasks,navigate,
          legacy:()=>studioMode(false),approvals:()=>approvalCtrl.openDrawer(),pending:approvalCtrl.pending.length,
          effort:reasoningEffort,setEffort:setReasoningEffort,budget:contextBudgetK,setBudget:setContextBudgetK,
          toggleChannel:toggleChannels,send:handleSend,abort:handleAbort,error:streamError,
          transfer:rows=>handleJumpToFleet(draft,"split",undefined,rows)
        }):null;
        const dockTabs = [`)
 hook('"data-tab": activeTab,','"data-tab": activeTab, "data-studio": studioSurface?"active":"off", "data-studio-skin":studioEnabled?(studioNight?"night":"day"):"classic",')
 hook('div("p6-titlebar-drag", el("span", "", `Patter · 淅语   /   规划预览版   ·   独立数据`)),','studioSurface?studioPanel:div("p6-titlebar-drag",el("span","","Patter · 淅语 8.6.0-local.2   /   便携版")),')
 hook('jsx(P621Rain, {','studioSurface?null:jsx(P621Rain, {')
 hook('jsx(P621Sky, { sky: skyState, nebula: nebulaOn })','studioSurface?null:jsx(P621Sky, { sky: skyState, nebula: nebulaOn })')
 hook('jsx(P6ConduitCanvas, {','studioSurface?null:jsx(P6ConduitCanvas, {')
 hook('el("header", "p6-header", [','studioSurface?null:el("header", "p6-header", [')
 hook('div("p6-header__actions", [','div("p6-header__actions", [btn("工作室",()=>studioMode(true),"p6-btn--sm",false,{"data-testid":"studio-return"}),')
 hook('el("main", "p6-main p6-view-enter", [','studioSurface?null:el("main", "p6-main p6-view-enter", [')
 hook('props.dockPanel,','studioSurface?null:props.dockPanel,')
 hook('el("footer", "p6-dock-wrap", [','studioSurface?null:el("footer", "p6-dock-wrap", [')
 hook('function createP6OrcaFleetView(host) {','function createP6OrcaFleetView(host) { const {StudioReview}=PatterHome.createStudio(host.React);')
 hook('prefill: fleetPrefill,',`prefill: fleetPrefill,studio:studioEnabled,studioNight,studioTheme,
                    onStudioReturn:(root,rows,step)=>{
                        setWorkspacePath(root);
                        setStudioPlan(s=>s&&({...s,repo:root,rows:s.rows.map(r=>{
                          const active=rows.find(row=>row.id===r.id);
                          return active?{...r,engine:active.engine,channelId:active.channelId}:r;
                        })}));
                        setStudioStage(step===0?"compose":"plan");backToLingshu();
                    },`)
 hook('initialRows: planRows,','initialRows: planRows,studio:props.studio,studioNight:props.studioNight,studioTheme:props.studioTheme,onStudioReturn:props.onStudioReturn,')
 hook('const choice=r.engine==="native" ? initialChoice : p6FleetModelChoices(r.engine, props.channels, props.modelOptions)[0];',`const choices=p6FleetModelChoices(r.engine,props.channels,props.modelOptions);
            const choice=(r.channelId&&choices.find(o=>o.id===r.channelId))||(r.engine==="native" ? initialChoice : choices[0]);`)
 const backdrop='return jsx("div", {\n            className: "p6-modal-backdrop",\n            onMouseDown: e =>'
 hook(backdrop,`if(props.studio&&props.initialRows) return jsx(StudioReview,{
            night:props.studioNight,theme:props.studioTheme,modalRef,reviewKeys,rows:activeRows,goal,repoRoot,
            setRepoRoot:value=>{setErrText("");setRepoRoot(value)},pickRepo,busy,errText,submit,shareResults,setShareResults,
            blockReason,codex,claude,changeEngine:(row,engine)=>changeEngine(row,engine,false),
            choices:row=>p6FleetModelChoices(row.engine,props.channels,props.modelOptions),
            choose:(r,o)=>{if(o)patchRow(r.uid,{channelId:o.id, modelId:o.modelId||""},false)},
            back:step=>{if(!busy){props.onClose();props.onStudioReturn(repoRoot.trim(),activeRows,step)}}
        });
        `+backdrop)
 // Persist only a pending marker. If the process exits before the result,
 // startup warns the operator and has no code path to repeat the request.
 hook('submitting.current = true;',`let receipt=null;
            submitting.current = true;`)
 hook('await props.onLaunch({ goal: cleanGoal,',`if(props.studio && props.initialRows){
                    const state=await window.patter.studioDesk({domain:'review',action:'begin'});
                    if(!state?.ok)throw Error(state?.error||'无法记录审批状态，请检查本机资料');
                    receipt=state.data.id;
                }
                await props.onLaunch({ goal: cleanGoal,`)
 hook('submitting.current = false;',`if(receipt){
                    await window.patter.studioDesk({domain:'review',action:'finish',id:receipt}).catch(()=>{});
                }
                submitting.current = false;`)
}
