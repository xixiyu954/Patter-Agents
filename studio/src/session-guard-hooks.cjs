'use strict'
// This small comparison is embedded in both processes at build time. Keep it
// closed over no state. Selection is Windows-local and drive names are case
// insensitive. Preserve server names in UNC paths and reject non-path values.
function sameStudioRoot(a,b){
 const clean=s=>String(s??'').replaceAll('/','\\').replace(/\\+$/,'').toLowerCase()
 return clean(a)===clean(b)
}

// The renderer may be in between select and loadMessages, or may have lost
// the old history to a refresh. Consult SQLite here, independently of the UI.
// No await separates checking the row from changing it in this IPC handler.
function updateStudioConversation(db,id,patch){
 if(Object.hasOwn(patch,'workspacePath')){
  const target=patch.workspacePath
  if(target!==null&&typeof target!=='string')throw Error('工作区目录无效')
  const row=db.getConversation(id)
  if(row&&sameStudioRoot(row.workspacePath,target))patch={...patch,workspacePath:row.workspacePath}
  else if(row&&db.getRawDb().prepare('SELECT 1 FROM messages WHERE conversation_id=? LIMIT 1').get(id)){
   throw Error('这条会话已有历史记录，请切回原工作区或新建会话')
  }
 }
 return db.updateConversation(id,patch)
}
function patchMain(text,once){
 const update='handleIpc(IPC_CHANNELS.CHAT_UPDATE_CONV, (_e, id, patch) => db.updateConversation(String(id), patch || {}));'
 const send='handleIpc(IPC_CHANNELS.CHAT_SEND, (_e, raw) => chatService.sendMessage(sendMessageSchema.parse(raw)));'
 text=once(text,update,`${sameStudioRoot}
 ${updateStudioConversation}
 handleIpc(IPC_CHANNELS.CHAT_UPDATE_CONV, (_e,id,patch)=>updateStudioConversation(db,String(id),patch||{}));`)
 // Include the expected root only on our direct sends. Other callers keep
 // their existing schema. Do not pass the guard field into the chat service.
 return once(text,send,`handleIpc(IPC_CHANNELS.CHAT_SEND, (_e, raw) => {
  if(!raw||!Object.hasOwn(raw,"expectedWorkspacePath"))return chatService.sendMessage(sendMessageSchema.parse(raw));
  const {expectedWorkspacePath,...payload}=raw;
  const input=sendMessageSchema.parse(payload);
  const row=db.getConversation(input.conversationId);
  if(!row||typeof expectedWorkspacePath!=="string"||!sameStudioRoot(row.workspacePath,expectedWorkspacePath))
   throw Error("会话所属的工作区已变化，请重新打开会话");
  if(input.workerKind==="codex"&&!input.siteId&&db.v5?.listExternalAgentConfigs?.()?.get("ext:codex")?.gatewayConnected)
   throw Error("Codex 已连接网关，请解除接管后再直连，或选择中转 API");
  return chatService.sendMessage(input);
 });`)
}
function patchRenderer(text,once){
 const hook=(anchor,next)=>{text=once(text,anchor,next)}
 // Archive filtering completes after bootstrap. A slower lookup must never
 // replace a newer list or erase a locally created split / handoff row.
 hook('const refreshSeq = React.useRef(0);','const refreshSeq = React.useRef(0),conversationRevision=React.useRef(0);')
 hook('const seq = ++refreshSeq.current;','const seq = ++refreshSeq.current,listRevision=conversationRevision.current;')
 hook('void p6Bridge()?.archive?.list?.().then((res) => {',`const publishRows=rows=>{
                    if(mounted.current && seq===refreshSeq.current && listRevision===conversationRevision.current)setConversations(rows);
                };
                void Promise.resolve(p6Bridge()?.archive?.list?.()).then((res) => {`)
 hook('setConversations(nextConvs.filter((c) => !archived.has(c.id)));','publishRows(nextConvs.filter((c) => !archived.has(c.id)));')
 hook('}, () => setConversations(nextConvs));','}, () => publishRows(nextConvs));')
 hook('setConversations(old=>[child,...old.filter(c=>c.id!==child.id)]);',
      'conversationRevision.current++;setConversations(old=>[child,...old.filter(c=>c.id!==child.id)]);')
 // The engine refuses a redirected Codex before launch. Reflect this in
 // restoration, both selectors, handoff and the split-pane picker as well.
 const integrated='callable: agent.installed && agent.enabled !== false,\n        hint: agent.installed ? agent.enabled===false ? "已停用" : "本机 CLI 可联网计费" : "未安装"'
 hook(text.includes(integrated)?integrated:'callable: agent.installed,\n        hint: agent.installed ? "零中转消耗" : "未安装"',
  `callable: agent.installed && agent.enabled!==false && !(kind==="codex" && agent.gatewayConnected),
        hint: !agent.installed ? "未安装" : agent.enabled===false ? "已停用" : kind==="codex" && agent.gatewayConnected ? "Codex 已连接网关，请解除接管后再直连，或选择中转 API" : "本机 CLI 可联网计费"`)
 const owner='const priorConversation=conversations.find(c=>c.id===activeConvId);'
 hook(owner,owner+`
        ${sameStudioRoot}
        const [loadedHistory,setLoadedHistory]=React.useState(null);
        const [creating,setCreating]=React.useState(false);
        const creationLock=React.useRef(false),sessionEpoch=React.useRef(0);
        const workspaceMismatch=!!priorConversation &&
            !sameStudioRoot(priorConversation.workspacePath,workspacePath) &&
            (loadedHistory!==activeConvId || messages.length>0);
        const restoreWorkspace=()=>{
            if(runRef.current||creationLock.current||!priorConversation||activeConvId!==activeConvRef.current)return;
            setWorkspacePath(priorConversation.workspacePath||"");
            setStudioPlan(null);setStudioStage("compose");
        };`)
 // Invalidate an old completion on any relevant navigation, including A → B → A.
 // Ignore unrelated polling and the state change for the pending spinner.
 const budget='const reasoningEffort=composer.effort,contextBudgetK=composer.budget;'
 hook(budget,budget+`
        React.useLayoutEffect(()=>{sessionEpoch.current++},
          [activeConvId,workspacePath,draft,studioStage,studioPlan,activeTab,bridgeDesk,
           selectedChannel.id,selectedChannel.model,selectedChannel.keyId,selectedChannel.workerKind,selectedChannel.callable,
           reasoningEffort,contextBudgetK]);`)
 hook('const picked=await p6Bridge()?.workspace?.pickFolder?.();',`if(creationLock.current)return;
                const epoch=sessionEpoch.current;
                const picked=await p6Bridge()?.workspace?.pickFolder?.();
                if(!mounted.current||runRef.current||creationLock.current||epoch!==sessionEpoch.current||activeConvId!==activeConvRef.current)return;`)
 hook('setMessages(next);','setLoadedHistory(convId);setMessages(next);')
 // A side send belongs to its original slot even after the pane is closed.
 // Opening it before settlement would allow a second send and overwrite
 // the draft the first run can still restore.
 hook('moveDraft(activeConvRef.current,convId,found);',`if(!mounted.current||creationLock.current||activeConvId!==activeConvRef.current)return;
            if(!found){showToast("会话列表已变化，请刷新后重新打开");void loadAllData();return;}
            if(conversationScope(convId,found).getTask()){showToast("分屏会话正在回复，请在分屏中查看或停止");return;}
            setLoadedHistory(null);moveDraft(activeConvRef.current,convId,found);`)
 hook('disabled:streaming||busyAction,streaming,ready:dataReady,',
      'creating,workspaceMismatch,restoreWorkspace,disabled:streaming||busyAction||creating,streaming,ready:dataReady,')
 const send='const handleSend = async () => {'
 hook(send,send+`
            if(creationLock.current||activeConvId!==activeConvRef.current)return;
            if(workspaceMismatch){showToast("此会话属于其他工作区，请切回原工作区或新建会话");return;}
            if(activeConvId&&!runRef.current&&loadedHistory!==activeConvId){
                showToast("会话记录尚未就绪，已保留草稿，请读完后再发送");
                void loadMessages(activeConvId);
                return;
            }`)
 // Before the send reaches transport, the workspace confirmation can be
 // awaiting IPC. Only clear the text actually submitted.
 hook('setDraft("");\n                setPhaseIndex(1);','setDraft(current=>current===draft?"":current);\n                setPhaseIndex(1);')
 hook('setActiveConvId(convId);\n                }\n                else {',
      `setActiveConvId(convId);
                    setLoadedHistory(convId);
                    conversationRevision.current++;
                    setConversations(old=>[created,...old.filter(c=>c.id!==convId)]);
                }
                else {`)
 const post='const sendResult = await bridge.chat.sendMessage({'
 hook(post,post+'\n                    expectedWorkspacePath: workspacePath || "",')
 hook('title: text.slice(0, 28),\n                        ...config',
  'title: text.slice(0, 28),\n                        workerKind: route.workerKind, keyId: route.local ? null : route.keyId,\n                        ...config')

 const start='const handleNewTask = async () => {'
 // Store the exact destination before any messages exist. Preview-only or
 // unavailable choices must not become paid defaults when the app reopens.
 const end='const handleSelectConv = async (convId, branchRow=null) => {'
 const body=text.slice(text.indexOf(start),text.indexOf(end))
 let task=once(body,start,'const handleNewTask = async (mode="carry") => {')
 task=once(task,'model: selectedModel,\n                    siteId: selectedChannel.local ? null : selectedSiteId,',
  `...(selectedChannel.callable && !selectedChannel.previewOnly &&
                       (selectedChannel.local || selectedSiteId && selectedChannel.keyId)
                       ? {workerKind:selectedChannel.workerKind,model:selectedModel,
                          siteId:selectedChannel.local ? null : selectedSiteId,
                          keyId:selectedChannel.local ? null : selectedChannel.keyId}
                       : {workerKind:"branch",model:"待选通道",siteId:null,keyId:null,permissionModeV3:"ask"}),`)
 task=once(task,'if (runRef.current) {',`if(!mounted.current||creationLock.current||activeConvId!==activeConvRef.current)return false;
            if (runRef.current) {`)
 task=once(task,'showToast("请先结束当前推演");\n                return;', 'showToast("请先结束当前推演");\n                return false;')
 task=once(task,'if (!bridge?.chat?.createConversation)\n                return;',`if (!bridge?.chat?.createConversation){showToast("未连接会话服务，草稿已保留");return false;}
            const epoch=sessionEpoch.current;
            creationLock.current=true;
            setCreating(true);`)
 task=once(task,'const id = String(created.id);',`if(!mounted.current)return false;
                if(epoch!==sessionEpoch.current || activeConvRef.current!==activeConvId || runRef.current){
                    showToast("已创建空会话。当前内容已变化，可从会话记录打开新会话");
                    void loadAllData();
                    return false;
                }
                const id = String(created.id);`)
 task=once(task,'setActiveConvId(id);',`setActiveConvId(id);
                setConversations(old=>[created,...old.filter(c=>c.id!==id)]);
                setLoadedHistory(id);
                if(mode==="blank")setDraft("");
                setStudioPlan(null);setStudioStage("compose");setAssemblyPlan(null);`)
 task=once(task,'navigate("cockpit");\n                void loadAllData();','navigate("cockpit");\n                void loadAllData();\n                return true;')
 task=once(task,'showToast(p6StatusText(e));\n            }',`if(mounted.current)showToast(p6StatusText(e));
                return false;
            }
            finally {
                creationLock.current=false;
                if(mounted.current)setCreating(false);
            }`)
 hook(body,task)
 return text
}
module.exports={patchMain,patchRenderer}
