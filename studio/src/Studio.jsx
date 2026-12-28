'use strict'
const {kinds,engines,analyze,toFleet}=require('./plan')
const workflow=require('./workflow')
const tools=require('./Tools.jsx')
const icons={attach:'m20.6 11.2-8.1 8.1A6.2 6.2 0 0 1 3.7 10.5L12 2.3a4.2 4.2 0 0 1 6 6l-8.4 8.4a2.1 2.1 0 1 1-3-3l7.8-7.8',home:'M3 10l9-7 9 7v10H3zM10 20v-7h4v7',history:'M4 9H1V4m1 5a10 10 0 1 1 1 9m9-11v6l3 2',compass:'M12 2a10 10 0 1 0 .01 0M16 8l-2 6-6 2 2-6z',pulse:'M2 12h5l3-8 4 16 3-8h5',hub:'M12 3a3 3 0 1 0 .01 0M5 15a3 3 0 1 0 .01 0M19 15a3 3 0 1 0 .01 0M12 9v3M5 15v-3h14v3',expand:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',shrink:'M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5',...tools.icons,...require('./art/icons'),grid:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v5H3zM14 15h7v5h-7z',ship:'M2 15l10-4 10 4-4 6M6 21l-4-6M6 13V6h12v7M12 11v8M9 6V3h6v3M2 21q3-2 5 0 2-2 5 0 3-2 5 0 2-2 5 0',undo:'M9 4L3 10l6 6M4 10h11a6 6 0 0 1 0 12',gear:'M11 2h2l1 3 3 1 3-1 1 3-2 2v4l2 2-1 3-3-1-3 1-1 3h-2l-1-3-3-1-3 1-1-3 2-2v-4L3 8l1-3 3 1 3-1zM8 12a4 4 0 1 0 8 0 4 4 0 0 0-8 0',check:'m5 12 5 5 10-11',coins:'M4 7a8 4 0 1 1 16 0 8 4 0 1 1-16 0m0 0v10a8 4 0 0 0 16 0V7M4 12a8 4 0 0 0 16 0',stop:'M5 5h14v14H5z'}
exports.icons=icons
const route=[['pen','草稿'],['split','分工'],['eye','复核'],['shield','审批'],['flag','执行']]
const composing=e=>e.nativeEvent?.isComposing||e.isComposing||e.keyCode===229
const tid=id=>({'data-testid':id})
const read=(key,fallback)=>{try{return localStorage.getItem('patter63.'+key)||fallback}catch{return fallback}}
const persist=(key,value)=>{try{localStorage.setItem('patter63.'+key,value);return true}catch{return false}}
exports.read=read
exports.persist=persist
exports.createStudio=function(React){
 const {useState,useEffect,useLayoutEffect,useRef}=React
 const BrandMark=require("./BrandMark.jsx")(React)
 const Icon=require('./Desktop.jsx').glyphs(React,icons)
 const {Cover,Mist}=require('./Ocean.jsx')(React)
 const usePocket=require('./Pocket.jsx')(React,Icon)
 const WeatherDock=require('./WeatherDock.jsx')(React,Icon,BrandMark)
 const GlassStatus=require('./GlassStatus.jsx')(React)
 const LocalFiles=require('./LocalFiles.jsx')(React,Icon)
 const Composer=require('./Composer.jsx')(React,Icon,BrandMark)
 const ChannelStatus=require('./ChannelStatus.jsx')(React,Icon,BrandMark)
 const AgentHud=require('./AgentHud.jsx')(React,Icon,BrandMark)
 const {Button,Toolbar}=require('./Desktop.jsx').kit(React)
 function Rail({step,back}){
  return <ol className="rail" aria-label="任务进度">{route.map(([n,label],i)=>{
   const content=<><Icon n={n}/>{label}</>
   return <li key={n} aria-current={i===step?'step':undefined} className={i<step?'done':''}>{i<step&&back?<button onClick={()=>back(i)}>{content}</button>:content}</li>
  })}</ol>
 }
 function Sheet({name,title,close,children}){
  const ref=useRef()
  useLayoutEffect(()=>{
   const el=ref.current,before=document.activeElement
   el.showModal()
   // Saving temporarily disables the focused action. Handle Escape even when
   // Chromium moves focus outside the dialog during that time.
   const escape=e=>{
    if(e.key!=='Escape'||composing(e)||!el.open||document.querySelector('.p6-approval-drawer,[data-dialog=approvals]'))return
    e.preventDefault();e.stopPropagation();close()
   }
   window.addEventListener('keydown',escape,true)
   el.querySelector('input[type=search],button[aria-pressed=true],.ps-option')?.focus()
   return ()=>{window.removeEventListener('keydown',escape,true);el.close();if(before?.isConnected)before.focus({preventScroll:true})}
  },[name])
  return <dialog ref={ref} className={name==="tools"?"ps-sheet ps-tools":"ps-sheet"} id="panel" {...tid('sheet-'+name)} aria-labelledby="ps-sheet-title" onKeyDown={e=>{if(e.key==="Escape"&&!composing(e)){e.preventDefault();e.stopPropagation();close()}}} onCancel={e=>{e.preventDefault();close()}}
   onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}}}>
    {name!=="tools"&&<div className="heading"><h2 id="ps-sheet-title">{title}</h2><button className="ps-icon" aria-label="关闭" onClick={close}><Icon n="close"/></button></div>}
    <div id="body">{children}</div>
  </dialog>
 }
 function Frame({children,night,step,tools,back,extra={}}){
  return <div {...tid('studio')} {...extra} className={'ps '+(step>0?'ps-stage ':'')+(night?'night':'day')} data-reduced={read('motion','normal')==='reduced'?'yes':'no'} data-step={step}>
   <Toolbar>{tools}</Toolbar>
   <main id="ps-main" tabIndex="-1">{step>0&&<Rail step={step} back={back}/>}{children}</main>
  </div>
 }
 const Tools=tools.createTools(React,Icon)
 const StarterLibrary=require('./StarterLibrary.jsx')(React,Icon)
 const useAccess=require('./Access.jsx')(React,Icon)
 const useWorkspace=require('./Workspace.jsx')(React,Icon)
 const Cabin=require('./Cabin.jsx')(React,Icon)
 const Hub=require('./Hub.jsx')(React,Icon)
 const DeskView=require('./Desk.jsx').createDeskView(React,Icon)
 function Studio(p){
  const {draft,setDraft,repo,session,channel,disabled,plan,setPlan,stage,setStage,night,toggleTheme}=p
  const entry=p.shortcut||''
  const [sheet,setSheet]=useState(entry.startsWith('tool:')?'tools':['flows','lab'].includes(entry)?'desk':entry)
  useEffect(()=>{if(p.shortcut)p.consume()},[p.shortcut])
  const [insert,setInsert]=useState(null)
  const field=useRef(null),focusNext=useRef(false),selection=useRef(null)
  const [expanded,expand]=useState(false)
  const [hudOpen,setHudOpen]=useState(false)
  const resizeEditor=value=>{
   const el=field.current
   if(!el)return
   const start=el.selectionStart,end=el.selectionEnd,dir=el.selectionDirection
   expand(value)
   requestAnimationFrame(()=>{
    if(field.current!==el)return
    el.focus({preventScroll:true});el.setSelectionRange(start,end,dir)
    el.scrollIntoView({block:'nearest'})
   })
  }
  const goal=draft.trim()
  const editing=stage==='plan'&&plan&&plan.goal===goal&&plan.session===session&&plan.repo===repo
  const current=editing?1:0
  const close=()=>{selection.current=null;setSheet('')}
  const show=which=>{
   if(which==='templates')selection.current=field.current?[field.current.selectionStart,field.current.selectionEnd]:[draft.length,draft.length]
   setSheet(which)
  }
  const newTask=async()=>{if(await p.newTask("blank")){close();expand(false);setInsert(null)}}
  const goBack=()=>{focusNext.current=true;setStage('compose')}
  const [tab,setTab]=useState(['flows','lab'].includes(entry)?entry:'library')
  const [tool,setTool]=useState(()=>entry.startsWith('tool:')?+entry.slice(5):Number(read('tool',0)))
  const cache=useRef({})
  useEffect(()=>{cache.current={}},[repo,session])
  const selectTool=n=>{setTool(n);persist('tool',String(n))}
  const openTool=n=>{if(n!=null)selectTool(n);selection.current=null;show('tools')}
  const toolInsert=t=>{
   if(disabled||editing||!field.current)return
   selection.current=[draft.length,draft.length]
   add((draft&& !draft.endsWith('\n')?'\n':'')+t,'工具台')
  }
  const [receipt,receiptState]=useState(null)
  useEffect(()=>{
   if(!p.ready||editing)return
   let disposed=false
   p.recovery.peek().then(id=>{
    if(!disposed)receiptState(id)
   }).catch(()=>{})
   return ()=>{disposed=true}
  },[p.ready,editing,p.recovery])
  const acknowledge=async()=>{
   try{
    await p.recovery.acknowledge(receipt)
    receiptState(id=>id===receipt?null:id)
   }catch{}
  }
  // Unsubmitted notes stay in this window, separately per scope.
  const [notes,setNotes]=useState({})
  const showDesk=(initial=editing?'flows':'library')=>{setTab(initial);show('desk')}
  const restore=r=>{
   const next=workflow.changeKind(workflow.start(r.goal,repo,session),r.kind)
   setStage('plan');setPlan({...next,rows:r.rows,selected:r.rows.find(item=>item.enabled)?.id||r.rows[0].id})
   setDraft(r.goal);setInsert(null);close()
  }
  const openPlan=()=>{
   if(!goal||disabled)return
   if(!plan||plan.goal!==goal||plan.repo!==repo||plan.session!==session)setPlan(workflow.start(goal,repo,session))
   setStage('plan');close()
  }
  useLayoutEffect(()=>{
   if(!editing&&focusNext.current){field.current?.focus({preventScroll:true});focusNext.current=false}
  },[editing])
  useEffect(()=>{
   const keys=e=>{
    if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open],.p6-modal-backdrop,#p6-channel-popover,.p6-approval-drawer,.cp-menu:popover-open,.pp-commands:popover-open'))return
    if(!editing&&expanded&&e.key==='Escape'){e.preventDefault();e.stopPropagation();resizeEditor(false);return}
    if(e.key==='Escape'&&editing){e.preventDefault();goBack()}

   }
   window.addEventListener('keydown',keys,true)
   return ()=>window.removeEventListener('keydown',keys,true)
  },[editing,expanded])
  const change=value=>{setDraft(value);setInsert(null);if(plan&&value.trim()!==plan.goal)setPlan(null)}
  function add(text,source=''){
   if(disabled)return
   const el=field.current
   const [a,b]=selection.current||[el.selectionStart,el.selectionEnd]
   const next=draft.slice(0,a)+text+draft.slice(b)
   setInsert({original:draft,next,a,b,source,prior:plan});setDraft(next);setPlan(null);close()
   requestAnimationFrame(()=>{if(!el.isConnected)return;el.focus();el.setSelectionRange(a+text.length,a+text.length);selection.current=null})
  }
  function undoSeed(){
   if(!insert||draft!==insert.next)return
   const {original,a,b}=insert
   if(insert.recordId)ws.work.used?.delete(insert.recordId)
   change(original)
   if(insert.prior?.session===session&&insert.prior?.repo===repo)setPlan(insert.prior)
   requestAnimationFrame(()=>{if(!field.current)return;field.current.focus();field.current.setSelectionRange(a,b)})
  }
  const titles={preflight:'执行前检查',tools:'工具台',desk:'资料与工具',templates:'从模板起稿',settings:'运行参数',help:'使用工作室',new:'新建会话'}
  const quick=(k,n,title,fn,attrs={})=><Button key={k} {...tid('studio-'+k)} {...attrs} onClick={fn}><Icon n={n}/>{title}</Button>
  const pocket=usePocket(p,field,setInsert)
  const access=useAccess(p,id=>id.startsWith('tool:')?openTool(+id.slice(5)):show(id))
  const settings=<Composer p={p} inline/>
  const Nav=p.Nav
  const hubMemory=useRef({})
  const ws=useWorkspace({...p,openProjectRelay:()=>setHudOpen('workbench'),home:()=>{close();requestAnimationFrame(()=>field.current?.focus())},cockpit:p.cockpit,sheet:id=>{
   if(id.startsWith('tool:'))openTool(+id.slice(5))
   else if(['flows','lab','desk'].includes(id))showDesk(id==='desk'?'library':id)
   else show(id)
  }},['cabin','hub','project'].includes(sheet)?sheet:'home',!editing,pocket.open)
  const starterMemory=ws.work.starters
  const knownPlan=plan&&plan.goal===goal&&plan.repo===repo&&plan.session===session
  const runCheck=fn=>{close();requestAnimationFrame(fn)}
  const count=React.useMemo(()=>Array.from(draft).length,[draft])
  const checkItem=(id,n,title,summary,fn,off=false)=><Button key={id} kind="inspection" {...tid('check-'+id)} disabled={!!off}
    onClick={()=>runCheck(fn)} title={summary}><Icon n={n}/><span><b>{title}</b><small>{summary}</small></span><Icon n="small"/></Button>
  const recent=React.useMemo(()=>(p.conversations||[]).filter(c=>c.id!==session&&c.title?.trim()&&!['新会话','新灵枢任务','快速上手 · 合奏与比价演示'].includes(c.title)).slice(0,3),[p.conversations,session])
  const project=repo?.split(/[\\/]/).filter(Boolean).at(-1)
  const checks=<section className="wk-checks" aria-label="执行前检查">
   <ChannelStatus p={p} openQuota={access.openQuota}/>
   <div className="wk-check-title"><h2 className="dt-section-title">执行前检查</h2></div>
   {checkItem('draft','notes','任务草稿',goal?count.toLocaleString('zh-CN')+' 字':'等待输入',()=>field.current?.focus(),disabled)}
    {session&&checkItem('handoff','history','交接会话','换人接手或导入本机记录',p.openHandoff,disabled)}
   {checkItem('deps','split','任务依赖',!goal?'待规划':knownPlan?plan.rows.filter(r=>r.enabled).length+' 项分工 · 查看依赖':'预览分工与顺序',openPlan,!goal||disabled)}
   {checkItem('approvals','shield','审批',p.pending?p.pending+' 项待处理':'暂无待处理请求',p.approvals)}
   <div className="dt-fineprint"><Icon n="shield"/><p>本地规划不消耗额度。<br/>舰队执行前需确认审批。</p></div>
  </section>
  const panel=id=>{if(editing)setStage('compose');show(id)}
  const navProps={...p,track:ws.track,route:'home',home:()=>{close();if(editing)goBack();else requestAnimationFrame(()=>field.current?.focus())},
    desk:()=>showDesk(),tools:()=>openTool(),help:()=>show('help'),hub:()=>panel('hub'),project:()=>panel('project'),cabin:()=>panel('cabin')}
  if(sheet==='project'&&!editing)return <div className={'br rw-shell '+(night?'night':'day')} data-view="project" data-reduced={read('motion','normal')==='reduced'?'yes':'no'}>
   <Nav p={{...navProps,destination:'project'}}/>
   {ws.palette}
   {access.panel}
   <div className="br-column">
    <div className="br-header">
     <span className="br-trail"><b>项目接力</b></span>{ws.back}<div className="br-space"/>
     <div className="sk-commands" role="group" aria-label="接力工作台操作">
      <button data-testid="relay-command" onClick={ws.open}><Icon n="search"/>快速操作 <kbd>Ctrl K</kbd></button>
      <button onClick={p.approvals}><Icon n="shield"/>{p.pending?'待审批 '+p.pending:'审批'}</button>
      {quick('theme',night?'sun':'moon','',toggleTheme,{title:night?'切换浅色':'切换深色','aria-label':'切换主题'})}
     </div>
    </div>
    <AgentHud p={p} open="page" close={navProps.home} openQuota={access.openQuota}/>
   </div>
  </div>
  if(sheet==='cabin'&&!editing)return <div className={'br tx-shell '+(night?'night':'day')} data-reduced={read('motion','normal')==='reduced'?'yes':'no'}>
   <Nav p={{...navProps,destination:'cabin'}}/>
   {ws.palette}
   <Cabin key={ws.work.jump||0} work={ws.work} back={ws.back} command={ws.open} p={p} restore={r=>{
    if(disabled)return
    restore(r);setInsert({original:draft,next:r.goal,prior:plan,source:'中转台',a:draft.length,b:draft.length})
   }} append={(text,recordId)=>{
    if(disabled)return
    if(draft===text||draft.endsWith('\n\n'+text)){close();return}
    const next=draft+(draft?'\n\n':'')+text
    ws.work.used.add(recordId)
    ws.track('home')
    setInsert({original:draft,next,prior:plan,recordId,source:'续写',a:draft.length,b:draft.length})
    setDraft(next);setPlan(null);close()
   }}/>
  </div>
  if(sheet==='hub'&&!editing)return <div className={'br ah-shell '+(night?'night':'day')} data-reduced={read('motion','normal')==='reduced'?'yes':'no'}>
   <Nav p={{...navProps,destination:'hub'}}/>
   {ws.palette}
   <Hub back={ws.back} key={repo||''} {...{night,toggleTheme,draft,disabled}} repo={repo||''} memory={hubMemory.current} setup={()=>openTool(17)}
    getReply={p.getReply} transfer={r=>{if(disabled)return;restore(r);setInsert({original:draft,next:r.goal,prior:plan,source:'协作中心',a:draft.length,b:draft.length})}}/>
  </div>
  return <>
   <div data-reduced={read('motion','normal')==='reduced'?'yes':'no'} className={'br br-home '+(night?'night':'day')}><Nav p={navProps}/></div>
    <AgentHud p={p} openQuota={access.openQuota} open={hudOpen} close={()=>setHudOpen(false)}/>
   <Frame step={current} night={night} back={goBack}
   tools={<>
    {(editing||!expanded)&&<span className="wk-place">工作室</span>}
    {!editing&&quick('new','plus','新建',()=>draft?show('new'):newTask(),{id:'blank',disabled})}
    {!editing&&expanded&&<button id="folder" disabled={disabled||!!editing} onClick={p.pick} title={repo||'选择工作区'}><Icon n="folder"/><span id="folderName">{repo?repo.split(/[\\/]/).filter(Boolean).at(-1):'选择工作区'}</span><Icon n="down"/></button>}
    {!editing&&ws.back}
    <div className="spacer"/>
    <div className="sk-commands" role="group" aria-label="工作台操作">
    {!editing&&access.button}
     {!editing&&<button data-testid="agent-hud-open" onClick={()=>setHudOpen(true)} title="打开 Agent HUD · 项目接力、运行状态、额度和请求"><Icon n="pulse"/>Agent HUD</button>}
    {!editing&&<button className="ps-search" {...tid('studio-command')} onClick={ws.open}><Icon n="search"/>快速操作 <kbd>Ctrl K</kbd></button>}
    <button className="ps-ready" data-ready={p.ready?'yes':'no'} onClick={p.approvals} title="查看待处理审批"><Icon n="shield"/>{p.pending?'待审批 '+p.pending:'审批'}</button>
    {quick('theme',night?'sun':'moon','',toggleTheme,{title:night?'切换浅色':'切换深色','aria-label':'切换主题',className:'ps-icon'})}
    </div>
   </>}>
   {editing?<Planner {...{plan,setPlan,goBack,disabled,showDesk}} transfer={p.transfer}/>:<section id="compose" data-expanded={expanded}>
    {receipt&&<div className="ds-recovery" {...tid('review-recovery')} role="alert">
     <Icon n="shield"/><div><strong>上次舰队任务中断，请核对进度</strong>
      <p>工作室没有自动重新派发。请先查看舰队进度，避免重复提交。</p></div>
     <div className="spacer"/><button onClick={()=>p.navigate('ops')}>查看舰队<Icon n="arrow"/></button>
     <button {...tid('ack-recovery')} onClick={acknowledge}>已核对</button>
    </div>}
    <div className="wk-grid"><div className="wk-write">
    <Cover className="dt-editor-title" heading>
      <h1><label htmlFor="goal">任务草稿</label></h1>
      <Button className="wk-check-button" {...tid('check-open')} onClick={()=>show('preflight')}><Icon n="inspect"/>执行前检查</Button>
    </Cover>
    {pocket.panel}
    {pocket.guard}
    <section className="paper" data-control="composer">
     <Mist/>
     <div className="dt-props pt-input-tools">
      {!expanded&&<Button id="folder" onClick={p.pick} title={repo||'选择项目文件夹'} disabled={disabled}><Icon n="folder"/><span id="folderName">{project||'选择工作区'}</span><Icon n="down"/></Button>}
      <LocalFiles p={p} field={field}/>
      <Button {...tid("studio-templates")} title="从模板起稿" onClick={()=>show("templates")} disabled={disabled}><Icon n="notes"/><span>模板</span></Button>
      <button type="button" className="pz-cite" disabled={disabled} {...tid('studio-cite')} onClick={()=>openTool(24)} title="从本机资料查找出处并引用到草稿" aria-label="引用资料"><Icon n="cite"/><span>引用资料</span></button>
      {pocket.button}
     </div>
     <div className="pz-write">
      <button type="button" {...tid('studio-expand')} disabled={disabled} aria-pressed={expanded} aria-label={expanded?'收起编辑区':'展开编辑区'}
       onClick={()=>resizeEditor(!expanded)} title={expanded?'收起编辑区 · Esc':'展开编辑区'}><Icon n={expanded?'shrink':'expand'}/></button>
     </div>
     {pocket.shortcuts.view}
     <textarea {...pocket.shortcuts.bindings} id="goal" name="goal" autoComplete="off" ref={field} className="p6-composer-textarea" aria-label="任务目标" rows={3} spellCheck={false}
      placeholder="写下任务目标，或在行首输入 / 选择工具" value={draft} onChange={e=>change(e.target.value)}
      onKeyDown={e=>{
       if(composing(e)||pocket.shortcuts.keys(e))return
       if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();openPlan()}
       else if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&insert?.next===draft){e.preventDefault();undoSeed()}
      }}/>
     <div className="tools">
      <Composer p={p} home/>
      <div className="spacer"/>
      {p.streaming?<button className="ps-danger" onClick={p.abort}><Icon n="stop"/>中止</button>:
       <button id="direct" {...tid('pt-composer-send')} disabled={!goal||disabled||p.workspaceMismatch||p.mustHandoff||p.conversations?.some(c=>c.id===session&&c.workerKind==="branch")} onClick={p.send} title={p.channel.previewOnly?"配置密钥后重新选择通道":"直接使用当前通道发送，可能产生费用"}>{p.channel.previewOnly?"配置密钥":"直接派发"}</button>}
      <Button kind="primary" id="plan" className="primary" {...tid('pt-home-plan')} disabled={!goal||disabled} onClick={openPlan}>先规划<Icon n="arrow"/></Button>
     </div>
    </section>
    <GlassStatus><span className="pw-count">{goal?count.toLocaleString('zh-CN')+' 字':'未输入'}</span>
     {insert&&<button className="ps-revert" onClick={undoSeed}><Icon n="undo"/>{insert.source?'已插入'+insert.source+' · 撤销':'撤销插入'}</button>}
     <span>{expanded&&<><kbd>Esc</kbd> 收起　</>}<kbd>Ctrl</kbd> <kbd>Enter</kbd> 规划</span></GlassStatus>
    {p.conversations?.some(c=>c.id===session&&c.workerKind==="branch")&&<div className="ps-error" role="status">此会话尚未关联通道。<button onClick={p.cockpit}>到驾驶舱确认</button></div>}
    {p.mustHandoff&&<div className="ps-error" role="status">当前会话已换通道。<button onClick={p.cockpit}>到驾驶舱核对交接范围</button></div>}
    {p.error&&<div role="alert" className="ps-error">{p.error}</div>}
    {!draft&&!expanded&&recent.length>0&&<section className="wk-recent" aria-label="最近会话">
     <div><h2>继续上次的工作</h2><button onClick={p.history}>全部会话<Icon n="arrow"/></button></div>
     {recent.map(c=><button key={c.id} title={c.title} disabled={disabled} onClick={()=>p.selectConv(c.id)}><Icon n="history"/><span>{c.title}</span><Icon n="arrow"/></button>)}
    </section>}
    </div><WeatherDock p={p} openQuota={access.openQuota}>{checks}</WeatherDock></div>
    </section>}
   {ws.palette}
   {access.panel}
   {sheet&&<Sheet key={sheet} name={sheet} title={titles[sheet]} close={close}>
    {sheet==='tools'?<Tools initial={tool} select={selectTool} cache={cache} repo={repo} draft={draft} changeSkin={toggleTheme} night={night} close={close} getReply={p.getReply} insert={toolInsert} canInsert={!disabled&&!editing}/>:sheet==='desk'?<DeskView openTool={openTool} {...{repo,draft,plan,editing,disabled,restore,notes,setNotes}} initial={tab} insert={add}/>:sheet==='settings'?settings:sheet==='templates'?<StarterLibrary {...{draft,add,close,disabled}} range={selection.current||[draft.length,draft.length]} memory={starterMemory}/>:
    sheet==='new'?<><p>新建空白会话，当前草稿保留在原会话中。未保存的分工将清除。</p><div className="ps-confirm"><button onClick={close}>继续编辑</button><button className="primary" disabled={p.creating} onClick={newTask}>{p.creating?"正在新建…":"确认新建"}</button></div></>:
    sheet==='help'?<><p>Enter 换行，Ctrl + Enter 先规划，Ctrl + K 搜索操作。用 ↑ ↓ 选择，Shift + Enter 预览，Esc 收起。Alt + ← 返回上个页面。</p><p>从模板起稿时，可先预览替换范围。插入后按 Ctrl + Z 撤销。中转台按 / 搜索列表，Ctrl + F 查找正文。</p><p>直接派发会使用当前通道。舰队需要已初始化的 Git 仓库，启动及工作树创建分别审批。</p><p>资料库保存记忆和工作流。打开工具台处理语音、本地推理、协作和快照，验证室可单独执行回归检查。<br/>按 Ctrl + 6 打开项目接力，查看分支、传话或审核交接单。<br/>版本 9.4.0 · Windows x64<br/>数据保存在程序旁的 Preview-Data 文件夹。</p></>:
    sheet==='preflight'?checks:null}
   </Sheet>}
  </Frame></>
 }
 function Flow({rows,batches,error,affected=[],selected,select}){
  const ref=useRef()
  const [paths,setPaths]=useState([])
  const layout=JSON.stringify([batches,rows.map(r=>[r.id,r.dependsOn,r.enabled]),!!error])
  useLayoutEffect(()=>{
   const flow=ref.current
   const draw=()=>{
    if(error){setPaths(old=>old.length?[]:old);return}
    const rect=flow.getBoundingClientRect()
    const nodes=new Map(Array.from(flow.querySelectorAll('[data-node]'),el=>[el.dataset.node,el.getBoundingClientRect()]))
    const lines=[]
    rows.filter(r=>r.enabled).forEach(r=>r.dependsOn.forEach(id=>{
     const a=nodes.get(id),b=nodes.get(r.id)
     if(!a||!b)return
     const x=a.left+a.width/2-rect.left,y=a.bottom-rect.top,u=b.left+b.width/2-rect.left,v=b.top-rect.top,m=(y+v)/2
     // Route a long edge along the side of intermediate rows.
     const cross=batches.findIndex(group=>group.includes(r.id))-batches.findIndex(group=>group.includes(id))>1
     const d=cross?'M'+x+','+y+' q0 11 11 11 H'+(rect.width-2)+' V'+(v-12)+' H'+(u+10)+' Q'+u+' '+(v-12)+' '+u+' '+v:
        'M'+x+','+y+' C'+x+' '+m+' '+u+' '+m+' '+u+' '+v
     lines.push({d,from:id,to:r.id})
    }))
    setPaths(previous=>previous.length===lines.length&&previous.every(({d,from,to},i)=>lines[i].d===d&&lines[i].from===from&&lines[i].to===to)?previous:lines)
   }
   draw()
   const obs=new ResizeObserver(draw)
   obs.observe(flow)
   flow.querySelectorAll('.node').forEach(n=>obs.observe(n))
   return ()=>obs.disconnect()
  },[layout])
  const inactive=rows.filter(r=>!r.enabled).map(r=>r.id)
  const rest=rows.filter(r=>!affected.includes(r.id)).map(r=>r.id)
  const groups=error?[affected,rest].filter(group=>group.length):inactive.length?[...batches,inactive]:batches
  function move(e,id,i){
   if(e.altKey||e.metaKey||e.ctrlKey||e.shiftKey||composing(e))return
   const column=groups[i].indexOf(id)
   const near=batch=>batch?.[Math.min(column,batch.length-1)]
   const target=({ArrowLeft:groups[i][column-1],ArrowRight:groups[i][column+1],ArrowUp:near(groups[i-1]),ArrowDown:near(groups[i+1]),Home:groups[0]?.[0],End:groups.at(-1)?.at(-1)})[e.key]
   if(!target||target===id)return
   e.preventDefault()
   const next=[...ref.current.querySelectorAll('[data-node]')].find(node=>node.dataset.node===target)
   if(next){select(target);next.focus({preventScroll:true});next.scrollIntoView({block:'nearest',inline:'nearest'})}
  }
  return <div id="flow" ref={ref} role="group" aria-label="任务依赖，按方向键选择任务">
   <svg id="map" aria-hidden="true">{paths.map(({from,to,d})=><path key={from+'-'+to} d={d} opacity={selected===from||selected===to?1:0.55}/>)}</svg>
   <div id="batches" className={error?'invalid':''}>{groups.map((ids,i)=><div className="batch" key={ids.join('-')} data-batch={i+1}>
    <span>{error?(ids===affected||!affected.length?'待调整':'其他') :ids===inactive?'已停用':<>第 {i+1} 批{ids.length>1&&<em>可并行</em>}</>}</span>
    <div>{ids.map(id=>{
     const r=rows.find(t=>t.id===id)
     return <button key={id} className="node" data-node={id} {...tid('pt-plan-node-'+id)} title={r.title}
      aria-invalid={affected.includes(id)||undefined} aria-describedby={affected.includes(id)?"plan-status":undefined} aria-pressed={selected===id} onKeyDown={e=>move(e,id,i)} onClick={()=>select(id)}><strong>{r.title.trim()||'未命名'}</strong><small>{r.enabled?engines[r.engine]:'已停用 · 点击恢复设置'}</small></button>
    })}</div>
   </div>)}</div>
  </div>
 }
 function Engine({row,update,locked=false}){
  return <label>执行端<select {...tid('pt-plan-engine')} disabled={locked} value={row.engine} onChange={e=>update(e.target.value)}>
   {Object.entries(engines).map(([key,value])=><option value={key} key={key}>{value}</option>)}</select></label>
 }
 function Planner({plan,setPlan,goBack,disabled,transfer,showDesk}){
  const {rows,kind,goal,selected,stack}=plan
  const {error,count,batches,affected=[],field}=analyze(rows,goal)
  const row=rows.find(r=>r.id===selected)
  const edit=patch=>{const now=Date.now();setPlan(s=>workflow.edit(s,selected,patch,now))}
  const ref=useRef()
  const invalid=name=>field===name&&affected.includes(selected)?{'aria-invalid':true,'aria-describedby':'plan-status'}:{}
  const locateProblem=()=>{
   const id=row.enabled&&affected.includes(selected)?selected:affected[0]
   if(!id)return
   setPlan(s=>({...s,selected:id,last:null}))
   requestAnimationFrame(()=>{
    const root=ref.current
    if(!root)return
    const target=field==='dependsOn'
      ? [...root.querySelectorAll('#needs input')].find(el=>el.checked&&affected.some(dep=>el.dataset.testid==='pt-plan-dep-'+dep))||root.querySelector('#needs input')
      : root.querySelector('[data-testid="pt-plan-'+field+'"]')
    target?.focus()
   })
  }
  useLayoutEffect(()=>{ref.current.focus({preventScroll:true})},[])
  const downstream=rows.filter(r=>r.enabled&&r.dependsOn.includes(selected)).map(r=>r.title.trim()).join('、')
  return <section ref={ref} id="planning" tabIndex={-1} aria-label="任务分工" {...tid('pt-plan-dialog')}>
   <div className="heading titlebar"><h2>安排分工</h2><button id="summary" title={goal} onClick={goBack}>{goal}</button><div className="spacer"/>
    <div id="kinds" role="group" aria-label="方案模板">{Object.entries(kinds).map(([key,name])=>
     <button key={key} {...tid('pt-plan-kind-'+key)} aria-pressed={key===kind} onClick={()=>setPlan(s=>workflow.changeKind(s,key))}>{name}</button>)}</div>
   </div>
   <div className="work">
    <section className="graph"><div className="heading"><strong>依赖关系</strong><div className="spacer"/>
     <button className="ds-open" {...tid('open-flows')} onClick={()=>showDesk('flows')}><Icon n="split"/>工作流</button>
     <button id="undo" {...tid('pt-plan-undo')} disabled={!stack.length} onClick={()=>setPlan(workflow.undo)}><Icon n="undo"/>撤销</button>
    </div>
     <Flow {...{rows,batches,error,affected,selected}} select={id=>setPlan(s=>({...s,selected:id,last:null}))}/>
    </section>
    <section className="fields"><div className="heading"><strong>分工细节</strong><label><input type="checkbox" {...tid('pt-plan-enabled')} checked={row.enabled} onChange={e=>edit({enabled:e.target.checked})}/>启用此项</label></div>
     <div className="pair"><label>任务名称<input type="text" value={row.title} {...invalid("title")} {...tid('pt-plan-title')} onChange={e=>edit({title:e.target.value})}/></label>
      <Engine row={row} update={engine=>edit({engine})}/></div>
     <label>任务说明<textarea rows={4} {...invalid("prompt")} {...tid('pt-plan-prompt')} value={row.prompt} onChange={e=>edit({prompt:e.target.value})}/></label>
     <span>等待以下任务完成</span><div id="needs" role="group" aria-label="前置任务" {...invalid("dependsOn")}>{rows.filter(r=>r!==row).map(r=>
      <label key={r.id} title={r.title} data-conflict={affected.includes(selected)&&affected.includes(r.id)&&row.dependsOn.includes(r.id)||undefined}><input {...tid('pt-plan-dep-'+r.id)} type="checkbox" checked={row.dependsOn.includes(r.id)}
       onChange={e=>edit({dependsOn:e.target.checked?[...row.dependsOn,r.id]:row.dependsOn.filter(id=>id!==r.id)})}/><span>{r.title||'未命名'}{!r.enabled?'（已停用）':''}</span></label>)}</div>
     <p id="impact">{!row.enabled?'此项不会提交给舰队。':downstream?'完成后可继续「'+downstream+'」。':'完成后没有任务等待此项。'}</p>
    </section>
   </div>
   <div className="actions"><button onClick={goBack} {...tid('pt-plan-back')}>返回草稿</button>
    <span id="plan-status" role="status" className={error?'invalid':''}>{error||count+' 项任务 · 最早分 '+batches.length+' 批启动 · 尚未派发'}</span>
    {error&&affected.length>0&&<button className="ps-locate" {...tid('pt-plan-locate')} onClick={locateProblem}>定位问题</button>}
    <button className="primary" {...tid('pt-plan-transfer')} disabled={disabled||!!error} onClick={()=>transfer(toFleet(rows,goal).map((r,i)=>i||!plan.reviewPrefs?r:{...r,reviewPrefs:plan.reviewPrefs}))}>复核计划<Icon n="arrow"/></button>
   </div>
  </section>
 }
