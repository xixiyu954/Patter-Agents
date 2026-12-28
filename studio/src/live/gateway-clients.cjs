'use strict'
const {randomBytes,randomUUID,timingSafeEqual}=require('node:crypto')
const day=t=>{const d=new Date(t);return d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate()}
const token=()=>randomBytes(32).toString('base64url')
const label=name=>{
 if(typeof name!=='string'||!/^[\p{L}\p{N} ._-]{1,32}$/u.test(name.trim())||/sk-|bearer|[a-z0-9_-]{26,}/i.test(name))throw Error('请输入简短的客户端名称，不能包含令牌')
 return name.trim()
}
function limits(p){
 const {daily,rpm,concurrency,dailyTokens=0}=p
 for(const [v,max,min] of [[daily,1000000,1],[rpm,6000,1],[concurrency,4,1],[dailyTokens,1000000000,0]])
  if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('请核对客户端额度范围')
 return {daily,rpm,concurrency,dailyTokens}
}
function createClients({db,electron,route}){
 const list=new Map()
 let timer,clipboard
 const logs=[]
 db.exec('CREATE TABLE IF NOT EXISTS studio_client_usage(name TEXT NOT NULL,day INTEGER NOT NULL,total INTEGER NOT NULL,tokens INTEGER NOT NULL,PRIMARY KEY(name,day));CREATE TABLE IF NOT EXISTS studio_client_trace(id TEXT PRIMARY KEY,started INTEGER NOT NULL,data TEXT NOT NULL);')
 const upsert=db.prepare('INSERT INTO studio_client_usage VALUES(?,?,?,?) ON CONFLICT(name,day) DO UPDATE SET total=total+excluded.total,tokens=tokens+excluded.tokens')
 const read=db.prepare('SELECT total,tokens FROM studio_client_usage WHERE name=? AND day=?')
 const save=db.prepare('INSERT OR REPLACE INTO studio_client_trace VALUES(?,?,?)')
 const trim=db.prepare('DELETE FROM studio_client_trace WHERE rowid IN(SELECT rowid FROM studio_client_trace ORDER BY started DESC,rowid DESC LIMIT -1 OFFSET 200)')
 for(const row of db.prepare('SELECT data FROM studio_client_trace ORDER BY started DESC,rowid DESC LIMIT 200').all()){
  try{const r=JSON.parse(row.data);if(r.reason==='active')r.reason='unknown';logs.push(r)}catch{}
 }
 function forget(value){
  if(!value||value!==clipboard)return
  clearTimeout(timer)
  try{if(electron.clipboard.readText()===value)electron.clipboard.clear()}catch{}
  clipboard=''
 }
 function copy(value){
  if(!value)throw Error('令牌已失效')
  clearTimeout(timer);electron.clipboard.writeText(value);clipboard=value
  timer=setTimeout(()=>forget(value),60000);timer.unref?.()
 }
 function stop(){
  forget(clipboard)
  for(const c of list.values())c.token=''
  list.clear()
 }
 function pin(input){
  const {siteId,keyId,model}=input||{}
  const target={siteId,keyId,model}
  return {target,digest:route(target).digest}
 }
 function bound(c){
  if(!c.token)throw Error('客户端已失效')
  try{
   const results=[c.primary,c.backup].filter(Boolean).map(p=>{
    const now=route(p.target)
    if(!timingSafeEqual(p.digest,now.digest))throw Error()
    return {...now,target:p.target}
   })
   return results[c.until>Date.now()&&c.backup?1:0]
  }catch{
   forget(c.token);c.token=''
   throw Error('客户端绑定已失效，请撤销并重新配置')
  }
 }
 function run(p,config){
  if(p.action==='clientAdd'){
   const name=label(p.name)
   if(list.size>=24||[...list.values()].some(c=>c.name===name)||name==='默认令牌')throw Error('名称已使用或已达到 24 个客户端上限')
   const primary=pin(p.route||config),backup=p.fallback?pin(p.fallback):null
   if(backup&&(backup.target.model!==primary.target.model||backup.target.keyId===primary.target.keyId))throw Error('请为同一模型选择另一份后备凭据')
   const id=randomUUID()
   list.set(id,{id,name,...limits(p),primary,backup,token:token(),until:0,active:0})
   return
  }
  const c=list.get(p.id)
  if(!c)throw Error('客户端已失效')
  if(p.action==='clientRevoke'){forget(c.token);c.token='';list.delete(c.id);return}
  bound(c)
  if(p.action==='clientCopy')copy(c.token)
  else if(p.action==='clientRotate'){forget(c.token);c.token=token()}
  else if(p.action==='clientEdit')Object.assign(c,limits({...c,...p}))
  else throw Error('未知客户端操作')
 }
 function match(key){
  if(!key||Buffer.byteLength(key)!==43)return
  const buf=Buffer.from(key)
  for(const c of list.values())if(c.token&&timingSafeEqual(buf,Buffer.from(c.token)))return c
 }
 const activity=new Map(),activeByName=new Map()
 const usage=(name,t)=>read.get(name,day(t))||{total:0,tokens:0}
 function status(){
  const now=Date.now()
  return {clients:[...list.values()].map(c=>{
   const {total,tokens}=usage(c.name,now)
   return {id:c.id,name:c.name,daily:c.daily,dailyTokens:c.dailyTokens,rpm:c.rpm,concurrency:c.concurrency,today:total,tokens,
    active:activeByName.get(c.name)||0,disabled:!c.token,route:c.primary.target,fallback:c.backup?.target,until:c.until>now?c.until:0}
  }),requests:logs.slice(0,100).map(r=>({...r}))}
 }
 function admit(client,target,protocol,res,full){
  const started=Date.now(),name=client?.name||'默认令牌'
  const {total,tokens}=usage(name,started)
  const hits=(activity.get(name)||[]).filter(t=>t>started-60000)
  const reason=client&&total>=client.daily?'daily':client?.dailyTokens&&tokens>=client.dailyTokens?'tokens':
    client&&hits.length>=client.rpm?'rpm':full||client&&(activeByName.get(name)||0)>=client.concurrency?'concurrency':''
  const r={id:randomUUID(),clientId:client?.id||'default',name,started,...target,protocol,backup:!!client&&client.backup?.target===target,
   code:reason?429:0,reason:reason||'active',ms:0,tokens:0}
  // A rejected local ledger write must never charge an unforwarded request.
  // Keep this transaction synchronous, including when the owner has one open.
  db.exec('SAVEPOINT studio_client_admit')
  try{
   if(!reason)upsert.run(name,day(started),1,0)
   save.run(r.id,started,JSON.stringify(r));trim.run()
   db.exec('RELEASE studio_client_admit')
  }catch(e){
   try{db.exec('ROLLBACK TO studio_client_admit; RELEASE studio_client_admit')}catch{}
   throw e
  }
  res.setHeader('x-patter-request-id',r.id)
  logs.unshift(r);logs.length=Math.min(200,logs.length)
  if(reason){
   const next=new Date(started);next.setHours(24,0,0,0)
   const wait=reason==='rpm'?hits[0]+60000-started:reason==='concurrency'?2000:next-started
   res.setHeader('Retry-After',String(Math.max(1,Math.ceil(wait/1000))))
   return {reason}
  }
  if(client){activeByName.set(name,(activeByName.get(name)||0)+1);hits.push(started);activity.set(name,hits)}
  let settled=false
  return {
   limited(wait){
    if(!settled&&client?.backup&&!r.backup)client.until=Math.max(client.until,Date.now()+1000*(wait??60))
   },
   finish(code,reason,count){
    if(settled)return
    settled=true
    if(client){const left=(activeByName.get(name)||1)-1;if(left)activeByName.set(name,left);else activeByName.delete(name)}
    r.ms=Math.max(0,Date.now()-started);r.code=code;r.reason=reason
    r.tokens=Number.isSafeInteger(count)&&count>0?count:0
    if(r.tokens)upsert.run(name,day(started),0,r.tokens)
    save.run(r.id,started,JSON.stringify(r));trim.run()
   }
  }
 }
 return {run,stop,match,bound,copy,forget,status,admit}
}
module.exports={createClients}
