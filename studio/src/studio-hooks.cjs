'use strict'
// Keep all IPC and native state owned by the original application.
module.exports=hook=>{
 hook('function createP6SuzhouCockpit(host) {','function createP6SuzhouCockpit(host) { const {Studio}=PatterHome.createStudio(host.React),Bridge=PatterHome.createBridge(host.React,(text,streaming)=>renderMarkdown(host,text,{streaming}));')
 hook('const [activeTab, setActiveTab] = React.useState("cockpit");', String.raw`const [activeTab, setActiveTab] = React.useState("cockpit");
        const [bridgeGroup,setBridgeGroup]=React.useState("general");
        const workspaceSlot=React.useRef({});
        const [studioShortcut,setStudioShortcut]=React.useState("");
        const [bridgeDesk,setBridgeDesk]=React.useState(false);
        const [bridgeReduced,setBridgeReduced]=React.useState(()=>PatterHome.read("motion","normal")==="reduced");
        const [studioNight,setStudioNight]=React.useState(()=>PatterHome.read("theme","day")==="night");
        const [studioPlan,setStudioPlan]=React.useState(null);
        const [reviewFlow]=React.useState(()=>PatterHome.review.createReviewFlow({
            receipts:PatterHome.review.createReviewReceipts(p6Bridge()),
            launch:(payload,{bridge,withApprovalOp})=>withApprovalOp(()=>bridge.ecosystem.fleetLaunch(payload))
        }));
        const [studioStage,setStudioStage]=React.useState("compose");
        const returnHome=()=>{setBridgeDesk(false);backToLingshu()};
        const bridgeOpen=()=>{setBridgeDesk(true);navigate("cockpit")};
        const studioTheme=()=>{
            const saved=PatterHome.persist("theme",studioNight?"day":"night");
            setStudioNight(!studioNight);return saved
        };
        const bridgeMotion=()=>{
            const saved=PatterHome.persist("motion",bridgeReduced?"normal":"reduced");
            setBridgeReduced(!bridgeReduced);return saved
        };
        const studioPick=async()=>{
            if(runRef.current)return;
            try{
                const picked=await p6Bridge()?.workspace?.pickFolder?.();
                const root=picked?.rootPath||picked?.path;
                if(root){setWorkspacePath(String(root));if(root!==workspacePath){setStudioPlan(null);setStudioStage("compose")}}
            }catch(e){showToast(p6StatusText(e))}
        };`)
 hook('const dockTabs = [',String.raw`const secondary={kanban:"board",treasury:"quota",skills:"agents"}[activeTab];
        const bridgeRoute=secondary?secondary:activeTab==="ops"?(settingsOpen?"settings":"fleet"):activeTab==="cockpit"&&(bridgeDesk||isReading)?"cockpit":"";
        const studioSurface=!bridgeRoute;
        PatterHome.useDesktopActions(React,{home:returnHome,settings:group=>navigate("ops",true,group),notice:showToast});
        const studioShared={workspaceSlot,
          messages,channelStatusSource:m=>messageSources.current.get(m.conversationId+":"+m.id),
          notice:showToast,agentScan,channels,sites,analytics,choose:c=>{if(runRef.current)return false;chooseChannel(c);return true},configureSite:id=>openModal("key",id),refreshData:loadAllData,syncSite:handleSyncSite,
          draft,setDraft,repo:workspacePath,session:activeConvId,getReply:()=>messages.findLast(m=>m.sender==='assistant'&&!m.streaming)?.content||'',channel:selectedChannel,source:p6SourceText(selectedChannel),expanded:Boolean(channelAnchor),
          disabled:streaming||busyAction,streaming,ready:dataReady,plan:studioPlan,setPlan:setStudioPlan,stage:studioStage,setStage:setStudioStage,
          night:studioNight,toggleTheme:studioTheme,newTask:handleNewTask,pick:studioPick,history:openTasks,navigate,
          cockpit:bridgeOpen,shortcut:studioShortcut,consume:()=>setStudioShortcut(""),approvals:()=>approvalCtrl.openDrawer(),pending:approvalCtrl.pending.length,
          composer,effort:reasoningEffort,setEffort:setReasoningEffort,budget:contextBudgetK,setBudget:setContextBudgetK,
          toggleChannel:toggleChannels,send:handleSend,abort:handleAbort,error:streamError,
          transfer:rows=>handleJumpToFleet(draft,"split",undefined,rows)
        };
        const studioPanel=studioSurface?jsx(Studio,{...studioShared,recovery:reviewFlow.recovery,conversations,selectConv:handleSelectConv,Nav:Bridge.Rail}):null;
        const wrapPage=children=>!bridgeRoute?children:jsx(Bridge,{
            ...studioShared,route:bridgeRoute,reduced:bridgeReduced,home:()=>returnHome(),cockpit:bridgeOpen,
            sheet:id=>{setStudioStage("compose");setStudioShortcut(id);returnHome()},children,messages,channelStatus,selectedState,activeConv,conversations,
            describe:m=>p6SourceText(p6DescribeSource(m,channels,messageSources.current.get(m.conversationId+":"+m.id))),
            selectConv:handleSelectConv,notice:showToast,copy:()=>p6Bridge()?.chat?.exportMarkdown?.(activeConvId),
            configure:()=>openModal("key",activeSite?.id||""),keyError:!selectedChannel.local&&keyError
        });
        const dockTabs = [`)
 hook('"data-tab": activeTab,','"data-tab": activeTab, "data-studio": "active","data-bridge":bridgeRoute||undefined,"data-reduced":bridgeReduced?"yes":"no", "data-studio-skin":studioNight?"night":"day",')
 hook('function createP6OrcaFleetView(host) {','function createP6OrcaFleetView(host) { const {StudioReview}=PatterHome.createStudio(host.React);')
 hook('prefill: fleetPrefill,',`prefill: fleetPrefill,workspaceSlot,reviewFlow,studio:true,studioNight,studioTheme,
                    bridgePlan:()=>returnHome(),bridgeConfig:group=>navigate("ops",true,group),
                    onStudioReturn:(reviewPrefs,rows,step)=>{
                        setStudioPlan(s=>s&&({...s,reviewPrefs,rows:s.rows.map(r=>{
                          const active=rows.find(row=>row.id===r.id);
                          return active?{...r,engine:active.engine,channelId:active.channelId,modelId:active.modelId}:r;
                        })}));
                        setStudioStage(step===0?"compose":"plan");backToLingshu();
                    },`)
 hook('initialRows: planRows,','initialRows: planRows,studio:props.studio,studioNight:props.studioNight,studioTheme:props.studioTheme,onStudioReturn:props.onStudioReturn,')
 hook('const choice=r.engine==="native" ? initialChoice : p6FleetModelChoices(r.engine, props.channels, props.modelOptions)[0];',`const choices=p6FleetModelChoices(r.engine,props.channels,props.modelOptions);
            const choice=r.channelId ? {id:r.channelId,modelId:r.modelId??choices.find(o=>o.id===r.channelId)?.modelId} : (r.engine==="native" ? initialChoice : choices[0]);`)
 const backdrop='return jsx("div", {\n            className: "p6-modal-backdrop",\n            onMouseDown: e =>'
 hook(backdrop,`if(props.studio&&props.initialRows) return jsx(StudioReview,{
            budgetPanel,night:props.studioNight,theme:props.studioTheme,modalRef,reviewKeys,rows:activeRows,goal,repoRoot,
            setRepoRoot:value=>{setErrText("");setRepoRoot(value)},pickRepo,busy,errText,submit,shareResults,setShareResults,
            blockReason,codex,claude,changeEngine:(row,engine)=>changeEngine(row,engine,false),
            choices:row=>p6FleetModelChoices(row.engine,props.channels,props.modelOptions),
            choose:(r,o)=>{if(o)patchRow(r.uid,{channelId:o.id, modelId:o.modelId||""},false)},
            back:step=>{if(!busy){props.onClose();props.onStudioReturn({repoRoot:repoRoot.trim(),workLimit,eachMinutes},activeRows,step)}}
        });
        `+backdrop)
 // This is the original explicit submit action after model, engine, repo
 // and dependency checks. The host keeps review metadata out of the IPC payload.
 hook('shareResults: mode === "split" && shareResults, tasks }, hints);',
      'shareResults: mode === "split" && shareResults, tasks }, hints, {review:reviewInput,confirmed:true});')
}
