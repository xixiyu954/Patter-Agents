'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const sources=['cockpit-mcp.cjs','cockpit-cli.cjs','desk.cjs','decisions-store.cjs','branch-store.cjs','handoff-store.cjs','flows.cjs','library.cjs','lab.cjs','plan.js']
function additions(){
 const files={}
 for(const n of fs.readdirSync('extensions/out',{recursive:true})){
  const f=path.join('extensions/out',n)
  if(!fs.statSync(f).isFile())continue
  const name=n.replaceAll('\\','/')
  assert.match(name,/^main\/(?:db\/p621Schema|p621)\/[\w-]+\.js$/)
  files['out/'+name]=f
 }
 assert.equal(Object.keys(files).length,70)
 for(const f of sources)files['out/main/p621/'+f]='src/'+f
 for(const n of fs.readdirSync('src/live').sort()){
  assert.match(n,/^[a-z0-9-]+\.cjs$/)
  files['out/main/p621/live/'+n]='src/live/'+n
 }
 for(const f of fs.readdirSync('src/chat932')){
  assert.match(f,/^chat[A-Za-z0-9]+\.(?:c?js)$/)
  files['out/main/services/'+f]='src/chat932/'+f
 }
 files['out/renderer-v55/assets/CatBox-LICENSE.txt']='src/upstream/CatBox-LICENSE.txt'
 return files
}
function install(stage,once,relayPins={}){
 for(const [name,source] of Object.entries(additions())){
  const dest=path.join(stage,name)
  fs.mkdirSync(path.dirname(dest),{recursive:true})
  fs.copyFileSync(source,dest)
 }
 // Register on the existing main-window bridge, with mandatory sender checks
 // even if an older profile has the optional IPC feature flag disabled.
 const main=stage+'/out/main/index.js',pre=stage+'/out/preload/index.js'
 const before='handleIpc(IPC_CHANNELS.BOOTSTRAP, () => buildBootstrap());'
 const registration=String.raw`let desk860, handoff932;
 const relayWorkbench=require("./p621/live/workbench.cjs").createWorkbench(electron,()=>mainWindow,${JSON.stringify(relayPins)});
 const live860=require("./p621/live/index.cjs").expose(electron,db,()=>mainWindow,networkProxyService,relayWorkbench.readerService);
 handleIpc("patter:studio:desk", async (event,packet)=>{
   assertTrustedSender(event,p621SenderDeps,"patter:studio:desk");
   try{
     if(packet?.domain==="workbench")return {ok:true,data:await relayWorkbench(packet)};
     if(packet?.domain==="startup")return {ok:true,data:await buildBootstrap(true)};
     if(packet?.domain==="handoff"){
       handoff932 ||= require("./p621/handoff-store.cjs").createHandoff(db,chatService);
       return {ok:true,data:await handoff932(packet)};
     }
     if(packet?.domain==="live")return {ok:true,data:await live860(packet)};
     desk860 ||= require("./p621/desk.cjs").createDesk(db);
     return {ok:true,data:await desk860(packet)};
   }catch(err){
     const reason=String(err?.message||"");
     const safe=/^[\u4e00-\u9fff][^\n\r<>\\]{0,149}$/.test(reason)&&!/(?:bearer |sk-|password=|api[-_]?key=)/i.test(reason);
     return {ok:false,error:safe?reason:"操作未完成，请检查所选范围和输入后重试"};
   }
 });
 `
 const startup='stage67Services.start();'
 const messages=once(fs.readFileSync(main,'utf8'),'db.listMessages(String(conversationId))','chatService.listMessagesWithErrors(String(conversationId))')
 const source=once(messages,startup,
  'try { require("./p621/desk.cjs").recordInterrupted(db); } catch { console.warn("无法保存中断提醒，请核对上次舰队状态"); }\n\t'+startup)
 const mark='for (const [eventName, visible] of [["show", true], ["restore", true], ["hide", false], ["minimize", false]]) {'
 const windowGuard=once(source,mark,
  'require("./p621/live/index.cjs").attachAudio(mainWindow,electron,url=>electronGuard.isAllowedMainEntryUrl(url,stage5RendererEntryPath()));\n\t'+mark)
 const closing='mainWindow.on("close", (event) => {'
 const guarded=once(windowGuard,closing,closing+`
  if (!quitCleanupStarted && stage4QuitState === "idle" && (!desktopLifecycle || desktopLifecycle.getQuitReason() === "none")) {
   const decision=require("./p621/live/cabin.cjs").closeDecision(electron,db,mainWindow,desktopLifecycle?.shouldInterceptCloseToTray());
   if(decision==="cancel"){event.preventDefault();return;}
   if(decision==="exit"){event.preventDefault();setImmediate(()=>electron.app.quit());return;}
  }`)
 const quick=once(once(guarded,'async function buildBootstrap() {','async function buildBootstrap(dbOnly=false) {'),'const [connectors, externalAgents] = await Promise.all(','const [connectors, externalAgents] = dbOnly===true ? [[],[]] : await Promise.all(')
 fs.writeFileSync(main,once(quick,before,registration+before))
 const anchor='electron.contextBridge.exposeInMainWorld("patter", {'
 fs.writeFileSync(pre,once(fs.readFileSync(pre,'utf8'),anchor,anchor+'\n\tstudioDesk: (packet) => electron.ipcRenderer.invoke("patter:studio:desk", packet),'))
}
module.exports={install,additions}
