'use strict'
const openEvent='patter:branch-request'
const {ask,discard}=require('./branch-api.cjs')
const canBind=c=>c?.callable&&!c.previewOnly&&(c.local||c.siteId&&c.keyId)
const routeOf=c=>({workerKind:c.workerKind,model:c.model,siteId:c.siteId||null,keyId:c.keyId||null})
const current=(p,scope)=>p.handoffHost.active(scope)&&!p.disabled

module.exports=function createBranchControls(React,Icon){
 const {useLayoutEffect,useState,useRef,useEffect}=React
 function BranchButton({p,message}){
  if(!p.session||message.streaming||!['assistant','user'].includes(message.sender))return null
  // The memoized transcript may not own the latest draft. Let the active
  // heading take the request, scoped to this cockpit and conversation only.
  return <button type="button" className="ab-branch" data-testid="branch-open" data-message-id={message.id}
   aria-label="从这条消息新建分支" title="从这里新建分支" aria-haspopup="dialog"
   disabled={p.disabled||!!p.streaming} onClick={e=>e.currentTarget.closest('.br-chat')?.dispatchEvent(new CustomEvent(openEvent,{detail:{sourceId:p.session,messageId:message.id}}))}>
    <Icon n="split"/>
   </button>
 }
 function BranchLinks({p}){
  const [links,setLinks]=useState(null),[intent,open]=useState(null)
  const point=useRef(null),scope={sourceId:p.session,repo:p.repo||''}
  const detached=p.activeConv?.workerKind==='branch'
  const ready=p.messages.length>0
  useLayoutEffect(()=>{
   const root=point.current?.closest('.br-chat')
   const onOpen=e=>{
    if(e.detail?.sourceId===p.session&&!p.disabled&&ready)open({messageId:e.detail.messageId,repo:scope.repo})
   }
   root?.addEventListener(openEvent,onOpen)
   return ()=>root?.removeEventListener(openEvent,onOpen)
  },[p.session,scope.repo,p.disabled,ready])
  useEffect(()=>{
   setLinks(null)
   open(null)
   if(!ready)return
   let cancelled=false
   ask(scope,'links').then(rows=>{if(!cancelled)setLinks(rows)},()=>{})
   return ()=>{cancelled=true}
  },[p.session,scope.repo,ready])
  const parent=links?.parent,children=links?.children
  const select=id=>{if(id&&!p.disabled)p.selectConv(id)}
  return <>
   <span hidden ref={point}/>
   {parent&&<button type="button" data-testid="branch-source" disabled={p.disabled} title={'返回原会话 · '+parent.title} onClick={()=>select(parent.id)}>
    <Icon n="history"/>原会话
   </button>}
   {!!children?.length&&<select data-testid="branch-children" className="ab-children" disabled={p.disabled} aria-label="前往子分支" value="" onChange={e=>select(e.currentTarget.value)}>
    <option value="" disabled>分支 · {children.length}</option>
    {children.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
   </select>}
   {detached&&<button type="button" disabled={p.disabled} className="ab-bind" data-testid="branch-bind"
    title="选择本会话的执行通道，不会立即发送"
    onClick={e=>canBind(p.channel)?open({route:routeOf(p.channel),repo:scope.repo}):p.toggleChannel(e.currentTarget)}>
     <Icon n="plug"/>{canBind(p.channel)?'确认关联':'选择通道'}
   </button>}
   {intent&&intent.repo===scope.repo&&<Sheet p={p} scope={scope} intent={intent} done={()=>open(null)}/>}
  </>
 }
 function Sheet({p,scope,intent,done}){
  const dialog=useRef(),titleBox=useRef(),live=useRef(false),locked=useRef(false),latest=useRef(p)
  const bind=!!intent.route
  const [preview,setPreview]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const [title,setTitle]=useState(()=>('分支 · '+(p.activeConv?.title||'新会话')).slice(0,80).toWellFormed())
  useLayoutEffect(()=>{latest.current=p})
  useLayoutEffect(()=>{
   const node=dialog.current,opener=document.activeElement
   live.current=true
   node.showModal()
   titleBox.current?.select()
   return ()=>{live.current=false;node.close();if(opener?.isConnected)opener.focus({preventScroll:true})}
  },[])
  useEffect(()=>{
   if(bind)return
   let valid=true,token
   ask(scope,'preview',{messageId:intent.messageId}).then(data=>{
    token=data.token
    if(valid)setPreview(data)
    else discard(scope,token)
   },e=>{if(valid)setError(e.message)})
   return ()=>{valid=false;discard(scope,token)}
  },[])
  const close=()=>{if(!locked.current)done()}
  const changed=bind&&(!canBind(p.channel)||JSON.stringify(routeOf(p.channel))!==JSON.stringify(intent.route))
  async function confirm(){
   if(locked.current||!current(p,scope)||changed||(!bind&&(!preview||!title.trim())))return
   locked.current=true;setBusy(true)
   try{
    const row=bind?await ask(scope,'bind',{route:intent.route}):
     (await ask(scope,'create',{messageId:intent.messageId,title:title.trim(),token:preview.token})).child
    const latestProps=latest.current
    if(!live.current)return
    if(!current(latestProps,scope)||!latestProps.branchHost(row,!bind))latestProps.notice('分支已保存，请在会话记录中打开')
    else if(bind)latestProps.notice('会话已关联通道，尚未发送消息')
    done()
   }catch(e){
    if(live.current){setError(e.message);locked.current=false;setBusy(false)}
   }
  }
  return <dialog ref={dialog} data-testid="branch-sheet" className="ab-sheet" aria-label={bind?'确认关联通道':'新建会话分支'}
    onKeyDown={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();close()}}>
   <header>
    <div><strong>{bind?'关联会话通道':'新建会话分支'}</strong><p>{bind?'从下一条消息开始使用该通道。':'复制至选中消息，原会话和草稿保持不变。'}</p></div>
    <button type="button" disabled={busy} onClick={close} aria-label="关闭分支窗口"><Icon n="close"/></button>
   </header>
   {bind?<div className="ab-route"><strong>{p.channel.siteName||p.channel.source} · {p.channel.model}</strong><p>{p.channel.groupName||p.source}</p>
     <p>本次仅关联通道。之后发送时可能包含分支历史并产生费用。</p></div>:
    <>
     <label className="ab-title">分支名称<input ref={titleBox} data-testid="branch-title" maxLength={80} value={title} disabled={busy}
      onChange={e=>setTitle(e.target.value)} placeholder="输入名称"/></label>
     {preview?<><div className="ab-count">消息预览 · {preview.count} 条{preview.omitted>0&&<span>{preview.omitted} 条已过滤部分或全部内容</span>}</div>
       <section data-testid="branch-preview" aria-label="将要复制的消息" tabIndex={0}>
        {preview.messages.map((m,i)=><div key={i}><small>{m.sender==='user'?'你':'智能体'}</small><p>{m.content}</p></div>)}
       </section>
       <p className="ab-note">仅复制正文。附件、通道和权限不随分支继承，请核对敏感内容。</p></>:
      !error&&<p role="status" className="ab-note">正在读取本机会话…</p>}
    </>}
   {(error||changed)&&<p role="alert" className="ab-note">{error||'通道已变化，请关闭后重新确认'}</p>}
   <footer>
    <button type="button" data-testid="branch-cancel" disabled={busy} onClick={close}>取消</button>
    <button type="button" disabled={!!error||changed||p.disabled||busy||(!bind&&(!preview||!title.trim()))}
      data-testid="branch-confirm" onClick={confirm}>{busy?'保存中…':bind?'确认关联':'创建并打开'}</button>
   </footer>
  </dialog>
 }
 return {BranchButton,BranchLinks}
}
