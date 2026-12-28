'use strict'
const {findLiteral}=require('./workspace-r2.cjs')
const LIMIT=450
const painted=['pt-found','pt-reading']
function clear(){
 for(const name of painted)globalThis.CSS?.highlights?.delete(name)
}
// Walk visible message text, not the markdown source, chrome or copy buttons.
// Keep ranges out of React's tree. No wrapping or modifying the text nodes.
function rowsFor(root,query,stars){
 const results=[]
 if(!query.trim()&&!stars)return results
 for(const el of root.querySelectorAll('[data-pocket-message]')){
  if(el.dataset.author==='system'||stars&&!stars.has(el.dataset.pocketMessage))continue
  const target=el.querySelector('.br-user,.br-md')
  if(!target||el.dataset.inflight==='yes')continue
  if(!query.trim()){results.push({el});if(results.length>LIMIT)break;continue}
  const walker=document.createTreeWalker(target,NodeFilter.SHOW_TEXT)
  let node,offset=0,buffer='',lastBlock=null
  const parts=[]
  while(node=walker.nextNode()){
   if(node.parentElement?.closest('button,script,style,[aria-hidden=true]'))continue
   const block=node.parentElement?.closest('p,li,td,th,h1,h2,h3,pre,blockquote')
   if(lastBlock!==block&&parts.length){buffer+='\n';offset++}
   lastBlock=block
   parts.push({node,offset})
   buffer+=node.data;offset+=node.length
  }
  let i=0
  for(const [a,b] of findLiteral(buffer,query,LIMIT+1-results.length)){
   while(i+1<parts.length&&a>=parts[i+1].offset)i++
   const start=parts[i]
   while(i+1<parts.length&&b>parts[i+1].offset)i++
   const end=parts[i]
   if(!start||a-start.offset>=start.node.length||b-end.offset>end.node.length)continue
   const range=document.createRange()
   range.setStart(start.node,a-start.offset);range.setEnd(end.node,b-end.offset)
   results.push({el,range})
  }
  if(results.length>LIMIT)break
 }
 return results
}
module.exports=function createFinder(React,Icon){
 const {useRef,useState,useLayoutEffect,useEffect}=React
 return React.forwardRef(function ThreadFind({body,scroller,follow,stars,items,available,disabled},forward){
  const input=useRef(),before=useRef(),origin=useRef(),current=useRef(null)
  const [view,set]=useState(null),[results,update]=useState([])
  const enabled=!!view,q=view?.q||'',only=!!view?.only
  const count=Math.min(LIMIT,results.length)
  const no=count?Math.min(view?.i||0,count-1):0
  const select=results[no]
  const next=delta=>set(v=>v&&({...v,i:count?(no+count+delta)%count:0}))
  function begin(){
   if(!available||disabled)return
   if(view){input.current?.select();return}
   const selected=window.getSelection()
   const term=selected&&!selected.isCollapsed&&body.current.contains(selected.anchorNode)&&body.current.contains(selected.focusNode)?selected.toString().trim().slice(0,128):''
   before.current=document.activeElement
   origin.current={top:scroller.current.scrollTop,end:follow.current}
   follow.current=false
   set({q:term,only:false,i:0})
  }
  function close(){
   set(null);update([])
   if(before.current?.isConnected)before.current.focus({preventScroll:true})
   else scroller.current?.focus({preventScroll:true})
   if(!current.current&&origin.current){
    follow.current=origin.current.end
    scroller.current.scrollTop=origin.current.end?scroller.current.scrollHeight:origin.current.top
   }
  }
  React.useImperativeHandle(forward,()=>begin)
  useEffect(()=>{
   function key(e){
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||e.shiftKey||e.altKey||!(e.metaKey||e.ctrlKey)||e.key.toLowerCase()!=='f'||!available||disabled)return
    if(document.querySelector('dialog[open],.p6-approval-drawer,.p6-modal-backdrop,#p6-channel-popover,:popover-open')||e.target.closest?.('.pa-pane,.pa-slot'))return
    e.preventDefault();begin()
   }
   window.addEventListener('keydown',key)
   return ()=>window.removeEventListener('keydown',key)
  },[available,disabled,enabled])
  useLayoutEffect(()=>{
   if(enabled){input.current?.select();return clear}
  },[enabled])
  useLayoutEffect(()=>{
   if(enabled&&(!available||disabled))close()
  },[disabled,available])
  useEffect(()=>{
   if(!enabled)return
   // Batch typing and avoid scanning a transcript during composition.
   const transcript=body.current
   if(view.composing||!transcript)return
   let timer
   function scan(){
    if(transcript!==body.current)return
    const rows=rowsFor(transcript,q,only?stars:null)
    clear()
    if(globalThis.CSS?.highlights&&globalThis.Highlight){
     const ranges=rows.slice(0,LIMIT).map(row=>row.range).filter(Boolean)
     CSS.highlights.set(painted[0],new Highlight(...ranges))
    }
    update(rows)
   }
   function schedule(){
    clearTimeout(timer)
    timer=setTimeout(scan,items>60?60:0)
   }
   // A streamed reply can finish without changing the message count.
   // Watch its state marker only, never each arriving chunk of text.
   const observer=only||q.trim()?new MutationObserver(schedule):null
   observer?.observe(transcript,{subtree:true,attributes:true,attributeFilter:['data-inflight']})
   schedule()
   return ()=>{observer?.disconnect();clearTimeout(timer)}
  },[q,only,enabled,only?stars:null,items,view?.composing])
  useLayoutEffect(()=>{
   current.current=select
   if(!select||!enabled)return
   const {el,range}=select
   el.dataset.reading='yes'
   if(range&&globalThis.CSS?.highlights&&globalThis.Highlight)CSS.highlights.set(painted[1],new Highlight(range))
   follow.current=false
   el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
   const frame=requestAnimationFrame(()=>{
    if(!range||!el.isConnected)return
    const r=range.getBoundingClientRect(),s=scroller.current.getBoundingClientRect()
    if(r.top<s.top+6||r.bottom>s.bottom-6)scroller.current.scrollTop+=r.top-s.top-s.height*.38
   })
   return ()=>{cancelAnimationFrame(frame);delete el.dataset.reading;globalThis.CSS?.highlights?.delete(painted[1])}
  },[select,enabled])
  if(!view)return null
  const status=!q.trim()&&!only?'':count?(no+1)+' / '+count+(results.length>LIMIT?'+':''):only?'无收藏匹配':'无匹配'
  return <div className="pt-find" role="search" aria-label="当前会话查找" onKeyDown={e=>{
   if(e.nativeEvent.isComposing||e.keyCode===229)return
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}
   if(e.target===input.current&&e.key==='Enter'){e.preventDefault();next(e.shiftKey?-1:1)}
  }}>
   <Icon n="search"/>
   <input type="text" data-testid="thread-find" ref={input} maxLength={128} autoComplete="off" aria-label="查找会话文字" placeholder="查找已载入的消息" value={q}
    onCompositionStart={()=>set(v=>({...v,composing:true}))} onCompositionEnd={()=>set(v=>({...v,composing:false}))}
    onChange={e=>set({...view,q:e.target.value,i:0})}/>
   <span role="status" data-testid="thread-count">{status}</span>
   <button aria-label="仅查找收藏" aria-pressed={only} data-testid="thread-starred" title="仅查找收藏" onClick={()=>{set({...view,i:0,only:!only});input.current?.focus()}}><Icon n="pinStar"/></button>
   <button disabled={!count} title="上一处 · Shift + Enter" aria-label="上一处" onClick={()=>next(-1)}><Icon n="findUp"/></button>
   <button disabled={!count} title="下一处 · Enter" aria-label="下一处" onClick={()=>next(1)}><Icon n="down"/></button>
   <button title="关闭查找 · Esc" aria-label="关闭查找" onClick={close}><Icon n="close"/></button>
  </div>
 })
}
