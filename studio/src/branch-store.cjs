'use strict'
// This IPC has no send operation. Only a one-shot local preview can authorize
// copying a prefix. Connection metadata and permissions are always fresh.
const {randomUUID,createHash}=require('node:crypto')
const stale='原会话或工作区有变化，请重新核对'
const suspicious=/(?:\b(?:sk|pk|gh[pousr]|github_pat|xox[baprs])[-_][\w-]{10,}|\bbearer\s+\S{6,}|-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:password|api[_-]?key|access[_-]?token|secret|authorization|cookie|private[_-]?key)["']?\s*[:=：]\s*\S|(?:密钥|密码|令牌)\s*[:=：]\s*\S|https?:\/\/[^/\s]+:[^/\s]+@)/iu
const detached='branch'
function safeText(text){
 // Stop at the first attached file. A selected file can itself contain a
 // closing delimiter, so matching the next delimiter is not sufficient.
 const body=text.split(/【文件\s*·/u,1)[0]
 if(suspicious.test(body)||body.includes('【文件结束】')||!body.trim())return ''
 return body===text?body:body.trimEnd()
}
function createBranch(db,chat){
 const sql=db.getRawDb(),pending=new Map()
 sql.exec('CREATE TABLE IF NOT EXISTS studio_branches (child TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE, source TEXT REFERENCES conversations(id) ON DELETE SET NULL, message TEXT, stamp INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS studio_branches_source ON studio_branches(source,stamp)')
 function scope(id,repo,writing=false){
  if(typeof id!=='string'||!id||typeof repo!=='string')throw Error(stale)
  const conv=db.getConversation(id)
  if(!conv||(conv.workspacePath||'')!==repo)throw Error(stale)
  if(writing&&chat.controllers?.has(id))throw Error('当前会话正在生成，请稍后再试')
  return conv
 }
 function snapshot({sourceId,messageId,repo}){
  const conv=scope(sourceId,repo,true)
  if(typeof messageId!=='string'||!messageId)throw Error(stale)
  const messages=[],hash=createHash('sha256')
  hash.update(JSON.stringify([sourceId,messageId,repo,conv.updatedAt]))
  let omitted=0,size=0,found=false
  // Deliberately use the same order as PatterDatabase.listMessages. The
  // rowid is also the tie breaker of the index for equal timestamps.
  for(const row of sql.prepare('SELECT id,sender,content FROM messages WHERE conversation_id=? ORDER BY created_at ASC,rowid ASC').iterate(sourceId)){
   size+=row.content.length
   if(size>2000000||messages.length>=2000)throw Error('这段对话较长，请选取更早的消息，或通过交接会话精简内容')
   hash.update(JSON.stringify([row.id,row.sender,row.content]))
   const content=['user','assistant'].includes(row.sender)?safeText(row.content):''
   if(content!==row.content||!content)omitted++
   if(content)messages.push({sender:row.sender,content})
   if(row.id===messageId){found=true;break}
  }
  if(!found)throw Error(stale)
  if(!messages.length)throw Error('这段对话只有系统消息、附件或疑似凭据，没有可分支的正文')
  return {messages,omitted,revision:hash.digest('hex')}
 }
 function transaction(fn){
  sql.exec('BEGIN IMMEDIATE')
  try{
   const result=fn()
   sql.exec('COMMIT')
   return result
  }catch(e){if(sql.isTransaction)sql.exec('ROLLBACK');throw e}
 }
 function bind({sourceId,repo,route}){
  const conv=scope(sourceId,repo,true)
  // A new independent split pane has no source link or history. It follows the
  // same explicit one-time binding rule as a detached copy of a conversation.
  const blank=conv.model==='待选通道'&&!sql.prepare('SELECT 1 FROM messages WHERE conversation_id=? LIMIT 1').get(sourceId)
  if(conv.workerKind!==detached||conv.keyId||conv.siteId||!blank&&
      !sql.prepare('SELECT 1 FROM studio_branches WHERE child=?').get(sourceId))throw Error('仅未关联通道的会话可进行首次绑定')
  const {siteId,keyId,workerKind,model}=route||{}
  if(typeof model!=='string'||!model.trim()||model.length>120||/[\u0000-\u001f]/u.test(model)||suspicious.test(model))throw Error('请检查模型')
  if(!siteId&&!keyId){
   if(siteId!==null||keyId!==null||!['codex','antigravity'].includes(workerKind))throw Error('请重新选择本机通道')
   const config=db.v5?.listExternalAgentConfigs?.()?.get('ext:'+workerKind)
   if(workerKind==='codex'&&config?.gatewayConnected)throw Error('Codex 已连接网关，请先解除接管或选择中转通道')
   if(config?.enabled===false)throw Error('本机通道已停用')
  }else{
   if(typeof siteId!=='string'||typeof keyId!=='string'||!['api','codex'].includes(workerKind)||
      !db.getSite(siteId)||!db.listApiKeys().some(k=>k.enabled&&k.siteId===siteId&&k.id===keyId))
    throw Error('所选通道不可用，请检查站点和密钥')
  }
  return db.updateConversation(sourceId,{workerKind,model,siteId,keyId,permissionMode:'ask',permissionModeV3:'ask'})
 }
 return async function run(packet){
  const {action,sourceId,messageId,repo,token}=packet
  for(const [id,p] of pending)if(p.expires<=Date.now())pending.delete(id)
  if(action==='links'){
   scope(sourceId,repo)
   const parent=sql.prepare("SELECT c.id,c.title,b.message AS messageId FROM studio_branches b JOIN conversations c ON c.id=b.source WHERE b.child=? AND COALESCE(c.workspace_path,'')=?").get(sourceId,repo)
   const children=sql.prepare("SELECT c.id,c.title,b.message AS messageId FROM studio_branches b JOIN conversations c ON c.id=b.child WHERE b.source=? AND COALESCE(c.workspace_path,'')=? ORDER BY b.stamp DESC").all(sourceId,repo)
   return {parent:parent||null,children}
  }
  if(action==='bind')return transaction(()=>bind(packet))
  if(action==='discard'){pending.delete(token);return true}
  if(action==='preview'){
   if(pending.size>=20)throw Error('请先关闭其他分支预览后再试')
   const {messages,omitted,revision}=snapshot(packet)
   const id=randomUUID()
   pending.set(id,{sourceId,messageId,repo,revision,expires:Date.now()+300000})
   return {token:id,messages,count:messages.length,omitted}
  }
  if(action!=='create')throw Error('无效的分支操作')
  const check=pending.get(token)
  pending.delete(token)
  if(!check||check.sourceId!==sourceId||check.messageId!==messageId||check.repo!==repo)throw Error('分支预览已失效，请重新核对')
  const title=packet.title?.trim()
  if(!title||title.length>80||!title.isWellFormed()||/[\u0000-\u001f]/u.test(title)||suspicious.test(title))throw Error('请填写不含凭据的分支名称，最多 80 个字符')
  return transaction(()=>{
   const {messages,revision}=snapshot(packet)
   if(revision!==check.revision)throw Error(stale)
   const {id}=db.createConversation({title,workspacePath:repo||null,workerKind:detached,model:'待选通道',mode:'direct',permissionModeV3:'ask'})
   db.updateConversation(id,{siteId:null,keyId:null,permissionMode:'ask',permissionModeV3:'ask'})
   for(const {sender,content} of messages){
    db.addMessage({id:'msg-'+randomUUID(),conversationId:id,sender,content,authorName:sender==='user'?'我':'智能体'})
   }
   sql.prepare('INSERT INTO studio_branches(child,source,message,stamp) VALUES(?,?,?,?)').run(id,sourceId,messageId,Date.now())
   return {child:db.getConversation(id)}
  })
 }
}
module.exports={createBranch}
