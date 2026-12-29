'use strict'
const {call,login,mcpJSON,doctorCommand,readCli,probeMcp}=require('./features/session/access-api.cjs')
const tabs=[['connections','本机与通道'],['accounts','账号与额度池'],['mcp','MCP 与 CLI']]
module.exports=function(React,Icon){
 const {useState,useRef,useLayoutEffect,useEffect}=React
 const Connections=require('./Connections.jsx')(React,Icon)
 const Accounts=require('./CockpitAccounts.jsx')(React,Icon)
 function MCP({go}){
  const [info,show]=useState(null),[result,set]=useState(null),[busy,lock]=useState(false)
  const [note,tell]=useState(''),[error,warn]=useState(''),[revision,refresh]=useState(0)
  const pending=useRef(false)
  useEffect(()=>{
   let active=true
   readCli().then(d=>{if(active)show(d)},()=>{if(active){show(false);warn('无法读取 Cockpit Tools 状态，请检查安装后重新检测。')}})
   return ()=>{active=false;pending.current=false}
  },[revision])
  const recheck=()=>{
   if(busy||pending.current||info===null)return
   show(null);set(null);tell('');warn('');refresh(n=>n+1)
  }
  async function probe(){
   if(busy||pending.current||!info?.installed)return
   pending.current=true;lock(true);tell('');warn('');set(null)
   try{
    const tools=await probeMcp()
    if(pending.current)set(tools)
   }catch{
    if(pending.current)warn('未能读取 MCP 工具，请重试或重新检测 CLI。')
   }finally{
    if(pending.current){pending.current=false;lock(false)}
   }
  }
  const config=info?.installed?mcpJSON(info.path):''
  const doctor=info?.installed?doctorCommand(info.path):''
  const state=info===null?'pending':info===false?'failed':info.installed?'ready':'missing'
  const label={pending:'正在读取状态',failed:'读取失败',ready:'CLI 已安装',missing:'未检测到 CLI'}[state]
  async function copy(text,name){
   tell('')
   try{await navigator.clipboard.writeText(text);tell('已复制'+name+'，原有客户端配置保持不变。')}
   catch{tell('未能复制'+name+'，请在下方选择文字并手动复制。')}
  }
  return <div className="ac-mcp">
   <section>
    <div><div><h3>淅语 MCP 服务</h3>
    <p>连接本机 HTTP 服务，查看可用工具、参数与调用结果。</p></div>
    <button onClick={()=>go('vault')} data-testid="ac-vault">管理服务<Icon n="arrow"/></button></div>
   </section>
   <section>
    <div><div><h3>Cockpit Tools <span>{info?.version?'CLI '+info.version:label}</span></h3>
    <p>通过标准输入输出连接本机进程。检查只读取工具清单，结束后释放进程。</p></div>
    <button className="ac-check" disabled={busy||!config} onClick={probe} data-testid="ac-probe">{busy?'连接中…':'检查 MCP 连接'}</button></div>
    <div className="ac-mcp-summary" role="status" data-testid="ac-mcp-summary" aria-label="MCP 连接概览">
     <span><i data-state={state} aria-hidden="true"/>{label}</span>
     <span>传输 <b>stdio</b></span>
     <span>工具 <b>{result?.tools?.length??'未探测'}</b></span>
     {result?.version&&<span>协议 <b>{result.version}</b></span>}
     <button type="button" data-testid="ac-recheck" disabled={busy||state==='pending'} onClick={recheck}>重新检测 CLI</button>
    </div>
    {result&&<details open data-testid="ac-tools"><summary>已连接 · 协议 {result.version} · {result.tools.length} 个工具</summary><ul>{result.tools.map(name=><li key={name}>{name}</li>)}</ul></details>}
    {error&&<p role="alert">{error}</p>}
    {note&&<p role="status">{note}</p>}
    {config?<><div className="ac-config"><h4>客户端配置</h4>
     <button onClick={()=>copy(config,'MCP JSON')}>复制 MCP JSON</button>
     <button onClick={()=>copy(doctor,'诊断命令')}>复制诊断命令</button></div>
     <pre tabIndex={0} data-testid="ac-config">{config}</pre>
     <details><summary>PowerShell 诊断命令</summary><pre tabIndex={0} data-testid="ac-doctor">{doctor}</pre></details>
     <p>启用后，目标客户端可能请求读取账号、切换登录或管理成员。请在受信任的客户端按次确认。</p></>:info&&<p>请在 Cockpit Tools 中检查命令行工具。本机 MCP 管理仍可使用。</p>}
   </section>
  </div>
 }
 return function useAccess(p,sheet){
  const [tab,setTab]=useState(''),modal=useRef(),opener=useRef()
  const agents=Array.isArray(p.agents)?p.agents:[]
  const sites=Array.isArray(p.sites)?p.sites:[]
  // The host exposes the approval queue as a count.  Keep the summary honest
  // instead of treating that count as an array and always rendering zero.
  const pendingCount=Number.isFinite(Number(p.pending))?Math.max(0,Number(p.pending)):0
  const readyAgents=agents.filter(a=>a?.installed&&a.enabled!==false).length
  const readySites=sites.filter(s=>s?.id&&s.enabled!==false).length
  const currentChannel=p.channel?.workerKind==='branch'?'待关联':p.channel?.local?(p.channel.agentId?'本机直连':'本机 CLI'):p.channel?.siteId?'API 中转':'未选择'
  const contextState=p.streaming?'运行中':p.disabled||p.creating||p.ready===false?'暂不可切换':'可管理'
  useLayoutEffect(()=>{
   if(!tab)return
   const el=modal.current
   const prior=document.activeElement
   el.showModal()
   el.querySelector('[role=tab][aria-selected=true]')?.focus({preventScroll:true})
   return ()=>{
    el.close()
    const dest=prior?.isConnected&&prior!==document.body?prior:opener.current
    dest?.focus({preventScroll:true})
   }
  },[!!tab])
  const close=()=>setTab('')
  function go(id,value){
   if(tabs.some(([key])=>key===id)){
    setTab(id)
    requestAnimationFrame(()=>modal.current?.querySelector('[role=tab][aria-selected=true]')?.focus({preventScroll:true}))
    return
   }
   if(id==='login'){
    if(!sites.some(s=>s?.id===value))return p.notice?.('请先选择已有站点')
    login(value).then(()=>p.notice?.('已打开隔离登录窗口，登录后可同步余额'),()=>p.notice?.('无法打开登录窗口，请检查站点设置'))
    return
   }
   close()
   if(id==='close')return
   if(id==='vault')sheet('tool:8')
   if(id==='agents')p.navigate('skills')
   if(id==='treasury')p.navigate('treasury')
   if(id==='relay')sheet('cabin')
   if(id==='key')p.configureSite(value)
   if(id==='model')requestAnimationFrame(()=>{
    const target=document.querySelector('[data-testid=pt-channel-selector]')
    if(target)target.click()
    else p.notice?.('请在工作室或驾驶舱选择模型')
   })
  }
  return {
   open:()=>setTab('connections'),
   openQuota:()=>setTab('accounts'),
   button:<button type="button" className="ac-launch" ref={opener} data-testid="access-open" aria-label="账号与通道" aria-haspopup="dialog" aria-expanded={!!tab} title={'账号与通道 · '+currentChannel+' · '+contextState+'。管理直连、额度池、MCP 和 CLI'} onClick={()=>setTab('connections')}>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.25"/><circle cx="12" cy="9" r="3.05"/><path d="M5.5 18.35a7.65 7.65 0 0 1 13 0"/></svg><span>账号与通道</span>
   </button>,
   panel:!!tab&&<dialog ref={modal} className="ac-center" aria-label="账号与通道" data-testid="access-center"
    onCancel={e=>{if(e.target!==e.currentTarget)return;e.preventDefault();close()}}
    onKeyDown={e=>{
     if(e.target.closest('dialog')!==e.currentTarget||e.defaultPrevented)return
     e.stopPropagation()
     if(e.isComposing||e.nativeEvent?.isComposing||e.keyCode===229)return
     if(e.key==='Escape'){e.preventDefault();close()}
     if(e.target.getAttribute('role')==='tab'&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
      e.preventDefault()
      const n=tabs.findIndex(x=>x[0]===tab)
      go(tabs[e.key==='Home'?0:e.key==='End'?tabs.length-1:(n+tabs.length+(e.key==='ArrowLeft'?-1:1))%tabs.length][0])
     }
    }}>
     <div className="ac-inside">
     <div className="ac-head"><h2>账号与通道</h2>
      <div role="tablist" aria-label="连接管理">{tabs.map(([id,label])=><button role="tab" key={id} data-testid={'access-'+id} id={'ac-tab-'+id} aria-selected={tab===id} aria-controls="access-tab-view" tabIndex={id===tab?0:-1} onClick={()=>go(id)}>{label}</button>)}</div>
      <button className="ac-close" aria-label="关闭账号与通道" data-testid="access-close" onClick={close}><svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg></button>
     </div>
     <div className="ac-context" data-testid="access-context" role="status" aria-label="连接管理概览">
      <div className="ac-context-current"><i data-state={contextState==='可管理'?'ready':contextState==='运行中'?'busy':'blocked'} aria-hidden="true"/><span>当前通道</span><strong>{currentChannel}</strong><small>{contextState}</small></div>
      <div className="ac-context-metric"><span>已启用智能体</span><strong>{p.agentScan==='pending'?'扫描中':p.agentScan==='failed'?'未知':<>{readyAgents}<small> / {agents.length}</small></>}</strong></div>
      <div className="ac-context-metric"><span>已启用站点</span><strong>{readySites}<small> / {sites.length}</small></strong></div>
      <div className="ac-context-metric"><span>待审批</span><strong>{pendingCount}</strong></div>
      <small className="ac-context-note">本机数据优先 · 未提供的额度保持未知</small>
     </div>
     <div id="access-tab-view" className="ac-body" role="tabpanel" aria-labelledby={'ac-tab-'+tab}>
      {tab==='connections'?<Connections p={p} go={go}/>:tab==='accounts'?<Accounts call={call} go={go}/>:<MCP go={go}/>}
     </div>
    </div>
   </dialog>
  }
 }
}