function Review(p){
  const {rows,busy,blockReason,errText,goal}=p
  const {batches}=analyze(rows.map(r=>({...r,enabled:true,id:r.uid})))
  const layout=batches.length?batches:[rows.map(r=>r.uid)]
  const all=(engine,label,agent)=>agent?.installed&&agent.enabled!==false&&
   <button disabled={busy} onClick={()=>rows.filter(r=>r.engine!==engine).forEach(r=>p.changeEngine(r,engine))}>全用 {label}</button>
  useLayoutEffect(()=>{
   const frame=p.modalRef.current
   const siblings=[]
   // Disable only the surrounding workbench. Its approval drawer lives outside this branch.
   for(let box=frame;box&&box.classList&&!box.classList.contains('br');box=box.parentElement){
    for(const item of box.parentElement?.children||[]){
     if(item===box||item.inert||!item.matches('.br-rail,.br-header,.bf-page > *'))continue
     item.inert=true;siblings.push(item)
    }
   }
   return ()=>{for(const item of siblings)item.inert=false}
  },[])
  const revise=()=>p.back(1)
  const keys=e=>{
   if(composing(e))return
   if(e.key==='Escape'&&!busy&&!document.querySelector('.p6-approval-drawer,[data-dialog=approvals]')){
    e.stopPropagation();e.preventDefault();revise()
   }else p.reviewKeys(e)
  }
  return <Frame night={p.night} step={busy?3:2} back={busy?null:p.back}
   extra={{role:'dialog','aria-modal':true,'aria-label':'复核计划',ref:p.modalRef,onKeyDown:keys,tabIndex:-1}}
   tools={<><span className="wk-place">舰队</span><div className="spacer"/><button className="ps-icon" title="切换主题" aria-label="切换主题" onClick={p.theme}><Icon n={p.night?'sun':'moon'}/></button></>}>
   <section id="review" className="ps-review" {...tid('p6-fleet-launch-modal')}>
    <div className="heading titlebar"><h2>复核计划</h2>{busy?<button {...tid('reopen-approvals')} onClick={p.onOpenApprovals}><Icon n="shield"/>查看审批</button>:<div className="status"><Icon n="shield"/>尚未启动</div>}</div>
    <div className="work">
     <section className="sheet"><h3 id="objective">{goal}</h3>
      <div className="recap">{rows.length} 项任务 · {layout.length} 批 · 最多 3 项并行　展开可调整模型</div>
      <div id="receipt">{layout.map((group,i)=><section key={i}><div>第 {i+1} 批{group.length>1&&<small>可并行</small>}</div>
       <div>{group.map(id=>{
        const r=rows.find(row=>row.uid===id),options=p.choices(r)
        const current=options.find(o=>o.id===r.channelId&&(o.modelId||'')===(r.modelId||''))
        const label=!current?'请重新选择':r.engine==='native'&&!r.modelId?'待配置':r.modelId||'本机默认'
        return <details key={r.uid}>
         <summary><strong>{r.title}</strong><span title={current?.label}>{engines[r.engine]}<small>{label}</small></span></summary>
         <p>{r.prompt}</p>
         {r.dependsOn.length>0&&<p>前置任务　{r.dependsOn.map(d=>rows.find(item=>item.uid===d)?.title).join('、')}</p>}
         <div className="pair">
          <Engine row={r} locked={busy} update={engine=>p.changeEngine(r,engine)}/>
          <label>通道与模型<select disabled={busy||!options.length} value={current?r.channelId:""} onChange={e=>p.choose(r,options.find(o=>o.id===e.target.value))}>
           {!current&&<option value="" disabled>{options.length?'重新选择':'无可用通道'}</option>}
           {options.map(o=><option value={o.id} key={o.id} title={o.label}>{o.id==="native:auto"?"自动选路 · 待配置":o.label}</option>)}
          </select></label>
         </div>
         <small className="ps-route-note">{r.engine==="native"?"内置模型由主进程按可用线路调度。":"使用本机 CLI 的配置和权限。"}</small>
        </details>
       })}</div></section>)}</div>
     </section>
     <section className="scope">
      <div className="heading"><strong>执行范围</strong><button onClick={p.pickRepo} disabled={busy}><Icon n="folder"/>选择 Git 仓库</button></div>
      <input type="text" disabled={busy} aria-label="本地仓库路径" placeholder="选择 Git 仓库或粘贴本地路径…" value={p.repoRoot} onChange={e=>p.setRepoRoot(e.target.value)}/>
      <p>各任务独立分支、独立工作树，需手动合并。</p>
      <div className="ps-cli">{all('codex_cli','Codex',p.codex)}{all('claude_cli','Claude',p.claude)}</div>
      {p.budgetPanel}
      <label className="switch"><input id="share" type="checkbox" disabled={busy} checked={p.shareResults} onChange={e=>p.setShareResults(e.target.checked)}/>向后续任务交接成果</label>
      <p>{p.shareResults?'将前置任务的摘要与文件名发给下游执行端，可能涉及外部服务。':'只按依赖安排顺序，不传递摘要或文件名。'}</p>
      <div className="ps-terms"><Icon n="shield"/><p>启动和创建工作树都需审批，运行可能产生费用。</p></div>
     </section>
    </div>
    <div className="actions"><button {...tid('studio-revise')} onClick={revise} disabled={busy}>返回分工</button>
     <span role="status" className={errText||blockReason?'invalid':''}>{busy?'请在审批面板中确认范围。':errText||blockReason||'已准备好，提交后请检查审批范围。'}</span>
     <button className="primary" disabled={busy||!!blockReason} {...tid('p6-confirm-launch-fleet')} onClick={p.submit}>{busy?'等待审批':'提交审批'}<Icon n="arrow"/></button>
    </div>
   </section>
  </Frame>
 }
 return {Studio,StudioReview:Review}
}
