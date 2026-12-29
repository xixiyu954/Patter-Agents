'use strict'
const {agents,labels}=require('./features/workbench/view-model.cjs')
const {snapshotsFor}=require('./features/workbench/topology.cjs')
const {triage,thread,compose,items,mark,describe,captions}=require('./features/workbench/desk.cjs')
const stamp=iso=>iso?new Date(iso).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'时间未知'
function phase(n,d){
 if(n.Id===d.active?.Id&&d.phase==='review')return '待审核'
 return labels[n.Status]||n.Status
}
module.exports=function desk(React,{Btn,Mark,Icon,Section,tid}){
 const {useState}=React
 function Lanes({m,rows}){
  return <div className="rw-lanes" {...tid('lanes')}>
   {agents.map(a=>{
    const nodes=rows.filter(n=>n.Agent===a).reverse()
    return <section key={a}><header><Mark agent={a} size={22}/><b>{a}</b><small>{nodes.length}</small></header>
     {nodes.length===0&&<small>没有匹配的任务</small>}
     {nodes.map(n=><button type="button" key={n.Id} {...tid('lane-'+n.Id)} data-state={n.Status}
      aria-pressed={n.Id===m.selected} onClick={()=>m.select(n.Id)}>
      <span className="rw-line"><small>{n.ParentId?n.ParentId+' → ':''}{n.Id}</small><span className="rw-label">{phase(n,m.data)}</span></span>
      <strong>{n.Title}</strong>
      <span className="rw-lane-summary">{n.Status==='blocked'?n.Blocker:(n.Status==='done'&&n.Evidence?.[0])||n.Summary||'暂无进展说明'}</span>
      <span className="rw-meter"><progress max="100" value={n.Progress} aria-label={n.Id+' 进度'}/>{n.Progress}%</span>
     </button>)}
    </section>
   })}
  </div>
 }
 function Request({m,node,event}){
  const targets=agents.filter(a=>a!==m.data.owner)
  const [to,sendTo]=useState(targets.includes(event.From)?event.From:targets[0])
  const [role,setRole]=useState('verify')
  const text=compose(m.tracePage?{events:m.tracePage.rows}:m.data,node,role,event.Id)
  if(m.draft.message||m.draft.replyTo)return <div className="rw-brief"><p>已有传话草稿，请先处理原文。</p>
   <Btn id="back-message" onClick={()=>m.move('messages')}>查看原草稿</Btn></div>
  return <div className="rw-brief">
   <div className="rw-cols">
    <label>交给<select {...tid('desk-target')} value={to} onChange={e=>sendTo(e.target.value)}>{targets.map(a=><option key={a}>{a}</option>)}</select></label>
    <label>希望对方<select {...tid('desk-purpose')} value={role} onChange={e=>setRole(e.target.value)}>
     <option value="verify">复核结果</option><option value="help">补做任务</option><option value="explain">说明原因</option>
    </select></label>
   </div>
   {text?<><pre {...tid('desk-preview')}>{text}</pre><div className="rw-actions">
    <Btn id="desk-draft" primary onClick={()=>{if(m.prepare(node.Id,to,role,event.Id))m.scroll()}}>放入传话草稿</Btn>
    <small>只引用此条，尚未发送</small></div></>:<p>内容超过 4000 字，请手动摘录需要转达的部分。</p>}
  </div>
 }
 function Trace({m,node,subset,onAll}){
  const [kind,filter]=useState('all'),[picked,pick]=useState(''),[count,more]=useState(5)
  const archive=m.tracePage?.id===node.Id?m.tracePage:null
  const category=archive?.kind||kind
  const rows=archive?archive.rows:thread(m.data,node,kind).filter(e=>!subset||subset.has(e.Id))
  const partial=m.data.eventCount>m.data.events.length
  const start=React.useRef(null)
  async function browse(k,offset=0){
   if(await m.loadTrace(node.Id,k,offset)){
    change(k);onAll()
    requestAnimationFrame(()=>start.current?.scrollIntoView({block:'nearest'}))
   }
  }
  const links=snapshotsFor(m.data,node.Id)
  const change=value=>{filter(value);pick('');more(5)}
  const detail=React.useRef()
  React.useLayoutEffect(()=>{
   const el=detail.current
   if(subset&&el){change('all');el.scrollIntoView({block:'start'});return}
   if(el&&el.getBoundingClientRect().top>el.closest('.pp-scroll')?.getBoundingClientRect().bottom-120)
    el.scrollIntoView({block:'nearest'})
  },[node.Id,subset])
  return <div className="rw-trace" ref={detail} {...tid('trace')}>
   <div className="rw-line"><span className="rw-writer"><Mark agent={node.Agent} size={20}/><b>{node.Agent}</b> · {node.Id}</span>
    <Btn id="trace-back" onClick={()=>m.select('')}>{m.working?'回到进度':'关闭记录'}</Btn></div>
   <h3>{node.Title}</h3>
   <small>{node.ParentId?'从 '+node.ParentId+' 分出':'起始任务'}　·　{phase(node,m.data)}　·　{node.Progress}%</small>
   {node.Summary&&<p>{node.Summary}</p>}
   {!!node.Blocker&&<p className="rw-reason">{node.Status==='blocked'?'卡点':'交接时记录'}　{node.Blocker}</p>}
   {node.NextSteps?.length>0&&<details><summary>接手时的清单 · {node.NextSteps.length}</summary><pre>{node.NextSteps.join('\n')}</pre></details>}
   {node.Evidence?.length>0&&<details><summary>交接证据 · {node.Evidence.length}</summary><pre>{node.Evidence.join('\n')}</pre></details>}
   {!!links.length&&<div className="rw-actions">{links.map(({relation,sha},i)=><Btn key={sha+i} id={'trace-snapshot-'+i} icon="history"
    onClick={async()=>{await m.run('snapshot',{sha});const latest=m.read();if(!latest.error&&latest.data?.archive?.sha===sha)m.move('history')}}>
    {relation} · {sha.slice(0,8)}</Btn>)}</div>}
   {category==='memory'&&<small>时间线记录变动来源。查看当时的文字，请打开对应快照的决策或记忆。</small>}
   {subset&&<div className="rw-line"><small>已定位 {subset.size} 条事件</small><Btn id="trace-all-events" onClick={()=>{if(partial||archive)browse('all');else{change('all');onAll()}}}>查看此节点全部记录</Btn></div>}
   <div className="rw-line rw-tracebar" ref={start}><b>节点时间线</b><div className="rw-switch" role="group" aria-label="事件类别">
    {[['all','全部'],['check','核验与阻塞'],['message','传话'],['memory','记忆与决策']].map(([k,name])=><button type="button" key={k}
     {...tid('trace-'+k)} aria-pressed={category===k} onClick={()=>{if(archive||partial)browse(k);else{change(k);onAll()}}}>{name}</button>)}</div></div>
   {!subset&&(archive?<div className="rw-line rw-origin" {...tid('archive-page')}>
    <b>{node.Id} · 完整历史 {rows.length?(archive.offset+1)+'–'+(archive.offset+rows.length)+' / ':''}{archive.total} 条</b>
    <div className="rw-actions">
     {archive.offset>0&&<Btn id="trace-prev" onClick={()=>browse(category,Math.max(0,archive.offset-12))}>较新记录</Btn>}
     {archive.offset+rows.length<archive.total&&<Btn id="trace-next" onClick={()=>browse(category,archive.offset+rows.length)}>更早记录</Btn>}
     <Btn id="trace-exit" onClick={()=>{m.leaveTrace();change('all')}}>返回近期</Btn>
    </div>
   </div>:<div className="rw-line"><small>{partial?'正在检索项目最近 '+m.data.events.length+' 条记录':'已载入本节点 '+rows.length+' 条'+(category==='all'?'':'匹配记录')}</small>
    <Btn id="trace-archive" onClick={()=>browse(category)}>查完整历史</Btn></div>)}
   {!rows.length&&<small>{archive?'本节点没有此类事件。':'已载入的记录里没有此类事件。'}</small>}
   <ol>{rows.slice(0,archive?12:count).map((e,i)=><li key={e.Id} data-kind={e.Kind}>
    <div className="rw-line"><b>{captions[e.Kind]||'记录'}{e.Kind==='message'?' · '+e.From+' → '+e.To:''}</b><small>{stamp(e.At)}</small></div>
    <p>{describe(e)}</p>
    {m.working&&<button type="button" className="rw-quote" {...tid('quote-'+i)} aria-expanded={picked===e.Id}
     onClick={()=>pick(picked===e.Id?'':e.Id)}>{picked===e.Id?'收起':'引用传话'}</button>}
    {m.working&&e.Kind==='check_passed'&&<button type="button" className="rw-quote" {...tid('recall-'+i)} onClick={()=>{
     if(m.draft.memory||m.draft.correction||m.draft.citation)m.move('memory')
     else if(!m.recall(node.Id,e.Id))return
     requestAnimationFrame(()=>document.querySelector((m.inFleet?'#fleet-shared-surface':'#agent-hud-surface')+' [data-testid=relay-input-memory]')?.focus())
    }}>{m.draft.memory||m.draft.correction||m.draft.citation?'查看已有记忆草稿':'提取为记忆草稿'}</button>}
    {m.working&&picked===e.Id&&<Request key={e.Id} node={node} event={e} m={m}/>}
   </li>)}</ol>
   {!archive&&rows.length>count&&<Btn id="trace-more" onClick={()=>more(count+10)}>再看 {Math.min(10,rows.length-count)} 条</Btn>}
  </div>
 }
 function Checklist({m}){
  const doc=m.draft.handoff??m.data.handoff
  const todos=items(doc)
  if(!todos.length)return null
  const done=todos.filter(r=>r.done).length
  return <details className="rw-steps" {...tid('steps-box')}>
   <summary>下一步清单 · 已完成 {done} / {todos.length}</summary>
   <small>勾选会编辑上方交接单。保存后，默认只交接未完成项。</small>
   {todos.map(item=><label key={item.line} className="rw-tick">
    <input type="checkbox" {...tid('step-'+item.line)} checked={item.done} onChange={e=>m.edit('handoff',mark(doc,item.line,e.target.checked))}/>
    <span>{item.number}{item.text}</span></label>)}
   {m.draft.steps!==undefined&&<p>交给下一位的内容已单独编辑，将以该内容为准。</p>}
  </details>
 }
 function Files({data,open}){
  const paths=data.artifacts||[]
  return <div className="rw-files"><b>快照中找到的交接文件</b>
   {paths.length?paths.map((f,i)=><div key={f}><Icon n="notes"/><code>{f}</code>
    <Btn id={'artifact-file-'+i} aria-label={'核对 '+f+' 与当前文件'} onClick={()=>open(f)}>查看差异</Btn></div>):<small>没有匹配的文件。可核对交接单中按行填写的项目相对路径。</small>}
   {data.unmatchedArtifacts>0&&<p className="rw-reason">有 {data.unmatchedArtifacts} 条未匹配。请对照接力包原文核对路径、删除项或忽略规则。</p>}
   <small>仅核对路径是否在本次快照中，内容仍需抽查。</small>
  </div>
 }
 return {Trace,Lanes,Checklist,Files,triage}
}
