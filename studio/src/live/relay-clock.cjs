'use strict'
const {randomUUID}=require('node:crypto')
const KIND='studio.reminder.v1'
function createClock({db,electron,engine,window,atomic,audit,check}){
  const {powerMonitor:pm,Notification}=electron
  let timer,disposed=false,suspended=false,locked=false,failed=false
  const visible=new Set()
  const reminders=db.prepare('SELECT trigger_id AS id,name AS text,next_fire_at AS due,CAST(schedule_spec AS INTEGER) AS interval FROM daemon_triggers WHERE kind=? ORDER BY enabled DESC,next_fire_at,created_at DESC')
  const alerts=db.prepare("SELECT briefing_id AS id,title AS text,CAST(summary_md AS INTEGER) AS count,created_at AS time FROM daemon_briefings WHERE briefing_id GLOB 'relay:*' AND delivered=0 ORDER BY created_at DESC LIMIT 100")
  function supported(){
    try{return !!Notification?.isSupported()}catch{return false}
  }
  function notify(count){
    if(!supported())return
    try{
      const n=new Notification({title:'Patter 工作室',body:'有 '+count+' 项提醒到期，请打开定时提醒查看。'})
      n.on('click',()=>{const w=window();if(w&&!w.isDestroyed()){w.show();w.focus()}})
      n.on('failed',()=>{visible.delete(n);failed=true})
      n.on('close',()=>visible.delete(n))
      visible.add(n)
      n.show()
    }catch{failed=true}
  }
  function tick(){
    clearTimeout(timer)
    if(disposed||suspended||locked)return
    let wait=60000
    try{
      if(pm?.getSystemIdleState?.(1)==='locked')return
      const now=Date.now()
      const due=db.prepare('SELECT trigger_id AS id,name AS text,next_fire_at AS due,CAST(schedule_spec AS INTEGER) AS interval FROM daemon_triggers WHERE kind=? AND enabled=1 AND next_fire_at<=?').all(KIND,now)
      if(due.length){
        const issued=atomic(()=>{
          let count=0
          for(const item of due){
            const next=item.interval?engine('triggerScheduler780').reconcileMisfiresOnResume(
              [{enabled:true,triggerId:item.id,intervalMs:item.interval,nextFireAt:item.due}],{resumedAtMs:now})[0]:null
            const changed=db.prepare('UPDATE daemon_triggers SET enabled=?,last_fired_at=?,next_fire_at=? WHERE trigger_id=? AND enabled=1 AND next_fire_at=?')
              .run(next?1:0,now,next?.nextScheduledAt??null,item.id,item.due)
            if(!changed.changes)continue
            db.prepare('INSERT INTO daemon_briefings(briefing_id,trigger_id,title,summary_md,created_at) VALUES(?,?,?,?,?)')
              .run('relay:'+item.id+':'+item.due,item.id,item.text,String(next?.missedCount||1),now)
            count++
          }
          return count
        })
        if(issued){notify(issued);audit?.(14,'reminder','ok')}
      }
      const next=db.prepare('SELECT min(next_fire_at) AS due FROM daemon_triggers WHERE kind=? AND enabled=1').get(KIND).due
      if(next)wait=Math.min(wait,Math.max(10,next-Date.now()))
    }catch{wait=5000;try{audit?.(14,'reminder','error')}catch{}}
    finally{if(!disposed){timer=setTimeout(tick,wait);timer.unref()}}
  }
  const handlers={
    suspend(){suspended=true;clearTimeout(timer)},resume(){suspended=false;tick()},
    'lock-screen'(){locked=true;clearTimeout(timer)},'unlock-screen'(){locked=false;tick()}
  }
  for(const [name,cb] of Object.entries(handlers))pm?.on?.(name,cb)
  tick()
  function run(q){
    const now=Date.now()
    if(q.action==='schedule'){
      const {due,interval}=q
      if(!Number.isSafeInteger(due)||due<=now||due-now>315576000000)throw Error('请选择未来十年内的时间')
      if(!Number.isSafeInteger(interval)||!(interval===0||interval>=60000&&interval<=31536000000))throw Error('重复间隔至少一分钟')
      db.prepare('INSERT INTO daemon_triggers(trigger_id,kind,name,schedule_spec,next_fire_at,created_at) VALUES(?,?,?,?,?,?)')
        .run(randomUUID(),KIND,check(q.text,300),String(interval),due,now)
    }else if(q.action==='cancel'){
      if(!db.prepare('DELETE FROM daemon_triggers WHERE trigger_id=? AND kind=?').run(check(q.id,50),KIND).changes)throw Error('未找到提醒')
    }else if(q.action==='read'){
      db.prepare("DELETE FROM daemon_briefings WHERE briefing_id=? AND briefing_id GLOB 'relay:*'").run(check(q.id,100))
    }else if(q.action!=='list')throw Error('未知提醒操作')
    tick()
    return {system:supported()&&!failed,reminders:reminders.all(KIND),alerts:alerts.all()}
  }
  return {run,dispose(){
    disposed=true;clearTimeout(timer)
    for(const [name,cb] of Object.entries(handlers))pm?.removeListener?.(name,cb)
    for(const n of visible){try{n.close?.()}catch{}}
    visible.clear()
  }}
}
module.exports={createClock}
