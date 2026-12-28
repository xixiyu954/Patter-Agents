'use strict'
const {labels,budgetLabel}=require('./composer-model.cjs')
const modeName={effort:'推理深度',budget:'上下文窗口'}
const display=(kind,k)=>kind==='effort'?labels[k]:budgetLabel(k)
const limit=(n,values)=>Math.max(0,Math.min(n,values.length-1))

// A native, non-modal top layer avoids clipping by the chat scroller.
// Only a deliberate click, drag release or Enter accepts a highlighted value.
module.exports=function createComposerControls(React,Icon,BrandMark){
 const {useRef,useLayoutEffect,useState}=React
 function Picker({kind,values,value,onPick,disabled,inline}){
  const button=useRef(),box=useRef(),drag=useRef(null)
  const [index,move]=useState(null)
  const selected=values.indexOf(value),open=index!==null&&!disabled
  const test=(inline?'inline-':'')+'composer-'+kind
  const label=modeName[kind],detail=kind==='effort'?'按当前通道支持的档位发送':'历史消息预算，含输入与输出预留'
  function close(refocus=false){
   drag.current=null
   move(null)
   if(refocus&&button.current?.isConnected)button.current.focus({preventScroll:true})
  }
  function commit(i){
   if(!disabled&&values.includes(values[i])&&i!==selected)onPick(values[i])
   close(true)
  }
  function keys(e){
   if(e.nativeEvent.isComposing||e.ctrlKey||e.metaKey||e.altKey)return
   const i=index??selected
   switch(e.key){
    case 'ArrowDown':move(limit(i+1,values));break
    case 'ArrowUp':move(limit(i-1,values));break
    case 'Home':move(0);break
    case 'End':move(values.length-1);break
    case 'Escape':if(!open)return;close(true);break
    case 'Enter':case ' ':if(!open)return;commit(index);break
    default:return
   }
   e.preventDefault();e.stopPropagation()
  }
  useLayoutEffect(()=>{
   if(disabled)close()
  },[disabled])
  useLayoutEffect(()=>{
   if(!open)return
   const menu=box.current,anchor=button.current
   menu.popover='manual'
   menu.showPopover()
   const position=()=>{
    const r=anchor.getBoundingClientRect()
    const top=r.top-8-menu.offsetHeight,bottom=r.bottom+8
    const below=bottom+menu.offsetHeight<=innerHeight-12
    menu.style.left=Math.max(12,Math.min(r.left,innerWidth-12-menu.offsetWidth))+'px'
    menu.style.top=(below?bottom:Math.max(12,top))+'px'
    menu.dataset.side=below?'below':'above'
   }
   position()
   menu.focus({preventScroll:true})
   const outside=e=>{if(!menu.contains(e.target)&&!anchor.contains(e.target))close()}
   let delta=0,last=0
   const wheel=e=>{
    if(e.ctrlKey||e.deltaY===0)return
    e.preventDefault()
    if(e.timeStamp-last>160||delta*e.deltaY<0)delta=0
    delta+=e.deltaY*(e.deltaMode===1?20:e.deltaMode===2?80:1)
    last=e.timeStamp
    if(Math.abs(delta)<30)return
    const direction=Math.sign(delta)
    delta=0
    move(i=>i===null?null:limit(i+direction,values))
   }
   document.addEventListener('pointerdown',outside,true)
   document.addEventListener('focusin',outside,true)
   menu.addEventListener('wheel',wheel,{passive:false})
   anchor.addEventListener('wheel',wheel,{passive:false})
   window.addEventListener('resize',position)
   window.addEventListener('scroll',position,true)
   return ()=>{
    document.removeEventListener('pointerdown',outside,true)
    document.removeEventListener('focusin',outside,true)
    menu.removeEventListener('wheel',wheel)
    anchor.removeEventListener('wheel',wheel)
    window.removeEventListener('resize',position)
    window.removeEventListener('scroll',position,true)
    if(menu.matches(':popover-open'))menu.hidePopover()
   }
  },[open])
  return <>
   <button type="button" ref={button} data-testid={test} data-value={String(value)} className="cp-option"
     aria-haspopup="listbox" aria-expanded={open} aria-controls={open?test+'-list':undefined}
     disabled={disabled} onKeyDown={keys} title={label+' · '+display(kind,value)}
     aria-label={label+'，'+display(kind,value)} onClick={()=>open?close(true):move(selected)}>
    <svg className="cp-meter" aria-hidden="true" viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.6" strokeLinecap="round">
     {kind==='effort'?<path d="M4 15v-3m4 3V9m4 6V6m4 9V3"/>:<><circle cx="10" cy="10" r="7.4" opacity=".35"/><path d="M10 2.6a7.4 7.4 0 0 1 6.4 11.1M10 10l3.4-2.5"/></>}
    </svg>
    {display(kind,value)}<Icon n="down"/>
   </button>
   {open&&<div ref={box} className="cp-menu" data-crystal="picker" role="listbox" tabIndex={-1} id={test+'-list'}
     aria-label={label} aria-activedescendant={test+'-item-'+index} aria-describedby={test+'-note'}
     onKeyDown={keys} onPointerCancel={()=>{drag.current=null}}>
    <div className="cp-caption" aria-hidden="true">{label}</div>
    {values.map((k,i)=><div key={k} id={test+'-item-'+i} role="option" data-current={i===index} data-testid={test+'-'+k}
     aria-selected={i===selected} onClick={()=>commit(i)}
     onPointerDown={e=>{
      if(e.button!==0||!e.isPrimary)return
      drag.current={y:e.clientY,i,step:e.currentTarget.offsetHeight}
      e.currentTarget.setPointerCapture(e.pointerId)
      move(i)
     }}
     onPointerMove={e=>{
      const d=drag.current
      if(!d){if(e.pointerType==='mouse'&&e.movementY)move(i);return}
      if(!e.currentTarget.hasPointerCapture(e.pointerId))return
      move(limit(d.i+Math.round((e.clientY-d.y)/d.step),values))
     }}
     onPointerUp={e=>{
      const d=drag.current
      if(!d)return
      drag.current=null
      e.currentTarget.releasePointerCapture(e.pointerId)
      const pick=limit(d.i+Math.round((e.clientY-d.y)/d.step),values)
      if(pick!==d.i)commit(pick)
     }}>
      <b>{display(kind,k)}</b><small>{kind==='effort'?k:(k*1000).toLocaleString('en-US')+' tokens'}</small>
      {i===selected&&<Icon n="check"/>}
    </div>)}
    <div id={test+'-note'} className="cp-note">{detail}</div>
   </div>}
  </>
 }
 return function Composer({p,home=false,inline=false}){
  const c=p.channel,policy=p.composer
  const detached=c.workerKind==='branch'
  const missing=!detached&&!c.local&&!c.keyId
  const model=c.workerKind==='antigravity'?c.source:c.model||c.siteName||'选择模型'
  const summary=[p.source,missing?'待配密钥':''].filter(Boolean).join(' · ')
  return <div className="cp-controls" data-inline={inline} role="group" aria-label="模型与参数">
   {!inline&&<button type="button" id={home?'channel':undefined} data-testid="pt-channel-selector" className="cp-model"
     aria-expanded={p.expanded} aria-haspopup="dialog" aria-label={'选择执行通道，'+summary} title={summary}
     disabled={p.disabled} onClick={e=>p.toggleChannel(e.currentTarget)}>
    {detached?<Icon n="plug"/>:<BrandMark name={c.source} id={c.agentId||(c.local?c.workerKind:'')} model={c.model} size={17}/>}
    <span className="cp-name">{model}</span>{missing&&<em title="待配密钥">待配置</em>}<Icon n="down"/>
   </button>}
   {detached?null:policy.managed?<div className="cp-managed" title="此通道只接收本轮输入，推理和上下文由本机智能体管理">由 CLI 管理</div>:
    <React.Fragment key={policy.key}>
     <Picker kind="effort" values={policy.efforts} value={p.effort} onPick={p.setEffort} disabled={p.disabled} inline={inline}/>
     <Picker kind="budget" values={policy.budgets} value={p.budget} onPick={p.setBudget} disabled={p.disabled} inline={inline}/>
    </React.Fragment>}
  </div>
 }
}
