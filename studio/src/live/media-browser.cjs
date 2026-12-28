'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const {randomUUID,createHash}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const hash=data=>createHash('sha256').update(data).digest('hex')
const kinds={checkbox:'勾选框',radio:'单选项',summary:'折叠项',button:'按钮',scroll:'滚动'}
const sources={board:'studio:board',file:'studio:html'}
const board='<style>body{font:16px/1.65 "Microsoft YaHei",sans-serif;background:#f1f5f4;color:#204941;max-width:540px;margin:48px auto}details{border:1px solid #d5e1dd;border-radius:14px;background:white;margin-top:18px;padding:18px}label{display:block;padding:8px;cursor:pointer}summary{cursor:pointer;font-weight:bold}input{accent-color:#007858;margin-right:10px}label:has(:checked){color:#12725e;background:#eff8f4;border-radius:8px}h1{font-size:26px}</style>'+
 '<h1>项目交付清单</h1><p>展开清单、选择交付方式、勾选项目。关闭窗口后可在工作室保存步骤。</p>'+
 '<details><summary>交付方式</summary><label><input type="radio" name="mode">本机检查</label><label><input type="radio" name="mode">离线交付</label></details>'+
 '<details><summary>验收清单</summary><label><input type="checkbox">检查项目文件</label><label><input type="checkbox">运行测试</label><label><input type="checkbox">整理变更记录</label></details>'
const prefix='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\'; frame-src \'none\'"><title>本地操作窗口</title>'

