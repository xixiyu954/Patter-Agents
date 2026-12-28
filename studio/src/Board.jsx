'use strict'
const {stages,actions,budgets,efforts,prepareCards,filterCards}=require('./board-model.cjs')
const squad=require('./squad-model.cjs')
exports.squad=squad
const labels={dispatch:'派发',review:'送审',done:'标记完成',todo:'重新打开'}
const symbols={dispatch:'plane',review:'eye',done:'check',todo:'reset'}
const tid=id=>({'data-testid':'board-'+id})
const composing=e=>e.nativeEvent?.isComposing||e.isComposing||e.keyCode===229
function dateText(value){
 const d=new Date(value)
 if(!Number.isFinite(+d))return ''
 const two=n=>String(n).padStart(2,'0')
 return d.getFullYear()+'-'+two(d.getMonth()+1)+'-'+two(d.getDate())+' '+two(d.getHours())+':'+two(d.getMinutes())
}

exports.createBoard=function createBoard(React,Icon){
 const {memo,useRef,useState,useMemo,useEffect,useLayoutEffect,useCallback,useDeferredValue}=React

 const Squad=require('./squad-panel.jsx')(React)
 const Welcome=memo(function Welcome({create,disabled}){
  return <section className="bk-welcome" {...tid('empty')}>
   <div className="bk-intro">
    <svg className="bk-bridge" viewBox="0 0 440 150" fill="currentColor" aria-hidden="true">
     <circle cx="293" cy="44" r="30" fill="var(--sun)" opacity=".64"/>
     <path opacity=".09" d="M4 102Q56 85 97 55T165 46Q205 70 229 53L257 33Q273 21 296 44T336 65L363 54Q380 44 407 77L439 102Z"/>
     <path opacity=".18" d="M4 103 80 69Q107 55 135 73T193 78Q221 59 244 69T310 80L360 68Q374 65 396 82L436 103Z"/>
     <path opacity=".25" d="M17 103Q84 77 113 91L145 103ZM305 103Q339 81 360 90L407 103Z"/>
     <g fill="none" stroke="currentColor" strokeLinecap="round">
      <path strokeWidth="1.7" d="M126 27q5-1 10 4 2-6 9-7m10 14q4 0 8 4 2-5 7-6m-60 5 5 3 4-4"/>
      <path opacity=".45" d="M11 104h417M77 115h63m117 0h21m34 1h64M116 129h49m94 2h55m-153 9h68m25-3h24M33 109h23m316 15h24"/>
     </g>
     <path opacity=".18" d="M94 106q72 0 127 32 46-25 126-32h-91c-16 31-56 31-70 0Z"/>
     <path fill="var(--surface)" d="M80 104q70-3 101-28 39-25 78 0 43 25 104 28H252a32 31 0 0 0-64 0Z"/>
     <path d="M71 104Q125 102 179 75Q220 53 261 75T367 104H249a29 27 0 0 0-58 0Z"/>
     <path fill="none" stroke="var(--surface)" strokeWidth="1.2" opacity=".7" d="M187 103a33 31 0 0 1 66 0"/>
     <path fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" d="M98 95Q131 92 178 68Q220 45 262 68T345 95M123 87v12m28-22v17m28-32v18m20-26v17m21-20v17m21-14v17m20-9v18m28-4v18m28-7v12"/>
     <path d="M77 111h63l-48 3zm81 8h74l-64 3zm-20 4h40l-31 2zm145-10h53l-35 3z" opacity=".32"/>
    </svg>
    <h2>从第一项待办开始</h2>
    <p>先记下要做的事，准备好后再派发给智能体。</p>
    <button className="bk-primary" {...tid('new')} onClick={create} disabled={disabled}><Icon n="plus"/>新建任务</button>
   </div>
   <div className="bk-flow" aria-label="任务流程">
    {stages.map(s=><section key={s.id} data-status={s.id}><Icon n={s.icon}/><div><strong>{s.label}</strong><small>{s.hint}</small></div></section>)}
   </div>
  </section>
 })
 function Source({source}){
  const {route:r,caption,node}=source
  const fields=[r.agent,r.station,r.group,r.label].filter(Boolean)
  return <section className="bk-source">
   <Icon n="chip"/>
   <div><small>{caption}</small><strong>{r.model||'未指定模型'}</strong>
    {node??(fields.length>0&&<span>{fields.join(' · ')}</span>)}
    {r.protocol&&<span>{r.protocol}</span>}
   </div>
  </section>
 }
 function Action({type,disabled,run}){
  return <button className="bk-primary" disabled={disabled} {...tid(type)} onClick={()=>run(type)}>
   <Icon n={symbols[type]}/>{labels[type]}
  </button>
 }
 const Card=memo(function Card({row,pending,disabled,run,effort,budget,group,toggle,checked,viewGroup}){
  const {task:t,source}=row,r=source.route
  const model=[r.station||r.agent||r.label,r.model].filter(Boolean).join(' · ')||source.caption
  const title=[source.caption,r.agent,r.station,r.group,r.model,r.label].filter(Boolean).join(' · ')
  return <article className="bk-card" data-task-id={t.id} aria-busy={pending} {...tid('card')}>
   {toggle&&t.status==='todo'&&!group&&<label className="sq-toggle" title="选择任务组队">
    <input aria-label={'选择任务 '+t.title} checked={checked} disabled={disabled} type="checkbox" data-testid="squad-pick" onChange={()=>toggle(t.id)}/>
   </label>}
   <button className="bk-entry" {...tid('detail')} title={t.title} aria-label={'查看任务详情，'+t.title} onClick={e=>{if(toggle&&!group&&t.status==='todo'&&(e.ctrlKey||e.metaKey))toggle(t.id);else if(group)viewGroup(group,t.id);else run('detail',t)}}>
    <strong>{t.title}</strong>
    {t.description&&<span className="bk-excerpt">{t.description}</span>}
    {t.lastError&&<span className="bk-warning">上次执行未完成</span>}
    <span className="bk-model" title={title}><Icon n="chip"/><span>{model}</span></span>
   </button>
   <div className="bk-card-foot"><span>{pending?'处理中…':[effort,budget].filter(Boolean).join(' · ')}</span>
    {group?<button className="bk-primary" disabled={disabled} data-testid="squad-open" onClick={()=>viewGroup(group,t.id)}>
      {group.items.find(r=>r.id===t.id)?.run?'核对验收':'查看分工'}
     </button>:<Action type={actions[t.status][0]} disabled={disabled} run={type=>run(type,t)}/>}
   </div>
  </article>
 })

 function Dialog({mode,close,busy,children}){
  const ref=useRef()
  useLayoutEffect(()=>{
   const dialog=ref.current,before=document.activeElement
   dialog.showModal()
   return ()=>{
    dialog.close()
    if(before?.isConnected&&!before.disabled)before.focus({preventScroll:true})
   }
  },[])
  useLayoutEffect(()=>{ref.current.querySelector('[data-bk-focus]')?.focus({preventScroll:true})},[mode])
  return <dialog className="bk-dialog" {...tid('dialog')} ref={ref} data-panel={mode} aria-labelledby="bk-heading" aria-busy={busy}
    onCancel={e=>{e.preventDefault();if(!busy)close()}}
    onKeyDown={e=>{
     if(e.key!=='Escape'||composing(e))return
     e.preventDefault();e.stopPropagation()
     if(!busy)close()
    }}
    onClick={e=>{
     if(busy||e.target!==e.currentTarget)return
     const r=e.currentTarget.getBoundingClientRect()
     if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
    }}>
   <div className="bk-dialog-head">
    <h2 id="bk-heading">{{create:'新建任务',detail:'任务详情',delete:'删除任务',dispatch:'派发任务',squad:'分工与验收'}[mode]}</h2>
    <button className="bk-icon" aria-label="关闭" {...tid('close')} data-bk-focus={mode==='detail'?'':undefined} disabled={busy} onClick={close}><Icon n="close"/></button>
   </div>
   {children}
  </dialog>
 }
 function Create({p,submit,close,error}){
  const blocked=!p.title.trim()||p.busy||!p.effectiveModel||!p.connected
  const issue=error||(!p.connected?'任务服务尚未连接':!p.effectiveModel?'请先在驾驶舱选择可用模型':'')
  function key(e){
   if(e.key!=='Enter'||composing(e)||e.repeat)return
   if(e.target.tagName==='INPUT'||e.ctrlKey||e.metaKey){
    e.preventDefault();e.stopPropagation()
    if(!blocked)submit()
   }
  }
  return <>
   <div className="bk-body bk-form" onKeyDown={key}>
    <label>任务标题
     <input data-bk-focus="" {...tid('title')} aria-label="任务标题" maxLength={200} placeholder="例如，核对支付模块的并发处理逻辑"
      value={p.title} disabled={p.busy} onChange={e=>p.setTitle(e.target.value)}/>
    </label>
    <label><span>任务要求 <small>选填</small><small>{p.desc.length} / 4000</small></span>
     <textarea {...tid('description')} rows={3} aria-label="任务详细要求" maxLength={4000} placeholder="补充背景、约束和验收标准"
      value={p.desc} disabled={p.busy} onChange={e=>p.setDesc(e.target.value)}/>
    </label>
    <div className="bk-options">
     <label>推理深度
      <select aria-label="推理深度" {...tid('effort')} value={p.effort} disabled={p.busy} onChange={e=>p.setEffort(e.target.value)}>
       {efforts.map(k=><option key={k} value={k}>{p.effortLabel(k)} ({k})</option>)}
      </select>
     </label>
     <label>上下文预算
      <select aria-label="上下文预算" {...tid('budget')} value={p.budgetK} disabled={p.busy} onChange={e=>p.setBudgetK(Number(e.target.value))}>
       {budgets.map(k=><option key={k} value={k}>{p.budgetLabel(k)}</option>)}
      </select>
     </label>
    </div>
    <div>
     <Source source={{caption:'建卡来源',route:p.defaultRoute,node:p.sourceNode}}/>{p.channelButton}
     <p>新任务会加入待办。派发时，实际执行通道由任务服务决定。</p>
    </div>
   </div>
   {issue&&<p className="bk-issue" role="alert">{issue}</p>}
   <div className="bk-dialog-foot">
    <button onClick={close} disabled={p.busy}>取消</button>
    <button className="bk-primary" {...tid('create')} disabled={blocked} onClick={submit}>
     {p.busy?'正在创建…':'创建任务'}<kbd>Ctrl ↵</kbd>
    </button>
   </div>
  </>
 }
 function Details({p,row,run,error}){
  const t=row.task,stage=stages.find(s=>s.id===t.status)
  const [primary,other]=actions[t.status]
  const disabled=p.busy||!p.connected
  const fields=[
   ['推理深度',t.reasoningEffort&&p.effortLabel(t.reasoningEffort)],
   ['上下文预算',t.contextBudgetK&&p.budgetLabel(t.contextBudgetK)],
   ['创建时间',t.createdAt&&dateText(t.createdAt)],['更新时间',t.updatedAt&&dateText(t.updatedAt)],
   ['完成时间',t.completedAt&&dateText(t.completedAt)],
   ['生成产物',t.artifactCount>0&&t.artifactCount+' 项'],
   ['累计费用',t.settledCny>0&&'¥ '+Number(t.settledCny).toFixed(4)],
   ['费用上限',t.costLimitCny>0&&'¥ '+Number(t.costLimitCny).toFixed(2)],
   ['工作区',t.workspacePath]
  ]
  return <>
   <div className="bk-body bk-details" tabIndex={0}>
    <div className="bk-stage" data-status={t.status}><Icon n={stage.icon}/>{stage.label}</div>
    <h3>{t.title}</h3>
    {t.description&&<p className="bk-description">{t.description}</p>}
    {t.lastError&&<p className="bk-warning">{t.lastError}</p>}
    <Source source={row.source}/>
    <dl>{fields.filter(([,value])=>value).map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
   </div>
   {error&&<p className="bk-issue" role="alert">{error}</p>}
   <div className="bk-dialog-foot">
    <button className="bk-danger" {...tid('delete')} aria-label={'删除任务：'+t.title} onClick={()=>run('delete')} disabled={disabled}>删除任务</button>
    {p.onOpenConversation&&t.conversationId&&<button {...tid('conversation')} disabled={p.busy} onClick={()=>run('conversation')}>查看会话</button>}
    {p.onSendToFleet&&<button {...tid('fleet')} title="将目标带入舰队配置" onClick={()=>run('fleet')} disabled={p.busy}><Icon n="ship"/>派至舰队</button>}
    {other&&<button {...tid(other)} disabled={disabled} onClick={()=>run(other)}>{labels[other]}</button>}
    <Action type={primary} disabled={disabled} run={run}/>
   </div>
  </>
 }
 function Confirm({mode,row,close,submit,p,error}){
  const remove=mode==='delete',t=row.task
  return <>
   <div className="bk-body bk-confirm">
    <h3>{t.title}</h3>
    {!remove&&<Source source={row.source}/>}
    <p>{remove?'删除后无法恢复。'+(t.status==='in_progress'?'删除卡片不会停止正在执行的任务。':''):
     '派发后会立即请求执行，可能产生费用。实际模型和通道由任务服务决定。'}</p>
   </div>
   {error&&<p className="bk-issue" role="alert">{error}</p>}
   <div className="bk-dialog-foot">
    <button data-bk-focus="" onClick={close} disabled={p.busy}>取消</button>
    <button className={remove?'bk-remove':'bk-primary'} {...tid('confirm-'+mode)} onClick={submit} disabled={p.busy||!p.connected}>
     {p.busy?'处理中…':remove?'确认删除':'确认派发'}
    </button>
   </div>
  </>
 }

 return function Board(p){
  const [query,setQuery]=useState(''),[filter,setFilter]=useState('all')
  const [panel,setPanel]=useState(null),[error,setError]=useState('')
  const search=useRef(),grid=useRef(),focusNext=useRef(null)
  const [picked,setPicked]=useState([]),[revision,setRevision]=useState(0),[opened,setOpened]=useState(null)
  const squads=useMemo(()=>{
   const map=new Map()
   try{for(const g of squad.load())if(!g.archived)for(const t of g.items)map.set(t.id,g)}
   catch{map.error='组队记录读取失败，请暂缓派发并检查本机存储'}
   return map
  },[revision,p.tasks])
  const toggle=useCallback(id=>setPicked(old=>old.includes(id)?old.filter(k=>k!==id):[...old,id]),[])
  const viewGroup=useCallback((group,initialId)=>{setOpened({group,initialId});setError('')},[])
  const selectedTasks=p.tasks.filter(t=>picked.includes(t.id)&&!squads.has(t.id)&&t.status==='todo')
  function groupSelected(){
   try{viewGroup(squad.draft(selectedTasks))}
   catch(e){setError(e.message)}
  }
  function groupKeys(e){
   if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||composing(e)||e.repeat||e.key.toLowerCase()!=='g')return
   if(panel||opened||disabled||!p.onSquad||e.target.closest('input:not([type=checkbox]),textarea,select,[contenteditable],dialog'))return
   const id=e.target.closest('.bk-card')?.dataset.taskId
   if(!selectedTasks.length&&!id)return
   e.preventDefault();e.stopPropagation()
   if(selectedTasks.length)groupSelected()
   else if(squads.has(id))viewGroup(squads.get(id),id)
   else if(p.tasks.some(t=>t.id===id&&t.status==='todo'))viewGroup(squad.draft(p.tasks.filter(t=>t.id===id)))
  }
  const term=useDeferredValue(query)
  // resolveCardRoute is recreated on each host render. Only rebuild the
  // searchable rows when the tasks or their underlying source providers change.
  const rows=useMemo(()=>prepareCards(p.tasks,p.resolveCardRoute),[p.tasks,p.taskSources,p.sourceForTask,p.resolveTaskSource,p.sourceForModel])
  const columns=useMemo(()=>filterCards(rows,term,filter),[rows,term,filter])
  const total=rows.length,count=columns.reduce((n,c)=>n+c.cards.length,0)
  const selected=panel?.id&&rows.find(r=>r.task.id===panel.id)
  const mode=panel?.mode
  const reset=()=>{setQuery('');setFilter('all')}
  const disabled=p.busy||!p.connected||!!squads.error
  const create=useCallback(()=>{setError('');setPanel({mode:'create'})},[])
  useEffect(()=>{
   const keys=e=>{
    if(e.defaultPrevented||composing(e)||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='f')return
    if(!search.current||document.querySelector('dialog[open],.p6-approval-drawer,.p6-history-drawer,.p6-channel-popover,.p6-modal-backdrop'))return
    e.preventDefault();search.current.select()
   }
   window.addEventListener('keydown',keys)
   return ()=>window.removeEventListener('keydown',keys)
  },[])
  useLayoutEffect(()=>{
   if(panel?.id&&!selected){setPanel(null);setError('')}
   if(!total)reset()
  },[panel,selected,total])
  useLayoutEffect(()=>{
   if(panel||!focusNext.current||term!==query)return
   const target=focusNext.current
   const card=Array.from(grid.current?.querySelectorAll('.bk-card')||[]).find(el=>el.dataset.taskId===target.id)
   if(!card||card.closest('[data-status]').dataset.status!==target.status)return
   focusNext.current=null
   card.querySelector('.bk-entry').focus({preventScroll:true})
   card.scrollIntoView({block:'nearest'})
  },[columns,panel,query,term])
  const run=useCallback(async (type,t)=>{
   setError('')
   focusNext.current=null
   if(type==='detail'||type==='dispatch'||type==='delete'){
    setPanel(old=>({mode:type,id:t.id,back:old?.mode==='detail'}))
    return
   }
   if(type==='fleet'||type==='conversation'){
    setPanel(null)
    if(type==='fleet')p.onSendToFleet(t.title+(t.description?'\n'+t.description:''))
    else p.onOpenConversation(t.conversationId)
    return
   }
   if(!actions[t.status].includes(type)||p.busy||!p.connected)return
   focusNext.current={id:t.id,status:type}
   const result=await p.moveStatus(t.id,type)
   if(result?.ok)setPanel(null)
   else{focusNext.current=null;setError(result?.error||'任务状态未更新，请重试')}
  },[p.moveStatus,p.busy,p.connected,p.onSendToFleet,p.onOpenConversation])
  function close(){
   setError('')
   setPanel(panel.back?{mode:'detail',id:panel.id}:null)
  }
  async function submit(){
   if(disabled)return
   setError('')
   if(mode==='dispatch'){
    // Leave room for the host's approval drawer and conversation route.
    setPanel(null)
    if(selected.task.status==='todo')await p.dispatchTask(selected.task.id)
    return
   }
   const result=mode==='create'?await p.createTask():await p.deleteTask(selected.task.id)
   if(!result?.ok){setError(result?.error||'操作未完成，请重试');return}
   if(mode==='create'){
    reset()
    focusNext.current=result.id?{id:result.id,status:'todo'}:null
   }
   setPanel(null)
  }
  function searchKeys(e){
   if(composing(e))return
   if(e.key==='Escape'&&(query||filter!=='all')){
    e.preventDefault();e.stopPropagation();reset()
   }
   if((e.key==='Enter'||e.key==='ArrowDown')&&term===query){
    e.preventDefault();grid.current?.querySelector('.bk-entry')?.focus()
   }
  }
  function cardKeys(e){
   if(composing(e)||e.altKey||e.ctrlKey||e.metaKey||!e.target.matches('.bk-entry'))return
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();search.current?.focus();return}
   if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
   const lanes=Array.from(grid.current.querySelectorAll('.bk-lane')).filter(el=>el.querySelector('.bk-entry'))
   const lane=e.target.closest('.bk-lane'),cards=Array.from(lane.querySelectorAll('.bk-entry'))
   const i=cards.indexOf(e.target),step=e.key==='ArrowLeft'||e.key==='ArrowUp'?-1:1
   let next
   if(columns.length===1||e.key==='ArrowUp'||e.key==='ArrowDown')next=cards[i+step]
   else{
    const adjacent=lanes[lanes.indexOf(lane)+step]?.querySelectorAll('.bk-entry')
    if(adjacent)next=adjacent[Math.min(i,adjacent.length-1)]
   }
   if(next){e.preventDefault();next.focus()}
  }
  return <section className="bk-root" data-testid="surface-board" onKeyDown={groupKeys}>
   <div className="bk-bar">
    {p.onBack&&<button className="bk-icon" title="返回工作台" aria-label="返回工作台" data-testid="pt-nav-back-lingshu" onClick={p.onBack}><Icon n="back"/></button>}
    <h1>任务看板</h1>
    <span className="bk-count" role="status">{count===total?total+' 项':count+' / '+total+' 项'}</span>
    <div className="br-space"/>
    {!!total&&<>
     <div className="bk-search">
      <Icon n="search"/>
      <input {...tid('search')} ref={search} type="search" aria-label="搜索任务或模型" aria-keyshortcuts="Control+f" value={query}
       placeholder="搜索任务或模型" onChange={e=>setQuery(e.target.value)} onKeyDown={searchKeys}/>
      {query?<button aria-label="清除搜索" className="bk-icon" onClick={()=>{setQuery('');search.current.focus()}}><Icon n="close"/></button>:<kbd>Ctrl F</kbd>}
     </div>
     <select {...tid('filter')} aria-label="按状态筛选" value={filter} onChange={e=>setFilter(e.target.value)}>
      <option value="all">全部状态</option><option value="open">未完成</option>
      {stages.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
     </select>
    </>}
    {!!total&&p.onSquad&&<button disabled={disabled||!selectedTasks.length} data-testid="squad-create" title="选择待办后按 G 组队" aria-keyshortcuts="G" onClick={groupSelected}>组队{selectedTasks.length?' · '+selectedTasks.length:''}<kbd>G</kbd></button>}
    <button {...tid('refresh')} title="刷新看板" aria-label="刷新看板" onClick={()=>{setRevision(r=>r+1);p.onRefresh()}} disabled={p.busy}><Icon n="sync"/>{!total&&'刷新'}</button>
    {!!total&&<button className="bk-primary" {...tid('new')} onClick={create} disabled={disabled}><Icon n="plus"/>新建任务</button>}
   </div>
   {(squads.error||error&&!panel)&&<p className="bk-offline" role="alert">{squads.error||error}</p>}
   {opened&&<Squad p={p} initial={opened.group} initialId={opened.initialId} Dialog={Dialog} changed={()=>{setPicked([]);setRevision(r=>r+1);p.onRefresh()}} close={()=>setOpened(null)}/>}
   {!p.connected&&<p role="alert" className="bk-offline">任务服务尚未连接，请稍后刷新。</p>}
   {!total?<Welcome create={create} disabled={disabled}/>:!count?<div className="bk-no-results" role="status">
    <Icon n="search"/><strong>没有符合条件的任务</strong>
    <button {...tid('reset')} onClick={()=>{reset();search.current.focus()}}>清除筛选</button>
   </div>:<div className="bk-grid" ref={grid} data-columns={columns.length} aria-busy={term!==query} onKeyDown={cardKeys}>
    {columns.map(({id,label,cards,icon,hint})=><section key={id} className="bk-lane" data-status={id} aria-label={label+'，'+cards.length+' 项'}>
     <div className="bk-lane-head"><Icon n={icon}/><h2>{label}</h2><span>{cards.length}</span>
      {id==='todo'&&<button className="bk-icon" title="添加待办" aria-label="添加待办" onClick={create} disabled={disabled}><Icon n="plus"/></button>}
     </div>
     <div className="bk-cards">
      {cards.length?cards.map(row=><Card key={row.task.id} row={row} run={run} disabled={disabled} group={squads.get(row.task.id)} toggle={p.onSquad&&toggle} checked={picked.includes(row.task.id)} viewGroup={viewGroup} pending={p.busy&&row.task.id===p.busyTaskId}
        effort={row.task.reasoningEffort&&p.effortLabel(row.task.reasoningEffort)}
        budget={row.task.contextBudgetK&&p.budgetLabel(row.task.contextBudgetK)}/>):
       <div className="bk-placeholder">{term.trim()?'本栏没有匹配项':<><span>暂无{label}任务</span><small>{hint}</small></>}</div>}
     </div>
    </section>)}
   </div>}
   {panel&&(mode==='create'||selected)&&<Dialog mode={mode} busy={p.busy} close={close}>
    {mode==='create'?<Create p={p} submit={submit} close={close} error={error}/>:
     mode==='detail'?<Details p={p} row={selected} error={error} run={type=>run(type,selected.task)}/>:
      <Confirm mode={mode} p={p} row={selected} close={close} submit={submit} error={error}/>}
   </Dialog>}
  </section>
 }
}
