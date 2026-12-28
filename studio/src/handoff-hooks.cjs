'use strict'
// The booking is one-use, server-side, and distinct from CHAT_SEND. Install
// the destination before starting transport so the first delta can be rendered.
module.exports=hook=>{
 hook('const [agents, setAgents] = React.useState([]);','const [agents, setAgents] = React.useState([]);\n        const [agentScan,setAgentScan] = React.useState("pending");')
 hook('if (rawAgents)\n                setAgents(normalizedAgents);','if (startup!==true) { setAgentScan(rawAgents?.length?"ready":"failed"); if(rawAgents?.length)setAgents(normalizedAgents); }')
 hook('skills,\n                    agents,\n                    selectedChannel,','skills,\n                    agents,agentScan,\n                    selectedChannel,')
 hook('"data-tab": activeTab,','"data-catalog-scan":agentScan, "data-tab": activeTab,')
 // Restore projects and conversations immediately while external CLI detection runs.
 hook('const loadAllData = async () => {','const loadAllData = async (startup=false) => {')
 hook('p6Quiet(() => bridge.bootstrap?.()),','p6Quiet(() => PatterHome.startup.loadBootstrap(bridge,startup)),')
 hook('p6Quiet(() => bridge.externalAgents?.list?.()),','startup===true ? null : p6Quiet(() => bridge.externalAgents?.list?.()),')
 hook('mounted.current = true;\n            void loadAllData();\n            const poll = window.setInterval(() => {\n                if (!document.hidden)',
  'mounted.current = true;\n            const bootJob=PatterHome.startup.startBoot(loadAllData,()=>setAgentScan("failed"));\n            const poll = window.setInterval(() => {\n                if (!document.hidden&&bootJob.canPoll())')
 hook('mounted.current = false;\n                refreshSeq.current++;','bootJob.dispose();mounted.current = false;\n                refreshSeq.current++;')
 hook('const agent = agents.find((a) => a.id === selected.agentId);','const agent = selected.id?.startsWith("missing-") ? p6AgentByKind(agents.filter(a=>a.enabled!==false),selected.workerKind) : agents.find((a) => a.id === selected.agentId && a.enabled!==false);')
 hook('await bridge.chat.updateConversation(convId, config);','await bridge.chat.updateConversation(convId, {workspacePath:config.workspacePath});')

 hook('siteId: route.local ? null : (assemblyPlan && !assemblyPlan.disabled ? null : selectedSiteId),','siteId: route.local ? null : selectedSiteId,')
 hook('keyId: route.local ? null : (assemblyPlan && !assemblyPlan.disabled ? null : (siteKey?.id || route.keyId)),','keyId: route.local ? null : route.keyId,')
 hook('if (!route.local && !siteKey) {','if (!route.local && (!siteKey || !route.keyId || siteKey.id!==route.keyId)) {')
 hook('const route = selectedChannel;\n            if (!route.local && !route.siteId)', 'const route = selectedChannel;\n            if (mustHandoff) { showToast("发送目标已改变，请先交接会话或新建会话"); return; }\n            if (!route.local && !route.siteId)')
 hook('if (!candidates.length)\n        return null;\n    const best = candidates.find', 'if (!candidates.length)\n        return record.siteId && record.keyId ? { id:"route-removed",workerKind:"api",siteId:record.siteId,keyId:record.keyId,source:"通道已失效",model,callable:false,local:false,hint:"通道已移除，请重新选择"} : null;\n    const best = candidates.find')
 hook('const selectedWorkerKind = selectedChannel.workerKind;', 'const selectedWorkerKind = selectedChannel.workerKind;\n        const priorConversation=conversations.find(c=>c.id===activeConvId);\n        const mustHandoff=!!(priorConversation && messages.length && !streaming && (priorConversation.workerKind!==selectedWorkerKind || (priorConversation.siteId||null)!==(selectedChannel.siteId||null) || (priorConversation.keyId||null)!==(selectedChannel.keyId||null)));')
 const state='const [draft, setDraft] = React.useState("");'
 hook(state,state+`
        const sessionRef=React.useRef(null);
        if(!sessionRef.current)sessionRef.current=PatterHome.createSessionState();
        const sessionState=sessionRef.current;
        const conversationScope=(id,record=conversations.find(c=>c.id===id))=>
          sessionState.scope(record?(record.workspacePath||""):(workspacePath||""),id);
        const moveDraft=(from,to,destination)=>{
          if(from===to)return;
          if(from)conversationScope(from).setDraft(draft);
          setDraft(conversationScope(to,destination).getDraft());
        };`)
 const select='const retained = conversationChannels.current.get(convId);'
 hook(select,'moveDraft(activeConvRef.current,convId,found);setAssemblyPlan(null);'+select)
 hook('activeConvRef.current = id;\n                conversationChannels.current.set(id, selectedChannel);','if(activeConvRef.current)conversationScope(activeConvRef.current).setDraft(draft);\n                activeConvRef.current = id;\n                conversationChannels.current.set(id, selectedChannel);')
 // Never substitute a cloud model for an absent local CLI during restoration.
 for(const kind of ['codex','antigravity']){
  const line='const agent = p6AgentByKind(agents, "'+kind+'");\n        return agent ? p6LocalChannel(agent, model) : null;'
  // Mirror p6LocalChannel even before the scan finishes. Antigravity manages
  // its own model; only Codex accepts the model saved on the conversation.
  const model=kind==='antigravity'?'"antigravity-local"':'model'
  const missing=`{id:"missing-${kind}",source:p6EngineName("${kind}"),model:${model},workerKind:"${kind}",agentId:"${kind}",local:true,callable:false,siteId:null,keyId:null,hint:"本机智能体不可用"}`
  hook(line,line.replace('agent ?','agent && agent.enabled!==false ?').replace(': null;',': '+missing+';'))
 }
 hook('const best = candidates.find((c) => c.keyId && c.callable) || candidates[0];',
  'const best = record.keyId ? candidates.find(c=>c.keyId===record.keyId) : candidates.find((c) => c.keyId && c.callable) || candidates[0];\n    if(!best)return {...candidates[0],keyId:null,callable:false,hint:"凭据已更改，请重新选择"};')
 hook('if (!cloud) {\n        return { ...selected, keyId: null, callable: false, hint: "通道已变更，请重新选择" };','if (!cloud || (selected.keyId&&cloud.keyId!==selected.keyId) || (!selected.callable&&selected.hint==="凭据已更改，请重新选择")) {\n        return { ...selected, keyId: null, callable: false, hint: "通道已变更，请重新选择" };')
 hook('setSelection(channel);\n            setChannelAnchor(null);','setSelection(channel);setAssemblyPlan(null);\n            setChannelAnchor(null);')
 hook('const studioShared={workspaceSlot,',`const handoffHost={
          draft,
          active:({sourceId,repo})=>mounted.current&&activeConvRef.current===sourceId&&(workspacePath||"")===repo,
          begin:({route,body,sourceId})=>{
            if(runRef.current||streaming||sourceId!==activeConvRef.current)throw Error("当前会话已变化，请重新确认");
            const run={seq:++runSeq.current,sourceId,conversationId:null,channel:route,text:body,previousIds:new Set()};
            runRef.current=run;
            return run;
          },
          install:(run,child)=>{
            if(!mounted.current||runRef.current!==run||run.sourceId!==activeConvRef.current)throw Error("当前会话已变化");
            run.conversationId=child.id;
            messageSeq.current++;
            moveDraft(run.sourceId,child.id,child);
            activeConvRef.current=child.id;
            conversationChannels.current.set(child.id,run.channel);
            setConversations(old=>[child,...old.filter(c=>c.id!==child.id)]);
            setSelection(run.channel);setAssemblyPlan(null);setActiveConvId(child.id);
            setMessages([{id:"handoff-"+run.seq,conversationId:child.id,sender:"user",content:run.text}]);
            setStudioPlan(null);setStudioStage("compose");setStreamError("");
            setCenterView("conversation");setStreaming(true);setRealVisual("thinking");setPhaseIndex(1);
          },
          finish:async(run,issue)=>{
            if(!mounted.current)return;
            if(issue){
              const affected=run.conversationId||run.sourceId;
              if(activeConvRef.current===affected&&runSeq.current===run.seq)setStreamError(issue);
              else showToast(issue);
            }
            if(runRef.current===run){
              runRef.current=null;
              if(run.conversationId){
                setStreaming(false);setRealVisual("idle");setPhaseIndex(-1);
                await loadMessages(run.conversationId,run);
              }
            }
            if(run.conversationId||issue)void loadAllData();
          }
        };
        const openHandoff=()=>{
          if(runRef.current||!activeConvRef.current)return;
          const present=document.querySelector('[data-testid="hf-open"]');
          if(present){present.click();return}
          sessionState.scope(workspacePath||"",activeConvRef.current).requestOpen();
          bridgeOpen();
        };
        const studioShared={workspaceSlot,mustHandoff,handoffHost,openHandoff,agents,localRoute:p6LocalChannel,sessionState,`)
}
