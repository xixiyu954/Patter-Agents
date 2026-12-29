'use strict'
const { searchFleet, observeFleet, visiblePanes } = require('./fleet-state.cjs')
const {linked}=require('./squad-model.cjs')
const {projectTree,groupRows,workerState,dependencies,transferBrief}=require('./features/workbench/topology.cjs')
const {createHook,nameOf,agents,pathKey}=require('./features/workbench/view-model.cjs')
const {forSlot}=require('./features/workbench/fleet-route.cjs')
const icons = {
  search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-2 6 6 6',
  close:'M6 6l12 12M6 18 18 6',
  plus:'M5 12h14M12 5v14',
  arrow:'M4 12h16m-6-6 6 6-6 6',
  refresh:'M20 5v5h-5m5 0a8 8 0 1 0 0 5',
  split:'M12 3v6m-7 5v-2q0-3 3-3h8q3 0 3 3v2M2 15h6v6H2zm14 0h6v6h-6z',
  race:'M3 6h14l-3-3m3 3-3 3M3 12h18l-3-3m3 3-3 3M3 18h14l-3-3m3 3-3 3',
  folder:'M3 19V5h6l3 3h9v11H3zM3 11h18',
  channel:'M3 5h12m4 0h2M3 12h3m4 0h11M3 19h10m4 0h4M15 3v4h4V3zM6 10v4h4v-4zm7 7v4h4v-4z',
  preview:'M3 4h18v16H3zM3 9h18m-15-3h.3M9 6h.3',
  harness:'M4 4h16v16H4zM4 9h16M9 9v11m3-5 2 2 4-5',
  list:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
  file:'M5 3h9l5 5v13H5zM14 3v5h5M8 12h8M8 16h5',
  branch:'M8 5a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0M8 19a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0M5.5 7.5v9m15-12a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0M18 7v1q0 5-6 5t-6.5 4',
  shield:'M12 2 4 5v6c0 6 5 9 8 11 3-2 8-5 8-11V5zM9 12l2 2 4-5',
  stop:'M6 6h12v12H6z',
  single:'M3 4h18v16H3z',
  double:'M3 4h18v16H3zM12 4v16',
  quad:'M3 4h18v16H3zM12 4v16M3 12h18'
}
const filters = [['all','全部'],['active','进行中'],['review','待审阅'],['done','已结束']]
const layouts = [['1up','single','单屏'],['2up','double','双屏'],['2x2','quad','四宫格']]
const tid = id => ({'data-testid':'fleet-'+id})

