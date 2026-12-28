'use strict'
const fs=require('node:fs')
const guard=require('./session-guard-hooks.cjs')
function patchRenderer(text,once){
 function hook(a,b){text=once(text,a,b)}
 // A new branch is intentionally detached. Never fall through to the current
 // default route or silently turn it into a callable channel on a data reload.
 hook('const rawName = groupName.trim() ||','const rawName = String(groupName || "").trim() ||')
 hook('function p6SourceText(info) {','function p6SourceText(info) {\n    if(info.workerKind==="branch")return "尚未关联通道，请在驾驶舱选择并确认";')
 const route='function p6RouteForRecord(record, channels, agents) {'
 hook(route,route+'\n    if(record.workerKind==="branch") return {id:"branch-detached",workerKind:"branch",source:"未关联通道",groupName:"",siteName:"未关联通道",groupId:null,model:"选择通道",local:false,siteId:null,keyId:null,callable:false,hint:"选择通道后确认关联"};')
 const resolve='function p6ResolveChannel(selected, channels, agents) {'
 hook(resolve,resolve+'\n    if(selected?.workerKind==="branch") return selected;')
 hook('const mustHandoff=!!(priorConversation && messages.length', 'const mustHandoff=!!(priorConversation && priorConversation.workerKind!=="branch" && messages.length')
 const send='const handleSend = async () => {'
 hook(send,send+'\n            if(priorConversation?.workerKind==="branch"||selectedChannel.workerKind==="branch"){showToast("请先在驾驶舱选择通道并确认关联");return;}')
 hook('permissionMode: "auto-edit",\n                    reasoningEffort,','permissionMode: ["ask","plan"].includes(priorConversation?.permissionMode)?priorConversation.permissionMode:"auto-edit",\n                    reasoningEffort,')
 // Use the existing draft transition and message loader, even before the next
 // bootstrap has learned the new conversation. Binding never starts a run.
 hook('const handleSelectConv = async (convId) => {','const handleSelectConv = async (convId, branchRow=null) => {')
 hook('const found = conversations.find((c) => c.id === convId);','const found = branchRow?.id===convId?branchRow:conversations.find((c) => c.id === convId);')
 const entry='const studioShared={workspaceSlot,'
 hook(entry,entry+'\n'+[
  '          paneMatches:row=>{',
  '            const draftChannel=conversationChannels.current.get(row.id);',
  '            return !draftChannel || ["workerKind","model","siteId","keyId"].every(k=>(draftChannel[k]||null)===(row[k]||null));',
  '          },',
  '          branchHost:(row,open)=>{',
  '            if(!mounted.current||creationLock.current||runRef.current||!row||activeConvRef.current!==activeConvId||(workspacePath||"")!==(row.workspacePath||""))return false;',
  '            conversationRevision.current++;',
  '            setConversations(old=>[row,...old.filter(c=>c.id!==row.id)]);',
  '            if(open){setStudioPlan(null);setStudioStage("compose");setBridgeDesk(true);void handleSelectConv(row.id,row)}',
  '            return true;',
  '          },'
 ].join('\n'))
 return guard.patchRenderer(text,once)
}
function install(stage,once){
 const main=stage+'/out/main/index.js',renderer=stage+'/out/renderer-v55/assets/extension-v55.js'
 const start='if(packet?.domain==="handoff"){'
 const ids=once(fs.readFileSync(main,'utf8'),'let desk860, handoff932;','let desk860, handoff932, branch932, cockpit932;')
 const added=once(ids,start,[
  'if(packet?.domain==="cockpit"){',
  '       if(packet.action==="probe")return {ok:true,data:await require("./p621/cockpit-mcp.cjs").probe()};',
  '       cockpit932 ||= require("./p621/cockpit-cli.cjs").createCockpit();',
  '       return {ok:true,data:await cockpit932(packet)};',
  '     }',
  '     if(packet?.domain==="branch"){',
  '       branch932 ||= require("./p621/branch-store.cjs").createBranch(db,chatService);',
  '       return {ok:true,data:await branch932(packet)};',
  '     }',
  '     '+start
 ].join('\n'))
 const ui=patchRenderer(fs.readFileSync(renderer,'utf8'),once)

 fs.writeFileSync(main,guard.patchMain(added,once))
 fs.writeFileSync(renderer,ui)
}
module.exports={install,patchRenderer}
