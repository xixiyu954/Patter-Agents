'use strict'
const {balance,compose,routePick,importTurns,status}=require('./handoff-model.cjs')
const {createHandoffApi}=require('./features/handoff/api.cjs')
const {createHandoffFlow,handoffKey}=require('./features/handoff/flow.cjs')
const states={done:'已回复',unknown:'结果待核对',sending:'接收中',review:'待核对',reserved:'准备中',stopped:'未发送',cancelled:'已停止接收'}
const routeName=c=>c.local?'本机 Codex':c.siteName+' · '+(c.groupName||'默认分组')
const same=(a,b)=>a.id===b?.id&&a.keyId===b.keyId&&a.model===b.model
module.exports=function(React,Icon,BrandMark){
 const {useState,useEffect,useLayoutEffect,useRef}=React
 const api=createHandoffApi()
 function Quota({p}){
  const site=p.sites?.find(s=>s.id===p.channel.siteId)
  const [,tick]=useState(0)
  useEffect(()=>{if(!site)return;const timer=setInterval(()=>tick(n=>n+1),60000);return ()=>clearInterval(timer)},[site?.id])
  return <div className="hf-quota" title={p.channel.local?'本机启动不代表离线运行':(site?.balanceUpdatedAt?'上次同步 '+new Date(site.balanceUpdatedAt).toLocaleString():'暂无同步时间')+' · 站点总余额与个人剩余配额分开计算'}>
   <span>{p.channel.local?'本机 CLI · 可能联网计费':balance(site)}</span>
   {site&&<button onClick={()=>p.syncSite(site.id)} disabled={p.disabled}>同步</button>}
  </div>
 }
 function Handoff({p,trigger}){
  const [recovery,restore]=useState(false)
  const [links,setLinks]=useState([]),[open,setOpen]=useState(false),sourceId=p.session
  const repo=p.repo||'',session=p.sessionState.scope(repo,sourceId)
  const mounted=useRef(null)
  useLayoutEffect(()=>{
   mounted.current=session
   if(session.consumeOpen())setOpen(true)
   return ()=>{mounted.current=null}
  },[session])
  React.useImperativeHandle(trigger,()=>()=>setOpen(true),[])
  const active=()=>mounted.current===session&&p.handoffHost.active({sourceId,repo})
  async function recover(){
   try{
    const text=await api.getDraft(sourceId)
    if(text&&active())p.setDraft(s=>s||text)
   }catch(e){if(active())p.notice(e.message)}
  }
  async function clear(){
   try{await api.clearDraft(sourceId);if(active())restore(false)}
   catch{if(active())p.notice('清除失败')}
  }
  useEffect(()=>{
   if(p.streaming)return
   let valid=true
   api.hasDraft(sourceId).then(r=>{if(valid)restore(r)},()=>{})
   api.links(sourceId).then(r=>{if(valid)setLinks(r)},()=>{})
   return ()=>{valid=false}
  },[sourceId,p.streaming,p.messages.length,p.error])
  if(!p.messages.length&&!links.length&&p.streaming)return null
  const issue=p.messages.at(-1)?.routeError
  return <div className="hf-bar" data-empty={!p.messages.length}>
   {links.length===1?<button data-testid="hf-link" disabled={p.disabled} title={links[0].title} onClick={()=>p.selectConv(links[0].other)}><Icon n="history"/>{links[0].back?'返回原会话':'查看接力 · '+states[links[0].state]}</button>:
    links.length>1?<select aria-label="接力记录" disabled={p.disabled} value="" onChange={e=>p.selectConv(e.target.value)}><option disabled value="">关联会话 · {links.length}</option>{links.map(l=><option key={l.other} value={l.other}>{l.back?'原会话':'接力'} · {states[l.state]} · {l.title}</option>)}</select>:null}
   {issue&&!p.streaming&&<span role="status">{status[issue.code]||'请核对回复'}{issue.partial?' · 已存部分内容':''}{issue.retryAfterSec?' · 建议等待 '+issue.retryAfterSec+' 秒':''}</span>}
   {p.mustHandoff&&!issue&&<span>已换通道，请先确认交接范围</span>}{recovery&&!p.draft&&<><button data-testid="hf-recover" disabled={p.disabled} onClick={recover}>找回原草稿</button><button onClick={clear} title="仅清除暂存的未发送文字，不删除会话">清除暂存</button></>}
   <div className="br-space"/>
   {!trigger&&<button data-testid="hf-open" disabled={p.disabled} onClick={()=>setOpen(true)}><Icon n="split"/>{session.getEdit()?'继续交接':issue||p.mustHandoff?'换人接手':p.messages.length?'交接会话':'从其他会话接手'}</button>}
   {open&&<Sheet key={repo} p={p} session={session} close={()=>setOpen(false)}/>}
  </div>
 }
 function Sheet({p,session,close}){
  const modal=useRef(),file=useRef(),live=useRef(null)
  const sourceId=p.session,repo=p.repo||'',initial=session.getEdit()
  const [flow]=useState(()=>createHandoffFlow({api,session,host:()=>live.current}))
  const [reviewRequired,requireReview]=useState(false)
  const [snap,snapshot]=useState(null),[rules,items]=useState([]),[checked,select]=useState([])
  const [chosen,choose]=useState(p.mustHandoff?p.channel:null),[goal,write]=useState(initial?.goal||'')
  const [fileLog,imported]=useState(null),[preview,review]=useState(null),[err,error]=useState(''),[busy,work]=useState(false)
  const [query,search]=useState(''),[model,change]=useState(p.channel.workerKind==='codex'?p.channel.model:'')
  const candidates=routePick(p.channels,p.agents.filter(a=>a.enabled!==false).map(a=>p.localRoute(a,model)))
  const route=candidates.find(c=>same(c,chosen))
  const rows=[...(snap?.messages||[]),...(fileLog?.rows||[])]
  const excerpts=rows.filter(m=>checked.includes(m.id)),decisions=rules.filter(r=>checked.includes(r.id))
  const body=compose(goal,excerpts,decisions)
  const input={sourceId,sourceRevision:snap?.revision,repo,route,body,rules:decisions}
  const key=handoffKey(input)
  function back(){flow.discard();review(null);error('')}
  useLayoutEffect(()=>{
   if(live.current&&live.current.key!==key){
    flow.discard()
    if(preview){review(null);error('交接内容或目标通道已变更，请重新核对')}
   }
   live.current={...p.handoffHost,input,key}
  })
  useLayoutEffect(()=>{
   const box=modal.current,last=document.activeElement
   box.showModal()
   return ()=>{live.current=null;flow.discard();box.close();if(last?.isConnected)last.focus({preventScroll:true})}
  },[flow])
  useEffect(()=>{
   let active=true,revision=0
   const load=async()=>{
    const version=++revision
    try{const rows=await api.rules(repo);if(active&&revision===version)items(rows)}
    catch(e){if(active&&revision===version)error(e.message)}
   }
   const off=api.subscribe(repo,()=>{back();items([]);select([]);error('规则已更新，请重新选择引用');load()})
   load()
   api.snapshot(sourceId).then(s=>{if(!active)return;snapshot(s)
    if(s.repo!==repo)error('当前工作区与原会话不一致，请返回原会话核对')
   },e=>{if(active)error(e.message)})
   return ()=>{active=false;off()}
  },[repo,sourceId])
  useEffect(()=>{
   if(!preview)return
   const timer=setTimeout(()=>{back();error('预览已过期，请重新核对')},Math.max(0,preview.expiresAt-Date.now()))
   return ()=>clearTimeout(timer)
  },[preview])
  const valid=!!snap&&snap.repo===repo&&!!route&&(!route.local||!!model.trim()&&model.trim()===route.model)&&goal.trim()&&body.length<=24000&&!busy&&!reviewRequired
  const toggle=id=>select(old=>old.includes(id)?old.filter(v=>v!==id):[...old,id])
  async function proceed(){
   if(!valid)return
   work(true);error('')
   try{
    if(preview)await flow.confirm()
    else{
     const result=await flow.preview(input)
     if(live.current)review(result)
    }
   }catch(e){
    if(live.current){review(null);error(e.message);if(e.reviewRequired)requireReview(true)}
   }finally{if(live.current)work(false)}
  }
  async function readFile(e){
   const f=e.target.files[0];e.target.value=''
   if(!f)return
   error('')
   if(f.size>8*1024*1024){error('请选择小于 8 MB 的会话记录');return}
   work(true)
   try{const result=importTurns(await f.text());select(old=>old.filter(k=>!k.startsWith('import-')));imported(result)}
   catch{error('无法解析，请选用 Codex 或 Claude Code 的 JSONL 对话记录')}
   finally{work(false)}
  }
  const option=(id,label,txt)=><label className="hf-check" key={id}><input type="checkbox" checked={checked.includes(id)} onChange={()=>toggle(id)}/><span><small>{label}</small><span>{txt}</span></span></label>
  const filtered=candidates.filter(c=>(routeName(c)+' '+c.model).toLowerCase().includes(query.trim().toLowerCase()))
  return <dialog ref={modal} className="hf-sheet" data-review={!!preview} data-testid="hf-sheet" aria-labelledby="hf-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}
   onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'){e.preventDefault();if(!busy&&!e.nativeEvent.isComposing&&e.keyCode!==229)preview?back():close()}}}>
   <header><div><h2 id="hf-title">{preview?'核对交接内容':'交接会话'}</h2><p>{preview?'新会话只收到下方正文，原会话保留。':'选择接手人和需要带走的内容。'}</p></div><button aria-label="关闭交接" disabled={busy} onClick={close}><Icon n="close"/></button></header>
   {preview?<section className="hf-review">
    <div className="hf-target"><BrandMark name={route?.source} model={preview.model} size={26}/><div><strong>{preview.name}　·　{preview.model}</strong><p>{preview.endpoint}</p>{preview.credential&&<p>{preview.credential}</p>}<p>{route?.local?'临时只读会话，不继承旧对话和工具授权。':'中转 API · '+balance(p.sites.find(s=>s.id===route?.siteId))+' · 可能计费'}</p></div></div>
    <pre data-testid="hf-body">{preview.body}</pre>
    <p>{p.draft&&'原会话的未发送草稿会在本机加密暂存 7 天。'}不附带其他聊天记录、文件、旧审批或终端权限。请检查引文中的隐私信息。确认将在五分钟后失效。</p>
   </section>:<div className="hf-columns">
    <section><h3>接手通道</h3>
     <input type="search" placeholder="搜索模型、站点或分组" aria-label="搜索接手通道" value={query} onChange={e=>search(e.target.value)}/>
     <div className="hf-routes">{filtered.map(c=><button key={c.id} data-testid="hf-target" aria-pressed={same(c,route)} onClick={()=>choose(c)}>
      <BrandMark name={c.source} model={c.model} id={c.agentId} size={20}/><span><b>{c.local?'本机 Codex':c.model}</b><small>{c.local?'使用本机登录 · 可联网计费':routeName(c)}</small>{!c.local&&<small>{balance(p.sites.find(s=>s.id===c.siteId))}</small>}</span>{same(c,route)&&<Icon n="check"/>}</button>)}
      {!filtered.length&&<p>{candidates.length?'未找到匹配通道':'请先在通道选择器中配置可用的 API 或本机 Codex。'}</p>}
     </div>
     {chosen?.local&&<label>本机模型<input aria-label="接手模型" value={model} onChange={e=>{const v=e.target.value;change(v);const a=p.agents.find(a=>a.id===chosen.agentId);choose(a?p.localRoute(a,v):null)}} placeholder="请填写已开通的模型" required/></label>}
     <p>只列出能隔离历史的通道。站点余额与个人配额分开计算。</p>
    </section>
    <section>
     <h3><label htmlFor="hf-goal">交接说明</label></h3>
     <textarea id="hf-goal" data-testid="hf-goal" value={goal} maxLength={24000} onChange={e=>{const text=e.target.value;write(text);session.setEdit(text?{goal:text}:null)}} placeholder="要完成什么？已做到哪里？还有哪些文件或结果需要核对？"/>
     {rules.length>0&&<><h3>项目规则 <small>仅限当前工作区</small></h3>{rules.map(r=>option(r.id,'版本 '+r.revision+' · '+r.source,r.text))}</>}
     <h3>近期原话 <small>按需勾选，默认不带入</small></h3>
     {snap?.messages.map(m=>option(m.id,(m.sender==='user'?'你':'智能体')+(m.cut?' · 节选 4000 字':''),m.content))}
     <input ref={file} type="file" hidden accept=".jsonl" onChange={readFile}/>
     <button className="hf-file" disabled={busy} onClick={()=>file.current.click()}><Icon n="folder"/>导入本机对话记录</button>
     <p>支持 Codex 和 Claude Code 的 JSONL 文件。只在本机解析，最多显示最后 16 段。</p>
     {fileLog&&<><h3>已读 {fileLog.count} 段 · 文件 {fileLog.files} 个 · 命令失败 {fileLog.errors} 次</h3>{fileLog.rows.map(m=>option(m.id,'外部记录 · '+(m.sender==='user'?'你':'智能体')+(m.cut?' · 节选':''),m.content))}</>}
    </section>
   </div>}
   {err&&<div className="hf-error" role="alert">{err}</div>}
   <footer><small>{body.length.toLocaleString()} / 24,000 字符　{checked.length} 条引用</small>
    <button disabled={busy} onClick={preview?back:close}>{preview?'返回编辑':'取消'}</button>
    <button className="hf-primary" data-testid="hf-next" disabled={!valid} onClick={proceed}>{busy?'正在核对…':preview?'确认并发送':'预览交接'}</button>
   </footer>
  </dialog>
 }
 return {Handoff,Quota}
}
