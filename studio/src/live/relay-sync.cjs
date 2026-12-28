'use strict'
const {randomUUID}=require('node:crypto')
const {createLibrary}=require('../library.cjs')
const {openChannel,init,hash}=require('./relay-channel.cjs')

function createLink(ctx){
  const {db,check,atomic,engine,flows,cards,card,create,update}=ctx
  init(db)
  const library=createLibrary(db).run
  const {computeActionHash}=engine('remoteApprovalHitl790')
  const {redactSecrets}=engine('memoryService640')
  let ch,busy=false,disposed=false
  const ttl=24*60*60*1000
  const digest=data=>hash(JSON.stringify(data))
  const guard=(ok,msg='协作内容无效')=>{if(!ok)throw Error(msg)}
  const isDevice=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
  const token=v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v)
  function validate(e){
    guard(token(e.id)&&isDevice(e.by))
    if(e.type==='hello')return
    if(e.type==='message'){check(e.text,2000);return}
    if(e.type==='request'){
      guard(isDevice(e.to)&&e.by!==e.to&&Number.isSafeInteger(e.version)&&e.version>0&&isDevice(e.cardKey))
      check(e.title,100);check(e.owner,40);check(e.text,16000)
      guard(e.actionHash===actionHash(e))
      return
    }
    if(e.type==='decision'){
      guard(token(e.target)&&isDevice(e.actionHash)&&['approve','deny'].includes(e.decision))
      return
    }
    guard(e.type==='record'&&token(e.key)&&(e.parent===null||token(e.parent)))
    guard(['flow','memory','card'].includes(e.kind))
    const d=e.data
    if(d===null){guard(e.parent!==null);return}
    if(e.kind==='flow'){
      check(d.goal,32000);guard(typeof d.kind==='string'&&Array.isArray(d.rows)&&d.rows.length<=12)
      for(const row of d.rows){check(row.title,256);check(row.prompt,64000)}
    }else{
      check(d.text)
      if(e.kind==='card'){
        check(d.title,100);check(d.owner,40)
        if(d.handoff){check(d.handoff.from,40);if(d.handoff.note!=='')check(d.handoff.note,500)}
      }
    }
  }
  function local(scope,kind,id){
    if(kind==='memory'){
      const memo=db.prepare("SELECT summary AS text FROM agent_memories WHERE namespace=? AND scope_agent='studio' AND id=?").get(scope,id)
      guard(memo,'未找到记忆')
      return {text:memo.text}
    }
    if(kind==='flow')return flows({scope,action:'open',id})
    guard(kind==='card')
    const c=card(scope,id)
    const last=c.history.findLast(h=>h.action==='transfer')
    return {title:c.title,text:c.text,owner:c.owner,handoff:last?{from:last.from,note:last.note}:null}
  }
  function redacted(data){
    guard(redactSecrets(JSON.stringify(data))===JSON.stringify(data),'发现疑似密钥，请先删除后再分享')
    return data
  }
  function catalog(scope){
    const docs=flows({scope,action:'list'}).items.map(f=>({kind:'flow',id:f.id,label:f.goal.slice(0,100)}))
    const notes=db.prepare("SELECT id,substr(summary,1,100) AS label FROM agent_memories WHERE namespace=? AND scope_agent='studio' ORDER BY updated_at DESC").all(scope)
    return [...docs,...notes.map(m=>({...m,kind:'memory'})),...cards(scope).map(c=>({id:c.id,label:c.title,kind:'card'}))]
  }
  const find=db.prepare('SELECT * FROM relay_links WHERE room=? AND key=?')
  const linked=db.prepare('SELECT * FROM relay_links WHERE room=? AND local=?')
  const saveLink=db.prepare('INSERT INTO relay_links(room,key,kind,local,head,digest) VALUES(?,?,?,?,?,?) ON CONFLICT(room,key) DO UPDATE SET local=excluded.local,head=excluded.head,digest=excluded.digest')
  function push(q){
    const id=check(q.id,150),link=linked.get(ch.room,id)
    const data=redacted(local(ch.scope,q.kind,id))
    guard(!link||link.kind===q.kind)
    guard(link?.digest!==digest(data),'内容与上次同步一致')
    const e=ch.post('record',{kind:q.kind,key:link?.key||randomUUID(),parent:link?.head||null,data})
    saveLink.run(ch.room,e.key,e.kind,id,e.id,digest(data))
  }
  function removed(scope,items=catalog(scope)){
    const active=new Set(items.map(i=>i.id))
    return db.prepare('SELECT * FROM relay_links WHERE room=?').all(ch.room).filter(row=>{
      return row.digest!==digest(null)&&!active.has(row.local)
    })
  }
  // Each shared item is a chain of immutable, signed versions. Keep concurrent
  // tips separate, and suppress superseded revisions regardless of arrival order.
  function parent(e){
    const p=ch.events.get(e.parent)
    return p?.type==='record'&&p.key===e.key&&p.kind===e.kind?p:null
  }
  function pending(){
    const records=[...ch.events.values()].filter(e=>e.type==='record')
    const older=new Set(records.map(e=>parent(e)?.id))
    return records.filter(e=>!e.seen&&!older.has(e.id)).sort((a,b)=>b.time-a.time)
  }
  function follows(e,head){
    for(let p=parent(e),left=ch.events.size;p&&left-->0;p=parent(p))if(p.id===head)return true
    return false
  }
  function compare(e){
    const prior=find.get(ch.room,e.key)
    let current=null
    if(prior)try{current=local(ch.scope,prior.kind,prior.local)}catch{}
    const conflict=!!prior&&(prior.kind!==e.kind||!follows(e,prior.head)||digest(current)!==prior.digest)
    return {prior,current,conflict}
  }
  function store(e,id){
    const {scope}=ch,d=e.data
    // The library orders by edited time and truncates to 50 rows. Associate
    // only the row inserted by this synchronous transaction, even after a clock change.
    const inserted=table=>{
      const mark=db.prepare('SELECT coalesce(max(rowid),0) AS n FROM '+table).get().n
      return ()=>db.prepare('SELECT id FROM '+table+' WHERE rowid>? ORDER BY rowid LIMIT 1').get(mark).id
    }
    if(e.kind==='flow'){
      const result=!id&&inserted('studio_workflows')
      flows({scope,action:'save',goal:d.goal,kind:d.kind,rows:d.rows,...(id?{id}:{})})
      return id||result()
    }
    if(e.kind==='memory'){
      const updatedAt=id?db.prepare("SELECT updated_at FROM agent_memories WHERE id=? AND namespace=? AND scope_agent='studio'").get(id,scope)?.updated_at:undefined
      const result=!id&&inserted('agent_memories')
      library({scope,action:id?'edit':'save',id,updatedAt,text:d.text})
      return id||result()
    }
    if(!id)return create(scope,d,d.handoff)
    const c=card(scope,id)
    if(c.text!==d.text)update(scope,{...c,action:'edit',text:d.text})
    if(c.owner!==d.owner||d.handoff&&digest(local(scope,'card',id).handoff)!==digest(d.handoff))
      update(scope,{...card(scope,id),action:'receive',to:d.owner,from:d.handoff?.from||c.owner,note:d.handoff?.note||''})
    return id
  }
  function apply(q){
    const e=pending().find(r=>r.id===q.id)
    guard(e,'已处理或找不到此变更')
    const {prior,current,conflict}=compare(e)
    atomic(()=>{
      if(q.action==='apply'){
        guard(!conflict||q.copy===true&&e.data!==null,'版本冲突，请另存副本或保留本机内容')
        let id=prior?.local
        if(e.data===null){
          if(current){
            guard(q.confirm===true,'移除本机内容需要确认')
            if(e.kind==='card')update(ch.scope,{...card(ch.scope,id),action:'archive'})
            else (e.kind==='memory'?library:flows)({scope:ch.scope,action:'remove',id})
          }
        }else{
          guard(!current||q.copy===true||q.confirm===true,'覆盖本机内容需要确认')
          id=store(e,q.copy===true?undefined:id)
        }
        if(id)saveLink.run(ch.room,e.key,e.kind,id,e.id,digest(e.data?local(ch.scope,e.kind,id):null))
      }
      db.prepare('UPDATE relay_events SET seen=1 WHERE room=? AND id=?').run(ch.room,e.id)
    })
    e.seen=true
  }
  // The only remotely reviewable action is adding this exact local card to Studio memory.
  function actionHash({cardKey,version,title,owner,text,to}){
    return computeActionHash('studio.addMemory',{cardKey,version,title,owner,text,to})
  }
  function request(q){
    guard(ch.status().peers.includes(q.to),'请选择另一台已连接的设备')
    const c=card(ch.scope,q.id)
    guard(c.version===q.version,'卡片已变化，请刷新后重新选择')
    const body=redacted({cardKey:hash(c.id),version:c.version,title:c.title,owner:c.owner,text:c.text,to:q.to})
    guard(c.text.length<=16000,'请先将卡片正文精简到 16000 字以内')
    ch.post('request',{...body,actionHash:actionHash(body)})
  }
  const consumed=db.prepare('SELECT 1 FROM relay_published WHERE room=? AND id=?')
  db.exec('CREATE TABLE IF NOT EXISTS relay_expired(room TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(room,id))')
  const expired=db.prepare('SELECT 1 FROM relay_expired WHERE room=? AND id=?')
  const expire=db.prepare('INSERT OR IGNORE INTO relay_expired VALUES(?,?)')
  function approvals(){
    const all=[...ch.events.values()]
    const replies=new Map()
    for(const e of all)if(e.type==='decision'){
      const r=ch.events.get(e.target)
      if(r?.type==='request'&&r.to===e.by&&e.actionHash===r.actionHash&&e.time>=r.time&&e.time<r.time+ttl&&!replies.has(e.target))
        replies.set(e.target,e.decision)
    }
    const mine=new Map(cards(ch.scope).map(c=>[hash(c.id),c]))
    return all.filter(e=>e.type==='request'&&(e.by===ch.device||e.to===ch.device)).reverse().map(r=>{
      const expires=r.time+ttl,reply=replies.get(r.id),c=mine.get(r.cardKey)
      let status='pending'
      if(consumed.get(ch.room,r.id))status='published'
      else if(reply==='deny')status='denied'
      else if(expired.get(ch.room,r.id))status='expired'
      else if(Date.now()>=expires){expire.run(ch.room,r.id);status='expired'}
      else if(r.by===ch.device&&(!c||actionHash({...c,to:r.to,cardKey:r.cardKey})!==r.actionHash))status='stale'
      else if(reply==='approve')status='approved'
      return {id:r.id,by:r.by,to:r.to,owner:r.owner,title:r.title,text:r.text,version:r.version,time:r.time,expires,status,queued:r.queued}
    })
  }
  function decide(q){
    const r=approvals().find(r=>r.id===q.id)
    guard(r&&r.to===ch.device&&r.status==='pending'&&Date.now()>=r.time,'此请求不可审批，请核对设备、时钟和状态')
    guard(['approve','deny'].includes(q.decision),'请选择通过或驳回')
    ch.post('decision',{target:r.id,decision:q.decision,actionHash:ch.events.get(r.id).actionHash})
  }
  function publish(q){
    // Record expiration outside a failed publication's rollback boundary.
    const r=approvals().find(r=>r.id===q.id)
    guard(r&&r.by===ch.device&&r.status==='approved'&&Date.now()>=r.time&&Date.now()<r.expires,'审批无效或已使用，请重新核对')
    atomic(()=>{
      db.prepare('INSERT INTO relay_published VALUES(?,?)').run(ch.room,r.id)
      library({action:'save',scope:ch.scope,text:'【'+r.owner+'】'+r.title+'\n'+r.text})
    })
  }
  function list(scope,round){
    if(!ch||ch.scope!==scope)return {connected:false,scope}
    const base={...ch.status(),scope}
    const all=[...ch.events.values()].reverse()
    if(round===15){
      const messages=all.filter(e=>e.type==='message').map(({id,time,text,by,queued})=>({id,time,text,by,queued}))
      return {...base,messages,requests:approvals(),cards:cards(scope)}
    }
    const inbox=pending().map(e=>{
      const {prior,current,conflict}=compare(e)
      // Preserve the existing causal chain and recheck on acceptance. The same
      // pair of payload hashes gives a repeatable reference on either profile.
      const extra=conflict?{
        conflictId:engine('physicalDualSync870').deterministicConflictId(e.key,digest(current),digest(e.data)),
        reason:prior.kind!==e.kind?'类型已改变':!current?'本机已移除':digest(current)!==prior.digest?'已在本机修改':'两端版本已分叉'
      }:{}
      return {id:e.id,kind:e.kind,data:e.data,by:e.by,time:e.time,current,conflict,...extra}
    })
    const items=catalog(scope)
    return {...base,items,inbox,removed:removed(scope,items)}
  }
  async function run(scope,q){
    guard(!disposed&&!busy,'协作目录正在处理，请稍后重试')
    const {action,round}=q
    busy=true
    try{
      if(action==='list')return list(scope,round)
      if(action==='lock'){ch?.close();ch=null;return list(scope,round)}
      if(action==='connect'){
        const next=await openChannel(ctx,scope,q.passphrase,validate)
        if(!next)return {...list(scope,round),canceled:true}
        if(disposed){next.close();throw Error('工作室已退出')}
        ch?.close();ch=next
      }
      guard(ch&&ch.scope===scope,'请先连接当前范围的协作目录')
      if(action==='sync'||action==='connect')await ch.sync()
      else if(round===11&&['apply','ignore'].includes(action))apply(q)
      else if(round===15&&action==='publish')publish(q)
      else{
        if(round===11&&action==='push')push(q)
        else if(round===11&&action==='withdraw'){
          const row=removed(scope).find(row=>row.local===q.id)
          guard(row&&q.confirm===true,'请确认移除已删除的共享记录')
          const e=ch.post('record',{kind:row.kind,key:row.key,parent:row.head,data:null})
          saveLink.run(ch.room,e.key,e.kind,row.local,e.id,digest(null))
        }else if(round===15&&action==='send')ch.post('message',{text:redacted(check(q.text,2000))})
        else if(round===15&&action==='request')request(q)
        else if(round===15&&action==='decide')decide(q)
        else throw Error('不支持该协作操作')
        await ch.sync()
      }
      return list(scope,round)
    }finally{busy=false}
  }
  return {run,dispose(){disposed=true;ch?.close();ch=null}}
}
module.exports={createLink}
