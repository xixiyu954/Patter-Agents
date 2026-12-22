Object.assign(exports,require('./Studio.jsx'))
const {kinds,engines,templates,recommend,analyze,toFleet}=require('./plan')

// Use the host React instance. A native modal keeps focus and Escape local
// even when the composer lives inside a clipped, scrolling grid.
exports.validatePlan = require("./plan").validatePlan
exports.create = function createHomePlan(React){
 const {useState,useRef,useLayoutEffect}=React
 const tid=id=>({'data-testid':'pt-plan-'+id})
 function Board({goal,repo,onClose,onTransfer,state,setState}){
  const ref=useRef(null)
  useLayoutEffect(()=>{
   const d=ref.current
   d.showModal()
   return ()=>d.close()
  },[])
  const {kind,sets,selected}=state
  const rows=sets[kind]
  const current=rows.find(r=>r.id===selected)||rows[0]
  const {error,batches,count}=analyze(rows,goal)
  const byId=id=>rows.find(r=>r.id===id)
  const choose=key=>setState({...state,kind:key,selected:sets[key][0].id})
  const update=patch=>setState({...state,sets:{...sets,[kind]:rows.map(r=>r===current?{...r,...patch}:r)}})
  function node(id){
   const r=byId(id)
   const deps=r.dependsOn.map(dep=>byId(dep)?.title||dep).join('、')
   return <button type="button" key={id} {...tid('node-'+id)} data-node={id}
      aria-pressed={r===current} onClick={()=>setState({...state,selected:id})}>
     <span><b>{r.title||'未命名'}</b><em>{r.enabled?engines[r.engine]:'已停用'}</em></span>
     <small>{deps?'等待 '+deps:'无前置任务'}</small>
   </button>
  }
  return <dialog ref={ref} {...tid('dialog')} className="pt-plan" aria-labelledby="pt-plan-heading"
    onCancel={e=>{e.preventDefault();onClose()}} onKeyDown={e=>e.stopPropagation()}>
   <header>
    <div className="pt-plan-brand"><span>筹</span><h2 id="pt-plan-heading">舰队规划</h2><em>本地预览</em></div>
    <button type="button" aria-label="关闭规划" onClick={onClose}>×</button>
   </header>
   <div className="pt-plan-goal"><strong title={goal}>{goal}</strong><small title={repo}>{repo||'尚未挂载工作区，可在下一步选择 Git 仓库'}</small></div>
   <nav aria-label="分工模板">
    {Object.entries(kinds).map(([key,label])=><button type="button" {...tid('kind-'+key)} key={key}
       aria-pressed={key===kind} onClick={()=>choose(key)}>{label}{key===recommend(goal)?' · 建议':''}</button>)}
    <span aria-live="polite">{count} 项分工{!error&&' · '+batches.length+' 个批次'}</span>
   </nav>
   <div className="pt-plan-body">
    <section className="pt-plan-steps" aria-label="执行批次">
     {error?rows.map(r=>node(r.id)):<>
       {batches.map((ids,i)=><details open key={i} data-batch={i+1}>
         <summary>第 {i+1} 批 <span>{ids.length>3?ids.length+' 项就绪 · 最多同时 3 项':ids.length>1?ids.length+' 项可并行':'1 项'}</span></summary>
         {ids.map(node)}
       </details>)}
       {rows.filter(r=>!r.enabled).map(r=>node(r.id))}
     </>}
    </section>
    <section className="pt-plan-edit" aria-label="编辑分工">
     <div><strong>编辑分工</strong><label><input type="checkbox" {...tid('enabled')} checked={current.enabled} onChange={e=>update({enabled:e.target.checked})}/>启用此项</label></div>
     <div className="pt-plan-fields">
      <label>名称<input {...tid('title')} value={current.title} maxLength={256} onChange={e=>update({title:e.target.value})}/></label>
      <label>执行端<select {...tid('engine')} value={current.engine} onChange={e=>update({engine:e.target.value})}>
       {Object.entries(engines).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>
     </div>
     <label>分工说明<textarea {...tid('prompt')} rows={3} maxLength={8000} value={current.prompt} onChange={e=>update({prompt:e.target.value})}/></label>
     <fieldset><legend>等待以下任务完成</legend>
      {rows.filter(r=>r!==current).map(r=>{
       const has=current.dependsOn.includes(r.id)
       return <button type="button" key={r.id} {...tid('dep-'+r.id)} aria-pressed={has}
        onClick={()=>update({dependsOn:has?current.dependsOn.filter(id=>id!==r.id):[...current.dependsOn,r.id]})}>
        <span aria-hidden="true" style={{visibility:has?"visible":"hidden"}}>✓ </span>{r.title||r.id}{r.enabled?'':'（已停用）'}</button>
      })}
     </fieldset>
     <p>{current.engine==='native'?'内置 Agent 启动后可能消耗中转额度。':'本机 CLI 将按本机配置与权限运行。'}每项使用独立工作树，批次表示最早启动顺序，前置完成且有空位即可开始，最多同时 3 项。摘要共享需单独勾选。</p>
    </section>
   </div>
   <footer>
    {error?<span role="alert">{error}</span>:<span>按关键词推荐模板，不调用模型。交接后仍需确认启动。</span>}
    <button type="button" onClick={onClose}>返回编辑</button>
    <button type="button" {...tid('transfer')} disabled={!!error} onClick={()=>onTransfer(toFleet(rows,goal))}>确认并交给舰队 →</button>
   </footer>
  </dialog>
 }
 function start(goal,repo,session){
  return {goal,repo,session,kind:recommend(goal),selected:null,
    sets:Object.fromEntries(Object.keys(kinds).map(k=>[k,templates(k)]))}
 }
 return function HomePlan({draft,repo,session,disabled,transfer,state,setState}){
  const goal=draft.trim()
  const [open,setOpen]=useState(false)

  const same=state&&state.goal===goal&&state.repo===repo&&state.session===session
  useLayoutEffect(()=>{if(!same||disabled){setOpen(false);setState(null)}},[same,disabled])
  return <>
   <button type="button" data-testid="pt-home-plan" aria-haspopup="dialog" className="pt-plan-open"
    title={goal?'离线预览分工与依赖，不直接运行':'请先在玉简台输入任务目标'} disabled={!goal||disabled}
    onClick={()=>{if(!same)setState(start(goal,repo,session));setOpen(true)}}>先规划</button>
   {open&&same&&!disabled&&<Board goal={goal} repo={repo} state={state} setState={setState}
    onClose={()=>setOpen(false)} onTransfer={rows=>{setOpen(false);transfer(rows)}}/>}
  </>
 }
}
