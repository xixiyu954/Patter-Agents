'use strict'
const model=require('./squad-model.cjs')
const {engines}=require('./plan')
const {assessSquad}=require('./features/review/review-flow.cjs')
module.exports=React=>{
 const {useState,useEffect,useRef}=React
 return function Squad({p,initial,initialId,close,changed,Dialog}){
  const [group,setGroup]=useState(initial),[busy,setBusy]=useState(false),lock=useRef(false)
  const [focus,setFocus]=useState(initialId||group.items[0].id),[issue,setIssue]=useState('')
  const [data,setData]=useState(null),[notes,setNotes]=useState({}),[confirm,setConfirm]=useState('')
  const existing=!!group.version, active=group.items.find(t=>t.id===focus)
  useEffect(()=>{
   let gone=false
   p.readSquad().then(state=>{if(!gone)setData(state)}).catch(()=>{if(!gone)setIssue('无法读取舰队状态，请关闭后重试')})
   return ()=>{gone=true}
  },[])
  const tasks=data?.tasks||p.tasks, task=tasks.find(t=>t.id===focus)
  const applied=group.items.some(it=>it.pending||it.run)
  const lookup=key=>tasks.find(t=>t.id===key)?.title||'任务已删除'
  const note=notes[focus]||{location:'',result:''}
  const update=patch=>{setIssue('');setGroup({...group,items:group.items.map(r=>r===active?{...r,...patch}:r)})}
  function annotate(patch){setIssue('');setNotes({...notes,[focus]:{...note,...patch}})}
  const {statuses,validation,ready,budget}=assessSquad(group,tasks,data?.sessions||[])
  const selected=statuses.find(s=>s.id===focus)
  const recheck=['accept','revoke','retry','archive']
  async function act(action){
   if(lock.current||!data)return
   if(['revoke','retry','archive'].includes(action)&&confirm!==action){setConfirm(action);return}
   setConfirm('');setBusy(true);lock.current=true;setIssue('')
   try{
    const next=structuredClone(group), item=next.items.find(r=>r.id===focus)
    const live=await p.readSquad()
    setData(live)
    if(action==='archive')next.archived=true
    else{
     const current=model.inspect(next,live.tasks,live.sessions).find(r=>r.id===focus)
     if(recheck.includes(action)){
      if(current.stamp!==selected?.stamp)throw Error('交付版本已更新，请核对后重试')
      if(action==='accept')model.accept(next,focus,live.tasks,live.sessions,note.location,note.result)
      if(action==='revoke')model.revoke(next,focus,'人工退回')
      if(action==='retry'){
       model.revoke(next,focus,'重新派发')
       item.spent=(item.spent||0)+(item.minutes??30)
       delete item.run;delete item.pending
      }
      if(!['accept','revoke'].includes(action)||current.task.status!==(action==='accept'?'done':'review')){
       const changedTask=await p.setSquadStatus(focus,action==='accept'?'done':action==='retry'?'todo':'review')
       item.updated=changedTask.updatedAt
       live.tasks=live.tasks.map(t=>t.id===focus?changedTask:t)
       setData({...live})
      }
     }
    }
    const saved=model.save(next)
    changed()
    if(action==='archive'||action==='save'){close();return}
    setGroup(saved)
    if(action==='review'){
     const rows=model.batch(saved,live.tasks,live.sessions)
     if(rows.length===0||ready.map(r=>r.id).join(',')!==rows.map(r=>r.id).join(','))throw Error('本批任务有变化，请重新核对')
     close();p.onSquad(saved.goal,rows)
    }else annotate({location:'',result:''})
   }catch(e){setIssue(e.message||'保存未完成，请刷新重试')}
   finally{lock.current=false;setBusy(false)}
  }
  const toggle=id=>update({deps:active.deps.includes(id)?active.deps.filter(k=>k!==id):[...active.deps,id]})
  const proof=active.proof,w=selected?.worker
  const warning={retry:'请先去舰队核实原任务已停止。重置会解除本项的关联，重新提交可能重复执行。',revoke:'将退回本项验收，原证据会保留，相关下游须重新核对。',archive:'将解除组队并保留任务卡。不会停止已提交的舰队或撤回已发送的内容。'}
  return <Dialog mode="squad" busy={busy} close={close}>
   <div className="bk-body sq-panel">
    <fieldset disabled={busy}>
    <label>共同目标<input data-bk-focus="" data-testid="squad-goal" readOnly={applied} maxLength={500} value={group.goal} placeholder="写下发给本批所有执行者的目标" onChange={e=>{setGroup({...group,goal:e.target.value});setIssue('')}}/></label>
    <div className="sq-budget">
      <label>总工时预算 · 小时<input type="number" min=".25" max="960" step=".25" data-testid="squad-hours" disabled={busy} value={group.hours??group.items.length/2} onChange={e=>{setGroup({...group,hours:e.target.value===''?'':Number(e.target.value)});setIssue('')}}/></label>
      <label>当前分工 · 分钟<input type="number" min="1" max="57600" data-testid="squad-minutes" disabled={busy||!!active.run||!!active.pending} value={active.minutes??30} onChange={e=>update({minutes:e.target.value===''?'':Number(e.target.value)})}/></label>
      <div aria-live="polite">{budget&&<><strong>计划 {budget.planned} / {budget.limit} 分钟</strong><span>　峰值 {budget.peak} 人 · 按批约 {budget.critical} 分钟</span></>}<small>重试计入原分工工时。用于送审前估算，运行中不自动停机。</small></div>
    </div>
    <div className="sq-columns">
     <nav aria-label="本组任务">{group.items.map((r,i)=>{
      const item=statuses.find(t=>t.id===r.id)
      return <button key={r.id} aria-pressed={r===active} data-testid="squad-item" onClick={()=>{setFocus(r.id);setConfirm('');setIssue('')}}>
       <strong>{i+1}　{lookup(r.id)}</strong><small>{engines[r.engine]} · {item?.label||'待规划'}</small>
      </button>
     })}</nav>
     <section className="sq-editor" key={focus}>
      <h3>{task?.title||'任务已删除'}</h3>
      <p>{task?.description||'将以标题作为任务要求'}</p>
      <label>执行成员<select data-testid="squad-engine" disabled={applied} value={active.engine} onChange={e=>update({engine:e.target.value})}>
       {Object.entries(engines).map(([k,v])=><option value={k} key={k}>{v}</option>)}
      </select></label>
      <label>验收要求<input maxLength={300} readOnly={applied} value={active.criterion} onChange={e=>update({criterion:e.target.value})} placeholder="例如，交付 CSV 并核对行数"/></label>
      {group.items.length>1&&<div className="sq-deps"><span>等待以下任务验收</span>
       {group.items.filter(r=>r!==active).map(r=><label key={r.id}>
        <input type="checkbox" data-testid="squad-dependency" disabled={applied} checked={active.deps.includes(r.id)} onChange={()=>toggle(r.id)}/>{lookup(r.id)}
       </label>)}</div>}
      {active.run&&<p>舰队　{active.run.fleetId}<br/>{w?'修订 '+(w.revisionNumber||0)+' · '+(w.diffHash?.slice(0,12)||'未记录差异摘要')+' · '+(w.resolvedModelId||w.modelId||engines[w.engine]):'请到舰队核对运行状态'}</p>}
      {proof&&<div className="sq-proof"><b>{selected?.accepted?'当前验收记录':'旧证据待复核'}</b><p>{proof.location}<br/>{proof.result}</p>
       <button onClick={()=>act('revoke')}>退回验收</button></div>}
      {selected?.checkable&&!selected.accepted&&<>
       <label>证据位置<input data-testid="squad-evidence" maxLength={500} value={note.location} placeholder="文件路径、截图名称或测试记录" onChange={e=>annotate({location:e.target.value})}/></label>
       <label>复核结果<textarea data-testid="squad-result" maxLength={1000} rows={2} value={note.result} placeholder="人工核实的结果，仅保存在本机" onChange={e=>annotate({result:e.target.value})}/></label>
       <button className="bk-primary" data-testid="squad-accept" disabled={!note.location.trim()||!note.result.trim()} onClick={()=>act('accept')}>确认本项验收</button>
      </>}
      {(active.pending||active.run&&!selected?.accepted&&!['running','queued'].includes(w?.status))&&<button onClick={()=>act('retry')}>核对后重置为待办</button>}
      {!!active.history.length&&<details><summary>历史证据 · {active.history.length}</summary>{active.history.map(h=><p key={h.id}>{h.reason}　{new Date(h.at).toLocaleString()}<br/>{h.location} · {h.result}</p>)}</details>}
     </section>
    </div>
    </fieldset>
    <p className="sq-ready" role="status">{ready.length?'本次仅提交　'+ready.map(r=>r.title).join('、'):statuses.length&&statuses.every(r=>r.accepted)?'本组全部验收通过':'等待可送审的任务'}<br/>{group.repo||'下一步选择 Git 仓库'} · 仅共享共同目标与各自的任务要求。证据留在本机，后续批次需另行确认。</p>
   </div>
   {confirm?<div className="bk-dialog-foot"><p role="alert">{warning[confirm]}</p><button onClick={()=>setConfirm('')}>取消</button><button className="bk-remove" onClick={()=>act(confirm)}>确认操作</button></div>:<>
   {(issue||validation)&&<p className="bk-issue" role="alert">{issue||validation}</p>}
   <div className="bk-dialog-foot">
    {existing&&<button className="bk-danger" disabled={busy||!data} onClick={()=>act('archive')}>解除组队</button>}
    <button onClick={close} disabled={busy}>关闭</button>
    {!applied&&<button data-testid="squad-save" disabled={!!validation||busy||!data} onClick={()=>act('save')}>保存分工</button>}
    <button data-testid="squad-review" className="bk-primary" disabled={!!validation||busy||!data||!ready.length} onClick={()=>act('review')}>交给舰队复核 · {ready.length}</button>
   </div></>}
  </Dialog>
 }
}
