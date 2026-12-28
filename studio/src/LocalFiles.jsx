'use strict'
const {preview}=require('./attachments.cjs')
const attachments=require('./features/session/attachment-vm.cjs')
module.exports=function(React,Icon){
 const {useRef,useState,useLayoutEffect}=React
 function Review({item,close,confirm,disabled}){
  const dialog=useRef(null)
  useLayoutEffect(()=>{
   const node=dialog.current,prior=document.activeElement
   node.showModal()
   return ()=>{node.close();if(prior?.isConnected)prior.focus({preventScroll:true})}
  },[])
  return <dialog className="lf-preview" ref={dialog} aria-label="预览文件内容" data-testid="local-file-preview"
    onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.stopPropagation();e.preventDefault();close()}}}>
   <div className="lf-inner">
    {item.error?<p role="alert">{item.error}</p>:<>
     <h2>{item.name}</h2>
     <small>{item.text.length.toLocaleString('zh-CN')} 字符 · UTF-8</small>
     <pre tabIndex={0}>{item.text}</pre>
     <p>确认后将把文字插入草稿。发送前请检查是否包含敏感内容。</p>
    </>}
    <footer>
     <button type="button" data-testid="local-file-cancel" onClick={close}>{item.error?'关闭':'取消'}</button>
     {!item.error&&<button type="button" className="lf-accept" disabled={disabled} data-testid="local-file-apply" onClick={confirm}>插入草稿</button>}
    </footer>
   </div>
  </dialog>
 }
 return function LocalFiles({p,field}){
  const select=useRef(null),pending=useRef(null),token=useRef(0),position=useRef(0)
  const [item,show]=useState(null)
  const {draft,repo,session,disabled}=p
  const slot=React.useMemo(()=>p.sessionState?.scope(repo||'',session)||{},[p.sessionState,repo,session])
  const {applied,index}=attachments.inspect(slot,draft)
  useLayoutEffect(()=>{
   show(null)
   return ()=>{token.current++;pending.current=null}
  },[slot])
  useLayoutEffect(()=>{
   token.current++
   show(null)
   if(index===-1)attachments.forget(slot,applied)
   const caret=pending.current,el=field.current
   pending.current=null
   if(el&&caret?.draft===draft){el.focus({preventScroll:true});el.setSelectionRange(caret.at,caret.at)}
  },[draft,slot,index,applied])
  async function choose(e){
   if(e.target!==select.current)return
   const f=e.target.files?.[0];e.target.value=''
   if(!f||disabled)return
   const seq=++token.current
   try{
    const next=await preview(f)
    if(token.current===seq)show(next)
   }catch(err){if(token.current===seq)show({error:err.message})}
  }
  function insert(){
   if(!item||item.error||disabled||pending.current||field.current?.value!==draft)return
   const caret=attachments.accept(slot,draft,item,position.current,p.plan)
   pending.current=caret
   show(null);p.setDraft(caret.draft);p.setPlan(null)
  }
  function remove(){
   if(index<0||disabled||pending.current||field.current?.value!==draft)return
   const text=draft.slice(0,index)+draft.slice(index+applied.block.length)
   pending.current={draft:text,at:index}
   const prior=applied.previous
   attachments.forget(slot,applied);p.setDraft(text);p.setPlan(prior?.repo===repo&&prior?.session===session&&prior?.goal===text.trim()?prior:null)
  }
  return <>
   <input key={JSON.stringify([repo,session])} hidden type="file" disabled={disabled} ref={select} onChange={choose} data-testid="local-file-input" accept=".txt,.md,.markdown,.csv,.tsv,.json,.jsonl,.xml,.yaml,.yml,.html,.htm,.css,.ts,.tsx,.js,.jsx,.mjs,.cjs,.py,.java,.rs,.go,.c,.cpp,.h,.sql,.log,.srt,.vtt"/>
   {index<0?<button type="button" title="添加文件 · 预览后插入文本" aria-label="添加文件" aria-haspopup="dialog" disabled={disabled} data-testid="local-files" onClick={()=>{
    position.current=field.current?.selectionEnd??draft.length;select.current.click()
   }}><Icon n="attach"/><span>文件</span></button>:
   <button type="button" disabled={disabled} className="lf-remove" data-testid="local-file-remove" onClick={remove} title={'从草稿移除 '+applied.name} aria-label={'从草稿移除 '+applied.name}>
    <Icon n="attach"/><span data-testid="local-file-status">{applied.name}</span><Icon n="close"/>
   </button>}
   {item&&<Review item={item} close={()=>show(null)} confirm={insert} disabled={disabled}/>}
  </>
 }
}
