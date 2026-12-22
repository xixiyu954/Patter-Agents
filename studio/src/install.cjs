'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const sources=['desk.cjs','flows.cjs','library.cjs','lab.cjs','plan.js']
function additions(){
 const files={}
 for(const n of fs.readdirSync('extensions/out',{recursive:true})){
  const f=path.join('extensions/out',n)
  if(!fs.statSync(f).isFile())continue
  const name=n.replaceAll('\\','/')
  assert.match(name,/^main\/(?:db\/p621Schema|p621)\/[\w-]+\.js$/)
  files['out/'+name]=f
 }
 assert.equal(Object.keys(files).length,57)
 for(const f of sources)files['out/main/p621/'+f]='src/'+f
 return files
}
function install(stage,once){
 for(const [name,source] of Object.entries(additions())){
  const dest=path.join(stage,name)
  fs.copyFileSync(source,dest)
 }
 // Register on the existing main-window bridge, with mandatory sender checks
 // even if an older profile has the optional IPC feature flag disabled.
 const main=stage+'/out/main/index.js',pre=stage+'/out/preload/index.js'
 const before='handleIpc(IPC_CHANNELS.BOOTSTRAP, () => buildBootstrap());'
 const registration='let desk860;\n\thandleIpc("patter:studio:desk", async (event, packet) => {\n'+
  '\t\tassertTrustedSender(event,p621SenderDeps,"patter:studio:desk");\n'+
  '\t\ttry {\n'+
  '\t\t  desk860 ||= require("./p621/desk.cjs").createDesk(db);\n'+
  '\t\t  return {ok:true,data:await desk860(packet)};\n'+
  '\t\t} catch(err){\n'+
  '\t\t  const reason=String(err?.message||"");\n'+
  '\t\t  return {ok:false,error:/^[\\u4e00-\\u9fff][\\u4e00-\\u9fff\\d 。，、（）·–-]{0,80}$/.test(reason)?reason:"操作未完成，请检查所选范围和输入后重试"};\n'+
  '\t\t}\n\t});\n\t'
 const startup='stage67Services.start();'
 const source=once(fs.readFileSync(main,'utf8'),startup,
  'try { require("./p621/desk.cjs").recordInterrupted(db); } catch { console.warn("无法保存中断提醒，请核对上次舰队状态"); }\n\t'+startup)
 fs.writeFileSync(main,once(source,before,registration+before))
 const anchor='electron.contextBridge.exposeInMainWorld("patter", {'
 fs.writeFileSync(pre,once(fs.readFileSync(pre,'utf8'),anchor,anchor+'\n\tstudioDesk: (packet) => electron.ipcRenderer.invoke("patter:studio:desk", packet),'))
}
module.exports={install,additions}
