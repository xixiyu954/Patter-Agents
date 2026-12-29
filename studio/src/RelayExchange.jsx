'use strict'
const {agents}=require('./features/workbench/view-model.cjs')
const {filterRows}=require('./features/workbench/reader.cjs')
const stamp=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const source=n=>(n.kind==='DECISIONS.md'?'决策':'经验')+' · 第 '+n.line+' 行'

module.exports=function exchange(React,{Btn,Section,Icon,Mark,tid,Search}){
 const {useState}=React
 function Quotation({msg,children}){
  return <div className="rw-quotation" {...tid('quotation')}>
   <div className="rw-line"><b>{msg.NodeId} · {msg.From} → {msg.To}</b>{children}</div>
   <p>{msg.Payload}</p><small title={msg.Id}>{stamp(msg.At)} · #{msg.Id.slice(0,8)}{!msg.InBranch?' · 分支外记录':''}</small>
  </div>
 }
 function Pages({result,go}){
  const {offset,total,rows}=result
  return <div className="rw-line"><small>{rows.length?(offset+1)+'–'+(offset+rows.length)+' / '+total+' 条':'没有匹配的记录'}</small>
   <div className="rw-actions">
    {offset>0&&<Btn id="lookup-prev" onClick={()=>go(Math.max(0,offset-result.size))}>上一页</Btn>}
    {offset+rows.length<total&&<Btn id="lookup-next" onClick={()=>go(offset+rows.length)}>下一页</Btn>}
   </div>
  </div>
 }
 function Delivery({m}){
  const [res,show]=useState(null),[query,set]=useState(''),[expanded,expand]=useState(false)
  const picks=m.draft.picks?.map(n=>n.id).join(',')
  const manual=m.draft.mailSelection
  const key=JSON.stringify([m.data.key,m.data.revision,m.agent,picks])
  const encode=ids=>ids?(ids.join(',')||'none'):undefined
  const visible=res?.key===key&&res.mailIds===encode(manual?.ids)&&res.query===query?res:null
  const total=m.data.pendingFor?.[m.agent]||0
  const count=manual?manual.ids.length:Math.min(8,total)
  const omitted=total-count
  const toggle=()=>{
   if(expanded){expand(false);show(null);set('')}
   else{expand(true);read(0)}
  }
  async function read(offset,ids=manual?.ids,change=false){
   const mailIds=encode(ids)
   const found=await m.lookup({scope:'delivery',body:query,offset,agent:m.agent,...(picks?{picks}:{}),...(mailIds?{mailIds}:{})})
   if(!found)return
   if(change)m.chooseMail(m.agent,ids)
   show({...found,key,mailIds,query,size:12})
  }
  return <div className="rw-stack">
   <div className="rw-manifest" {...tid('manifest')} aria-live="polite">
    <span>传话 <b>{count} / {total}</b></span><span>本轮重点 <b>{m.draft.picks?.length||0} / 4</b></span>
    <span data-missing={omitted>0}>{omitted>0?omitted+' 条未带入':total?'已全部带入':'暂无待办'}</span>
   </div>
   <div className="rw-line"><Btn id="delivery" onClick={toggle} aria-expanded={expanded}>{expanded?'收起摘录':'预览并选择随包传话'}</Btn>
    {manual?<div className="rw-actions"><small>手选 {manual.ids.length} 条</small><Btn id="auto-mail" onClick={()=>{expand(true);read(0,null,true)}}>恢复默认</Btn></div>:<small>默认最近 8 条</small>}</div>
   {expanded&&<div className="rw-carry">
    <div className="rw-find" onKeyDown={e=>{if(e.key==='Enter'&&e.target.type==='search'&&!e.nativeEvent.isComposing){e.preventDefault();read(0)}}}>
     <Search id="delivery-query" label="搜索本分支给接手者的传话" value={query} set={set}/><Btn id="delivery-find" onClick={()=>read(0)}>{query?'查找':'显示全部'}</Btn></div>
    {!visible&&<small>{m.busy?'正在读取摘录…':'按回车更新列表，已选传话保留。'}</small>}
    {visible&&<div className="rw-reading">
     <div className="rw-stack"><Pages result={visible} go={n=>read(n)}/>
     <div className="rw-results">{visible.rows.map((msg,i)=>{
      const ids=visible.selected,on=ids.includes(msg.Id)
      return <div className="rw-choice" key={msg.Id} data-on={on}>
       <div className="rw-line"><small>{msg.NodeId} · {msg.From} · {stamp(msg.At)}</small>
        <Btn id={'include-'+i} aria-pressed={on} disabled={!on&&ids.length>=8}
         onClick={()=>read(visible.offset,on?ids.filter(id=>id!==msg.Id):[...ids,msg.Id],true)}>{on?'移出摘录':'加入摘录'}</Btn></div>
       {msg.ReplyTo&&visible.parents?.[msg.ReplyTo]&&<details {...tid('parent-'+i)}><summary>查看原问 · 仅供核对，不随回复附带</summary>
        <Quotation msg={visible.parents[msg.ReplyTo]}/></details>}
       <p>{msg.Payload}</p>
       {!on&&ids.length>=8&&<small>已选满 8 条，先移出一条再添加。</small>}
      </div>
     })}</div>
     </div>
     <div className="rw-stack"><div className="rw-line"><b>{m.agent} · 随包传话 {visible.selected.length} / 8</b>
      <div className="rw-actions"><Btn id="none-mail" disabled={!visible.selected.length} onClick={()=>read(0,[],true)}>不带传话</Btn>
       <Btn id="copy-delivery" disabled={!visible.excerpt} onClick={()=>m.copy(visible.excerpt,'重点与传话摘录已复制，尚未发送。')}>复制摘录</Btn></div></div>
     <pre {...tid('delivery-text')}>{visible.excerpt||'本次无重点或传话摘录。'}</pre>
     </div>
     <small>仅影响换人时的摘录。原话仍在项目里，自动摘要另含共享决策和经验。冻结后请审核完整接力包。</small>
    </div>}
   </div>}
  </div>
 }
 function History({m,n,msg,index}){
  const [res,show]=useState(null)
  const id=n?.id||msg.Id,visible=res?.revision===m.data.revision&&res.id===id?res:null
  async function read(offset){
   const found=await m.lookup({body:'',offset,...(n?{scope:'versions',hash:id}:{scope:'thread',refId:id})})
   if(found)show({...found,id,revision:m.data.revision,size:12})
  }
  return <div>
   <Btn id={(n?'versions-':'thread-')+index} aria-expanded={!!visible} onClick={()=>visible?show(null):read(0)}>
    {visible?'收起':n?(n.sourceId?'来源传话'+(n.versions>1?' · '+n.versions+' 个版本':''):'修正历史 · '+n.versions):'查看往返 · '+msg.ThreadCount}</Btn>
   {visible&&<div className="rw-carry" {...tid('history-'+id)}>
    <div className={n?.sourceId?'rw-reading':'rw-stack'}>
    {n?.sourceId&&(visible.source?<Quotation msg={visible.source}>
     {m.data.nodes.some(row=>row.Id===visible.source.NodeId)&&<Btn id={'source-note-'+index} onClick={()=>m.locateMail(visible.source)}>查看来源节点</Btn>}
    </Quotation>:<small>来源不可用 · #{n.sourceId.slice(0,8)}</small>)}
    <div className="rw-stack">
    <Pages result={visible} go={read}/>
    {visible.rows.map((x,j)=><div className="rw-choice" key={x.id||x.Id} data-on={(x.id||x.Id)===id}>
     <small>{n?(j+visible.offset===0?'当前有效':'历史版本')+' · '+(x.From?x.NodeId+' · '+x.From:'原始记录'):
      x.NodeId+' · '+x.From+' → '+x.To+' · #'+x.Id.slice(0,8)+(x.ReplyTo?' 回复 #'+x.ReplyTo.slice(0,8):'')}{x.At?' · '+stamp(x.At):''}</small>
     <p>{x.missing?'原文缺失或已被外部修改，仅保留编号 '+x.id.slice(0,12):x.Payload||x.text}</p>
    </div>)}
    </div>
    </div>
   </div>}
  </div>
 }
 function Highlights({m}){
  const [query,change]=useState(''),[res,show]=useState(null)
  const picked=m.draft.picks||[],used=picked.reduce((a,n)=>a+n.length,0)
  const pending=m.data.pendingFor?.[m.agent]||0
  const visible=res?.revision===m.data.revision&&res?.query===query?res:null
  async function find(offset){
   const found=await m.lookup({scope:'notes',body:query,offset})
   if(found)show({...found,revision:m.data.revision,query,size:12})
  }
  return <div className="rw-carry">
   <div className="rw-line"><b>随包交接</b><small>{m.agent} · 本分支待处理 {pending} 条</small></div>
   <small>摘要自动摘录项目记录，可另选早期决策和经验。</small>
   <Delivery key={m.agent} m={m}/>
   <details {...tid('focus-box')}>
    <summary>本轮重点 · {picked.length} / 4 条　{used} / 4000 字</summary>
    <div className="rw-stack">
     <div className="rw-find" onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&e.target.type==='search'){e.preventDefault();find(0)}}}>
      <Search id="focus-query" label="查全文或决策编号" value={query} set={change}/>
      <Btn id="focus-search" onClick={()=>find(0)}>{query.trim()?'查找':'浏览全部'}</Btn>
     </div>
     {visible&&<><Pages result={visible} go={find}/>
      <div className="rw-results">{visible.rows.map((n,i)=>{
       const on=picked.some(x=>x.id===n.id)
       const full=!on&&(picked.length>=4||used+n.length>4000)
       return <div className="rw-choice" key={n.id} data-on={on}>
        <div className="rw-line"><small>{source(n)} · {n.length} 字</small>
         <Btn id={'pick-'+i} aria-pressed={on} disabled={full} onClick={()=>m.togglePick(n)}>{on?'取消选择':full?'超出上限':'带入重点'}</Btn></div>
        <p>{n.text}{n.length>n.text.length?'…':''}</p>
        {n.sourceId&&<History m={m} n={n} index={i}/>}
       </div>
      })}</div></>}
     <small>选中的原文将随本次交接、快照或结项保存，仅本轮生效。</small>
    </div>
   </details>
   {picked.map((n,i)=><div className="rw-choice" key={n.id}>
    <div className="rw-line"><b>{source(n)}</b><Btn id={'remove-pick-'+i} onClick={()=>m.togglePick(n)}>移除</Btn></div><p>{n.text}</p>
   </div>)}
  </div>
 }
 function Corrections({m}){
  const {draft,data}=m
  const [query,set]=useState(''),[res,show]=useState(null)
  const visible=res?.revision===data.revision&&res?.query===query?res:null
  const selected=draft.correction
  async function read(offset){
   const result=await m.lookup({scope:'memory',body:query,offset})
   if(result)show({...result,revision:data.revision,query,size:12})
  }
  function choose(n){
   if(!m.correcting(n))return
   requestAnimationFrame(()=>document.querySelector((m.inFleet?'#fleet-shared-surface':'#agent-hud-surface')+' [data-testid=relay-input-memory]')?.focus())
  }
  if(selected)return <div className="rw-carry">
   <div className="rw-line"><b>正在修正 · 第 {selected.line} 行</b>
    <Btn id="cancel-correction" onClick={()=>m.correcting(null)}>取消修正</Btn></div>
   <div className="rw-choice"><p>{selected.text}</p></div>
   <small>追加后保留旧原文，并将它移出后续摘要和本轮重点。取消修正会保留已输入的内容。</small>
  </div>
  return <details {...tid('corrections')}>
   <summary>{m.working?'查找有效经验、来源与修正':'查找有效经验与历史'}</summary>
   <div className="rw-carry">
    <div className="rw-find" onKeyDown={e=>{if(e.key==='Enter'&&e.target.type==='search'&&!e.nativeEvent.isComposing){e.preventDefault();read(0)}}}>
     <Search id="correct-query" label="检索完整记忆池" value={query} set={set}/>
     <Btn id="correct-search" onClick={()=>read(0)}>{query.trim()?'查找':'浏览全部'}</Btn>
    </div>
    {draft.memory&&<small>请先保存或清除已有经验草稿。</small>}
    {visible&&<><Pages result={visible} go={read}/>
     <div className="rw-results">{visible.rows.map((n,i)=><div className="rw-choice" key={n.id}>
      <div className="rw-line"><small>{source(n)}</small>
       {m.working&&<Btn id={'correct-'+i} disabled={!!draft.memory||!!draft.citation||n.length>4000} onClick={()=>choose(n)}>{n.length>4000?'超长记录，请核对原文':'修正此条'}</Btn>}</div>
      <p>{n.text}</p>
      {(n.versions>1||n.sourceId)&&<History m={m} n={n} index={i}/>}
     </div>)}</div></>}
   </div>
  </details>
 }
 function Inbox({m}){
  const {data}=m,total=data.messageCount??data.messages.length,who=data.active?.Agent
  const [query,search]=useState(''),[to,select]=useState(''),[scope,setScope]=useState(m.mailScope||'project'),[result,setResult]=useState(null)
  const wide=total>40,origin=scope==='origin'?m.origin:'',personal=scope==='pending'||scope==='handled'||!!origin
  const valid=result&&result.revision===data.revision&&result.query===query&&result.scope===scope&&result.to===to
  const local=filterRows(data.messages,query).filter(msg=>(!to||msg.To===to)&&(scope==='project'||msg.InBranch)&&
    (!personal||msg.To===who&&msg.Handled===(scope==='handled'))&&(!origin||msg.NodeId===origin))
  const pendingPage=scope==='pending'&&wide&&!query&&data.pendingPreview
  const current=valid?result:pendingPage?{rows:pendingPage,total:data.pendingCount,offset:0,size:40}:null
  const rows=current?current.rows:local
  async function read(offset,mode=scope,agent=to,body=query){
   const found=await m.lookup({scope:mode,body:mode==='origin'?m.origin:body,offset,...(agent?{agent}:{})})
   if(found)setResult({...found,revision:m.read().data.revision,scope:mode,to:agent,query:body,size:40})
  }
  function choose(k){
   if(origin){m.move('messages',k);return}
   setScope(k);select('');search('');setResult(null)
   if(wide)read(0,k,'','')
  }
  async function receipt(msg){
   await m.run(msg.Handled?'reopen':'handle',{refId:msg.Id})
   if(wide&&!origin&&!m.read().error)await read(0)
  }
  const requested=React.useRef(null)
  React.useEffect(()=>{
   if(wide&&origin&&!valid&&!m.busy&&!m.error&&requested.current!==data.revision){
    requested.current=data.revision
    read(0)
   }
  },[origin,wide,data.revision,m.busy,m.error])
  function cite(msg){
   if(!m.citeMail(msg))m.move('memory')
   requestAnimationFrame(()=>document.querySelector((m.inFleet?'#fleet-shared-surface':'#agent-hud-surface')+' [data-testid=relay-input-memory]')?.focus())
  }
  const focusMessage=()=>requestAnimationFrame(()=>document.querySelector((m.inFleet?'#fleet-shared-surface':'#agent-hud-surface')+' [data-testid=relay-input-message]')?.focus())
  return <Section title="传话记录" tag={'项目共 '+total+' 条'}>
   {total>0&&<>
    <div className="rw-switch" role="group" aria-label="传话范围">
     {[['project','全部'],['branch','本分支'],['pending','待处理 '+data.pendingCount],['handled','已处理']].map(([k,name])=>
      <button type="button" {...tid('mail-'+k)} key={k} aria-pressed={scope===k||!!origin&&k==='pending'} onClick={()=>choose(k)}>{name}</button>)}
    </div>
    {personal&&<small>本分支给 {who} 的传话。仅记录本人处理状态，保留原话。</small>}
    {origin?<div className="rw-line rw-origin" {...tid('origin')}><b>{origin} · 待处理 {data.pendingByNode?.[origin]||0} 条</b>
     <Btn id="unfilter" onClick={()=>choose('pending')}>全部待处理</Btn></div>:
    <div className={personal?'':'rw-filters'} onKeyDown={e=>{if(wide&&e.key==='Enter'&&!e.nativeEvent.isComposing&&e.target.type==='search'){e.preventDefault();read(0)}}}>
     <Search id="find-message" label="查找传话、节点或编号" value={query} set={search}/>
     {!personal&&<select {...tid('inbox-for')} aria-label="按收件人筛选" value={to} onChange={e=>{select(e.target.value);if(wide)read(0,scope,e.target.value)}}>
      <option value="">全部收件人</option>{agents.map(a=><option key={a}>{a}</option>)}
     </select>}
    </div>}
    {wide&&(current?<Pages result={current} go={read}/>:<div className="rw-line"><small>{origin?'正在核对来源节点':'当前在最近 40 条中检索'}</small><Btn id="all-mail" onClick={()=>read(0)}>检索完整历史</Btn></div>)}
   </>}
   {!rows.length&&(!origin||!wide||valid)&&<div className="rw-blank">{total?<><span>{personal?'本轮没有匹配的传话':'没有匹配的传话'}</span>
    <Btn id="reset-inbox" onClick={()=>choose('project')}>清除筛选</Btn></>:'还没有传话'}</div>}
   {rows.map((msg,i)=>{
    const mine=msg.InBranch&&msg.To===data.owner&&m.working
    const go=msg.NodeId&&data.nodes.some(n=>n.Id===msg.NodeId)
    return <div key={msg.Id} className="rw-record">
     <div className="rw-line"><span className="rw-writer"><Mark agent={msg.From} size={18}/><b>{msg.From}</b><Icon n="arrow"/><Mark agent={msg.To} size={18}/>{msg.To}</span>
      <small className={msg.Handled?'rw-success':''}>{!msg.InBranch?'分支外记录':msg.Handled?'已处理 · '+msg.HandledBy:msg.To===who?'待处理':'已记录'}</small>
     </div>
     <p>{msg.Payload}</p>
     {msg.InBranch&&msg.ThreadCount>1&&<History m={m} msg={msg} index={i}/>}
     <div className="rw-line"><small title={msg.Id}>{msg.NodeId||'导入'} · {stamp(msg.At)} · {msg.Id.slice(0,8)}</small>
      <div className="rw-actions">
       {go&&<Btn id={'source-'+i} onClick={()=>m.locateMail(msg)}>查看来源</Btn>}
       <Btn id={'copy-'+i} icon="copy" onClick={()=>m.copy(msg.Payload,'传话已复制，尚未发送。')}>复制原文</Btn>
       {mine&&<>
        <Btn id={'cite-'+i} onClick={()=>cite(msg)}>{m.draft.citation||m.draft.memory||m.draft.correction?'查看经验草稿':'提炼为经验'}</Btn>
        <Btn id={'reply-'+i} onClick={()=>{if(m.draft.message||m.draft.replyTo||m.reply(msg))focusMessage()}}>{m.draft.message||m.draft.replyTo?'查看草稿':'关联回复'}</Btn>
        <Btn id={'handle-'+i} onClick={()=>receipt(msg)}>{msg.Handled?'撤销处理':'标为已处理'}</Btn>
       </>}
      </div>
     </div>
    </div>
   })}
  </Section>
 }
 return {Highlights,Inbox,Corrections,Quotation}
}
