'use strict'
module.exports=hook=>{
 // An unconfigured preview is never upgraded to a live route on a poll,
 // on credential refresh or by the same-site credential fallback.
 const resolve='function p6ResolveChannel(selected, channels, agents) {'
 hook(resolve,resolve+'\n    if (selected?.previewOnly) return selected;')
 const route='const route = selectedChannel;\n            if (mustHandoff)'
 hook(route,'const route = selectedChannel;\n            if(route.previewOnly){showToast("仅预选模型，配置密钥后请重新选择可用通道");openModal("key",route.siteId||"");return;}\n            if (mustHandoff)')
 // Loading a conversation is not an edit. The effective policy below
 // drives both the controls and the original send/create-conversation IPC.
 hook('setReasoningEffort(found.reasoningEffort || "xhigh");','loadEffort(found.reasoningEffort || "xhigh");')
 hook('setContextBudgetK(found.contextBudgetK || 1000);','loadBudget(found.contextBudgetK || 1000);')
 const after='const priorConversation=conversations.find(c=>c.id===activeConvId);'
 hook(after,after+`
        const [composerPrefs]=React.useState(()=>PatterHome.createComposer());
        const [prefVersion,bumpPrefs]=React.useReducer(v=>v+1,0);
        const composer=React.useMemo(()=>composerPrefs.resolve({
          id:activeConvId,workspace:workspacePath,channel:selectedChannel,record:priorConversation,
          effort:loadedEffort,budget:loadedBudget
        }),[composerPrefs,prefVersion,activeConvId,workspacePath,priorConversation,loadedEffort,loadedBudget,
           selectedChannel.id,selectedChannel.model,selectedChannel.keyId,selectedChannel.workerKind]);
        const reasoningEffort=composer.effort,contextBudgetK=composer.budget;
        const saveComposer=(field,v)=>{
            if(runRef.current||activeConvRef.current!==(activeConvId||""))return;
            if(!composer.save(field,v))showToast("当前配置仅在此窗口有效");
            if(!activeConvId)touched.current[field]=true;
            bumpPrefs();
        };
        React.useLayoutEffect(()=>{
            if(!composerPrefs.hydrate(activeConvId,workspacePath))showToast("当前配置仅在此窗口有效");
        },[composerPrefs,activeConvId,workspacePath]);
        const setReasoningEffort=v=>saveComposer("effort",v);
        const setContextBudgetK=v=>saveComposer("budget",v);`)
}
