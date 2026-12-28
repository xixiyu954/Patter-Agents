'use strict'
const model=require('./pocket-model.cjs')
const store=require('./pocket-session.cjs')
const {extract,recall,labels}=require('./distill-model.cjs')
const {requestDecisions,verifyDecisions,subscribeDecisions}=require('./decisions.cjs')
const menu=[['forms','grid','提示应用'],['chat','search','查找与收藏'],['memory','shelf','项目记忆'],['artifacts','box','成果预览']]
const tid=id=>({'data-testid':'pocket-'+id})
const norm=v=>(v||'').replaceAll('/','\\').replace(/\\+$/,'').toLowerCase()
const locationName=p=>p.repo?.split(/[\\/]/).filter(Boolean).at(-1)||'本机会话'
module.exports=function(React,Icon){
 const {useState,useRef,useMemo,useEffect,useLayoutEffect}=React
 const Artifacts=require('./AlmaArtifacts.jsx')(React,Icon)
 const Forms=require('./PromptForms.jsx')(React,Icon,tid,locationName)
 const useShortcuts=require('./ComposerShortcuts.jsx')(React,Icon)
 const {formShelf,insertAt,findLiteral}=require('./workspace-r2.cjs')
 function Highlight({text,query}){
  const row=[]
  let last=0
  for(const [a,b] of findLiteral(text,query,50)){
   row.push(text.slice(last,a),<mark key={a}>{text.slice(a,b)}</mark>)
   last=b
  }
  return <>{row}{text.slice(last)}</>
 }
 function Search({p,messages,insert,initialId,jump,cabin,pins,session}){
  const [query,search]=useState(session.current.query||''),[only,filter]=useState(!!session.current.only)
  const {stars,toggle,error}=pins,[count,show]=useState(30)
  const box=useRef(null)
  useLayoutEffect(()=>{box.current?.focus({preventScroll:true})},[])
  useLayoutEffect(()=>{session.current={query,only}},[query,only])
  const hits=useMemo(()=>model.findMessages(messages,query,only?stars:null),[messages,query,only,stars])
  const match=hits.find(x=>x.id===initialId)
  const ordered=match?[match,...hits.filter(x=>x!==match)]:hits
  return <>
   <div className="pp-line pp-search"><input type="search" ref={box} {...tid('search')} value={query} maxLength={128} placeholder="在已载入的对话中查找…" aria-label="按内容查找" onChange={e=>{search(e.target.value);show(30)}}/>
   <button aria-pressed={only} {...tid('filter')} onClick={()=>filter(!only)}>仅收藏</button></div>
   {error&&<p role="alert">{error}</p>}
   {!hits.length?<p className="pp-empty">{!messages.length?'对话开始后，可在这里定位和引用消息。':only?'没有符合条件的收藏。':'没找到消息，试试更短的关键词。'}</p>:<>
    <p className="pp-count" role="status">{hits.length} 条消息</p>
    {ordered.slice(0,count).map(m=><div className="pp-result" key={m.id} {...tid('result')} data-id={m.id}>
     <div className="pp-line"><b>{m.sender==='assistant'?'智能体':'你'}</b><small>#{m.number}</small>
      <button {...tid('star')} aria-pressed={stars.has(m.id)} onClick={()=>toggle(m.id)}>{stars.has(m.id)?'已收藏':'收藏'}</button>
      {cabin&&<button {...tid('jump')} onClick={()=>jump(m.id)}>定位</button>}
      <button {...tid('quote')} disabled={!!p.disabled} onClick={()=>insert(messages.find(x=>x.id===m.id).content.replace(/^/gm,'> '))}>引用</button>
     </div><div><Highlight text={m.excerpt} query={query}/></div>
    </div>)}
    {ordered.length>count&&<button onClick={()=>show(count+30)}>显示更多</button>}
   </>}
  </>
 }
 function Memory({p,messages,scope,insert}){
  const live=useRef(false)
  useLayoutEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  const [rules,update]=useState(null),[tab,choose]=useState('extract'),[warn,error]=useState('')
  const [edits,change]=useState({}),[hidden,skip]=useState([]),[revoke,confirm]=useState(null)
  const [loading,wait]=useState(false),[saved,say]=useState('')
  const [opts,adjust]=useState(null),[query,search]=useState('')
  const [version,refresh]=useState(0)
  const project=p.repo,conv=p.conversations?.find(c=>c.id===p.session)
  const compatible=!!project&&norm(project)===norm(conv?.workspacePath)
  useEffect(()=>{
   try{
    const options=store.options(scope)
    adjust(options);if(options.suggest)search(p.draft.slice(0,120))
   }catch(e){error(e.message)}
  },[scope])
  useEffect(()=>{
   let active=true
   const off=subscribeDecisions(project,()=>refresh(v=>v+1))
   store.loadRules(project,()=>active).then(items=>{if(active)update(items)},e=>{if(active)error(e.message)})
   return ()=>{active=false;off()}
  },[project,version])
  const candidates=useMemo(()=>compatible?extract(messages,rules||[]).filter(x=>!hidden.includes(x.id)):[],[messages,rules,hidden,compatible])
  const visible=useMemo(()=>tab==='recall'?(opts?recall(query,rules||[],{threshold:opts.threshold/100,limit:opts.limit}):[]):rules||[],[tab,opts,query,rules])
  if(!project)return <div className="pp-empty"><h3>先选择项目文件夹</h3><p>每个项目有独立的记忆。选好工作区后，在对应的会话中提炼或引用规则。</p></div>
  async function act(fn){
   if(loading)return
   wait(true);error('');say('')
   try{await fn()}catch(e){error(e.message)}finally{wait(false)}
  }
  const setOption=values=>{
   try{
    const next=store.change(scope.options,{...opts,...values})
    adjust(next)
    if('suggest' in values)search(next.suggest?p.draft.slice(0,120):'')
   }catch(e){error(e.message)}
  }
  function keep(c,text){
   if(!text.trim()||!compatible)return
   return act(async()=>{
    if(rules.some(r=>r.text===text.trim()))throw Error('已保存相同的规则')
    await requestDecisions(project,'save',{text:text.trim(),source:store.source(c,p.session)})
    skip(ids=>ids.concat(c.id));say('已保存到「'+locationName(p)+'」，可在已保存中撤销')
   })
  }
  return <div className="pp-stack">
   <div className="pp-segment">{[['extract','从会话提炼'],['recall','匹配草稿'],['saved','已保存']].map(([k,t])=>
    <button key={k} {...tid(k)} aria-pressed={tab===k} onClick={()=>{choose(k);confirm(null);say('')}}>{t}</button>)}</div>
   {warn&&<p role="alert">{warn}</p>}
   {saved&&<p role="status">{saved}</p>}
   {!rules?<p>读取项目规则中…</p>:tab==='extract'?<>
    <p>只从你最近的发言中查找偏好、决定和待办。逐条核对后才会写入项目规则。</p>
    {!compatible?<p className="pp-empty">请打开属于「{locationName(p)}」的会话后再提炼。</p>:!candidates.length?<p className="pp-empty">没有新的明确偏好或决定。<br/>例如，你可以在对话中写下“我偏好简洁的中文回答”。</p>:candidates.map(c=>{
     const text=edits[c.id]??c.text
     return <div className="pp-result" key={c.id}>
      <label><b>{labels[c.kind]}　<small>{c.reason}</small></b>
       <textarea {...tid('candidate')} value={text} rows={2} maxLength={240} onChange={e=>change({...edits,[c.id]:e.target.value})}/></label>
      <div className="pp-line"><button onClick={()=>skip(ids=>ids.concat(c.id))}>跳过</button>
       <button className="pp-main" {...tid('remember')} disabled={loading||!text.trim()} onClick={()=>keep(c,text)}>确认保存</button></div>
     </div>
    })}
   </>:<>
    {tab==='recall'&&opts&&<>
     <input type="search" aria-label="记忆关键词" {...tid('keyword')} placeholder="输入关键词，在本项目中匹配" maxLength={120} value={query} onChange={e=>search(e.target.value)}/>
     <div className="pp-line pp-options">
      <label><input type="checkbox" checked={opts.suggest} onChange={e=>setOption({suggest:e.target.checked})}/>从草稿取词</label>
      <label>匹配度<input type="range" min="0" max="100" step="5" value={opts.threshold} onChange={e=>setOption({threshold:+e.target.value})}/>{opts.threshold}%</label>
      <label>上限<select value={opts.limit} onChange={e=>setOption({limit:+e.target.value})}>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label>
     </div>
     <p>按关键词匹配本地规则，选中的内容会追加到草稿。</p>
    </>}
    {rules.length>=500&&<small>此处仅显示最近 500 条有效规则</small>}
    {!visible.length&&<p className="pp-empty">{tab==='recall'?'没有匹配项，试试其他关键词。':'还没有保存项目规则。'}</p>}
    {visible.map(item=><div className="pp-result" key={item.id}>
     <div>{item.text}</div><small>{item.source} · v{item.revision}</small>
     <div className="pp-line">{revoke===item.id?<><button onClick={()=>confirm(null)}>保留</button><button {...tid('confirm-revoke')} className="pp-warn" disabled={loading} onClick={()=>act(async()=>{
      await requestDecisions(project,'revoke',{id:item.id,revision:item.revision});confirm(null);say('已撤销。已有草稿保持原样。')
     })}>确认撤销</button></>:<>
      <button {...tid('revoke')} onClick={()=>confirm(item.id)}>撤销</button>
      <button {...tid('cite')} disabled={loading||!!p.disabled} onClick={()=>act(async()=>{await verifyDecisions(project,[item]);if(live.current)insert('项目规则 · '+item.text)})}>引用到草稿</button>
     </>}</div>
    </div>)}
   </>}
  </div>
 }
 function Sheet({p,cabin,intent,close,change,commit,pins,scratch,write,place}){
  const mismatch=model.contextMismatch(p)
  const {scope}=pins,session=useRef({})
  const modal=useRef(null),[error,warn]=useState('')
  const messages=useMemo(()=>model.cleanMessages(p),[p.messages,p.session])
  const insert=text=>{try{return commit(text)}catch(e){warn(e.message);return false}}
  useLayoutEffect(()=>{
   if(intent.tab==='artifacts'&&!mismatch)return
   const el=modal.current,previous=document.activeElement
   el.showModal()
   const escape=e=>{
    if(e.key!=='Escape'||e.isComposing||e.keyCode===229||e.defaultPrevented||e.repeat||!el.open)return
    if(document.querySelector('dialog[open]:not(.pp-sheet),:popover-open'))return
    e.preventDefault();e.stopPropagation();close()
   }
   window.addEventListener('keydown',escape,true)
   return ()=>{window.removeEventListener('keydown',escape,true);el.close();if(previous?.isConnected)previous.focus({preventScroll:true})}
  },[intent.tab==='artifacts',mismatch])
  useLayoutEffect(()=>{
   const el=modal.current
   if(el?.open&&!el.contains(document.activeElement)){
    const focus=el.querySelector('.pp-scroll :is(textarea,input,button:not(:disabled),select)')||el.querySelector('.pp-top button')
    focus?.focus({preventScroll:true})
   }
  })
  const jump=id=>{
   const article=Array.from(document.querySelectorAll('.br-thread [data-pocket-message]')).find(el=>el.dataset.pocketMessage===id)
   if(!article)return warn('消息已变化，请重新查找')
   close()
   requestAnimationFrame(()=>{article.focus({preventScroll:true});article.scrollIntoView({block:'center',behavior:'instant'})})
  }
  const tab=intent.tab
  if(tab==='artifacts'&&!mismatch)return <Artifacts key={p.session} messages={messages} initialId={intent.id} close={()=>intent.back?change({tab:intent.back}):close()} insert={insert}/>
  const details={p,scope,insert,messages,pins,session,scratch,write,placement:place.label}
  const name=menu.find(x=>x[0]===tab)[2]
  return <dialog className="pp-sheet" {...tid('dialog')} aria-label="会话工具" ref={modal} onCancel={e=>{e.preventDefault();close()}}
   onKeyDown={e=>{
    e.stopPropagation()
    if(e.nativeEvent.isComposing||e.keyCode===229||e.defaultPrevented)return
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'&&!mismatch){
     e.preventDefault()
     if(tab!=='chat')change({tab:'chat'})
     else modal.current.querySelector('input[type=search]')?.select()
    }
    if(e.key==='Escape'){e.preventDefault();close()}
   }}>
   <div className="pp-frame">
    <div className="pp-rail">
     <header><b>会话工具</b><small title={p.repo}>{locationName(p)}</small></header>
     <div role="group" aria-label="选择工具">{menu.map(([id,icon,label])=><button {...tid(id)} key={id} aria-current={tab===id?'page':undefined}
      onClick={()=>{warn('');change({tab:id,back:id==='artifacts'?tab:null})}}><Icon n={icon}/><span>{label}</span></button>)}</div>
    </div>
    <div className="pp-content">
     <div className="pp-top"><h2>{name}</h2>
      {tab==='forms'&&!!(scratch.edit||Object.keys(scratch.inputs||{}).length)&&<small {...tid('pending')}>本窗口暂存</small>}
      {place.toggle&&!mismatch&&!scratch.edit&&<select {...tid('placement')} value={place.active?'range':'end'} aria-label="草稿插入位置" onChange={e=>place.toggle(e.target.value==='range')}>
       <option value="end">追加到末尾</option><option value="range">{place.alternate}</option>
      </select>}
      <button aria-label="关闭会话工具" title="关闭 · Esc" {...tid('close')} onClick={close}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg></button></div>
     <div className="pp-scroll" key={tab} data-page={tab}>
      {(error||(!scope&&pins.error))&&<p role="alert">{error||pins.error}</p>}
      {mismatch?<p className="pp-empty" {...tid('mismatch')}>当前会话属于其他工作区。请切回原工作区或新建会话，再打开会话工具。</p>:scope&&(tab==='forms'?<Forms {...details}/>:tab==='chat'?<Search {...details} cabin={cabin} jump={jump} initialId={intent.id}/>:<Memory {...details}/>)}
     </div>
    </div>
   </div>
  </dialog>
 }
 function usePins(p,identity){
  const [cache,save]=useState(null)
  useEffect(()=>{
   let alive=true,s
   function read(){
    if(!alive||!s)return
    try{save({identity,scope:s,stars:store.stars(s)})}
    catch(e){save({identity,scope:s,stars:new Set(),error:e.message})}
   }
   function sync(e){if(s&&(!e.key||e.key===s.stars))read()}
   store.space(p.repo,p.session).then(next=>{
    if(!alive)return
    s=next;read()
    window.addEventListener('storage',sync)
   },e=>{if(alive)save({identity,stars:new Set(),error:e.message})})
   return ()=>{alive=false;window.removeEventListener('storage',sync)}
  },[identity])
  return useMemo(()=>{
   if(!cache||cache.identity!==identity)return {stars:new Set()}
   return {...cache,toggle(id){
    try{save({identity,scope:cache.scope,stars:store.toggleStar(cache.scope,id)})}
    catch(e){save({...cache,error:e.message});p.notice?.(e.message)}
   }}
  },[cache,identity])
 }
 return function usePocket(p,field,setInsert){
  const [intent,set]=useState(null),[where,position]=useState(null)
  const current=useRef(null),undo=useRef(null)
  const identity=JSON.stringify([norm(p.repo),p.session||''])
  const pins=usePins(p,identity)
  const [selected,select]=useState(null)
  const scratch=selected?.key===identity?selected.row:formShelf.get(identity)||{}
  const pending=!!(scratch.edit||Object.keys(scratch.inputs||{}).length)
  function write(row){
   formShelf.put(identity,row.edit||Object.keys(row.inputs||{}).length?row:null)
   select({key:identity,row})
  }
  useLayoutEffect(()=>{current.current={identity,p,commit};return ()=>{current.current=null}})
  useLayoutEffect(()=>{set(null);position(null);select(null);undo.current=null},[identity])
  const close=()=>{
   select(null)
   set(null);position(null)
  }
  const open=React.useCallback(request=>{
   if(!request)return close()
   const el=field.current
   if(!el)return
   const range=request.range||[el.selectionStart,el.selectionEnd]
   position({range,draft:el.value,slash:!!request.range,active:!!request.range})
   if(request.form){
    const data=formShelf.get(identity)||{}
    if(!data.edit)write({...data,selected:request.form,inputs:data.inputs||{}})
    else current.current?.p.notice?.('请先保存或取消未完成的提示词编辑')
   }
   set({...request,identity})
  },[identity])
  const shortcuts=useShortcuts(field,p,identity,pins.scope,open,!!intent)
  const place=where&&where.draft===p.draft?{
   toggle:!where.slash&&(where.range[0]!==p.draft.length||where.range[1]!==p.draft.length)?active=>position({...where,active}):null,
   alternate:where.range[0]===where.range[1]?'插入到光标':'替换选区',
   active:where.active,
   label:where.slash?'将替换 / 指令':!where.active?'将追加到草稿末尾':where.range[0]===where.range[1]?'将插入到光标处':'将替换选中的文字'
  }:{label:'将追加到草稿末尾'}
  useEffect(()=>{
   const el=field.current
   if(!el||setInsert)return
   function key(e){
    const prev=undo.current
    if(e.isComposing||e.keyCode===229||!prev||!(e.ctrlKey||e.metaKey)||e.shiftKey||e.altKey||e.key.toLowerCase()!=='z'||prev.next!==el.value)return
    e.preventDefault();undo.current=null
    current.current.p.setDraft(prev.draft)
    current.current.p.setPlan(prev.plan)
    requestAnimationFrame(()=>{if(el===field.current&&el.value===prev.draft)el.setSelectionRange(prev.a,prev.b)})
   }
   el.addEventListener('keydown',key)
   return ()=>el.removeEventListener('keydown',key)
  },[identity])
  useEffect(()=>{if(undo.current?.next!==p.draft)undo.current=null},[p.draft])
  function commit(text,direct=false){
   const el=field.current,latest=current.current
   if(!el?.isConnected||latest?.identity!==identity||latest.p.draft!==p.draft||el.value!==p.draft||latest.p.disabled||model.contextMismatch(latest.p)||latest.p.workspaceMismatch||(!direct&&where?.draft!==p.draft))throw Error('草稿或会话已变化，请重新打开工具')
   const {next,caret,a,b}=insertAt(p.draft,text,!direct&&where?.active?where.range:null)
   if(setInsert)setInsert({original:p.draft,next,a,b,source:'会话工具',prior:p.plan})
   else undo.current={draft:p.draft,plan:p.plan,next,a,b}
   p.setDraft(next);p.setPlan(null);close()
   requestAnimationFrame(()=>{
    if(el===field.current&&el.value===next&&!document.querySelector('dialog[open]')){
     el.focus({preventScroll:true});el.setSelectionRange(caret,caret)
     if(caret===next.length)el.scrollTop=el.scrollHeight
    }
   })
   return true
  }
  const quote=React.useCallback((id,excerpt)=>{
   const now=current.current
   if(now?.identity!==identity)return
   const m=now.p.messages.find(m=>m.id===id&&m.conversationId===now.p.session&&!m.streaming)
   if(!m)return
   try{
    const text=excerpt?.trim()?excerpt:m.content
    if(text.length>65536)throw Error('消息太长，请先选中一段文字')
    now.commit(text.replace(/^/gm,'> '),true)
   }catch(e){now.p.notice?.(e.message)}
  },[identity])
  return {
   open,pins,quote,shortcuts,
   guard:p.workspaceMismatch&&<div className="pp-mismatch" role="status" {...tid('guard')}>
    <span>当前会话已有其他工作区的记录。请切回原工作区或在这里新建会话。</span>
    <button type="button" onClick={p.restoreWorkspace} disabled={p.disabled}>切回原工作区</button></div>,
   button:<button type="button" className="pp-launch" {...tid('open')} aria-haspopup="dialog" aria-expanded={!!intent} aria-label={pending?'会话工具，有暂存内容':'会话工具'} title={pending?'继续上次未完成的提示应用，仅在本窗口暂存':'提示应用、查找与收藏、项目记忆、成果预览'} onClick={()=>open({tab:'forms'})}><Icon n="grid"/><span>会话工具</span>{pending&&<i className="pp-dot" {...tid('resume')}/>}</button>,
   panel:intent?.identity===identity&&<Sheet key={identity} p={p} cabin={!setInsert} intent={intent} close={close} change={req=>set({...req,identity})} commit={commit} {...{pins,scratch,write,place}}/>
  }
 }
}
