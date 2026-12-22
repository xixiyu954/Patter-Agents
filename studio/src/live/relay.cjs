'use strict'
const {randomUUID,createHash}=require('node:crypto')
const {workspaceScope}=require('../desk.cjs')
const {createFlows}=require('../flows.cjs')
const {engines}=require('../plan.js')

function createRelay(ctx){
  const {db,engine}=ctx
  function atomic(fn){
    db.exec('SAVEPOINT studio_relay')
    try{const data=fn();db.exec('RELEASE studio_relay');return data}
    catch(error){db.exec('ROLLBACK TO studio_relay; RELEASE studio_relay');throw error}
  }
  function check(s,max=16384){
    if(typeof s!=='string'||!s.trim()||!s.isWellFormed()||s.includes('\0')||s.length>max)
      throw Error('请填写有效内容，最多 '+max+' 字')
    return s.trim()
  }
  const local={...ctx,atomic,check}
  const reminders=require('./relay-clock.cjs').createClock(local)
  let flows,link,disposed=false
  function getFlows(){return flows||=createFlows(db).run}
  const prefix=scope=>'relay:'+scope+':'
  const decode=row=>({id:row.id,owner:row.owner,version:row.version,time:row.time,...JSON.parse(row.value)})
  const select='SELECT key AS id,owner_agent AS owner,generation AS version,value_json AS value,updated_at_ms AS time FROM p830_blackboard_entries'
  function cards(scope){
    return db.prepare(select+' WHERE key GLOB ? ORDER BY updated_at_ms DESC,rowid DESC')
      .all(prefix(scope)+'*').map(decode).filter(c=>!c.archived)
  }
  function card(scope,id){
    if(typeof id==='string'&&id.startsWith(prefix(scope))){
      const row=db.prepare(select+' WHERE key=?').get(id)
      if(row&&!JSON.parse(row.value).archived)return decode(row)
    }
    throw Error('未找到当前范围的卡片')
  }
  function create(scope,{title,text,owner},handoff){
    const id=prefix(scope)+randomUUID(), now=Date.now()
    const history=handoff?[{time:now,from:handoff.from,to:owner,note:handoff.note,version:0,action:'transfer'}]:[]
    const value={title:check(title,100),text:check(text,16384),history}
    db.prepare('INSERT INTO p830_blackboard_entries(key,owner_agent,generation,value_json,updated_at_ms) VALUES(?,?,1,?,?)')
      .run(id,check(owner,40),JSON.stringify(value),now)
    return id
  }
  function update(scope,q){
    const {id,version,owner,action}=q,c=card(scope,id)
    if(version!==c.version)throw Error('版本已变化，请刷新卡片再操作')
    if(owner!==c.owner)throw Error('请由卡片当前负责角色操作')
    const now=Date.now(),transfer=action==='transfer'||action==='receive',to=transfer?check(q.to,40):owner
    const text=action==='edit'?check(q.text):c.text
    if(action==='transfer'&&to===owner)throw Error('请选择另一位接手人')
    const history=c.history.slice(-19)
    const note=transfer&&q.note?check(q.note,500):''
    history.push({time:now,from:action==='receive'?q.from:owner,to,note,version,action:transfer?'transfer':action})
    const value=JSON.stringify({title:c.title,text,history,archived:action==='archive'})
    const result=db.prepare('UPDATE p830_blackboard_entries SET value_json=?,owner_agent=?,generation=generation+1,updated_at_ms=? WHERE key=? AND generation=? AND owner_agent=?')
      .run(value,to,now,id,version,owner)
    if(!result.changes)throw Error('版本已变化，请刷新再操作')
    if(transfer){
      const digest=createHash('sha256').update(value).digest('hex')
      db.prepare("INSERT INTO p830_a2a_handoffs(handoff_id,from_agent,to_agent,capability_tag,payload_sha256,status,created_at_ms) VALUES(?,?,?,?,?,'completed',?)")
        .run(randomUUID(),owner,to,id,digest,now)
    }
  }
  function board(scope,q){
    if(q.action==='draft'){
      const c=card(scope,q.id)
      if(c.version!==q.version)throw Error('版本已变化，请刷新卡片再操作')
      const latest=c.history.findLast(h=>h.action==='transfer')
      return {draft:'【协作黑板 · '+c.owner+'】'+c.title+'\n'+c.text+(latest?.note?'\n交接说明 · '+latest.note:'')}
    }
    if(q.action==='create')create(scope,q)
    else if(q.action==='fromFlow'){
      const {rows,goal}=getFlows()({action:'open',scope,id:q.id})
      for(const row of rows.filter(r=>r.enabled)){
        const deps=row.dependsOn.map(id=>rows.find(r=>r.id===id).title)
        const text=[goal,engines[row.engine],deps.length?'前置分工 · '+deps.join('、'):'',row.prompt].filter(Boolean).join('\n')
        create(scope,{title:row.title,owner:engines[row.engine],text})
      }
    }else if(['archive','transfer','edit'].includes(q.action))update(scope,q)
    else if(q.action!=='list')throw Error('未找到黑板操作')
    return {cards:cards(scope),flows:getFlows()({action:'list',scope}).items}
  }
  async function run(q){
    if(disposed)throw Error('协作工具已关闭')
    if(q.round===14)return reminders.run(q)
    const scope=q.repo?workspaceScope(q.repo):'global'
    if(q.round===19)return atomic(()=>board(scope,q))
    if(q.round!==11&&q.round!==15)throw Error('未知协作操作')
    link||=require('./relay-sync.cjs').createLink({...local,cards,card,create,update,flows:getFlows()})
    return link.run(scope,q)
  }
  return {run,dispose(){disposed=true;reminders.dispose();link?.dispose()}}
}
module.exports={createRelay}
