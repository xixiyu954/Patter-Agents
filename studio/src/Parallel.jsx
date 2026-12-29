'use strict'
const {createPaneApi}=require('./features/session/pane-api.cjs')
const {createUsePane}=require('./features/session/pane-vm.cjs')
const {paneLayout}=require('./features/session/pane-layout.cjs')
module.exports=(React,Icon)=>{
 const {useEffect,useRef,useState}=React
 const api=createPaneApi()
 const usePane=createUsePane(React,api)
 const name=c=>!c.title||c.title==='新灵枢任务'?'新会话':c.title
 const titleOf=c=>[c.workerKind==='branch'?'未关联通道':c.model,c.pinned?'已置顶':''].filter(Boolean).join(' · ')
 const composing=e=>e.isComposing||e.nativeEvent?.isComposing||e.keyCode===229
 function Splitter({resize,index,bounds}){
  const state=useRef(null)
  function finish(e,cancel){
   const el=e.currentTarget
   if(!state.current||state.current.id!==e.pointerId)return
   const dx=state.current.dx
   state.current=null;el.style.transform='';el.removeAttribute('data-moving')
   if(!cancel)resize(index,dx)
  }
  function keys(e){
   if(composing(e)||e.altKey||e.ctrlKey||e.metaKey)return
   if(e.key==='Escape'&&state.current){
    e.preventDefault();e.stopPropagation()
    const id=state.current.id,el=e.currentTarget
    finish({currentTarget:el,pointerId:id},true)
    if(el.hasPointerCapture(id))el.releasePointerCapture(id)
    return
   }
   if(state.current)return
   const steps={ArrowLeft:-24,ArrowRight:24,Home:bounds.low,End:bounds.high,Enter:0}
   if(!Object.hasOwn(steps,e.key))return
   e.preventDefault();resize(index,steps[e.key],e.key==='Enter')
  }
  return <div className="pa-grip" role="separator" aria-label="调整分屏宽度" aria-orientation="vertical" tabIndex={0}
   aria-valuemin={bounds.min} aria-valuemax={bounds.max} aria-valuenow={bounds.now} aria-valuetext={'左边会话占相邻两栏的 '+bounds.now+'%'}
   onDoubleClick={()=>resize(index,0,true)} title="拖动或用左右键调整，双击或 Enter 等分" onKeyDown={keys}
   onPointerDown={e=>{if(e.button||state.current||!e.isPrimary)return;e.currentTarget.setPointerCapture(e.pointerId);state.current={id:e.pointerId,x:e.clientX,dx:0}}}
   onPointerMove={e=>{
    if(state.current?.id!==e.pointerId)return
    const dx=Math.max(bounds.low,Math.min(bounds.high,e.clientX-state.current.x))
    state.current.dx=dx;e.currentTarget.style.transform='translateX('+dx+'px)';e.currentTarget.dataset.moving='yes'
   }}
   onPointerUp={e=>finish(e,false)} onLostPointerCapture={e=>finish(e,true)} onPointerCancel={e=>finish(e,true)} />
 }
 function Pane({p,c,remove,focus,focused,openMain}){
  const {snap,text,notice,busy,reading,stopping,finishing,pendingPrompt,partial,refresh,input,compose,send,stop}=usePane(p.sessionState,p.repo||'',p.session,c.id)
  const mismatch=p.paneMatches?.(c)===false
  const locked=p.disabled||busy||reading||!snap||snap.running
  const inProgress=busy||snap?.running
  const progress=finishing?'正在更新记录':stopping?'正在停止':'正在回复'
  const body=useRef(),end=useRef(true)
  useEffect(()=>{if(body.current&&end.current)body.current.scrollTop=body.current.scrollHeight},[snap,partial,busy,pendingPrompt])
  return <section className="pa-pane" data-testid="parallel-pane" aria-label={c.title}>
   <header><b title={c.title}>{name(c)}</b>
    <button aria-label="在主会话打开" data-testid="parallel-promote" title="在主会话打开并退出分屏" disabled={locked} onClick={openMain}><Icon n="arrow"/></button>
    <button aria-label="重新读取" title="重新读取" disabled={busy||reading||stopping} onClick={()=>refresh(true)}><Icon n="reset"/></button>
    <button data-testid="parallel-focus" aria-label={focused?'还原分屏':'专注此会话'} onClick={focus}><Icon n={focused?'shrink':'expand'}/></button>
    <button data-testid="parallel-close" aria-label="关闭此分屏" title="收起，保留草稿" onClick={remove}><Icon n="close"/></button></header>
   <small title={snap?.endpoint}>{snap?.name?[snap.name,snap.model,snap.credential].filter(Boolean).join(' · '):snap?'可编辑草稿 · 在主会话中选择通道':notice?'读取失败 · 可重新读取':'正在读取会话'}</small>
   <div className="pa-log" ref={body} tabIndex={0} role="region" aria-label={name(c)+' · 消息记录'} onScroll={e=>{const b=e.currentTarget;end.current=b.scrollHeight-b.clientHeight-b.scrollTop<64}}>
    {snap&&!snap.messages.length&&!inProgress&&<div className="pa-side-empty"><Icon n="inbox"/><strong>新会话已就绪</strong>
    <span>{snap.stamp?'只使用右侧的对话记录和通道。':'可以先在下方写草稿，选好通道后再发送。'}</span>
    {!snap.stamp&&<button onClick={openMain} disabled={locked}>转到主会话配置<Icon n="arrow"/></button>}</div>}
    {snap?.count>60&&<small>显示最近 60 条消息</small>}
    {snap?.messages.map(m=><article key={m.id}><b>{m.sender==='user'?'你':m.sender==='assistant'?'智能体':'系统'}</b>{m.cut?'…〔仅显示末尾〕':''}{m.sender==='user'?<div className="br-user">{m.content}</div>:m.content}{m.note&&<small className="pa-note">{m.note}</small>}</article>)}
    {pendingPrompt&&<article><b>你</b><div className="br-user">{pendingPrompt}</div></article>}
    {inProgress&&<article><b role="status">{progress}</b>{partial}</article>}
   </div>
   {mismatch&&<p role="alert">主会话另选过通道。<button disabled={locked} onClick={openMain}>回主会话核对</button></p>}
   {notice&&<p role="alert">{notice}</p>}
   <footer><textarea data-testid="parallel-draft" aria-label={'分屏草稿 · '+c.title} placeholder={snap?.stamp?"只发给这个会话":"写下独立草稿…"} value={text} maxLength={24000} readOnly={busy} onBlur={()=>compose(false)} onCompositionStart={()=>compose(true)} onCompositionEnd={()=>compose(false)} onChange={e=>input(e.target.value)}/>
    <div><small>{reading&&!inProgress?'正在读取会话…':snap?.stamp?'独立通道 · 发送可能计费':'草稿保留在本窗口'}</small>
    {inProgress?<button data-testid="parallel-stop" disabled={stopping||finishing||(!busy&&reading)} onClick={stop}>{finishing?'更新中…':stopping?'停止中…':'停止'}</button>:
     <button className="pa-send" data-testid="parallel-send" disabled={reading||!text.trim()||!snap?.stamp||mismatch} onClick={()=>{if(p.paneMatches?.(c)!==false)send()}}>发送<Icon n="plane"/></button>}</div>
   </footer>
  </section>
 }
 function Picker({p,available,select,done,third}){
  const [query,search]=useState(''),[title,edit]=useState(''),[mode,show]=useState('list')
  const [error,fail]=useState(''),[busy,pending]=useState(false),[bind,check]=useState(false)
  const titleBox=useRef(null),active=useRef(false),lock=useRef(false),box=useRef(null)
  const dest=p.channel,valid=dest?.callable&&!dest.previewOnly&&(dest.local?dest.workerKind==='codex':dest.keyId&&dest.siteId&&['api','codex'].includes(dest.workerKind))
  const channel=valid?{workerKind:dest.workerKind,model:dest.model,keyId:dest.local?null:dest.keyId,siteId:dest.local?null:dest.siteId}:null
  const signature=channel&&JSON.stringify(channel)
  const verified=signature&&bind===signature
  const list=available.filter(c=>(name(c)+' '+titleOf(c)).toLowerCase().includes(query.trim().toLowerCase()))
  const project=(p.repo||'').split(/[\\/]/).filter(Boolean).at(-1)
  React.useLayoutEffect(()=>{active.current=true;return ()=>{active.current=false}},[])
  React.useLayoutEffect(()=>{check(false)},[signature,mode])
  React.useLayoutEffect(()=>{(mode==='new'?titleBox:box).current?.focus({preventScroll:true})},[mode])
  const back=()=>{if(!lock.current){fail('');show('list')}}
  async function create(){
   if(lock.current||!title.trim()||p.disabled)return
   lock.current=true;pending(true);fail('')
   try{
    const row=await api.create({parentId:p.session,repo:p.repo},title.trim(),verified?channel:null)
    const installed=p.branchHost(row,false)
    if(!active.current){if(installed)p.notice?.('已创建独立会话，可从会话记录打开');return}
    if(!installed)throw Error('已创建，可从会话记录重新打开')
    select(row.id)
   }catch(e){if(active.current)fail(e.message)}
   finally{lock.current=false;if(active.current)pending(false)}
  }
  return <section className="pa-picker" aria-label="选择并排会话" data-testid="parallel-picker">
   <div className="pa-picker-heading">
    <Icon n="panes"/><h2>{mode==='new'?'新建独立会话':third?'再打开一个会话':'选择并排会话'}</h2>
    {third&&<button aria-label="关闭选择器" onClick={done}><Icon n="close"/></button>}
   </div>
   <p className="pa-project"><Icon n="folder"/><span title={p.repo}>{project||'未绑定工作区'}</span></p>
   {mode==='new'?<div className="pa-create" onKeyDown={e=>{
    if(e.key==='Escape'&&!composing(e)&&!e.repeat){e.preventDefault();e.stopPropagation();back()}
   }}>
    <label>会话名称<input ref={titleBox} data-testid="parallel-title" value={title} maxLength={72} disabled={busy} placeholder="例如，第二版脚本" onChange={e=>edit(e.target.value)}
     onKeyDown={e=>{if(!composing(e)&&e.key==='Enter'&&!e.repeat){e.preventDefault();create()}}}/></label>
    {channel?<label className="pa-bind"><input type="checkbox" disabled={busy} checked={!!verified} onChange={e=>check(e.target.checked?signature:false)}/>
     <span>使用当前通道<small>{p.source} · {dest.model}</small></span></label>:null}
    <p>{verified?'只关联所选通道，确认后再手动发送。':'先写独立草稿。稍后可转到主会话选择通道。'}</p>
    {error&&<p role="alert">{error}</p>}
    <div className="pa-cta"><button disabled={busy} onClick={back}>返回</button>
     <button className="pa-start" data-testid="parallel-create" disabled={!title.trim()||p.disabled||busy} onClick={create}>{busy?'正在新建…':'创建并打开'}</button></div>
   </div>:<>
    <label className="pa-query"><Icon n="search"/><input ref={box} type="search" placeholder="按名称或模型查找" value={query} maxLength={100} aria-label="查找同工作区会话" data-testid="parallel-search" onChange={e=>search(e.target.value)}
      onKeyDown={e=>{if(composing(e))return
       if(e.key==='Enter'&&list.length){e.preventDefault();select(list[0].id)}
       if(e.key==='ArrowDown'){e.preventDefault();e.currentTarget.closest('.pa-picker').querySelector('.pa-choice')?.focus()}
       if(e.key==='Escape'&&query){e.preventDefault();e.stopPropagation();search('')}
      }}/></label>
    <button type="button" className="pa-new" data-testid="parallel-new" onClick={()=>{edit(query.trim().slice(0,72).replace(/\p{Cs}$/u,''));show('new')}} disabled={p.disabled}><Icon n="plus"/>新建独立会话</button>
    {list.length?<><div className="pa-list-title">同一工作区 · {list.length}</div>
     <div className="pa-choices">{list.map(c=><button className="pa-choice" data-testid="parallel-choice" data-session={c.id} key={c.id} onClick={()=>select(c.id)}
      onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();(e.key==='ArrowDown'?e.currentTarget.nextElementSibling:e.currentTarget.previousElementSibling||box.current)?.focus()}}}>
      <Icon n="inbox"/><span><b>{name(c)}</b><small>{titleOf(c)||'本机会话'}</small></span><Icon n="small"/>
     </button>)}</div></>:<div className="pa-nothing">
     <svg width="104" height="78" viewBox="0 0 104 78" fill="none" aria-hidden="true">
      <g transform="rotate(-12 40 39)" stroke="currentColor" strokeWidth="1.4"><rect x="10" y="9" width="59" height="48" rx="10" fill="currentColor" fillOpacity=".08"/><path d="M21 22h24M21 30h14" strokeLinecap="round"/></g>
      <g stroke="currentColor" strokeWidth="1.5"><rect x="35" y="21" width="58" height="47" rx="10" fill="var(--pw-paper)"/><path d="M46 33h16M46 42h32M46 50h19" strokeLinecap="round"/></g>
      <circle cx="84" cy="58" r="11" fill="currentColor"/><path d="M79 58h10m-5-5v10" stroke="var(--pw-paper)" strokeWidth="1.8" strokeLinecap="round"/>
     </svg>
     <b>{query?'没有匹配的会话':'还没有其他会话'}</b>
     <p>{query?'换个关键词，或以这个名字新建。':'新建后可以一边写、一边对照。两边的草稿独立保留。'}</p>
    </div>}
   </>}
  </section>
 }
 return function Parallel({p,close,children}){
  const [ids,change]=useState([]),[zoom,focus]=useState(''),[requested,setRatio]=useState([1,1,1]),[addMore,more]=useState(false)
  const root=useRef(),[width,size]=useState(0)
  const all=p.conversations.filter(x=>x.id!==p.session&&(x.workspacePath||'')===(p.repo||''))
  const opened=ids.map(id=>all.find(x=>x.id===id)).filter(Boolean)
  const available=all.filter(c=>!ids.includes(c.id))
  const zoomed=opened.some(c=>c.id===zoom)
  const count=opened.length+1
  const arrange=next=>{change(next);focus('');more(false);setRatio([1,1,1])}
  const select=id=>arrange([...opened.map(x=>x.id),id])
  const adding=!opened.length||addMore
  const {ratios,bounds}=paneLayout(requested,count,width,adding)
  const resize=(index,dx,reset)=>setRatio(prev=>reset?[1,1,1]:paneLayout(prev,count,width,adding).resize(index,dx))
  React.useLayoutEffect(()=>{
   const o=new ResizeObserver(([r])=>size(r.contentRect.width))
   o.observe(root.current)
   return ()=>o.disconnect()
  },[])
  const stack=width>0&&width<(count===3||addMore?1100:741)&&!zoomed
  function leave(e){
   if(e.key!=='Escape'||composing(e)||e.defaultPrevented||e.repeat||e.target.closest('dialog')||document.querySelector('dialog[open],:popover-open,#p6-channel-popover'))return
   e.preventDefault();e.stopPropagation()
   if(zoomed)focus('')
   else if(addMore)more(false)
   else close()
  }
  return <div className="pa-stage" data-adding={adding&&!zoomed} ref={root} onKeyDown={leave} data-stack={stack} data-count={count}>
   <div className="pa-top"><Icon n="panes"/><strong>分屏</strong><span className="pa-top-note">{opened.length?count+' 个会话 · 独立草稿':'选择或新建另一会话'}</span>
    <div className="pa-flex"/>
    {zoomed?<button onClick={()=>focus('')}>还原分屏</button>:count===2&&<button onClick={()=>more(v=>!v)} aria-expanded={addMore} data-testid="parallel-more"><Icon n="plus"/>添加会话</button>}
    {count>1&&!zoomed&&<button onClick={()=>resize(0,0,true)} title="还原等宽" className="pa-even"><Icon n="panes"/>等宽</button>}
    <button onClick={close} className="pa-exit" data-testid="parallel-exit" title="退出分屏 · Esc"><Icon n="shrink"/>退出分屏</button></div>
   <div className="pa-frame" data-zoom={zoomed}>
    <div className="pa-main" style={{flex:ratios[0],display:zoomed?'none':''}}>{children}</div>
    {opened.map((c,index)=><React.Fragment key={c.id}>
     {!zoomed&&!stack&&<Splitter index={index} resize={resize} bounds={bounds(index)}/>}
     <div className="pa-slot" style={{flex:ratios[index+1],display:zoomed&&zoom!==c.id?'none':''}}>
      <Pane p={p} c={c} focused={zoomed} openMain={()=>{close();p.selectConv(c.id)}} focus={()=>{more(false);focus(zoomed?'':c.id)}} remove={()=>arrange(ids.filter(id=>id!==c.id))}/>
     </div>
    </React.Fragment>)}
    {adding&&!zoomed&&<Picker p={p} available={available} select={select} done={()=>more(false)} third={!!opened.length}/>}
   </div>
  </div>
 }
}
