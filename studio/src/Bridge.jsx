'use strict'
const workflow=require('./workflow')
const {icons,read,persist}=require('./Studio.jsx')
const paths={...icons,
 relay:'M6 8v8m12-8v2a4 4 0 0 1-4 4h-4a4 4 0 0 0-4 4 M9 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M9 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 alert:'M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 1 0 0-19ZM12 7.5V13m0 3.5v.1',
 panes:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM12 4v16',
 pinStar:'M12 3l2.8 5.6 6.2.9-4.5 4.4 1.1 6.1-5.6-2.9L6.4 20l1.1-6.1L3 9.5l6.2-.9Z',
 quoteText:'M4 13h6v6H4v-8a6 6 0 0 1 6-6m4 8h6v6h-6v-8a6 6 0 0 1 6-6',
 findUp:'M5 15l7-7 7 7',
 cloud:'M7 19a5 5 0 0 1-1-10 7 7 0 0 1 13 2 4 4 0 0 1-1 8Z',
 trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
 more:'M5 12h.1M12 12h.1M19 12h.1',plug:'M7 2v6m10-6v6M4 8h16v3a8 8 0 0 1-16 0zM12 19v3',
 home:'M3 10l9-7 9 7v10H3zM10 20v-7h4v7',
 compass:'M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20M16.5 7.5l-2.8 6.2-6.2 2.8 2.8-6.2z',
 arrow:'M4 12h16m-7-7 7 7-7 7',side:'M3 4h18v16H3zM9 4v16',
 copy:'M8 8h12v13H8zM15 4V3H3v13h1',
 history:'M4 9H1V4m1 5a10 10 0 1 1 1 9m9-11v6l3 2',
 plane:'M3 3l19 9-19 9 3-9zM6 12h15',
 small:'M9 6l6 6-6 6', reset:'M4 11V4m0 7h7M4 11a8 8 0 1 1 1 6',
 close:'m5 5 14 14M5 19 19 5', level:'M4 4v16h16M8 15v-3m5 3V7m5 8v-5',
}
function BridgeIcon(React){return require('./Desktop.jsx').glyphs(React,paths)}
exports.BridgeIcon=BridgeIcon
exports.bridgeRequestError=require('./bridge-request-error.cjs')
const labels={board:'看板',agents:'智能体',quota:'司库',cockpit:'驾驶舱',fleet:'舰队',settings:'设置'}
const title=t=>!t||t==='新灵枢任务'?'新会话':t
const isIME=e=>e.nativeEvent?.isComposing||e.isComposing||e.keyCode===229
exports.createBridge=function createBridge(React,render){
 const {useState,useEffect,useRef,useLayoutEffect,memo}=React, Icon=BridgeIcon(React)
 const BrandMark=require("./BrandMark.jsx")(React)
 const {Ocean,Cover,Mist}=require('./Ocean.jsx')(React)
 const usePocket=require('./Pocket.jsx')(React,Icon)
 const WeatherDock=require('./WeatherDock.jsx')(React,Icon,BrandMark)
 const LocalFiles=require('./LocalFiles.jsx')(React,Icon)
 const Composer=require('./Composer.jsx')(React,Icon,BrandMark)
 const ChannelStatus=require('./ChannelStatus.jsx')(React,Icon,BrandMark)
 const AgentHud=require('./AgentHud.jsx')(React,Icon,BrandMark)
 const TemplateButton=require('./StarterLibrary.jsx').forComposer(React,Icon)
 const {Handoff}=require('./Handoff.jsx')(React,Icon,BrandMark)
 const useWorkspace=require('./Workspace.jsx')(React,Icon)
 const {Seal,Button,Toolbar,Disclosure,Divider,useRail}=require('./Desktop.jsx').kit(React)
 const {useRelayStatus}=require('./features/relay/use-relay.cjs').createRelayHooks(React)
 function Rail({p}){
  const nav=useRef(),rain=useRef()
  useEffect(()=>require('./rain.cjs').attach(rain.current),[])
  const relay=useRelayStatus(p.ready&&p.destination!=='cabin',p.workspaceSlot?.current)
  const [folded,fold]=useState(()=>read('rail','open')==='fold')
  const measureRail=useRail(nav,p.destination||p.route,folded)
  const collapse=()=>{measureRail();persist('rail',folded?'open':'fold');fold(!folded)}
  const studio=p.route==='home'
  useEffect(()=>{
   const handle=e=>{
    if(e.defaultPrevented||e.isComposing||!e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||document.querySelector('dialog[open],[role=dialog][aria-modal=true],.p6-modal-backdrop,#p6-channel-popover,.p6-approval-drawer'))return
    const name=({1:'home',2:'cockpit',3:'fleet',4:'cabin',5:'settings',6:'fleet',b:'fold'})[e.key.toLowerCase()]
    if(!name||e.repeat)return
    const button=nav.current?.querySelector('[data-destination="'+name+'"]')
    if(button){e.preventDefault();if(e.key==='6')require('./features/workbench/fleet-route.cjs').request(p.workspaceSlot);button.click()}
   }
   window.addEventListener('keydown',handle)
   return ()=>window.removeEventListener('keydown',handle)
  },[])
  const ids=studio?{cabin:'studio-cabin',hub:'studio-hub',agents:'studio-agents',quota:'studio-quota',home:'studio-home',cockpit:'studio-classic',fleet:'studio-fleet',history:'studio-history',board:'studio-board',settings:'studio-config',desk:'studio-desk',templates:'studio-templates',tools:'studio-tools',help:'studio-help'}:{home:'studio-return'}
  const shortcuts={home:1,cockpit:2,fleet:3,cabin:4,settings:5,project:6}
  const link=(id,n,text,fn,tag=ids[id]||'br-'+id)=><Button kind="navigation" data-destination={id} data-testid={tag} aria-label={text} aria-current={id===(p.destination||p.route)?'page':undefined} aria-keyshortcuts={shortcuts[id]?'Control+'+shortcuts[id]:undefined} title={id==='cabin'&&relay?text+' · '+relay:text} onClick={()=>{p.track?.(id);fn()}}>{id===(p.destination||p.route)&&<i aria-hidden="true" data-cursor=""/>}<Icon n={n}/><span>{text}</span>{!folded&&shortcuts[id]&&<kbd aria-hidden="true" className="pp-key">Ctrl {shortcuts[id]}</kbd>}{id==='cabin'&&relay&&<i className="br-led" aria-label={relay} data-warning={relay==='有中断记录'?'yes':'no'}/>}</Button>
  return <nav ref={nav} className="br-rail" data-crystal="sidebar" data-folded={folded} aria-label="工作台导航">
   <i ref={rain} className="pt-condensation" aria-hidden="true"/>
   <div className="br-brand" title="Patter 淅语 · 9.4.1"><Seal/><span>淅语</span>
    <Button data-testid="br-fold" data-destination="fold" title={(folded?'展开导航':'收起导航')+' · Ctrl B'} aria-label={folded?'展开导航':'收起导航'} aria-expanded={!folded} onClick={collapse}><Icon n="side"/></Button>
   </div>
   <div className="dt-category">创作</div>
   {link('home','home','工作室',p.home)}
   {link('cockpit','compass','驾驶舱',p.cockpit)}
   {link('history','history','会话记录',p.history)}
   {link('desk','shelf','资料库',studio?p.desk:()=>p.sheet('desk'))}
   <div className="dt-category">协作</div>
   {link('fleet','ship','舰队',()=>p.navigate('ops'))}
   {link('board','grid','看板',()=>p.navigate('kanban'))}
   {link('hub','hub','协作中心',studio?p.hub:()=>p.sheet('hub'))}
   <div className="dt-category">运行与工具</div>
   {link('agents','group','智能体',()=>p.navigate('skills'))}
   {link('cabin','pulse','中转台',studio?p.cabin:()=>p.sheet('cabin'))}
   {link('quota','coins','司库',()=>p.navigate('treasury'))}
   {link('tools','box','工具台',studio?p.tools:()=>p.sheet('tools'))}
   <div className="br-space"/>
   {link('settings','gear','设置',()=>p.navigate('ops',true))}
   {link('help','help','帮助',studio?p.help:()=>p.sheet('help'))}
  </nav>
 }
 const Fold=props=><Disclosure Icon={Icon} {...props}/>
 function Inspector({p,openQuota}){
  const list=(p.conversations||[]).filter(c=>c.id!==p.session&&c.title!=='快速上手 · 合奏与比价演示'&&!(c.id==='conv-welcome'&&c.title==='新会话')).slice(0,4)
  return <aside className="br-inspector" data-crystal="inspector" aria-label="通道与会话">
   <ChannelStatus p={p} openQuota={openQuota}/>
   <Fold id="recent" label="近期会话" extra={<button onClick={p.history}>全部<Icon n="small"/></button>}>
   {list.length?list.map(c=><button className="br-recent" key={c.id} disabled={p.streaming} onClick={()=>p.selectConv(c.id)} title={title(c.title)}><Icon n="inbox"/><span>{title(c.title)}</span></button>):<p className="br-faint">暂无其他会话</p>}
   </Fold>
  </aside>
 }
 const Body=memo(function Body({user,text,streaming}){
  return user?<div className="br-user">{text}</div>:<div className="br-md">{render(text,streaming)}</div>
 })
 const {BranchButton,BranchLinks}=require('./AlmaBranch.jsx')(React,Icon)
 const ThreadFind=require('./ThreadFind.jsx')(React,Icon)
 function Thread({p,openTools,pins,quote,finder}){
  const ready=!!pins.scope?.stars&&!p.workspaceMismatch&&!require('./pocket-model.cjs').contextMismatch(p)
  const snippet=useRef()
  function readSelection(e){
   const el=e.currentTarget.closest('article')?.querySelector('.br-user,.br-md')
   const selection=window.getSelection()
   snippet.current=el&&selection&&!selection.isCollapsed&&el.contains(selection.anchorNode)&&el.contains(selection.focusNode)?selection.toString():''
  }
  const scroller=useRef(),body=useRef(),follow=useRef(true)
  const [up,setUp]=useState(false)
  const latest=()=>{const el=scroller.current;if(el)el.scrollTop=el.scrollHeight}
  useLayoutEffect(()=>{
   // Markdown and late font metrics can change height after the first layout.
   // Keep following only while the reader is parked at the end.
   const observer=new ResizeObserver(()=>{if(follow.current)latest()})
   observer.observe(body.current)
   observer.observe(scroller.current)
   return ()=>observer.disconnect()
  },[])
  useLayoutEffect(()=>{if(follow.current&&(p.messages.length||p.streaming))latest()},[p.messages,p.streaming])
  const track=e=>{
   const el=e.currentTarget
   const atEnd=el.scrollHeight-el.scrollTop-el.clientHeight<56
   if(follow.current!==atEnd){follow.current=atEnd;setUp(!atEnd)}
  }
  async function copy(text){
   try{
    if(!text)throw Error()
    await navigator.clipboard.writeText(text);p.notice('已复制这条消息')
   }catch{p.notice('未能复制消息，请选择文字复制')}
  }
  return <div className="br-thread">
   <ThreadFind ref={finder} {...{body,scroller,follow}} stars={pins.stars} items={p.messages.length} available={p.messages.length>0} disabled={p.workspaceMismatch}/>
   <div className="br-scroll" onScroll={track} ref={scroller} role="region" aria-label="对话内容" tabIndex={0}>

    <div ref={body}>
    {p.messages.map(m=>{
     const user=m.sender==='user',assistant=m.sender==='assistant',source=assistant?p.describe(m):null
     return <article key={m.id} data-author={m.sender} data-inflight={m.streaming?"yes":undefined} data-pocket-message={m.id} tabIndex={-1}>
      <div className="br-author"><b>{user?'你':assistant?'智能体':'系统'}</b>
       {assistant&&<span title={source}>{source?.startsWith("执行源未回传")?"来源未记录":source}</span>}
       {typeof m.costCny==="number"&&m.costCny>0&&<small>¥ {m.costCny.toFixed(4)}</small>}
       {!m.streaming&&<button aria-label="复制这条消息" title="复制这条消息" onClick={()=>copy(m.content)}><Icon n="copy"/></button>}
       {!m.streaming&&(user||assistant)&&<>
        <button title="引用选中文字或整条消息" aria-label="引用到草稿" data-testid="thread-quote" disabled={!ready||p.disabled} onPointerDown={readSelection}
         onClick={e=>{if(!e.detail)readSelection(e);quote(m.id,snippet.current);snippet.current=''}}><Icon n="quoteText"/></button>
        <button aria-label={pins.stars.has(m.id)?'取消收藏':'收藏这条消息'} title={pins.stars.has(m.id)?'取消收藏':'收藏这条消息'}
         aria-pressed={pins.stars.has(m.id)} data-testid="thread-star" disabled={!ready} onClick={()=>pins.toggle(m.id)}><Icon n="pinStar"/></button>
        {assistant&&/^`{3}|^~{3}/m.test(m.content)&&<button title="预览成果" data-testid="open-artifact" onClick={()=>openTools({tab:"artifacts",id:m.id})}><Icon n="box"/>成果</button>}
        <BranchButton p={p} message={m}/>
       </>}
      </div>
      <Body text={m.content} user={user} streaming={!!m.streaming}/>
     </article>
    })}
    {p.streaming&&<div role="status" className="br-progress">正在生成回复…</div>}
    </div>
   </div>
   {up&&<button className="br-latest" onClick={latest}>回到最新<Icon n="down"/></button>}
  </div>
 }
 // The pinned history can arrive before the conversation index. Re-evaluate
 // action eligibility when its owner arrives or moves, without replaying the
 // transcript on unrelated metadata refreshes or on each keystroke.
 function sameOwner(a,b){
  if(a.conversations===b.conversations)return true
  const left=a.conversations?.find(c=>c.id===a.session)
  const right=b.conversations?.find(c=>c.id===b.session)
  return !!left===!!right&&left?.workspacePath===right?.workspacePath
 }
 const Transcript=memo(Thread,(prev,next)=>sameOwner(prev.p,next.p)&&prev.pins===next.pins&&prev.p.workspaceMismatch===next.p.workspaceMismatch&&prev.p.disabled===next.p.disabled&&prev.p.repo===next.p.repo&&prev.p.session===next.p.session&&prev.p.messages===next.p.messages&&prev.p.streaming===next.p.streaming&&prev.p.channel.model===next.p.channel.model&&prev.p.channel.local===next.p.channel.local&&prev.p.channel.source===next.p.channel.source)
 const useAccess=require('./Access.jsx')(React,Icon)
 const Parallel=require('./Parallel.jsx')(React,Icon)
 const useChannelStatus=require('./use-channel-status.cjs')(React)
 function SplitIdentity({p,open,tools}){
  const {source,model,label,brand,target}=useChannelStatus(p)
  return <section className="pa-identity" aria-label="主会话通道">
   <BrandMark {...brand} size={36}/>
   <strong>{p.channel.local?source:model}</strong>
   <span title={target}>{label} · {target}</span>
   <div>
    <button data-testid="pa-accounts" onClick={open}><Icon n="plug"/>账号与通道</button>
    <button onClick={()=>tools({tab:'forms'})}><Icon n="grid"/>提示应用</button>
   </div>
  </section>
 }
 function Cockpit({p,toolsRef,openAccounts,openQuota}){
  const [layout,toggle]=useState(null)
  const split=!!layout&&layout.session===p.session&&layout.repo===p.repo
  const splitCaret=useRef(),handoff=useRef()
  function enterSplit(){
   const el=field.current
   splitCaret.current=el&&[el.selectionStart,el.selectionEnd,el.value]
   toggle({session:p.session,repo:p.repo})
  }
  function exitSplit(){
   const last=splitCaret.current
   toggle(null)
   requestAnimationFrame(()=>{
    const el=field.current
    if(!el||document.querySelector('dialog[open]'))return
    el.focus({preventScroll:true})
    if(last&&last[2]===el.value)el.setSelectionRange(last[0],last[1])
    else el.setSelectionRange(el.value.length,el.value.length)
   })
  }
  useLayoutEffect(()=>{if(layout&&!split)toggle(null)},[p.repo,p.session])
  const [pane,setPane]=useState(()=>Math.min(360,Math.max(264,Number(read('inspector','296'))||296)))
  const [confirm,setConfirm]=useState(false)
  const dialog=useRef(null),field=useRef(null)
  useLayoutEffect(()=>{if(confirm)dialog.current?.showModal()},[confirm])
  const pocket=usePocket(p,field),finder=useRef(null)
  React.useImperativeHandle(toolsRef,()=>pocket.open,[pocket.open])
  const goal=p.draft.trim()
  function plan(){
   if(!goal||p.disabled)return
   if(!p.plan||p.plan.goal!==goal||p.plan.repo!==p.repo||p.plan.session!==p.session)p.setPlan(workflow.start(goal,p.repo,p.session))
   p.setStage('plan');p.home()
  }
  const exportMd=async()=>{
   try{
    const md=await p.copy()
    if(!md)throw Error()
    await navigator.clipboard.writeText(String(md))
    p.notice('已复制会话 Markdown')
   }catch{p.notice('未能导出会话，请稍后重试')}
  }
  const name=title(p.activeConv?.title)
  const issue=p.error||(p.keyError&&p.activeConv?.workerKind!=='branch'?'所选通道密钥缺失或失效。':'')
  const fresh=!split&&!p.messages.length&&!p.streaming
  const Heading=fresh?Cover:'div'
  const chat=<section data-testid="bridge-cockpit" className="br-cockpit" style={{'--inspectorWidth':pane+'px'}}>
   <div className="br-chat" data-empty={!p.messages.length&&!p.streaming}>
    <Heading className="br-heading">
     {split&&<span className="pa-caption-main">主会话</span>}<h1 title={name}>{name}</h1>
     {p.session&&<BranchLinks key={p.session} p={p}/>}
     {p.messages.length>0&&!p.workspaceMismatch&&<button title="查找会话 · Ctrl F" aria-label="查找会话" data-testid="thread-search" aria-keyshortcuts="Control+f" onClick={()=>finder.current?.()}><Icon n="search"/></button>}
     {p.messages.length>0&&<button onClick={exportMd} disabled={p.streaming||!p.session} title="复制整篇 Markdown"><Icon n="copy"/>复制会话</button>}
     {!split&&<div className="br-quick" role="group" aria-label="会话操作">
      {fresh&&p.session&&<button data-testid="hf-open" disabled={p.disabled} onClick={()=>handoff.current?.()} title="从其他会话接手"><Icon n="split"/>接手</button>}
      {p.session&&<button data-testid="parallel-toggle" onClick={enterSplit} title="与同一工作区的其他会话并排" disabled={p.workspaceMismatch}><Icon n="panes"/>分屏</button>}
      <button data-testid="br-new" title="新建会话" onClick={()=>p.draft?setConfirm(true):p.newTask("carry")} disabled={p.disabled}><Icon n="plus"/>新建</button>
     </div>}
    </Heading>
    <Transcript key={p.session} p={p} openTools={pocket.open} pins={pocket.pins} quote={pocket.quote} finder={finder}/>
    {pocket.guard}
    {pocket.panel}
    {split&&!p.messages.length&&!p.streaming&&<SplitIdentity p={p} open={openAccounts} tools={pocket.open}/>}
    {p.session&&<Handoff key={'handoff:'+p.session} p={p} trigger={fresh?handoff:null}/>}
    {issue&&<div className="br-error">
     <Icon n="alert"/>
     <span id="br-error-reason" role="alert" aria-atomic="true">{issue}</span>
     {p.keyError&&<button type="button" onClick={p.configure}>配置密钥</button>}
    </div>}
    <section className="br-composer" data-control="composer">
     {!split&&<Mist/>}
     <div className="pt-input-tools">
      <button className="pt-work-folder" data-testid="br-folder" onClick={p.pick} disabled={p.disabled} title={p.repo||"选择本机工作区"}><Icon n="folder"/><span>{p.repo?.split(/[\\/]/).filter(Boolean).at(-1)||"选择文件夹"}</span><Icon n="down"/></button>
      <LocalFiles p={p} field={field}/>
      <TemplateButton p={p} field={field}/>
      {pocket.button}
     </div>
     {pocket.shortcuts.view}
     <textarea {...pocket.shortcuts.bindings} className="p6-composer-textarea" aria-label="任务消息" placeholder="输入消息，或在行首输入 / 打开会话工具" spellCheck={false} ref={field} rows={3}
      aria-describedby={issue?'br-error-reason':undefined} value={p.draft} onChange={e=>p.setDraft(e.target.value)}
      onKeyDown={e=>{
       if(isIME(e)||pocket.shortcuts.keys(e))return
       if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();plan()}
      }}/>
     <div className="br-actions">
      <Composer p={p}/>
      <button data-testid="br-plan" disabled={!goal||p.disabled} onClick={plan} title="预览任务依赖与分工，Ctrl + Enter"><Icon n="split"/>先规划<kbd>Ctrl ↵</kbd></button>
      {p.streaming?<button className="br-stop" data-testid="br-stop" onClick={p.abort}><Icon n="stop"/>停止</button>:
       <button className="br-primary" data-testid="pt-composer-send" title={p.channel.previewOnly?"配置密钥后重新选择通道":"通过当前通道直接发送，可能产生费用"} disabled={!goal||p.disabled||p.workspaceMismatch||p.mustHandoff||p.activeConv?.workerKind==="branch"} onClick={p.send}>{p.channel.previewOnly?"配置密钥":<>发送<Icon n="plane"/></>}</button>}
     </div>
    </section>
    {confirm&&<dialog className="br-confirm" ref={dialog} aria-label="新建会话" onKeyDown={e=>{if(e.key==="Escape"&&!isIME(e)){e.preventDefault();e.stopPropagation();setConfirm(false);field.current?.focus()}}} onCancel={()=>setConfirm(false)}>
      <strong>新建会话</strong><p>原会话保留草稿。选择是否把当前文字也带到新会话。</p>
      <div className="br-actions">
       <button onClick={()=>{setConfirm(false);field.current?.focus()}}>取消</button>
       <button disabled={p.creating} onClick={async()=>{if(await p.newTask("blank"))setConfirm(false)}}>新建空白会话</button>
       <button className="br-primary" disabled={p.creating} onClick={async()=>{if(await p.newTask("carry"))setConfirm(false)}}>{p.creating?"正在新建…":"保留并新建"}</button>
      </div>
    </dialog>}
   </div>
   {!split&&<Divider className="dt-inspector-grip" size={pane} label="调整通道与会话宽度" variable="--inspectorWidth" min={264} max={360} defaultSize={296} end commit={n=>{persist("inspector",String(n));setPane(n)}}/>}
   {!split&&<WeatherDock p={p} cabin openQuota={openQuota}><Inspector p={p} openQuota={openQuota}/></WeatherDock>}
  </section>
  return split?<Parallel key={p.session+'|'+p.repo} p={p} close={exitSplit}>{chat}</Parallel>:chat
 }
 function Bridge(p){
  const heading=useRef()
  const toolsRef=useRef(null)
  const [hudOpen,setHudOpen]=useState(false)
  const ws=useWorkspace({...p,openProjectRelay:()=>setHudOpen('workbench')},p.route,true,item=>toolsRef.current?.(item))
  const access=useAccess(p,p.sheet)
  useEffect(()=>{heading.current?.focus({preventScroll:true})},[p.route])
  return <div className={'br '+(p.route==='fleet'?'rw-shell ':'')+(p.night?'night':'day')} data-view={p.route}>
   <AgentHud p={p} openQuota={access.openQuota} open={hudOpen} close={()=>setHudOpen(false)}/>
   <Rail p={{...p,track:ws.track}}/>
   {ws.palette}
   {access.panel}
   <div className="br-column">
    <Toolbar className="br-header">
     <span className="br-trail"><b tabIndex="-1" ref={heading}>{labels[p.route]}</b></span>
     {ws.back}<div className="br-space"/>
      <div className="sk-commands" role="group" aria-label="工作台操作">{access.button}<button data-testid="agent-hud-open" onClick={()=>setHudOpen(true)} title="打开 Agent HUD · 项目接力、运行状态、额度和请求"><Icon n="pulse"/>Agent HUD</button><button data-testid="br-command" onClick={ws.open} title="快速操作 Ctrl + K"><Icon n="search"/>快速操作<kbd>Ctrl K</kbd></button>
     {p.streaming&&p.route!=='cockpit'&&<button onClick={p.cockpit}>正在回复</button>}
     <button data-testid="br-approvals" onClick={p.approvals} data-pending={p.pending>0}><Icon n="shield"/>{p.pending?'待审批 '+p.pending:'审批'}</button>
     <button data-testid="br-theme" aria-label="切换主题" title={p.night?'切换浅色':'切换深色'} onClick={p.toggleTheme}><Icon n={p.night?'sun':'moon'}/></button>
     </div>
    </Toolbar>
     <div className="br-content" key={p.route}>{p.route==='cockpit'?<Cockpit p={p} toolsRef={toolsRef} openAccounts={access.open} openQuota={access.openQuota}/>:p.children}</div>
   </div>
  </div>
 }
 Bridge.Ocean=Ocean
 Bridge.Rail=Rail
 return Bridge
}
