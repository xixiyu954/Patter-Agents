'use strict'

const hudModel=require('./agent-hud-model.cjs')
const {overview}=require('./features/workbench/view-model.cjs')
// A change of view may unmount the HUD. Keep drafts for this Patter window
// only. A new project still has to pass the controller's path and revision checks.
const {forSlot}=require('./features/workbench/fleet-route.cjs')

module.exports=function createAgentHud(React,Icon,BrandMark){
 const {useState,useRef,useLayoutEffect,useEffect}=React
 const useChannelStatus=require('./use-channel-status.cjs')(React)
 const glyphs={
  close:'m5 5 14 14M5 19 19 5',pulse:'M2 12h5l3-8 4 16 3-8h5',arrow:'M4 12h16m-7-7 7 7-7 7',
  compass:'M12 2a10 10 0 1 0 0 20 10 10 0 0 1 0-20M16.5 7.5l-2.8 6.2-6.2 2.8 2.8-6.2z',
  message:'M4 5h16v11H8l-4 4z',check:'m5 12 5 5 10-11',shield:'M12 3l7 3v5c0 5-3.2 8.5-7 10-3.8-1.5-7-5-7-10V6z',
  copy:'M8 8h12v13H8zM15 4V3H3v13h1',send:'M3 4l18 8-18 8 3-8zM6 12h15',
  clock:'M12 2a10 10 0 1 1-.01 0M12 6v6l4 2',folder:'M3 6h7l2 2h9v10H3z',
  branch:'M6 8v8m0-4c7 0 12 0 12-4M6 3a2.5 2.5 0 1 1 0 5 2.5 2.5 0 1 1 0-5M18 3a2.5 2.5 0 1 1 0 5 2.5 2.5 0 1 1 0-5M6 16a2.5 2.5 0 1 1 0 5 2.5 2.5 0 1 1 0-5',
  expand:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',shrink:'M9 4v5H4m16 0h-5V4M9 20v-5H4m16 0h-5v5',search:'M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',history:'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7M12 8v5l3 2',notes:'M6 3h12v18H6zM9 8h6M9 12h6M9 16h4',down:'m6 9 6 6 6-6',
  refresh:'M20 6v5h-5M4 18v-5h5M20 11A8 8 0 0 0 5 8M4 13a8 8 0 0 0 15 3',
 }
 const HudIcon=require('./Desktop.jsx').glyphs(React,glyphs,Icon)
 const test=id=>({'data-testid':'agent-hud-'+id})
 const css=(...v)=>v.filter(Boolean).join(' ')
 const {tabs,fmt,currentId,locked}=hudModel
 const navIcons={overview:'grid',sessions:'message',usage:'clock',requests:'shield',workbench:'branch'}
 let Workbench
 const QuotaActions=require('./CockpitQuotaActions.jsx')(React,Icon)
 const composing=e=>e.isComposing||e.nativeEvent?.isComposing||e.keyCode===229
 function Button({id,n,children,kind='',...props}){
  return <button type="button" {...(id?test(id):{})} className={css('hud-btn',kind,kind==='primary'&&'pp-main')} {...props}>{n&&<HudIcon n={n}/>} {children}</button>
 }
 function State({tone,label}){return <span className={css('hud-state',tone)}><i aria-hidden="true"/>{label}</span>}
 function QuotaRows({rows,hint}){
  if(!rows.length)return <div className="hud-muted">{hint||'当前通道没有可核对的额度窗口。'}</div>
  return <div className="hud-quotas">{rows.map(row=><div className="hud-quota" key={row.id}>
   <div className="hud-line"><b>{row.label}</b><span>{row.text}</span></div>
   {row.amount!==null&&<progress max="100" value={row.amount} aria-label={row.label+'剩余'} />}
   <small>{row.reset||'重置时间未提供'}</small>
  </div>)}</div>
 }
 function AgentBadge({status,agent,model}){
  const brand=status?.brand||{name:agent||'智能体',model,id:''}
  return <div className="hud-agent-badge"><BrandMark {...brand} size={28}/><span><b>{agent||'智能体'}</b><small>{model||'模型未提供'}</small></span></div>
 }
 function SessionRow({row,current,onOpen,disabled}){
  return <button type="button" disabled={!current&&disabled} aria-current={current||undefined} className={css('hud-session',current&&'current')} onClick={()=>onOpen(row.id)} data-state={row.tone}>
   <BrandMark model={row.model} name={row.agent} id={row.branch?'branch':row.agent} size={24}/>
   <span className="hud-session-main"><b title={row.title}>{row.title}</b><small title={row.workspace}>{row.project} · {row.model}</small></span>
   {row.updatedAt>0&&<small className="hud-date">{hudModel.stamp(row.updatedAt)}</small>}
   <State tone={row.tone} label={row.label}/>
  </button>
 }
 function Stat({label,value,detail,jump}){
  const content=<><small>{label}</small><b>{value}</b>{detail&&<span>{detail}</span>}</>
  return jump?<button type="button" className="hud-stat" onClick={jump}>{content}<HudIcon n="small"/></button>:<div className="hud-stat">{content}</div>
 }
 function RequestEmpty({pending,onOpen}){
  return <div className="hud-empty hud-request-state"><HudIcon n={pending?'shield':'check'}/><b>{pending?'有待处理请求':'没有待处理请求'}</b><small>{pending?'审批、问题或工具调用会在这里提醒。':'新的审批与问题会显示在这里。'}</small>{pending>0&&<Button kind="primary" n="arrow" onClick={onOpen}>打开审批</Button>}</div>
 }
 function Hud({p,open,close,openQuota,relayCache}){
  const full=open==='page'
  const Surface=full?'section':'dialog'
  const status=useChannelStatus(p)
  const [tab,setTab]=useState(()=>{if(full)return 'workbench';try{const saved=hudModel.validTab(localStorage.getItem('patter.agentHud.tab'));return p.route==='fleet'&&saved==='workbench'?'overview':saved}catch{return 'overview'}})
  const [query,search]=useState('')
  const [scope,filter]=useState('all')
  const [large,enlarge]=useState(()=>{try{return localStorage.getItem('patter.hud.large')==='1'}catch{return false}})
  // Keep an unsent note only for this window and conversation.
  const draftKey=JSON.stringify([p.repo||'',currentId(p)])
  const memory=relayCache?.current||{}
  const notes=memory.notes??(memory.notes=new Map())
  const [target,choose]=useState(()=>notes.get(draftKey)?.target||'')
  const [message,write]=useState(()=>notes.get(draftKey)?.message||'')
  function remember(nextTarget,text){
   notes.delete(draftKey)
   if(text)notes.set(draftKey,{target:nextTarget,message:text})
   choose(nextTarget);write(text);note('')
  }
  const [notice,note]=useState('')
  const [creating,setCreating]=useState(false),[confirm,setConfirm]=useState(false)
  const ref=useRef(null),prior=useRef(null),body=useRef(null),pending=useRef(false)
  const data=open?hudModel.snapshot(p,status):null
  const relay=open&&tab==='overview'?overview(relayCache.current.vm?.read(),p.repo):null
  if(tab==='workbench'&&!Workbench)Workbench=require('./Workbench.jsx')(React,HudIcon,BrandMark)
  const rows=tab==='sessions'?hudModel.searchSessions(data?.sessions||[],query,scope,p.repo):[]
  useLayoutEffect(()=>{
   const node=ref.current
   if(!node)return
   prior.current=document.activeElement
   if(full){node.querySelector('[aria-selected=true]')?.focus({preventScroll:true});return}
   node.showModal()
   if(open==='workbench')setTab('workbench')
   const focus=open==='workbench'?node.querySelector('[data-tab=workbench]'):node.querySelector('[data-focus]')||node.querySelector('[aria-selected=true]')
   focus?.focus({preventScroll:true})
   return ()=>{node.close();if(prior.current?.isConnected)prior.current.focus({preventScroll:true})}
  },[open])
  useLayoutEffect(()=>{if(body.current)body.current.scrollTop=0;note('');setConfirm(false)},[open,tab])
  useEffect(()=>{if(full)return;try{localStorage.setItem('patter.agentHud.tab',tab)}catch{}},[tab])
  if(!open)return null
  const closeAndRestore=()=>{search('');close?.()}
  const goCockpit=p.cockpit
  const showCockpit=()=>{closeAndRestore();requestAnimationFrame(()=>goCockpit?.())}
  const cannotSwitch=locked(p)||creating||!data.canSelect
  const openSession=async id=>{
   if(!id)return
   if(id===currentId(p))return showCockpit()
   if(cannotSwitch||pending.current)return
   if(!currentId(p)&&p.draft){note('请先新建会话保存当前草稿。');return}
   const row=p.conversations.find(r=>r.id===id)
   if(!row||p.sessionState?.scope(row.workspacePath||'',id).getTask()){note('目标会话已变化或正在运行，请稍后再试。');return}
   pending.current=true
   try{
    const request=p.selectConv(id)
    if(request===false){note('暂时无法切换，请确认会话状态。');return}
    // Selection switches route synchronously. Loading the messages can finish
    // after the user has already navigated elsewhere.
    showCockpit()
    await request
   }catch{p.notice?.('会话未能载入，请稍后重试。')}
   finally{pending.current=false}
  }
  const goApproval=()=>{closeAndRestore();requestAnimationFrame(()=>p.approvals?.())}
  const makeSession=async()=>{
   if(locked(p)||pending.current)return
   if(!confirm&&(p.plan||p.draft)){setConfirm(true);return}
   pending.current=true;setCreating(true);note('')
   try{
    if(!await p.newTask('carry')){note('未能新建会话，草稿已保留。');return}
    showCockpit()
   }catch{note('新建失败，请稍后重试。')}
   finally{pending.current=false;setCreating(false);setConfirm(false)}
  }
  const sessionsOf=scope=>{search('');filter(scope);setTab('sessions')}
  const targets=data.sessions.filter(row=>row.canReceive&&typeof p.sessionState?.scope==='function')
  const stale=target&&!targets.some(row=>row.id===target)
  const draft=()=>{
   if(!message.trim())return
   try{
    const name=hudModel.appendMessage(p,target,message,!!document.querySelector('[data-testid="parallel-pane"]'))
    remember(target,'');note('已追加至「'+name+'」的草稿，尚未发送。')
   }catch(e){note(e.message)}
  }
  const copy=async text=>{try{await navigator.clipboard.writeText(text);note('已复制')}catch{note('复制失败，请选择文字复制')}}
  const quotaControls=p.channel?.local?<div {...test('quota-actions')}>
   {status.cockpitLabel&&<div className="cs-cockpit-copy"><b>{status.cockpitManual?'仅查看额度':'额度账号'}</b><span>{status.cockpitLabel}</span></div>}
   <QuotaActions status={status} openQuota={openQuota&&(()=>{closeAndRestore();openQuota()})}/>
  </div>:null
  const hint=status.cockpitBusy?'正在读取本机额度…':status.cockpitStale?'本机额度快照已过期':p.channel?.local&&status.cockpitPlatform&&!status.cockpit?'点击「读取额度」查看本机快照。':''
  return <Surface data-page={full||undefined} data-size={!full&&large?'large':'normal'} data-view={tab} ref={ref} id="agent-hud-surface" className="agent-hud pp-sheet" aria-label="Agent HUD" data-testid="agent-hud" onCancel={e=>{e.preventDefault();closeAndRestore()}} onClick={e=>{if(!full&&e.target===e.currentTarget)closeAndRestore()}} onKeyDown={e=>{
   if(e.defaultPrevented||(!full&&e.target.closest('dialog')!==e.currentTarget)||(full&&e.target.closest('dialog')))return
   if(!full||e.key==='Escape')e.stopPropagation()
   if(composing(e))return
   if(e.key==='Escape'){
    if(tab==='workbench'&&relayCache.current.vm?.read().confirm){e.preventDefault();relayCache.current.vm.cancel();return}
    e.preventDefault()
    if(tab==='sessions'&&query){search('');ref.current.querySelector('[data-focus]')?.focus();return}
    if(confirm){setConfirm(false);return}
    if(full){if(tab!=='workbench')setTab('workbench');return}
    closeAndRestore()
   }
   if(tab==='workbench'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
    const current=body.current?.querySelector('.rw input[type=search]:not(:disabled)')
    if(current){e.preventDefault();current.focus();current.select()}
   }
   if(tab!=='workbench'&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
    e.preventDefault();setTab('sessions')
    requestAnimationFrame(()=>ref.current?.querySelector('[data-focus]')?.select())
   }
  }}>
   <div className="pp-frame">
    <div className="pp-rail">
     <header><b>Agent HUD</b><small title={p.repo||''}>{data.project}</small></header>
     <nav className="hud-tabs" role="tablist" aria-label="Agent HUD 页面">
      {tabs.map(([id,label],i)=><button key={id} data-tab={id} role="tab" aria-controls="agent-hud-panel" aria-selected={tab===id} aria-current={tab===id?'page':undefined} tabIndex={tab===id?0:-1} onClick={()=>setTab(id)} onKeyDown={e=>{
       if(composing(e)||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))return
       e.preventDefault()
       const next=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(['ArrowLeft','ArrowUp'].includes(e.key)?-1:1)+tabs.length)%tabs.length
       setTab(tabs[next][0]);requestAnimationFrame(()=>ref.current?.querySelector('[data-tab="'+tabs[next][0]+'"]')?.focus())
      }}><HudIcon n={navIcons[id]}/>{label}{id==='requests'&&data.pending>0&&<b>{data.pending}</b>}</button>)}
     </nav>
     <small className="hud-device"><HudIcon n="shield"/>{tab==='workbench'?'仅本机文件':'本机优先'}</small>
    </div>
    <section className="pp-content">
     {!full&&<div className="pp-top">
      <h2>{tabs.find(([id])=>id===tab)?.[1]}</h2>
      <div className="hud-header-actions">
       {tab==='workbench'?<small>指令由你手动发送</small>:<State tone={data.state==='running'?'running':data.pending?'blocked':'waiting'} label={data.stateLabel}/>}
       <Button id="size" n={large?'shrink':'expand'} aria-label={large?'恢复窗口大小':'展开窗口'} title={large?'恢复窗口大小':'展开窗口'} aria-pressed={large} onClick={()=>{enlarge(!large);try{localStorage.setItem('patter.hud.large',large?'0':'1')}catch{}}}/>
       <Button id="close" n="close" aria-label="关闭 Agent HUD" title="关闭" onClick={closeAndRestore}/>
      </div>
     </div>}
     <div ref={body} className="pp-scroll hud-body" id="agent-hud-panel" role="tabpanel" aria-label={tabs.find(([id])=>id===tab)?.[1]||'Agent HUD 内容'}>
     {notice&&!['requests','workbench'].includes(tab)&&<p className="hud-notice" role="status">{notice}</p>}
     {tab==='workbench'&&(p.route==='fleet'?<div className="hud-empty"><b>接力与成员任务已在舰队中打开</b><Button id="fleet-current" onClick={()=>{closeAndRestore();forSlot(p.workspaceSlot).open?.()}}>定位当前任务</Button></div>:<Workbench cache={relayCache} body={body} repo={p.repo}/>)}
     {tab==='overview'&&<div className="hud-overview">
      <div className="hud-stats"><Stat jump={()=>sessionsOf('running')} label="运行中" value={data.active.filter(x=>x.state==='running').length}/><Stat jump={()=>setTab('requests')} label="待确认" value={data.pending}/><Stat jump={()=>sessionsOf('all')} label="近期会话" value={data.sessions.length}/><Stat jump={()=>setTab('usage')} label="额度窗口" value={data.quota.filter(x=>x.known).length||'—'} detail={data.quota.some(x=>x.known)?'已读取':status.cockpitStale?'快照过期':p.channel?.local&&!status.cockpit?'尚未读取':'未提供'}/></div>
      <section className="hud-relay-link" data-blocked={relay.blocked||undefined}><HudIcon n="branch"/>
       <div><b title={relay.title}>{relay.title}</b><small title={relay.detail}>{relay.detail}</small></div>
       <Button id="relay" onClick={()=>{if(p.route==='fleet'){closeAndRestore();forSlot(p.workspaceSlot).open?.()}else setTab('workbench')}}>打开接力<HudIcon n="small"/></Button>
      </section>
      <div className="hud-panes"><section className="hud-card hud-current"><div className="hud-card-head"><span><small>当前会话</small><b>{data.current?.title||'尚未选择会话'}</b></span><Button n="arrow" kind="quiet" onClick={()=>data.current&&openSession(data.current.id)} disabled={!data.current}>回到会话</Button></div>
       <div className="hud-current-meta"><AgentBadge status={status} agent={data.agent} model={data.model}/><span className="hud-project"><HudIcon n="folder"/><b>{data.project}</b><small>{p.repo||'未绑定工作区'}</small></span></div>
       <QuotaRows rows={data.quota} hint={hint}/>
       {quotaControls}
      </section>
      <section className="hud-card"><div className="hud-card-head"><span><small>当前与最近</small><b>会话状态</b></span><Button kind="quiet" onClick={()=>{search('');filter('all');setTab('sessions')}}>查看全部 <HudIcon n="arrow"/></Button></div>
       <div className="hud-session-list">{data.sessions.slice(0,5).map(row=><SessionRow key={row.id} row={row} current={row.id===currentId(p)} disabled={cannotSwitch} onOpen={openSession}/>)}{!data.sessions.length&&<div className="hud-muted">尚未读取到本地会话。</div>}</div>
      </section>
      </div>
      {confirm&&<p className="hud-note" role="status">新会话将带入当前草稿，未保存的分工将清除。</p>}
      <div className="hud-actions"><Button kind="primary" n="compass" onClick={showCockpit}>打开驾驶舱</Button><Button n="branch" disabled={locked(p)||creating||!p.newTask} onClick={makeSession}>{creating?'正在新建…':confirm?'保留草稿并新建':'新建会话'}</Button>{confirm?<Button onClick={()=>setConfirm(false)}>取消</Button>:<Button n="shield" disabled={!data.hasApproval} onClick={goApproval}>审批中心{data.pending?` · ${data.pending}`:''}</Button>}</div>
     </div>}
     {tab==='sessions'&&<div className="hud-sessions"><div className="hud-toolbar"><HudIcon n="search"/><input data-focus type="search" maxLength={128} value={query} onChange={e=>search(e.target.value)} placeholder="搜索会话、项目或模型" aria-label="搜索会话"/>
       <select {...test('filter')} aria-label="会话筛选" value={scope} onChange={e=>filter(e.target.value)}>
        <option value="all">全部会话</option><option value="local">当前工作区</option><option value="running">运行中</option><option value="active">运行与待处理</option><option value="error">出错</option><option value="ended">已完成与已结束</option>
       </select><span aria-live="polite">{rows.length} 个会话</span></div><div className="hud-session-list hud-session-list-large">{rows.map(row=><SessionRow key={row.id} row={row} current={row.id===currentId(p)} disabled={cannotSwitch} onOpen={openSession}/>)}{!rows.length&&<div className="hud-empty"><HudIcon n="message"/><b>{data.sessions.length?'没有匹配的会话':'尚无会话记录'}</b><small>{data.sessions.length?'尝试按项目名、模型或会话标题搜索。':'在驾驶舱开始对话后，可在这里查找和继续。'}</small>{!data.sessions.length&&<Button onClick={showCockpit}>打开驾驶舱</Button>}{(scope!=='all'||query)&&<Button id="reset-filter" onClick={()=>{search('');filter('all');ref.current?.querySelector('[data-focus]')?.focus()}}>清除筛选</Button>}</div>}</div></div>}
     {tab==='usage'&&<div className="hud-usage">
      <section className="hud-card">
       <div className="hud-card-head"><span><small>当前通道</small><b>{data.agent} · {data.model}</b></span><span className="hud-source">{data.usage.source}</span></div>
       <QuotaRows rows={data.usage.quota} hint={hint}/>{quotaControls}
       {!p.channel?.local&&<p className="hud-footnote">最近观测 · {data.usage.observed}</p>}
      </section>
      <div className="hud-stats hud-usage-stats">
       <Stat label="可核对的回复" value={fmt(data.usage.calls)}/>
       <Stat label="最近回复 Token" value={fmt(data.usage.tokens)}/>
       <Stat label="最近估算费用" value={data.usage.costCny==null?'未提供':data.usage.costCny<0.01?'< ¥0.01':'¥'+data.usage.costCny.toFixed(2)}/>
      </div>
      <p className="hud-note">只统计本次打开应用后，当前会话中能核对发送通道的完整回复。</p>
     </div>}
     {tab==='requests'&&<div className="hud-requests">
      <RequestEmpty pending={data.pending} onOpen={goApproval}/>
      <section className="hud-card hud-handoff">
       <div className="hud-card-head"><span><small>跨会话消息</small><b>向会话草稿追加内容</b></span><span className="hud-source">仅限同一工作区</span></div>
       <label>目标会话<select {...test('target')} value={target} onChange={e=>{remember(e.target.value,message)}}>
        <option value="">当前会话</option>
        {stale&&<option value={target} disabled>原目标已不可用，请重新选择</option>}
        {targets.map(row=><option key={row.id} value={row.id}>{row.title} · {row.project}</option>)}
       </select></label>
       <label><span className="hud-line">消息<small>{message.length.toLocaleString()} / 65,536</small></span><textarea {...test('message')} rows="4" maxLength={65536} value={message} onChange={e=>{remember(target,e.target.value)}} placeholder="写下要追加的补充说明…"/></label>
       <div className="hud-actions">
        <Button id="append" kind="primary" n="send" disabled={!message.trim()||!data.canDraft||!!stale} onClick={draft}>追加到草稿</Button>
        <Button n="copy" disabled={!message.trim()} onClick={()=>copy(message)}>复制</Button>
        {target&&!stale&&<Button n="arrow" disabled={cannotSwitch} onClick={()=>openSession(target)}>打开目标会话</Button>}
       </div>
       {notice&&<p className="hud-notice" role="status">{notice}</p>}
       <p className="hud-footnote">{stale?'原目标已不可用。请选择其他会话后再追加。':!data.canDraft?'会话忙碌或工作区已变化，暂时只能复制。':'保留目标会话原有的草稿，打开会话核对后再发送。'}</p>
      </section>
     </div>}
    </div>
    </section>
   </div>
  </Surface>
 }
 function AgentHud(props){
  const fallback=useRef({})
  const slot=props.p.workspaceSlot||fallback
  const relayCache=forSlot(slot).cache
  return <Hud relayCache={relayCache} key={JSON.stringify([props.p.repo||'',currentId(props.p)])} {...props}/>
 }
 AgentHud.Icon=HudIcon
 return AgentHud
}
