'use strict'
const {randomUUID}=require('node:crypto')
const {parseOutput,splitText}=require('./transcript.cjs')
const instances=new WeakMap()
const defaults={port:0,headerSec:1080,idleSec:960,limit:0,capture:true,captureGateway:false,streamChat:false,threshold:5,refresh:0,pins:[],watch:[],aliases:{}}
const live=new Set(['waiting','stream'])
function settings(old,patch){
 if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('请检查保护设置')
 const next={...old}
 for(const [k,v] of Object.entries(patch)){
  const ranges={port:[0,65535],headerSec:[30,3600],idleSec:[30,3600],limit:[0,131072],threshold:[0,100000],refresh:[0,1440]}
  if(Object.hasOwn(ranges,k)){
   const [lo,hi]=ranges[k]
   if(!Number.isInteger(v)||v<lo||v>hi||(k==='port'&&v>0&&v<1024)||(k==='limit'&&v!==0&&v<256)||(k==='refresh'&&v!==0&&v<5))throw Error('请检查数值范围')
  }else if(['capture','captureGateway','streamChat'].includes(k)){
   if(typeof v!=='boolean')throw Error('请检查记录选项')
  }else if(['pins','watch'].includes(k)){
   if(!Array.isArray(v)||v.length>160||v.some(x=>typeof x!=='string'||x.length>512))throw Error('请检查关注的通道')
  }else if(k==='aliases'){
   if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length>100||Object.entries(v).some(([id,s])=>id.length>256||typeof s!=='string'||s.length>32))throw Error('请检查分组名')
  }else throw Error('未知设置')
  next[k]=v
 }
 return next
}
function openLog(db){
 if(instances.has(db))return instances.get(db)
 db.exec("CREATE TABLE IF NOT EXISTS studio_transit(id TEXT PRIMARY KEY,model TEXT,protocol TEXT,source TEXT,state TEXT,started INTEGER,updated INTEGER,first INTEGER,bytes INTEGER,chars INTEGER,http INTEGER,overflow INTEGER,retain INTEGER);CREATE TABLE IF NOT EXISTS studio_transit_chunks(seq INTEGER PRIMARY KEY,id TEXT,part TEXT);CREATE INDEX IF NOT EXISTS transit_idx ON studio_transit_chunks(id,seq);CREATE TABLE IF NOT EXISTS studio_transit_prefs(id INTEGER PRIMARY KEY,body TEXT);UPDATE studio_transit SET state='cut' WHERE state IN('waiting','stream')")
 const read=()=>db.prepare('SELECT body FROM studio_transit_prefs WHERE id=1').get()
 const cached=read()
 let prefs={...defaults}
 if(cached)try{prefs=settings(prefs,JSON.parse(cached.body))}catch{}
 const pending=new Map()
 const find=id=>{
  const r=typeof id==='string'&&db.prepare('SELECT * FROM studio_transit WHERE id=?').get(id)
  if(!r)throw Error('找不到这次请求')
  return r
 }
 function atomic(fn){
  db.exec('SAVEPOINT studio_transit_commit')
  try{fn();db.exec('RELEASE studio_transit_commit')}
  catch(err){db.exec('ROLLBACK TO studio_transit_commit');db.exec('RELEASE studio_transit_commit');throw err}
 }
 function prune(){
  const old=db.prepare("SELECT id FROM studio_transit WHERE state NOT IN ('waiting','stream') AND updated<?").all(Date.now()-30*86400000)
  const excess=db.prepare("SELECT id FROM studio_transit WHERE state NOT IN ('waiting','stream') ORDER BY updated DESC,rowid DESC LIMIT -1 OFFSET 20").all()
  for(const id of new Set([...old,...excess].map(r=>r.id)))discard(id)
 }
 function discard(id){
  if(live.has(find(id).state))throw Error('请等待请求结束再移除')
  atomic(()=>{
   db.prepare('DELETE FROM studio_transit_chunks WHERE id=?').run(id)
   db.prepare('DELETE FROM studio_transit WHERE id=?').run(id)
  })
 }
 const log={
  prefs:()=>prefs,
  change(patch){
   const next=settings(prefs,patch)
   db.prepare('INSERT OR REPLACE INTO studio_transit_prefs VALUES(1,?)').run(JSON.stringify(next))
   prefs=next
   return prefs
  },
  pending,discard,
  state(){prune();return {prefs,items:db.prepare('SELECT * FROM studio_transit ORDER BY started DESC,rowid DESC LIMIT 100').all()}},
  read(id){
   const r=find(id)
   const text=db.prepare('SELECT part FROM studio_transit_chunks WHERE id=? ORDER BY seq').all(id).map(x=>x.part).join('')
   return {...r,text}
  },
  start({model,protocol,source,retain}){
   const now=Date.now(),id=randomUUID()
   prune()
   db.prepare("INSERT INTO studio_transit VALUES(?,?,?,?,'waiting',?,?,NULL,0,0,NULL,0,?)").run(id,model,protocol,source,now,now,Number(retain))
   let committed=0,chars=0,bytes=0,buffer='',overflow=false,first=null,status=null,last=0,timer=null,closed=false
   const touch=db.prepare('UPDATE studio_transit SET state=?,updated=?,bytes=?,chars=?,first=?,http=?,overflow=? WHERE id=?')
   const insert=db.prepare('INSERT INTO studio_transit_chunks(id,part) VALUES(?,?)')
   function flush(state='stream'){
    if(closed)return
    clearTimeout(timer);timer=null
    last=Date.now()
    try{
     atomic(()=>{
      if(buffer)insert.run(id,buffer)
      touch.run(state,last,bytes,chars,first,status,Number(overflow),id)
     })
     committed=chars
    }catch{
     overflow=true;chars=committed
     try{touch.run(state,last,bytes,committed,first,status,1,id)}catch{}
    }
    buffer=''
   }
   function add(s){
    if(!retain||overflow||closed)return
    const left=4*1024*1024-chars
    if(s.length>left){s=s.slice(0,left).replace(/[\ud800-\udbff]$/,'');overflow=true}
    buffer+=s;chars+=s.length
   }
   function progress(n){
    if(closed)return
    bytes+=n
    if(n&&first===null)first=Date.now()
    if(buffer.length>=8192||Date.now()-last>=600)flush()
    else if(!timer)timer=setTimeout(flush,600)
   }
   function finish(state){
    if(closed)return
    flush(state);closed=true
    pending.delete(id)
    try{prune()}catch{}
   }
   pending.set(id,{finish})
   return {id,progress,finish,add,http(n){status=n}}
  }
 }
 instances.set(db,log)
 return log
}
// Only intercept a user-initiated close with live relay requests. Respect
// the application's existing quit flow and never hide without a tray.
function closeDecision(electron,owner,win,tray){
 let log
 try{log=instances.get(owner?.getRawDb())}catch{return ''}
 if(!log?.pending.size)return ''
 const actions=tray?['cancel','tray','exit']:['cancel','exit']
 const index=electron.dialog.showMessageBoxSync(win,{
  type:'question',title:'中转任务仍在进行',message:log.pending.size+' 个模型请求尚未结束',
  detail:'退出会断开连接。已启用记录的请求会保留收到的正文，未完成的内容可到中转台查看。',
  buttons:tray?['取消','转入托盘继续','停止并退出']:['取消','停止并退出'],defaultId:0,cancelId:0,noLink:true
 })
 const result=actions[index]||'cancel'
 if(result==='exit')for(const item of log.pending.values())item.finish('cut')
 return result
}
function policy(data,kind,prefs){
 const n=prefs.limit
 if(!n)return data
 const field=kind==='responses'?'max_output_tokens':kind==='messages'?'max_tokens':('max_completion_tokens' in data||data.reasoning_effort?'max_completion_tokens':'max_tokens')
 const before=data[field]??data.max_tokens
 const value=Number.isSafeInteger(before)&&before>0?Math.min(n,before):n
 const next={...data,[field]:value}
 if(field==='max_completion_tokens')delete next.max_tokens
 return next
}
function begin(owner,url,init){
 if(init.method!=='POST'||typeof init.body!=='string'||!owner?.getRawDb)return null
 let path,body,log
 try{
  path=new URL(url).pathname.replace(/\/$/,'')
  if(!/\/(chat\/completions|responses|messages)$/.test(path))return null
  body=JSON.parse(init.body)
  if(!body||typeof body.model!=='string')return null
  log=openLog(owner.getRawDb())
 }catch{return null}
 const protocol=path.endsWith('/responses')?'responses':path.endsWith('/messages')?'messages':'chat'
 const prefs=log.prefs()
 const source=init.patterGateway?'gateway':'studio',retain=init.patterGateway?prefs.captureGateway:prefs.capture
 const model=/^[\w.:/ @+-]{1,140}$/.test(body.model)&&!/(?:sk-|bearer |:\/\/)/i.test(body.model)?body.model:'自定义模型'
 let record
 try{record=log.start({protocol,source,model,retain})}catch{return null}
 const replacement=policy(body,protocol,prefs)
 const job={
  id:record.id,headerMs:prefs.headerSec*1000,idleMs:prefs.idleSec*1000,
  body:replacement===body?init.body:JSON.stringify(replacement),
  finish:record.finish,
  track(res,ctrl,release){
   record.http(res.status)
   if(!res.body){record.finish(res.ok?'cut':'error');release();return res}
   const sse=/text\/event-stream/i.test(res.headers.get('content-type')||'')
   const parser=res.ok?parseOutput(sse,record.add):null
   const reader=res.body.getReader()
   let settled=false,idle,control
   function finish(state){
    if(settled)return false
    settled=true;clearTimeout(idle);ctrl.signal.removeEventListener('abort',abort)
    // Keep the last complete JSON data line even if its blank separator never arrived.
    if(parser&&sse)try{parser.end()}catch{}
    record.finish(state);release()
    return true
   }
   function stop(state,err){
    if(!finish(state))return
    control.error(err)
    reader.cancel(err).catch(()=>{})
    if(!ctrl.signal.aborted)ctrl.abort()
   }
   const abort=()=>stop('cancelled',new Error('已取消本次请求'))
   const arm=()=>{
    clearTimeout(idle)
    idle=setTimeout(()=>stop('idle',new Error('中转响应空闲超时，已保留可恢复的正文')),job.idleMs)
   }
   const stream=new ReadableStream({
    start(c){control=c;ctrl.signal.addEventListener('abort',abort,{once:true});if(ctrl.signal.aborted)abort();else arm()},
    async pull(c){
     if(settled)return
     try{
      const {value,done}=await reader.read()
      if(settled)return
      if(done){
       const state=parser?parser.end():'error'
       finish(state)
       if(sse&&state==='cut'){c.error(new Error('中转流提前断开，未收到完整结束事件'));return}
       c.close();return
      }
      parser?.feed(value);record.progress(value.byteLength)
      arm();c.enqueue(value)
     }catch(err){
      if(!settled){finish(ctrl.signal.aborted?'cancelled':'cut');c.error(err)}
     }
    },
    cancel(reason){
     if(finish(!res.ok?'error':parser?.terminal||'cancelled'))return reader.cancel(reason).catch(()=>{})
    }
   })
   const response=new Response(stream,{status:res.status,statusText:res.statusText,headers:res.headers})
   Object.defineProperty(response.body,'patterIdleMs',{value:job.idleMs+5000})
   return response
  }
 }
 return job
}
async function guardedFetch(job,doFetch,controller,release){
 let timer,expired=false
 try{
  timer=setTimeout(()=>{expired=true;controller.abort()},job.headerMs)
  const res=await doFetch()
  clearTimeout(timer)
  return job.track(res,controller,release)
 }catch(err){
  clearTimeout(timer);release()
  job.finish(expired?'header':controller.signal.aborted?'cancelled':'error')
  if(expired)throw Error('等待中转响应头超时，尚未收到正文')
  throw err
 }
}
function createCabin(ctx){
 const {db,electron,window}=ctx
 const log=openLog(db)
 let bridge
 let meter=null
 function stats(force){
  try{
   const now=Date.now(),stamp=db.prepare("SELECT total_changes() AS writes,(SELECT data_version FROM pragma_data_version) AS version,date('now','localtime') AS today").get()
   const key=JSON.stringify(stamp)
   if(!force&&meter?.key===key&&now-meter.time<30000)return meter.rows
   const rows=db.prepare("SELECT date(created_at,'localtime') AS day,COUNT(*) calls,COALESCE(SUM(prompt_tokens+completion_tokens),0) tokens,COALESCE(SUM(cost_cny),0) cost, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) failures FROM usage_logs WHERE date(created_at,'localtime')>=date('now','localtime','-29 days') GROUP BY day ORDER BY day").all()
   meter={key,time:now,rows};return rows
  }catch{return []}
 }
 async function run(p){
  if(p.action==='state')return {...log.state(),week:stats(p.force),gateway:bridge?.status()||{running:false},updated:Date.now()}
  if(p.action==='peek'){
   const {items}=log.state()
   const records=items.map(({id,started,state,source,protocol,model,retain,chars,overflow,http})=>({id,started,state,source,protocol,model,retain,chars,overflow,http}))
   return {records,active:items.filter(r=>live.has(r.state)).length,gateway:bridge?.running()||false,latest:items.find(r=>['cut','idle','header','limit','error'].includes(r.state)&&r.retain&&r.chars>0&&!r.overflow)}
  }
  if(p.action==='preferences')return log.change(p.patch)
  if(p.action==='read')return log.read(p.id)
  if(p.action==='discard'){log.discard(p.id);return {ok:true}}
  if(p.action==='export'){
   const r=log.read(p.id)
   if(!r.text)throw Error('没有可保存的正文')
   const pick=await electron.dialog.showOpenDialog(window(),{title:'选择保存位置，将新建独立文件夹',properties:['openDirectory','createDirectory']})
   if(pick.canceled||!pick.filePaths?.[0])return {cancelled:true}
   const fs=require('node:fs/promises'),path=require('node:path')
   const dest=await fs.mkdtemp(path.join(pick.filePaths[0],'Patter-Output-'))
   const blocks=p.split===true?splitText(r.text):[r.text]
   for(const [i,text] of blocks.entries()){
    const f=path.join(dest,'part-'+String(i+1).padStart(3,'0')+(p.format==='md'?'.md':'.txt'))
    await fs.writeFile(f,text,{flag:'wx'})
    if((await fs.readFile(f,'utf8'))!==text)throw Error('导出校验失败，请检查磁盘空间')
   }
   await fs.writeFile(path.join(dest,'manifest.json'),JSON.stringify({state:r.state,chars:r.chars,parts:blocks.length,overflow:!!r.overflow,model:r.model,exported:Date.now()},null,2),{flag:'wx'})
   return {path:dest,parts:blocks.length}
  }
  if(['start','stop','rotate','copy','clientAdd','clientEdit','clientCopy','clientRotate','clientRevoke'].includes(p.action)){
   bridge||=require('./loopback.cjs').createLoopback({...ctx,options:log.prefs})
   return bridge.run({...p,port:log.prefs().port})
  }
  throw Error('未知中转操作')
 }
 function dispose(){for(const row of log.pending.values())row.finish('cut');return bridge?.stop()}
 return {run,dispose}
}
module.exports={closeDecision,createCabin,openLog,begin,parseOutput,splitText,policy,guardedFetch}