// This code runs in a separate Chromium world. Only structural indices and
// control kinds and normalized scroll positions can cross back. No page text, form values, IDs or keystrokes.
function installRecorder(replay){
 const entries=[]
 let blocked=0,playing=false
 const selector='button,input,summary,[role=button]'
 const sensitive=/密码|登录|登[陆入]|账户|账号|支付|注册|删除|购买|提交|发送|隐私|确认|授权|上传|验证码|邮箱|手机|银行|转账|口令|敏感|邮箱|pay|passw|pin\b|login|log.in|sign.in|credential|submit|auth|sell|buy|delete|remove|post|send|upload|reset|secret|email|token|billing|credit|checkout|order|otp\b/i
 function describe(el){
  if(!el||!el.isConnected||el.disabled||el.closest('form,a,[contenteditable],iframe,[hidden],[inert]')||el.form)return null
  const role=el.tagName==='INPUT'?el.type:el.tagName==='SUMMARY'?'summary':'button'
  if(!['checkbox','radio','summary','button'].includes(role))return null
  if(el.tagName==='BUTTON'&&el.hasAttribute('type')&&el.type!=='button')return null
  const review=[el.id,el.name,el.title,el.getAttribute('aria-label'),el.textContent,...Array.from(el.labels||[],x=>x.textContent)]
  if(sensitive.test(review.join(' ')))return null
  const rect=el.getBoundingClientRect()
  if(!rect.width||!rect.height||getComputedStyle(el).visibility!=='visible')return null
  return {role,ref:Array.from(document.querySelectorAll(selector)).indexOf(el)}
 }
 document.querySelectorAll('input,textarea,select').forEach(el=>{
  if(!el.matches('input[type=checkbox],input[type=radio],input[type=button]')||el.form){
   el.disabled=true
   if(el.tagName!=='SELECT')el.value=''
  }
 })
 const deny=e=>{e.preventDefault();e.stopImmediatePropagation()}
 for(const type of ['submit','drop','dragover','paste','copy','cut','beforeinput','auxclick','contextmenu'])addEventListener(type,deny,true)
 addEventListener('click',event=>{
  if(playing)return
  const el=event.target.closest?.(selector)
  if(!el&&event.target.closest?.('label')?.control&&!event.target.closest('form,a'))return
  const target=describe(el)
  if(event.isTrusted)captureScroll()
  if(!target||replay||!event.isTrusted||entries.length>=40){
   if(el||event.target.closest?.('a,[contenteditable]'))blocked++
   deny(event)
   return
  }
  entries.push(target)
 },true)
 // Keep one position per uninterrupted scroll, never the page content.
 const extent=()=>Math.max(0,document.scrollingElement.scrollHeight-innerHeight)
 let lastTop=scrollY
 function captureScroll(){
  if(replay||scrollY===lastTop)return
  lastTop=scrollY
  if(!extent())return
  const ref=Math.round(Math.min(1,Math.max(0,scrollY/extent()))*10000)
  const last=entries.at(-1)
  if(last?.role==='scroll')last.ref=ref
  else if(entries.length<40)entries.push({role:'scroll',ref})
 }
 addEventListener('scroll',event=>{if(event.isTrusted)captureScroll()},{passive:true})
 // An occluded window may change scroll position without dispatching scroll
 // events until its next paint. Sample once on poll, close and save.
 globalThis.studioRead=()=>{captureScroll();return {entries,blocked}}
 globalThis.studioClick=({role,ref})=>{
  if(role==='scroll'){
   if(!extent()||ref<0||ref>10000)return false
   const top=extent()*ref/10000
   scrollTo({top,behavior:'instant'})
   return Math.abs(scrollY-top)<3
  }
  const el=document.querySelectorAll(selector)[ref]
  if(describe(el)?.role!==role)return false
  el.scrollIntoView({block:'center'})
  el.style.outline='3px solid #009979'
  setTimeout(()=>el.style.outline='',400)
  playing=true
  try{el.click()}finally{playing=false}
  return true
 }
}
async function choose(ctx,source){
 if(source==='board')return Buffer.from(board)
 if(source!=='file'||!ctx.window()||!ctx.electron.dialog)throw Error('请选择本地网页')
 const picked=await ctx.electron.dialog.showOpenDialog(ctx.window(),{
  title:'选择可信的离线网页，不会保存文件路径',properties:['openFile'],filters:[{name:'本地 HTML',extensions:['html','htm']}]
 })
 if(picked.canceled||!picked.filePaths?.length)return null
 const file=picked.filePaths[0]
 if(!path.isAbsolute(file)||!/.+\.html?$/i.test(file)||/^[\\/]{2}/.test(file))throw Error('请选择本地网页文件')
 let handle
 try{
  const real=await fs.realpath(file)
  if(/^[\\/]{2}/.test(real))throw Error()
  handle=await fs.open(real,'r')
  const stat=await handle.stat()
  if(!stat.isFile()||!stat.size||stat.size>512*1024)throw Error()
  const bytes=Buffer.alloc(stat.size)
  const result=await handle.read(bytes,0,bytes.length,0)
  if(result.bytesRead!==bytes.length)throw Error()
  return bytes
 }catch{throw Error('无法读取本地网页，请选择不超过 512 KB 的有效文件')}
 finally{await handle?.close()}
}
function validTarget(target){
 return target&&Object.hasOwn(kinds,target.role)&&Number.isSafeInteger(target.ref)&&target.ref>=0&&(target.role==='scroll'?target.ref<=10000:target.ref<100000)
}
function createBrowser(ctx){
 const {db,electron}=ctx,engine=ctx.engine('actionReplay710')
 const condition="target_origin IN ('studio:board','studio:html')"
 let current=null,draft=null,approval=null,busy=false,closed=false,message=''
 function list(){
  return db.prepare('SELECT id,name,target_origin,updated_at,success_streak,json_array_length(CASE WHEN json_valid(steps_json) THEN steps_json ELSE \'[]\' END) AS count FROM browser_action_recordings WHERE '+condition+' ORDER BY updated_at DESC LIMIT 100')
   .all().map(row=>({id:row.id,name:row.name,source:row.target_origin===sources.board?'board':'file',count:row.count,successes:row.success_streak}))
 }
 function read(id){
  const row=typeof id==='string'&&db.prepare('SELECT * FROM browser_action_recordings WHERE id=? AND '+condition).get(id)
  if(!row)throw Error('未找到已保存的步骤')
  try{
   const source=row.target_origin===sources.board?'board':'file'
   const {digest}=JSON.parse(row.params_schema_json)
   const steps=JSON.parse(row.steps_json)
   const data={steps,chainHash:row.chain_hash}
   if(!Array.isArray(steps)||!steps.length||steps.length>40||!/^[a-f0-9]{64}$/.test(digest)||
    !steps.every((s,i)=>s.index===i&&validTarget(s.target)&&s.type===(s.target.role==='scroll'?'scroll':'click')&&s.value===null&&s.url===''&&s.elementLabel==='')||
    !engine.verifyHashChain(data).valid)throw Error()
   return {id,source,digest,name:row.name,entries:steps.map(s=>({role:s.target.role,ref:s.target.ref})),stamp:hash(JSON.stringify(row))}
  }catch{throw Error('录制内容校验失败，请重新录制')}
 }
 function labels(entries){return entries.map(e=>e.role==='scroll'?'滚动到页面 '+e.ref/100+'%':kinds[e.role]+' · 第 '+(e.ref+1)+' 个控件')}
 async function destroy(session){
  if(!session)return
  if(current===session)current=null
  clearTimeout(session.timer)
  if(!session.win.isDestroyed())session.win.destroy()
  await Promise.allSettled([session.partition.clearStorageData(),session.partition.clearCache()])
  session.partition.webRequest.onBeforeRequest(null)
 }
 async function execute(session,code){
  if(current!==session||session.revoked||session.win.isDestroyed()||session.win.webContents.getURL()!==session.url)
   throw Error('操作窗口已关闭或页面发生变化')
  return session.win.webContents.executeJavaScriptInIsolatedWorld(1002,[{code}])
 }
 async function end(session,save){
  if(!session||session!==current)return
  if(session.closing)return session.closing
  session.closing=(async()=>{
   try{
    if(save&&session.mode==='recording'){
     const {entries,blocked}=await execute(session,'studioRead()')
     if(entries.length>40||!entries.every(validTarget))throw Error('无法校验本次操作，请重试')
     if(!closed&&entries.length){
      draft={source:session.source,digest:session.digest,entries,blocked}
      message='已停止录制，请检查步骤后保存'
     }else message='没有录到可保存的操作，请尝试展开折叠项或勾选复选框'
    }
   }finally{await destroy(session)}
  })()
  return session.closing
 }
 async function launch(source,bytes,record){
  if(closed)throw Error('工具已关闭')
  if(!electron.BrowserWindow||!ctx.window())throw Error('无法打开独立窗口，请重新启动工作室')
  const partition=electron.session.fromPartition('studio-media-'+randomUUID(),{cache:false})
  partition.setPermissionCheckHandler(()=>false)
  partition.setPermissionRequestHandler((wc,type,callback)=>callback(false))
  partition.on('will-download',e=>e.preventDefault())
  const url='data:text/html;base64,'+Buffer.concat([Buffer.from(prefix),bytes]).toString('base64')
  partition.webRequest.onBeforeRequest((details,reply)=>reply({cancel:details.url!==url&& !details.url.startsWith('data:image/')}))
  const win=new electron.BrowserWindow({
   width:800,height:620,parent:ctx.window(),show:false,autoHideMenuBar:true,
   title:record?'本机回放 · 关闭可中止':'正在录制 · 关闭后检查步骤',
   webPreferences:{session:partition,contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true,
    webviewTag:false,devTools:false,disableDialogs:true,spellcheck:false,navigateOnDragDrop:false}
  })
  const session={win,partition,url,digest:hash(bytes),source,mode:'loading',count:0}
  current=session
  win.removeMenu()
  win.on('page-title-updated',e=>e.preventDefault())
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  for(const name of ['will-navigate','will-redirect','will-attach-webview','will-frame-navigate'])win.webContents.on(name,e=>e.preventDefault())
  win.webContents.on('before-input-event',(e,input)=>{
   if(input.key==='Escape'){e.preventDefault();win.close()}
   else if(input.control||input.alt||input.meta||/^F\d+$/.test(input.key)||!['Tab',' ','Enter','Shift'].includes(input.key))e.preventDefault()
  })
  win.on('close',e=>{
   e.preventDefault()
   end(session,true).catch(()=>{message='窗口已关闭，请重新录制'})
  })
  win.webContents.on('render-process-gone',()=>{if(current===session)void destroy(session)})
  try{
   await win.loadURL(url)
   // Chromium can skip will-navigate for internal targets such as about:blank.
   // Any subsequent frame navigation invalidates the whole recording window.
   win.webContents.on('did-start-navigation',()=>{
    if(current!==session||session.revoked)return
    session.revoked=true
    message='页面发生变化，已关闭独立窗口并放弃本次操作'
    queueMicrotask(()=>{if(current===session)void destroy(session)})
   })
   await execute(session,'('+installRecorder.toString()+')('+!!record+')')
   session.mode=record?'playing':'recording'
   win.show()
   session.timer=setTimeout(()=>{void end(session,true).catch(()=>{})},120000)
   if(record){
    for(const {role,ref} of record.entries){
     await delay(480)
     if(current!==session)throw Error('回放已停止')
     const ok=await execute(session,'studioClick('+JSON.stringify({role,ref})+')')
     if(!ok)throw Error('目标控件发生变化，已停止回放')
     session.count++
    }
    session.mode='result'
    win.setTitle('回放完成 · 关闭返回工作室')
    db.prepare('UPDATE browser_action_recordings SET success_streak=success_streak+1 WHERE id=?').run(record.id)
    message='已在独立窗口回放 '+session.count+' 步'
   }
  }catch(e){
   await destroy(session)
   if(/^回放|^目标/.test(e.message))throw e
   throw Error('独立窗口不可用，请检查本地网页后重试')
  }
 }
 async function state(include=true){
  let count=current?.count||0,blocked=draft?.blocked||0
  const session=current
  if(session?.mode==='recording'&&!session.closing){
   const snap=await execute(session,'studioRead()').catch(()=>null)
   if(snap){count=snap.entries.length;blocked=snap.blocked}
  }
  return {mode:current?.mode||(draft?'draft':'idle'),count,blocked,message,
   steps:draft?labels(draft.entries):[],...(include?{items:list()}:{})}
 }
 async function run(p){
  if(p.action==='state'||p.action==='poll')return state(p.action==='state')
  if(p.action==='close'||p.action==='stop'){
   approval=null
   await end(current,p.action==='stop')
   return state()
  }
  if(busy)throw Error('操作进行中，请稍候')
  busy=true
  try{
   if(current)throw Error('请先结束当前录制或回放')
   if(p.action==='discard'){draft=null;message='已丢弃本次录制';return state()}
   if(p.action==='save'){
    const name=typeof p.name==='string'&&p.name.trim()
    if(!draft)throw Error('请先录制实际操作后保存')
    if(!name||name.length>50)throw Error('请输入五十字以内的名称')
    if(list().length>=100)throw Error('已保存一百条录制，请移除旧记录后再试')
    const recorder=engine.createActionRecorder()
    for(const target of draft.entries)recorder.record({type:target.role==='scroll'?'scroll':'click',target})
    const {steps,chainHash}=recorder.exportRecording()
    db.prepare('INSERT INTO browser_action_recordings (id,name,target_origin,steps_json,params_schema_json,chain_hash,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
     .run(randomUUID(),name,sources[draft.source],JSON.stringify(steps),JSON.stringify({digest:draft.digest}),chainHash,Date.now(),Date.now())
    draft=null
    message='已保存到本机'
    return state()
   }
   if(draft)throw Error('请先保存或丢弃录制')
   if(p.action==='preview'){
    const record=read(p.id)
    approval={id:record.id,token:randomUUID(),stamp:record.stamp,expires:Date.now()+120000}
    return {id:p.id,name:record.name,source:record.source,steps:labels(record.entries),token:approval.token}
   }
   const grant=approval
   approval=null
   if(p.action==='remove'){
    if(p.confirm!==true||typeof p.id!=='string')throw Error('请确认移除已保存的录制')
    db.prepare('DELETE FROM browser_action_recordings WHERE id=? AND '+condition).run(p.id)
    message='已移除录制'
    return state()
   }
   let record
   if(p.action==='replay'){
    if(!grant||grant.token!==p.token||p.confirm!==true||grant.id!==p.id||grant.expires<Date.now())
     throw Error('请先预览步骤并确认本次回放')
    record=read(p.id)
    if(record.stamp!==grant.stamp)throw Error('录制发生变化，请重新确认')
   }else if(p.action!=='record'||p.url||p.path||!Object.hasOwn(sources,p.source))throw Error('请选择可信的本地网页')
   const source=record?.source||p.source
   const bytes=await choose(ctx,source)
   if(!bytes){message='已取消选择';return state()}
   if(record&&hash(bytes)!==record.digest)throw Error('网页内容与录制时不符，请选择相同文件或重新录制')
   message=''
   await launch(source,bytes,record)
   return state()
  }finally{busy=false}
 }
 async function dispose(){closed=true;draft=null;approval=null;await destroy(current)}
 return {run,dispose}
}
module.exports={createBrowser}
