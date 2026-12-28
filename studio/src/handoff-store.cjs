'use strict'
// Only the trusted desk channel can produce a handoff. Preview grants expire
// in memory. SQLite keeps links and terminal states, never a second transcript.
const {randomUUID,createHash,randomBytes,createHmac}=require('node:crypto')
const {workspaceScope}=require('./desk.cjs')
const {createDecisions}=require('./decisions-store.cjs')
const stale='原会话、工作区或通道已变化，请重新核对'
const limit=24000
function createHandoff(db,chat){
 const sql=db.getRawDb(),pending=new Map(),secret=randomBytes(32)
 sql.exec("CREATE TABLE IF NOT EXISTS studio_handoff_drafts (source TEXT PRIMARY KEY, encrypted TEXT NOT NULL, stamp INTEGER NOT NULL)")
 sql.prepare('DELETE FROM studio_handoff_drafts WHERE stamp < ?').run(Date.now()-7*86400000)
 if(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='conversations'").get()){
  sql.exec("CREATE TRIGGER IF NOT EXISTS handoff_delete AFTER DELETE ON conversations BEGIN DELETE FROM studio_handoff_drafts WHERE source=OLD.id; DELETE FROM studio_handoffs WHERE source=OLD.id OR child=OLD.id; END")
 }
 function seal(value){
  if(!value)return ''
  if(typeof value!=='string'||value.length>2000000||!db.vault?.isEncryptionAvailable?.())throw Error('系统安全存储不可用，请先另存草稿再交接')
  const blob=db.vault.encrypt(value)
  if(!blob||blob.startsWith('plain-b64:'))throw Error('请先另存草稿再交接')
  return blob
 }
 let decisions
 sql.exec('CREATE TABLE IF NOT EXISTS studio_handoffs (request TEXT PRIMARY KEY, source TEXT NOT NULL, child TEXT NOT NULL UNIQUE, state TEXT NOT NULL, stamp INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS studio_handoff_source ON studio_handoffs(source,stamp)')
 // Never replay a request after a restart, even if its last event was lost.
 sql.exec("UPDATE studio_handoffs SET state='unknown' WHERE state='sending'; UPDATE studio_handoffs SET state='stopped' WHERE state='reserved'")
 const mark=sql.prepare('UPDATE studio_handoffs SET state=? WHERE request=?')
 function requireConversation(id){
  if(typeof id!=='string'||!id||id.length>200)throw Error('请选择原会话')
  const conv=db.getConversation(id)
  if(!conv)throw Error('原会话已不存在')
  return conv
 }
 function source(id,pane){
  const conv=requireConversation(id)
  if(pane){
   // The parent establishes scope only. Check both records before reading any transcript.
   const parent=requireConversation(pane.parentId)
   const repo=conv.workspacePath||''
   if(id===parent.id||(parent.workspacePath||'')!==repo||(pane.repo||'')!==repo)throw Error('只可并排打开同一工作区的其他会话')
  }
  const rows=db.listMessages(id),digest=createHash('sha256')
  digest.update(JSON.stringify([id,conv.workspacePath,conv.roleId,conv.workerKind,conv.siteId,conv.keyId,conv.model,conv.updatedAt]))
  for(const m of rows)digest.update(JSON.stringify([m.id,m.sender,m.content,m.createdAt]))
  return {conv,rows,revision:digest.digest('hex')}
 }
 // Only reuse a main-process snapshot from this synchronous operation. No cross-request cache.
 function validate(p,snapshot=source(p.sourceId)){
  const {conv,revision}=snapshot
  if(conv.id!==p.sourceId||revision!==p.sourceRevision||(conv.workspacePath||'')!==(p.repo||''))throw Error(stale)
  if(!Array.isArray(p.rules))throw Error('请核对规则')
  if(p.rules.length){
   decisions ||= createDecisions(sql)
   decisions.run(workspaceScope(p.repo),{action:'verify',rows:p.rules})
   if(!p.rules.every(r=>p.body.includes(r.text)))throw Error('请核对规则正文')
  }
  const name=p.body.match(/@([^\s]+)/)?.[1]
  if(name&&db.listRoles?.().some(role=>role.name===name||role.name?.includes(name)))throw Error('交接正文中有角色委派，请移除后再试')
  const {siteId,keyId,workerKind,model}=p.route||{}
  if(typeof model!=='string'||!model.trim()||model.length>120||/[\u0000-\u001f]/.test(model))throw Error('请核对目标模型')
  if(siteId===null&&keyId===null&&workerKind==='codex'){
   const c=db.v5?.listExternalAgentConfigs?.()?.get('ext:codex')
   if(c?.gatewayConnected)throw Error('Codex 已连接网关，请解除接管后再直连，或选择中转 API')
   if(c?.enabled===false||c?.customPath||!/^[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,119}$/.test(model))throw Error('请使用默认安装且已启用的 Codex，并核对模型与本机配置')
   return {conv,name:'本机 Codex CLI',endpoint:'本机 CLI 使用自身登录，可能联网计费',fingerprint:'codex'}
  }
  if(!['api','codex'].includes(workerKind)||!siteId||!keyId)throw Error('请选择带有明确凭据的通道')
  const site=db.getSite(siteId),key=db.listApiKeys().find(k=>k.id===keyId&&k.siteId===siteId&&k.enabled)
  if(!site||!key)throw Error(stale)
  const value=db.getApiKeyPlain(keyId)?.plainKey
  if(!value)throw Error(stale)
  const urls=[site.openaiBase,site.anthropicBase,site.baseUrl].filter(Boolean)
  const endpoints=urls.map(s=>{
   const u=new URL(s)
   if(u.username||u.password||u.search||u.hash||!(u.protocol==='https:'||u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))throw Error('请检查中转地址')
   return u.origin
  })
  if(!endpoints.length)throw Error('请检查中转地址')
  const fingerprint=createHmac('sha256',secret).update(JSON.stringify([urls,site.name,key.groupId,key.id,key.label,value])).digest('hex')
  const tail=value.length>=12?' · 尾号 '+value.slice(-4):''
  const label=String(key.label||'站点密钥').includes(value)||/sk-|bearer|[a-zA-Z0-9_]{22,}/i.test(key.label)?'站点密钥':String(key.label||'站点密钥').slice(0,36)
  const group=db.listGroups?.().find(g=>g.id===key.groupId&&g.siteId===siteId)
  return {conv,name:site.name,credential:[group?.name||(key.groupId?'已绑定分组':'通用凭据'),label+tail].join(' · '),endpoint:[...new Set(endpoints)].join(' / '),fingerprint}
 }
 return async function run(packet){
  const {action,sourceId,token}=packet
  for(const [id,o] of pending)if(o.until<Date.now()){pending.delete(id);if(o.child)mark.run('stopped',id)}
  if(action==='hasDraft'||action==='getDraft'||action==='clearDraft'){
   if(typeof sourceId!=='string'||!db.getConversation(sourceId))return false
   if(action==='clearDraft'){sql.prepare('DELETE FROM studio_handoff_drafts WHERE source=?').run(sourceId);return true}
   const r=sql.prepare('SELECT encrypted FROM studio_handoff_drafts WHERE source=? AND stamp>=?').get(sourceId,Date.now()-7*86400000)
   if(action==='hasDraft')return !!r
   const plain=r&&db.vault?.decrypt(r.encrypted)
   if(!plain)throw Error('无法解密原草稿，请使用原系统账户')
   return plain
  }
  if(action==='paneCreate'){
   const parent=requireConversation(packet.parentId),repo=parent.workspacePath||''
   if(typeof packet.repo!=='string'||repo!==packet.repo)throw Error('请先回到原会话的工作区')
   const title=typeof packet.title==='string'?packet.title.trim():''
   if(!title||title.length>72||/[\p{Cc}\p{Cf}]/u.test(title)||!title.isWellFormed())throw Error('请填写 1 到 72 个字符的会话名称')
   // Only bind the explicitly confirmed destination. Never import history,
   // attachments, the parent's permission mode or a default site.
   let route={workerKind:'branch',siteId:null,keyId:null,model:'待选通道'}
   if(packet.route!=null){
    const {workerKind,model,siteId,keyId}=packet.route
    route={workerKind,model,siteId,keyId}
    const {revision,conv}=source(parent.id)
    validate({sourceId:parent.id,repo,sourceRevision:revision,route,body:'',rules:[]},{conv,revision})
   }
   sql.exec('BEGIN IMMEDIATE')
   try{
    const {id}=db.createConversation({title,workspacePath:repo||null,...route,mode:'direct',permissionModeV3:'ask'})
    db.updateConversation(id,{...route,permissionMode:'ask',permissionModeV3:'ask'})
    const row=db.getConversation(id)
    if(!row||Object.keys(route).some(k=>row[k]!==route[k])||row.permissionMode!=='ask'||row.permissionModeV3!=='ask')throw Error('新会话通道或权限保存失败，请重新选择')
    sql.exec('COMMIT')
    return row
   }catch(e){if(sql.isTransaction)sql.exec('ROLLBACK');throw e}
  }
  if(action==='paneRead'||action==='paneSend'){
   const snapshot=source(sourceId,{parentId:packet.parentId,repo:packet.repo})
   const {conv,rows,revision}=snapshot
   const {workerKind,siteId,keyId,model}=conv,route={workerKind,siteId,keyId,model}
   const recent=rows.slice(-60)
   // The error ledger persists codes, never provider strings. Only split an
   // exact diagnostic suffix from a matching assistant message for display.
   const notices={
    CANCELLED:'已停止接收。请核实已执行的操作。',
    INCOMPLETE:'接收不完整，已保留收到的内容。请核实原任务，未自动重试。',
    RESULT_UNKNOWN:'请求结果未知。请先核实原任务，未自动重试。'
   }
   const listing={messages:(chat.routeLedger?.hydrate(sourceId,recent)??recent).map(m=>{
    const note=m.sender==='assistant'&&notices[m.routeError?.code],body=m.content||'',suffix='\n\n> '+note
    const separate=note&&(body===note||body.endsWith(suffix))
    const content=separate?body.slice(0,body===note?0:-suffix.length):body
    return {id:m.id,sender:m.sender,content:content.slice(-50000),cut:content.length>50000,...(separate?{note}:{})}
   }),count:rows.length,running:!!chat.controllers?.has(sourceId)}
   let current
   try{
    if(conv.mode&&conv.mode!=='direct')throw Error()
    current=validate({sourceId,sourceRevision:revision,repo:conv.workspacePath||'',body:'',rules:[],route},snapshot)
   }catch{
    if(action==='paneRead')return {...listing,readonly:true}
    throw Error('分屏通道已变化，请回到驾驶舱重新核对')
   }
   const stamp=createHmac('sha256',secret).update(JSON.stringify([revision,packet.parentId,current.fingerprint])).digest('hex')
   if(action==='paneRead')return {...listing,stamp,name:current.name,endpoint:current.endpoint,credential:current.credential,model}
   if(listing.running||packet.stamp!==stamp)throw Error('会话或接收方已变化，请刷新后再发送')
   if(typeof packet.text!=='string'||!packet.text.trim()||packet.text.length>24000||!packet.text.isWellFormed())throw Error('请输入 1 到 24,000 个字符')
   const sent=await chat.sendMessage({conversationId:sourceId,content:packet.text,mode:'direct',permissionMode:'ask',...route,reasoningEffort:conv.reasoningEffort,contextBudgetK:conv.contextBudgetK})
   return {issue:sent?.routeError?.code||sent?.assistantMessage?.routeError?.code||null}
  }
  if(action==='snapshot'){
   const {rows,revision,conv}=source(sourceId)
   return {revision,repo:conv.workspacePath||'',messages:rows.filter(m=>['user','assistant'].includes(m.sender)&&m.content?.trim()).slice(-8).map(({id,sender,content})=>({id,sender,content:content.slice(0,4000),cut:content.length>4000}))}
  }
  if(action==='links'){
   if(typeof sourceId!=='string'||!db.getConversation(sourceId))return []
   return sql.prepare('SELECT source,child,state,stamp FROM studio_handoffs WHERE source=? OR child=? ORDER BY stamp DESC LIMIT 50').all(sourceId,sourceId).map(r=>{
    const back=r.child===sourceId,other=back?r.source:r.child,conv=db.getConversation(other)
    return conv?{other,back,title:conv.title,state:r.state,stamp:r.stamp}:null
   }).filter(Boolean)
  }
  if(action==='preview'){
   const {body,rules,repo,sourceRevision,route}=packet
   if(typeof body!=='string'||!body.trim()||body.length>limit||!body.isWellFormed()||body.includes('\0'))throw Error('交接内容须在一至两万四千字之间')
   if(/(?:\b(?:sk|ghp|gho|github_pat)[-_][\w-]{12,}|bearer\s+\S{8,}|-----BEGIN [\w ]*PRIVATE KEY-----|(?:password|api[_-]?key)\s*[:=]\s*["']?\S{6,})/i.test(body))throw Error('正文疑似含凭据，请移除后重试')
   if(!route||!Array.isArray(rules))throw Error('请选择交接目标')
   const {workerKind,siteId,keyId,model}=route
   const p={sourceId,sourceRevision,repo,route:{workerKind,siteId,keyId,model},body:body.trim(),rules:rules.map(({id,revision,text})=>({id,revision,text}))}
   const {name,endpoint,fingerprint,credential}=validate(p),id=randomUUID()
   if(pending.size>=20)throw Error('预览过多，请关闭已有预览再试')
   pending.set(id,{p,fingerprint,until:Date.now()+300000})
   return {token:id,body:p.body,name,endpoint,model,credential}
  }
  if(action==='discard'){if(!pending.get(token)?.child)pending.delete(token);return true}
  const slot=pending.get(token)
  if(!slot)throw Error('预览已使用或过期，请重新核对')
  const {p}=slot
  if(action==='reserve'){
   if(slot.child)throw Error('已经提交，请核对任务状态')
   const {conv,fingerprint}=validate(p)
   if(slot.fingerprint!==fingerprint)throw Error(stale)
   const draft=seal(packet.saveDraft)
   sql.exec('BEGIN IMMEDIATE')
   try{
    if(draft)sql.prepare('INSERT OR REPLACE INTO studio_handoff_drafts VALUES (?,?,?)').run(p.sourceId,draft,Date.now())

    const child=db.createConversation({title:'接力 · '+(conv.title||'新任务').slice(0,50),workspacePath:conv.workspacePath||null,...p.route,permissionModeV3:'ask',reasoningEffort:conv.reasoningEffort||'high',contextBudgetK:conv.contextBudgetK||128})
    db.updateConversation(child.id,{permissionMode:'ask',permissionModeV3:'ask',...p.route})
    sql.prepare('INSERT INTO studio_handoffs VALUES(?,?,?,?,?)').run(token,p.sourceId,child.id,'reserved',Date.now())
    sql.exec('COMMIT');slot.child=child.id
    return {child:db.getConversation(child.id)}
   }catch(e){sql.exec('ROLLBACK');throw e}
  }
  if(action!=='execute'||!slot.child)throw Error('请先确认交接')
  pending.delete(token)
  const child=db.getConversation(slot.child)
  let dispatched=false
  try{
   if(!child||db.listMessages(child.id).length||Object.keys(p.route).some(k=>child[k]!==p.route[k])||(child.workspacePath||'')!==(p.repo||'')||child.permissionMode!=='ask'||child.permissionModeV3!=='ask'||slot.fingerprint!==validate(p).fingerprint)throw Error(stale)
   mark.run('sending',token);dispatched=true
   const result=await chat.sendMessage({conversationId:child.id,content:p.body,mode:'direct',permissionMode:'ask',...p.route,
    reasoningEffort:child.reasoningEffort,contextBudgetK:child.contextBudgetK,
    handoff:{...p.route,sourceId:p.sourceId,sourceRevision:p.sourceRevision,workspaceId:p.repo||null,requestId:token}})
   const error=result?.routeError||result?.assistantMessage?.routeError
   mark.run(error?.code==='CANCELLED'?'cancelled':error?'review':result?.assistantMessage?'done':'unknown',token)
   return {routeError:error||null}
  }catch(e){
   mark.run(dispatched?'unknown':'stopped',token)
   throw Error(dispatched?'结果待核对，请查看新会话，勿重复发送':stale)
  }
 }
}
module.exports={createHandoff}
