'use strict'
const { searchFleet, observeFleet, visiblePanes } = require('./fleet-state.cjs')
const {linked}=require('./squad-model.cjs')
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
  function Rail({p,rows,term,filter,find,choose,clear,preview}) {
    const field=useRef(null)
    const filtered=term.trim() || filter!=='all'
    const [refreshing,setRefreshing]=useState(false)
    async function reload() {
      setRefreshing(true)
      try {await p.refresh()} finally {setRefreshing(false)}
    }
    return <aside className="bf-rail" aria-label="舰队任务与成员">
      <div className="bf-controls">
        <div className="bf-rail-title"><strong>任务列表</strong><span aria-live="polite">{rows.length}</span>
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
          {filters.map(([key,name])=><button key={key} {...tid('filter-'+key)} aria-pressed={key===filter} onClick={()=>find(term,key)}>{name}</button>)}
        </div>
      </div>
      <div className="bf-scroll">
        {rows.length===0&&filtered&&<div className="bf-message" role="status"><Icon n="search"/>
          <strong>没有符合条件的任务</strong>
          <button className="bf-link" onClick={()=>{clear();field.current.focus()}}>清除筛选</button>
        </div>}
        {rows.map(({session,workers})=>{
          const active=p.activeSession?.fleetId===session.fleetId
          return <div className="bf-group" key={session.fleetId}>
            <button className="bf-session" {...tid('session')} data-fleet-id={session.fleetId} title={session.goal}
              aria-pressed={active} onClick={()=>choose(session,workers[0])}>
              <span><Icon n={session.dispatchMode==='race'?'race':'split'}/>{p.repoBase(session.repoRoot)}<small>{workers.length} 人</small></span>
              <strong>{session.goal}</strong>
            </button>
            {(active||filtered)&&workers.map(w=>
              <button key={w.workerId} {...tid('worker')} data-fleet-id={session.fleetId} data-worker-id={w.workerId}
                className="bf-worker" aria-pressed={active&&p.focusedWorker?.workerId===w.workerId} title={w.title+' · '+(w.branchName||p.engine(w.engine))}
                onClick={()=>choose(session,w)}>
                <span><strong>{w.title}</strong><small>{p.engine(w.engine)} · {w.resolvedModelId||w.modelId||'默认模型'}</small></span>
                <Status worker={w} p={p}/>
              </button>)}
          </div>
        })}
      </div>
      {!p.sessions.length&&<div className="bf-environment">
        <strong>执行环境</strong>
        <span title={p.workspace}><Icon n="folder"/>{p.workspace?p.repoBase(p.workspace):'启动时选择仓库'}</span>
        <button className="bf-link" {...tid('design')} onClick={preview}><Icon n="preview"/>本机预览<Icon n="arrow"/></button>
        <button className="bf-link" {...tid('config')} onClick={()=>p.onConfig("agents")}><Icon n="channel"/>配置执行通道<Icon n="arrow"/></button>
      </div>}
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
  function Detail({p,workers,choose,view,setView}) {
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
    const rows=useMemo(()=>searchFleet(p.sessions,term,filter),[p.sessions,term,filter])
    const tools=p.subTab==='harness'
    const selected=rows.find(r=>r.session.fleetId===p.activeSession?.fleetId)
    const matches=selected&&(!p.focusedWorker||selected.workers.some(w=>w.workerId===p.focusedWorker.workerId))
    function find(query,next){setTerm(query);setFilter(next)}
    const clear=()=>find('','all')
    function choose(session,worker,next=view) {
      p.select(session,worker)
      setView(next)
    }
    return <div data-testid="bridge-fleet" className="bf-page">
      <div className="bf-bar">
        <h1>舰队</h1>
        <div className="bf-sections">
          <button {...tid('tasks')} aria-pressed={!tools} onClick={()=>p.setSubTab('orca')}><Icon n="list"/>任务</button>
          <button {...tid('harness')} aria-pressed={tools} onClick={()=>p.setSubTab('harness')}><Icon n="harness"/>工程工具</button>
          <button {...tid('ops')} onClick={()=>p.onConfig("station")}><Icon n="shield"/>工作流与安全</button>
        </div>
        {!tools&&p.sessions.length>0&&<Launchers p={p}/>}
      </div>
      {tools?<div className="bf-native bf-tools" {...tid('tools')}>{p.renderHarness()}</div>:
        <div className="bf-board" data-testid="p6-orca-fleet-page">
          <Rail p={p} rows={rows} term={term} filter={filter} find={find} choose={choose} clear={clear} preview={()=>setView('design')}/>
          {!p.sessions.length?(view==='design'?<section className="bf-detail">
            <div className="bf-task-head"><div><h2>本机预览</h2></div>
              <button className="bf-btn" {...tid('back')} onClick={()=>setView('output')}>返回舰队</button></div>
            <div className="bf-native bf-preview">{p.renderDesign()}</div>
          </section>:<Welcome p={p}/>):matches?
            <Detail key={p.activeSession.fleetId} p={p} workers={selected.workers} choose={choose} view={view} setView={setView}/>:
            <section className="bf-message">
              <Icon n="search"/>
              <strong>{rows.length?'从列表选择任务或成员':'没有符合条件的任务'}</strong>
              <button className="bf-btn" onClick={clear}>查看全部任务</button>
            </section>}
        </div>}
      {p.dialog}
    </div>
  }
  Fleet.observe = observeFleet
  return Fleet
}