exports.createFleet = function createFleet(React) {
  const {useState,useRef,useMemo,useLayoutEffect} = React
  const Icon=require('./Desktop.jsx').glyphs(React,icons,null,'bf-icon')
  const {Button}=require('./Desktop.jsx').kit(React)
  const Mark=require('./BrandMark.jsx')(React)
  const HudIcon=require('./AgentHud.jsx')(React,require('./Bridge.jsx').BridgeIcon(React),Mark).Icon
  const Relay=require('./Workbench.jsx')(React,HudIcon,Mark).Content
  const FleetMap=require('./FleetMap.jsx')(React,{Icon,Mark,HudIcon})
  const useWorkbench=createHook(React)
  function Launchers({p,empty}) {
    return <div className={empty?'bf-choices':'bf-actions'}>
      {[['split','分工协作','各自完成一部分任务'],['race','多模型赛马','用同一目标对比方案']].map(([mode,title,hint])=>
        <button key={mode} className={'bf-btn'+(empty?' bf-choice':mode==='split'?' bf-primary':'')}
          {...(mode==='split'?{'data-testid':'p6-open-fleet-launcher'}:tid('race'))}
          onClick={()=>p.openQuickLauncher(mode)}>
          <Icon n={!empty&&mode==='split'?'plus':mode}/>
          <span>{!empty&&mode==='split'?'新建舰队':title}{empty&&<small>{hint}</small>}</span>
          {empty&&<Icon n="arrow"/>}
        </button>)}
    </div>
  }
  function Welcome({p}) {
    return <section className="bf-welcome">
      <div className="bf-intro">
        <h2>还没有舰队任务</h2>
        <p>先拆分目标，确认分工后再启动。你可以在这里跟踪输出、审阅改动。</p>
        <Button kind="primary" className="bf-btn bf-primary" {...tid('plan')} onClick={p.onPlan}>先规划任务<Icon n="arrow"/></Button>
      </div>
      <Launchers p={p} empty/>
    </section>
  }
  function Status({worker,p}) {
    const meta=p.status(worker)
    return <span className="bf-status" data-tone={meta.tone}>{worker.status==='running'?'运行中':meta.label}</span>
  }
  function Branches({m,shape,onPick,openMail,fold,filtered,showing}){
    const data=m.data
    function navigate(e,row){
     if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.nativeEvent.isComposing)return
     const i=shape.rows.indexOf(row)
     let next
     switch(e.key){
      case 'Home':next=0;break
      case 'End':next=shape.rows.length-1;break
      case 'ArrowDown':next=i+1;break
      case 'ArrowUp':next=i-1;break
      case 'ArrowLeft':
       if(!filtered&&row.size&&!row.closed)fold(row.node.Id)
       else next=shape.rows.findIndex(r=>r.node.Id===row.node.ParentId)
       break
      case 'ArrowRight':
       if(row.closed)fold(row.node.Id)
       else if(row.size)next=i+1
       break
      default:return
     }
     e.preventDefault();e.stopPropagation()
     if(next>=0)e.currentTarget.closest('.ft-tree').querySelectorAll('.ft-node')[next]?.focus()
    }
    return <div className="ft-tree" {...tid('branches')} aria-label="接力分支">
     {shape.rows.map(row=>{
      const {node:n,depth,onPath,lines,last}=row
      const selected=showing&&(m.page==='messages'&&m.mailScope==='origin'?m.origin:(m.page==='flow'&&m.selected)||data.active?.Id)===n.Id
      const task=(n.Status==='blocked'?n.Blocker:n.Summary)||n.Title
      return <div key={n.Id} className="ft-leaf" data-tone={row.tone} data-route={onPath} data-active={row.active} data-selected={selected} data-match={row.match} data-children={!!row.size&&!row.closed}
       style={{'--depth':Math.min(depth,5)}}>
       <div className="ft-guide" aria-hidden="true">
        {depth>0&&lines.slice(-5).map((line,index,a)=><i key={index} data-join={index===a.length-1?last?'end':'tee':line?'line':'empty'}/>)}
       </div>
       {row.size>0&&!filtered?<button className="ft-twist" aria-label={(row.closed?'展开':'折叠')+n.Id+' 子分支'} {...tid('fold-'+n.Id)}
        aria-expanded={!row.closed} onClick={()=>fold(n.Id)}><HudIcon n={row.closed?'small':'down'}/></button>:<i className="ft-dot"/>}
       <button className="ft-node" type="button" data-testid={'relay-node-'+n.Id} aria-pressed={selected} data-pending={row.pending>0}
        onKeyDown={e=>navigate(e,row)} aria-current={row.active?'step':undefined}
        title={[n.Id,n.Title,task,n.ParentId?'上游 '+n.ParentId:''].filter(Boolean).join(' · ')} onClick={()=>onPick(n.Id)}>
        <span><Mark id={n.Agent.toLowerCase().replace(' ','-')} name={n.Agent} size={19}/><b>{n.Agent}</b><em>{row.label}</em></span>
        <strong>{n.Status==='blocked'||n.Status==='passed'||n.Status==='done'?task:n.Title}</strong>
        <small>{n.Id}{row.active?' · 当前':''}
         <progress max="100" value={n.Progress} aria-label={n.Id+' 进度'}/>{n.Progress}%</small>
        {(row.missing||depth>5)&&<span className="ft-parent">上游 {n.ParentId}{row.missing?' · 未载入':''}</span>}
        {row.closed&&row.size>0&&<span className="ft-hidden">{row.hidesActive?'含当前 · ':''}另 {row.size} 项{row.hiddenPending?' · '+row.hiddenPending+' 条待办':''}</span>}
       </button>
       {row.pending>0&&<button className="ft-incoming" {...tid('incoming-'+n.Id)} aria-label={n.Id+' 发给 '+data.active?.Agent+' 的待处理传话 '+row.pending+' 条'}
        title={'查看从 '+n.Id+' 发给 '+data.active?.Agent+' 的待处理传话'} onClick={()=>openMail(n.Id)}><HudIcon n="message"/>{row.pending>99?'99+':row.pending}</button>}
      </div>
     })}
     {data.count>data.nodes.length&&<small>仅显示最近 {data.nodes.length} / {data.count} 个节点</small>}
    </div>
  }
  function Rail({p,rows,term,filter,find,choose,clear,preview,m,showing,onPick,openRelay,openMail,collapsed,closeRail,mapPin}) {
    const field=useRef(null)
    const filtered=term.trim() || filter!=='all'
    const [refreshing,setRefreshing]=useState(false)
    const data=m.stale||m.mismatch?null:m.data
    const [folded,fold]=useState(new Set())
    const [pathKey,setPathKey]=useState('')
    const pathOnly=!!data&&pathKey===data.key
    const focus=(showing&&m.page==='flow'&&m.selected)||data?.active?.Id
    const shape=useMemo(()=>projectTree(data,{term,filter,folded,pathOnly,focus}),[data,term,filter,folded,pathOnly,focus])
    const toggle=id=>fold(prev=>{const s=new Set(prev);if(s.has(id))s.delete(id);else s.add(id);return s})
    const listed=pathOnly?[]:rows
    const groups=groupRows(listed,data)
    function locate(){setPathKey('');clear();fold(new Set());openRelay()}
    useLayoutEffect(()=>{
     fold(new Set());setPathKey('')
    },[data?.key])
    useLayoutEffect(()=>{if(filter!=='all'||mapPin||!showing)setPathKey('')},[filter,mapPin,showing])
    useLayoutEffect(()=>{
     if(!showing||filtered)return
     const rail=field.current?.closest('.bf-rail')
     fold(prev=>{
      if(!prev.size)return prev
      const next=new Set(prev)
      for(const n of shape.detail.slice(0,-1))next.delete(n.Id)
      return next.size===prev.size?prev:next
     })
     const frame=requestAnimationFrame(()=>rail?.querySelector(mapPin?'.bf-worker[aria-pressed=true]':'[data-selected=true]')?.scrollIntoView({block:'nearest'}))
     return ()=>cancelAnimationFrame(frame)
    },[focus,data?.key,showing,filtered,pathOnly,m.page,m.origin,collapsed,mapPin])
    async function reload() {
      setRefreshing(true)
      try {await Promise.all([p.refresh(),m.run('status')])} finally {setRefreshing(false)}
    }
    return <aside className="bf-rail" aria-label="舰队任务与成员" data-collapsed={collapsed}>
      <div className="bf-controls">
        <div className="bf-rail-title"><strong>任务分支</strong><span aria-live="polite">{listed.reduce((n,r)=>n+r.workers.length,0)+shape.matches.size}</span>
          <button className="bf-square ft-mobile" onClick={closeRail} aria-label="收起任务分支"><Icon n="close"/></button>
          <button className="bf-square" onClick={reload} disabled={refreshing} aria-label="刷新任务" title="刷新任务"><Icon n="refresh"/></button>
        </div>
        <div className="bf-search">
          <Icon n="search"/>
          <input ref={field} type="search" {...tid('search')} value={term} placeholder="搜索任务、成员或文件" aria-label="搜索任务、成员或文件"
            onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing&&e.keyCode!==229&&term){e.stopPropagation();e.preventDefault();find('',filter)}}}
            onChange={e=>find(e.target.value,filter)}/>
          {term&&<button aria-label="清除搜索" className="bf-square" {...tid('clear')} onClick={()=>{find('',filter);field.current.focus()}}><Icon n="close"/></button>}
        </div>
        <div className="bf-filters" role="group" aria-label="按成员状态筛选">
          {filters.map(([key,name])=><button key={key} {...tid('filter-'+key)} aria-pressed={key===filter} onClick={()=>find(term,key)}>{key==='review'?'需处理':name}</button>)}
        </div>
        {data?.nodes?.length>1&&<div className="ft-scope">
         <button {...tid('path-only')} aria-pressed={pathOnly} onClick={()=>{clear();setPathKey(pathOnly?'':data.key)}} title="只显示所选节点和它的上游"><Icon n="branch"/>{pathOnly?'显示全部':'只看路径'}</button>
         <button {...tid('locate')} onClick={locate} title="回到当前任务并展开路径">{data.active?.Id?'当前 '+data.active.Id:'定位当前'}<Icon n="arrow"/></button>
        </div>}
        {p.fleetStale&&<div className="ft-offline" role="status" {...tid('offline')}>成员同步中断 · 显示上次记录<button onClick={reload} disabled={refreshing}>重试</button></div>}
      </div>
      <div className="bf-scroll">
        {!data&&!filtered&&!showing&&<button className="ft-open" onClick={openRelay}><Icon n="folder"/>{m.data?'核对接力项目':'打开协作项目'}<Icon n="arrow"/></button>}
        {!data&&!filtered&&showing&&!rows.length&&<div className="ft-empty"><Icon n="branch"/><b>{m.data?'需要核对项目':'还没有任务分支'}</b>
         <span>{m.data?'核对目录和草稿后查看任务。':'打开项目或从示例开始，任务关系和当前卡点会显示在这里。'}</span></div>}
        {listed.length===0&&!shape.rows.length&&filtered&&<div className="bf-message" role="status"><Icon n="search"/>
          <strong>没有符合条件的任务</strong>
          <button className="bf-link" onClick={()=>{clear();field.current.focus()}}>清除筛选</button>
        </div>}
        {groups.map(group=>group.relay&&filtered&&!shape.rows.length&&!group.rows.length?null:<section className="ft-group" key={group.id}>
         <div className="ft-project" title={group.path}>
          <Icon n="folder"/><b>{group.relay?(data.demo?'Atlas · 示例':nameOf(data)):group.path?p.repoBase(group.path):'目录待确认'}</b>
          {group.relay&&data.nodes.length<=1&&<button {...tid('locate')} title="回到当前任务并展开路径" onClick={locate}>定位当前</button>}
          {group.relay&&!filtered&&!pathOnly&&data.nodes.length>1&&<button {...tid('expand-all')} onClick={()=>fold(folded.size?new Set():new Set(data.nodes.filter(n=>!n.ParentId||!data.nodes.some(x=>x.Id===n.ParentId)).map(n=>n.Id)))}>{folded.size?'展开全部':'收起全部'}</button>}
         </div>
         {group.relay&&<Branches m={m} shape={shape} onPick={onPick} openMail={openMail} fold={toggle} filtered={filtered||pathOnly} showing={showing&&!mapPin}/>}
         {group.rows.map(({session,workers})=>{
          const active=!showing&&p.activeSession?.fleetId===session.fleetId
          return <div className="bf-group" key={session.fleetId}>
            <button className="bf-session" {...tid('session')} data-fleet-id={session.fleetId} title={session.goal}
              aria-pressed={active} onClick={()=>choose(session,workers[0])}>
              <span><Icon n={session.dispatchMode==='race'?'race':'split'}/>{session.dispatchMode==='race'?'赛马':'分工'}<small>{workers.length} 人</small></span>
              <strong>{session.goal}</strong>
            </button>
            {(active||filtered||showing)&&workers.map(w=>
              <button key={w.workerId} {...tid('worker')} data-fleet-id={session.fleetId} data-worker-id={w.workerId}
                className="bf-worker" aria-pressed={active&&p.focusedWorker?.workerId===w.workerId||mapPin===JSON.stringify([session.fleetId,w.workerId])} title={w.title+' · '+(w.branchName||p.engine(w.engine))}
                onClick={()=>choose(session,w)}>
                <span><strong>{w.title}</strong><small>{p.engine(w.engine)} · {w.resolvedModelId||w.modelId||'默认模型'}</small></span>
                <span className="ft-status" data-tone={workerState(w).tone}>{workerState(w).label}</span>
              </button>)}
          </div>
         })}
        </section>)}
      </div>
      {!p.sessions.length&&!data&&<div className="bf-environment">
        <strong>执行环境</strong>
        <span title={p.workspace}><Icon n="folder"/>{p.workspace?p.repoBase(p.workspace):'启动时选择仓库'}</span>
        <button className="bf-link" {...tid('design')} onClick={preview}><Icon n="preview"/>本机预览<Icon n="arrow"/></button>
        <button className="bf-link" {...tid('config')} onClick={()=>p.onConfig("agents")}><Icon n="channel"/>配置执行通道<Icon n="arrow"/></button>
      </div>}
      {data&&<div className="ft-source"><span data-warn={!!m.watchError}>{m.watchError||'本机共享记录 · '+new Date(m.checkedAt||Date.now()).toLocaleTimeString('zh-CN',{hour12:false})}</span>
       <small>外部客户端状态未知 · 由本人确认</small></div>}
    </aside>
  }
  function Output({p,worker:w,focus,inspect,multi}) {
    const [summary,setSummary]=useState(false)
    const scroll=useRef(null), follow=useRef(true)
    const source=p.workerSource(w)
    const logs=w.logs||[]
    const active=p.focusedWorker?.workerId===w.workerId
    const caption=[source.source,source.model,source.siteName,source.groupName,source.hint].filter(Boolean).join(' · ')
    const branch=w.branchName||'等待分配分支'
    const wait=w.blockedBy?.length?'等待 '+w.blockedBy.join('、'):w.dependsOn?.length?'前置 '+w.dependsOn.join('、'):''
    useLayoutEffect(()=>{
      const el=scroll.current
      if(el&&follow.current&&!summary)el.scrollTop=el.scrollHeight
    },[summary,logs.at(-1)?.seq])
    return <article className="bf-pane" data-focus={active} data-worker-id={w.workerId}>
      <div className="bf-pane-head">
        <button className="bf-focus" title={w.title} aria-pressed={active} onClick={focus}>{w.title}</button>
        <Status worker={w} p={p}/>
        <div className="bf-toggle" role="group" aria-label="内容">
          <button aria-pressed={!summary} onClick={()=>{follow.current=true;setSummary(false);focus()}}>日志</button>
          <button aria-pressed={summary} onClick={()=>{setSummary(true);focus()}}>摘要</button>
        </div>
      </div>
      {(!multi||summary)&&<div className="bf-source"><span title={caption}>{caption||p.engine(w.engine)}</span>{p.configure(w)}</div>}
      {summary?<div className="bf-summary" tabIndex={0}>
        <p>{p.statusText(w.summary||'尚未生成执行摘要')}</p>
        {[['来源',caption],['请求模型',w.modelId],['隔离目录',w.worktreePath],['依赖',wait],['修订次数',w.revisionNumber],['变更文件',w.changedFiles?.join('、')]]
          .filter(([,v])=>v).map(([k,v])=><div key={k}><strong>{k}</strong>{v}</div>)}
      </div>:<div className="bf-logs" {...tid('logs')} ref={scroll} tabIndex={0} aria-label={w.title+' 执行日志'}
          onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<30}}>
        {logs.length?logs.map(entry=><div key={entry.seq} data-level={entry.level}><time>{p.time(entry.at)}</time><span>{p.statusText(entry.text)}</span></div>):
          <span>{p.statusText(w.summary||wait||'等待执行输出…')}</span>}
      </div>}
      <div className="bf-pane-foot"><Icon n="branch"/><span title={w.worktreePath||branch}>{branch}</span>
        <button className="bf-link" onClick={inspect}>查看差异 · {w.changedFiles?.length||0}</button>
      </div>
    </article>
  }
  function WorkerRoute({p,worker,choose,m,relay}){
    const session=p.activeSession
    const upstream=dependencies(session,worker)
    const [open,expand]=useState(false)
    const [target,sendTo]=useState('')
    const matches=!!m.data&&pathKey(m.data.root)===pathKey(session.repoRoot)
    const note=transferBrief(m.data,session,worker)
    const targets=agents.filter(a=>a!==m.data?.owner)
    const to=targets.includes(target)?target:targets[0]
    const dirty=m.draft.replyTo||m.draft.message
    const blocked=m.busy||m.mismatch||m.stale
    return <section className="ft-bridge" aria-label="任务关系与接力">
      <div className="ft-upstream">
       <Icon n="branch"/><span>{upstream.length?'前置任务':'独立任务'}</span>
       {upstream.map(({id,title,worker:w,blocked})=><button key={id} className="ft-up" disabled={!w} data-blocked={blocked}
         title={title} onClick={()=>choose(session,w,'output',true)}>{title} · {w?workerState(w).label:'未载入'}</button>)}
       <button {...tid('forward')} onClick={()=>expand(!open)} aria-expanded={open}><HudIcon n="message"/>{open?'收起':'接力传话'}</button>
      </div>
      {open&&<div className="ft-brief">
       {!matches?<><p>先在接力中确认同一项目目录，再带入任务。选择其他目录不会带入内容。</p>
        <button className="bf-btn" disabled={!session.repoRoot||!!m.data?.docked||m.busy} onClick={()=>{relay();m.run('choose',{initial:session.repoRoot})}}>选择项目 · {p.repoBase(session.repoRoot||'')}</button></>:
        blocked||!m.working?<><p>请先在本项目核对目录、草稿和当前写者。</p><button className="bf-btn" onClick={relay}>查看接力</button></>:
        dirty?<><p>已有未保存的传话，保留原草稿。</p><button className="bf-btn" onClick={()=>relay(true)}>查看原草稿</button></>:
        !note?<p>任务信息过长或可能包含敏感字段，请核对后手动整理。</p>:
        <><pre>{note}</pre><div>
         <label>{m.data.owner} 转给 <select {...tid('forward-to')} value={to} onChange={e=>sendTo(e.target.value)}>{targets.map(a=><option key={a}>{a}</option>)}</select></label>
         <button className="bf-btn bf-primary" {...tid('forward-save')} onClick={()=>{
           if(m.busy||m.stale||m.mismatch||m.draft.message||m.draft.replyTo)return
           m.edit('recipient',to);m.edit('message',note);relay(true)
         }}>放入传话草稿</button><small>仅带入以上字段，未发送</small>
        </div></>}
      </div>}
    </section>
  }
  function Detail({p,workers,choose,view,setView,m,relay}) {
    const session=p.activeSession, worker=p.focusedWorker
    const tabs=[['output','执行输出'],['diff','差异与审阅'],['report','交付报告'],['design','本机预览']]
    const squad=useMemo(()=>linked(session.fleetId),[session.fleetId])
    const panes=visiblePanes(workers,worker,p.splitLayout)
    const multi=panes.length>1
    return <section className="bf-detail" {...tid('detail')} data-fleet-id={session.fleetId}>
      <div className="bf-task-head">
        <div><h2 title={session.goal}>{session.goal}</h2>
          <span title={session.repoRoot}>{p.repoBase(session.repoRoot)} · 运行中 {p.runningCount} · 待审阅 {p.reviewCount}</span>
        </div>
        {squad&&p.onBoard&&<button className="bf-btn" {...tid('board')} onClick={p.onBoard}>看板验收</button>}
        {p.approvals>0&&<button className="bf-btn" {...tid('approvals')} onClick={p.openApprovals}>处理审批 ({p.approvals})</button>}
        {session.canRetry&&<button className="bf-btn" disabled={p.retrying} onClick={p.retry}>{p.retrying?'重试中…':'重试失败项'}</button>}
        {p.runningCount>0&&<button className="bf-btn bf-danger" onClick={p.abort}><Icon n="stop"/>全舰中止</button>}
      </div>
      {worker&&<WorkerRoute key={worker.workerId} p={p} worker={worker} choose={choose} m={m} relay={relay}/>}
      <div className="bf-tabs">
        {tabs.map(([id,name])=><button key={id} {...tid(id)} aria-pressed={id===view} onClick={()=>setView(id)}>{name}</button>)}
        {view==='output'&&<div className="bf-toggle" role="group" aria-label="分屏布局">
          {layouts.map(([id,n,label])=><button key={id} aria-pressed={p.splitLayout===id} title={label} aria-label={label}
            onClick={()=>p.setSplitLayout(id)}><Icon n={n}/></button>)}
        </div>}
      </div>
      {view==='output'&&(panes.length?<div className="bf-grid" data-count={panes.length}>
        {panes.map(w=><Output key={w.workerId} p={p} worker={w} multi={multi}
          focus={()=>p.select(session,w)} inspect={()=>choose(session,w,'diff')}/>)}
      </div>:<div className="bf-message">正在安排成员…</div>)}
      {view==='diff'&&(worker?<div key={worker.workerId} className="bf-native bf-review">{p.renderInspector()}</div>:<div className="bf-message">尚无可审阅的成员</div>)}
      {view==='report'&&<div className="bf-native">{p.renderReport(session)}</div>}
      {view==='design'&&<div className="bf-native bf-preview">{p.renderDesign()}</div>}
    </section>
  }
  function Fleet(p) {
    const [term,setTerm]=useState(''), [filter,setFilter]=useState('all')
    const [view,setView]=useState('output')
    const body=useRef(null),fallback=useRef({})
    const route=forSlot(p.workspaceSlot||fallback)
    const m=useWorkbench(route.cache,p.workspace,body)
    const [mode,setMode]=useState(()=>route.target||route.last||'auto')
    const [collapsed,collapse]=useState(true)
    const [mapProject,setMapProject]=useState('')
    const [mapPin,setMapPin]=useState('')
    useLayoutEffect(()=>{
     if(m.page!=='flow'||m.mailSource||m.mismatch||m.stale||m.data?.key!==mapProject){
      setMapProject('');setMapPin('')
     }
    },[m.page,m.mailSource,m.mismatch,m.stale,m.data?.key,mapProject])
    const showing=mode==='relay'||mode==='auto'&&(!p.sessions.length||!!m.data)
    const rows=useMemo(()=>{
      if(filter!=='review')return searchFleet(p.sessions,term,filter)
      return searchFleet(p.sessions,term).map(r=>({...r,workers:r.workers.filter(w=>['bad','warn'].includes(workerState(w).tone))})).filter(r=>r.workers.length)
    },[p.sessions,term,filter])
    const tools=p.subTab==='harness'
    const selected=rows.find(r=>r.session.fleetId===p.activeSession?.fleetId)
    const matches=selected&&(!p.focusedWorker||selected.workers.some(w=>w.workerId===p.focusedWorker.workerId))
    function find(query,next){setTerm(query);setFilter(next)}
    const clear=()=>find('','all')
    function switchTo(target){route.last=target;setMode(target);collapse(true)}
    function openRelay(){
      setMapProject('')
      p.setSubTab('orca')
      switchTo('relay')
      m.select('')
      m.move(m.review||m.queued?'handoff':'flow')
    }
    function openMail(origin){
      setMapProject('')
      switchTo('relay')
      m.move('messages','origin',origin)
    }
    function onPick(id){
      setMapPin('')
      switchTo('relay')
      m.move('flow')
      if(m.selected!==id)m.select(id)
    }
    useLayoutEffect(()=>{
      route.target=''
      route.open=openRelay
      return ()=>{route.open=null}
    })
    const previous=useRef(new Set(p.sessions.map(s=>s.fleetId)))
    const launching=useRef(false)
    React.useEffect(()=>{
      if(p.dialog)launching.current=true
      if(launching.current&&p.sessions.some(s=>!previous.current.has(s.fleetId))){
        switchTo('task');launching.current=false
      }
      previous.current=new Set(p.sessions.map(s=>s.fleetId))
    },[p.sessions,p.dialog])
    React.useEffect(()=>{
      if(!m.data||tools)return
      const sync=()=>{
        if(!document.hidden&&!document.querySelector('dialog[open],[aria-modal=true],.p6-approval-drawer'))m.observe()
      }
      const timer=setInterval(sync,8000)
      document.addEventListener('visibilitychange',sync)
      return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',sync)}
    },[m.data?.key,tools])
    function choose(session,worker,next=view,reset=false) {
      setMapProject('')
      if(reset)clear()
      switchTo('task')
      p.select(session,worker)
      setView(next)
    }
    const workers=p.sessions.flatMap(s=>s.workers||[])
    const live=workers.filter(w=>workerState(w).tone==='live').length
    const completed=workers.filter(w=>workerState(w).tone==='ok').length
    const current=m.data&&!m.stale&&!m.mismatch?m.data:null
    const mapping=!!current&&current.key===mapProject&&showing&&m.page==='flow'&&!m.mailSource
    function toggleMap(){
     setMapPin('')
     setMapProject(mapping?'':current.key)
     switchTo('relay')
     m.move('flow')
    }
    const diagram=mapping?<FleetMap key={current.key} pin={mapPin} setPin={setMapPin} p={p} m={m} openMail={openMail} choose={choose}
     leave={toggleMap} inspect={id=>{setMapProject('');onPick(id)}}/>:null
    const finished=(current?.nodes||[]).filter(n=>['passed','done'].includes(n.Status)).length
    const attention=workers.filter(w=>['bad','warn'].includes(workerState(w).tone)).length+(m.data&&!m.stale&&!m.mismatch?projectTree(m.data).needed.size:0)
    return <div data-testid="bridge-fleet" className="bf-page ft-page">
      <div className="bf-bar">
        <h1>多智能体协作</h1>
        <div className="bf-sections">
          <button {...tid('tasks')} aria-pressed={!tools} onClick={()=>p.setSubTab('orca')}><Icon n="list"/>任务</button>
          <button {...tid('harness')} aria-pressed={tools} onClick={()=>p.setSubTab('harness')}><Icon n="harness"/>工程工具</button>
          <button {...tid('ops')} onClick={()=>p.onConfig("station")}><Icon n="shield"/>工作流与安全</button>
        </div>
        {!tools&&(showing||p.sessions.length>0)&&<Launchers p={p}/>}
      </div>
      {tools?<div className="bf-native bf-tools" {...tid('tools')}>{p.renderHarness()}</div>:
        <>
        <div className="ft-overview" aria-label="舰队状态总览">
         <button {...tid('tree')} className="ft-mobile" onClick={()=>collapse(!collapsed)} aria-expanded={!collapsed}><Icon n="branch"/>分支</button>
         <button {...tid('attention')} data-urgent={attention>0} aria-pressed={filter==='review'} onClick={()=>{find('',filter==='review'?'all':'review');collapse(false)}}>需处理 <b>{p.fleetStale||m.watchError?'—':attention}</b></button>
         {p.fleetStale||m.watchError?<button className="ft-lost" title={m.watchError||'成员同步中断'} onClick={()=>{p.refresh();m.run('status')}}>记录未同步 · 重试</button>:<>
          <span>执行中 <b>{live+(current&&m.working&&!m.blocked?1:0)}</b></span>
          <span>已交付 <b>{completed+finished}</b></span>
         </>}
         <i/>
         {current?.nodes?.length>0&&<button {...tid('map')} aria-pressed={mapping} onClick={toggleMap} disabled={m.busy} title="浏览接力路径和同目录下的任务依赖"><Icon n="split"/>任务图</button>}
         {(current||!showing)&&<button {...tid('return-relay')} onClick={openRelay}><Icon n="branch"/>{current?(m.active?.Agent||'项目')+' · '+m.phase:'打开项目接力'}</button>}
         {current&&<button {...tid('mail')} onClick={()=>{switchTo('relay');m.move('messages',current.pendingCount?'pending':'project')}}><HudIcon n="message"/>{current.pendingCount?'待处理传话 '+current.pendingCount:'全部传话 '+current.messageCount}</button>}
        </div>
        <div className="bf-board" data-testid="p6-orca-fleet-page">
          <Rail p={p} rows={rows} term={term} filter={filter} find={find} choose={choose} clear={clear} m={m} showing={showing} onPick={onPick}
           openRelay={openRelay} openMail={openMail} mapPin={mapping?mapPin:''} collapsed={collapsed} closeRail={()=>collapse(true)} preview={()=>{switchTo('task');setView('design')}}/>
          {showing?<section className="pp-sheet agent-hud ft-content" data-page="fleet" id="fleet-shared-surface" aria-label="协作详情"
           onKeyDown={e=>{
             if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
               e.preventDefault()
               const inside=e.currentTarget.querySelector('input[type=search]')
               const target=inside||e.currentTarget.closest('.bf-board')?.querySelector('.bf-search input')
               if(!inside)collapse(false)
               requestAnimationFrame(()=>target?.focus())
             }
           }}>
            <div className="pp-scroll hud-body" ref={body}>
             <Relay m={{...m,inFleet:true,plan:p.onPlan,diagram}} body={body} repo={p.workspace}/>
            </div>
          </section>:!p.sessions.length?(view==='design'?<section className="bf-detail">
            <div className="bf-task-head"><div><h2>本机预览</h2></div>
              <button className="bf-btn" {...tid('back')} onClick={()=>{setView('output');openRelay()}}>返回舰队</button></div>
            <div className="bf-native bf-preview">{p.renderDesign()}</div>
          </section>:<Welcome p={p}/>):matches?
            <Detail key={p.activeSession.fleetId} p={p} workers={selected.workers} choose={choose} view={view} setView={setView} m={m}
             relay={messages=>{if(messages===true){switchTo('relay');m.move('messages')}else openRelay()}}/>:
            <section className="bf-message">
              <Icon n="search"/>
              <strong>{rows.length?'从列表选择任务或成员':'没有符合条件的任务'}</strong>
              <button className="bf-btn" onClick={clear}>查看全部任务</button>
            </section>}
        </div></>}
      {p.dialog}
    </div>
  }
  Fleet.observe = observeFleet
  return Fleet
}
