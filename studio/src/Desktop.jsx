'use strict'
// Factories take the existing renderer's React instance. Never load another root.
const {clampPane,stepPane,motionAllowed}=require('./desktop-behavior.cjs')
const material=require('./material.cjs')
if(typeof window!=='undefined'&&typeof matchMedia==='function'){
 require('./qyin/core.js')
 require('./qyin/tabs.js')
 material.start()
 require('./scene.cjs').mount()
}
const registry=new WeakMap()
const moving=new WeakMap()
const ease='cubic-bezier(.2,.72,.22,1)'
function canMove(el) {
 return motionAllowed({ready:el?.isConnected,system:matchMedia('(prefers-reduced-motion: reduce)').matches,app:el?.closest('[data-reduced=yes]')})
}
function settle(el,from,ms=180) {
 if(!el)return
 moving.get(el)?.cancel()
 if(!canMove(el))return
 const animation=el.animate([from,{transform:'none',opacity:1}],{duration:ms,easing:ease})
 moving.set(el,animation)
}
const symbols={
 activity:'M2 12h5l3-8 4 16 3-8h5',
 home:'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18M9 9v11',
 compass:'M20.5 11.6a8.5 8.5 0 0 1-8.5 8.2c-1 0-2-.13-2.9-.37L4 21l.93-4.6a8 8 0 0 1-1.43-4.8 8.5 8.5 0 0 1 17 0ZM8.1 11.8h.1m3.75 0h.1m3.75 0h.1',
 ship:'M3 14l9-3.6 9 3.6-2 4M3 14l2 4M6 12.5V7h12v5.5M10 7V4h4v3M12 11v6M2.5 20Q5 18 7.3 20T12 20q2.4-2 4.8 0t4.7 0',
 pulse:'M3 8h17l-4-4M21 16H4l4 4',
 side:'M3 6q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2zM9 4v16',
 inspect:'M3 6q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2zM15 4v16',
 small:'m9 6 6 6-6 6',down:'m6 9 6 6 6-6',
 folder:'M3 7a2 2 0 0 1 2-2h5l2 2h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 10h18',
 search:'M17 10a6.8 6.8 0 1 1-13.6 0A6.8 6.8 0 0 1 17 10Zm-2 5 5.6 5.6',
 history:'M3 5v5h5M3.6 9A8.5 8.5 0 1 1 5 17m7-10v5l3 2',
 grid:'M4 5q0-1 1-1h4q1 0 1 1v4q0 1-1 1H5q-1 0-1-1ZM14 5q0-1 1-1h4q1 0 1 1v4q0 1-1 1h-4q-1 0-1-1ZM4 15q0-1 1-1h4q1 0 1 1v4q0 1-1 1H5q-1 0-1-1ZM14 15q0-1 1-1h4q1 0 1 1v4q0 1-1 1h-4q-1 0-1-1Z',
 check:'M4 12l5 5L20 6',
 picture:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 16l5-5 5 5 3-3 5 5M16 7a1.5 1.5 0 1 0 .01 3A1.5 1.5 0 1 0 16 7Z',
 plus:'M5 12h14M12 5v14',
 notes:'M14 3H6a2 2 0 0 0-2 2v14q0 2 2 2h12q2 0 2-2V9zM14 3v6h6M8 13h8M8 17h5',
 group:'M15.5 20v-1a5 5 0 0 0-5-5h-3a5 5 0 0 0-5 5v1M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4.3a3.4 3.4 0 0 1 0 6.4M17 14q4.5.8 4.5 5.8',
 box:'m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5m-9 5v9M7.5 5.5l9 5',
}
exports.glyphs=function(React,paths={},fallback=null,plain=''){
 return function Glyph({n}){
  const path=symbols[n]||paths[n]
  if(!path&&fallback)return React.createElement(fallback,{n})
  const icon=<svg aria-hidden="true" className={plain||undefined} viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>
  return plain?icon:<i data-icon={n} aria-hidden="true">{icon}</i>
 }
}
exports.kit=function kit(React){
 if(registry.has(React))return registry.get(React)
 const {useRef,useState,useLayoutEffect}=React
 function Seal(){
  return <svg className="dt-seal" viewBox="0 0 32 32" aria-hidden="true" fill="none">
   <rect x="1" y="1" width="30" height="30" rx="8" fill="currentColor"/>
   <path d="M16 5.2 5.8 19H16zM18 9.1V19h7.4z" fill="white"/>
   <path d="M5.2 21q5 1.2 10.7.4T27 21l-3.8 4.2H9.5Z" fill="white"/>
  </svg>
 }
 function Button({kind='quiet',className='',children,type='button',...attrs}){
  return <button type={type} className={className} data-control={kind} {...attrs}>{children}</button>
 }
 function Toolbar({className='',children,...props}){
  return <header className={className} data-control="toolbar" data-crystal="toolbar" {...props}>{children}</header>
 }
 function WorkActions({p,Icon,access,openCommand,hudOpen,showHud,studio=false,editing=false}){
  const route=require('./features/workbench/fleet-route.cjs')
  const task=!editing&&(studio||p.route==='cockpit')&&route.attention(p.workspaceSlot,p.repo)
  const prefix=studio?'studio-':'br-'
  const pending=p.ready&&Number.isSafeInteger(p.pending)&&p.pending>=0?p.pending:null
  const approval=pending?'待审批 '+pending:'审批'
  return <div className="sk-commands" role="group" aria-label="工作台操作">
   {!editing&&<>
    {task&&<button data-testid="project-attention" className="sk-attention" aria-label={task.title} title={task.title}
     onClick={()=>{route.request(p.workspaceSlot,true,task.pins);p.navigate('ops')}}><Icon n="ship"/><span>{task.demo?'示例 · ':''}{task.label}</span></button>}
    {access.button}
    <button data-testid="agent-hud-open" aria-haspopup="dialog" aria-expanded={!!hudOpen} onClick={showHud} title="查看项目接力、智能体状态、额度和请求" aria-label="Agent HUD">
     <Icon n="activity"/><span>Agent HUD</span></button>
    <button className={studio?'ps-search':''} data-testid={prefix+'command'} onClick={openCommand} aria-label="快速操作" aria-keyshortcuts="Control+k" aria-haspopup="dialog" title="快速操作 · Ctrl K">
     <Icon n="search"/><span>快速操作</span><kbd>Ctrl K</kbd></button>
   </>}
   {!studio&&p.streaming&&p.route!=='cockpit'&&<button onClick={p.cockpit} aria-label="返回正在回复的会话" title="返回正在回复的会话"><Icon n="compass"/><span>正在回复</span></button>}
   <button className={studio?'ps-ready':''} data-testid={prefix+'approvals'} data-ready={p.ready?'yes':'no'} onClick={p.approvals}
    data-pending={!!pending} aria-label={approval} title={pending===null?'查看审批队列':pending?'有 '+pending+' 项待审批，点击查看':'暂无待审批事项，点击查看记录'}>
    <Icon n="shield"/><span>{pending?'待审批':'审批'}</span>{!!pending&&<b className="sk-count">{pending}</b>}</button>
   <button className={studio?'ps-icon':''} data-testid={prefix+'theme'} aria-label="切换主题" title={p.night?'切换浅色':'切换深色'} aria-pressed={!!p.night} onClick={p.toggleTheme}>
    <Icon n={p.night?'sun':'moon'}/></button>
  </div>
 }
 function Segmented({name,options,value,change,id,disabled,className='',buttonClass='',format=String}){
  const i=Math.max(0,options.findIndex(([k])=>k===value))
  const control=useRef(null)
  React.useEffect(()=>material.bind(control.current),[])
  useLayoutEffect(()=>{window.QyinGlass?.get(control.current)?.refresh()},[i,disabled,options.length])
  return <div ref={control} onKeyDown={material.keyboard} id={id} role="group" aria-label={name} className={'dt-segment '+className} data-control="segmented" style={{'--slots':options.length,'--idx':i}}>
    {options.map(([k,text])=><Button className={buttonClass} kind="choice" key={k} data-testid={format(k)} aria-pressed={k===value} disabled={disabled} onClick={()=>change(k)}>{text}</Button>)}
  </div>
 }
 function Disclosure({id,label,children,Icon,extra}){
  const [open,toggle]=useState(true),ref=useRef(),before=useRef()
  function flip(){
   const root=ref.current.parentElement
   before.current=Array.from(root.querySelectorAll('.wk-fold')).map(el=>[el,el.getBoundingClientRect().top])
   toggle(v=>!v)
  }
  useLayoutEffect(()=>{
   if(!before.current)return
   const next=before.current.map(([el,y])=>[el,y-el.getBoundingClientRect().top+new DOMMatrix(getComputedStyle(el).transform).m42])
   before.current=null
   for(const [el,delta] of next)if(delta)settle(el,{transform:'translateY('+delta+'px)'},200)
   if(open)settle(ref.current.lastElementChild,{transform:'translateY(-3px)',opacity:.15},150)
  },[open])
  return <section ref={ref} className="wk-fold" data-control="disclosure">
    <div className="br-subhead"><Button data-testid={'fold-'+id} aria-expanded={open} aria-controls={'wk-'+id} onClick={flip}><strong>{label}</strong><Icon n="down"/></Button>{extra}</div>
    <div id={'wk-'+id} hidden={!open}>{children}</div>
  </section>
 }
 function Divider({size,commit,variable,label,className,end=false,min=240,max=420,defaultSize=320}){
  const state=useRef(null),options={min,max,defaultSize,end}
  const stop=(ev,cancel=false)=>{
   const s=state.current
   if(!s||s.pointer!==ev.pointerId)return
   state.current=null
   if(s.frame)cancelAnimationFrame(s.frame)
   const n=cancel?size:clampPane(size+(ev.clientX-s.x)*(end?-1:1),options)
   s.grip.style.removeProperty('transform')
   delete s.parent.dataset.resizing
   if(!cancel&&n!==size)commit(n)
  }
  useLayoutEffect(()=>()=>{const s=state.current;if(s){cancelAnimationFrame(s.frame);s.grip.style.removeProperty('transform');delete s.parent.dataset.resizing;state.current=null}},[])
  return <div role="separator" className={className} data-control="divider" tabIndex={0} aria-label={label} aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={size}
   onKeyDown={e=>{const v=stepPane(e.key,size,options);if(v!==null){e.preventDefault();commit(v)}}}
   onDoubleClick={()=>commit(defaultSize)}
   onPointerDown={e=>{
    if(e.button!==0||state.current)return
    e.currentTarget.setPointerCapture(e.pointerId)
    const parent=e.currentTarget.parentElement
    parent.dataset.resizing='true'
    state.current={parent,grip:e.currentTarget,x:e.clientX,pointer:e.pointerId,frame:0}
   }}
   onPointerMove={e=>{
    const s=state.current
    if(!s||s.pointer!==e.pointerId)return
    s.n=clampPane(size+(e.clientX-s.x)*(end?-1:1),options)
    if(!s.frame)s.frame=requestAnimationFrame(()=>{s.frame=0;s.grip.style.transform='translate3d('+((s.n-size)*(end?-1:1))+'px,0,0)'})
   }}
   onPointerUp={e=>stop(e)} onPointerCancel={e=>stop(e,true)} onLostPointerCapture={e=>stop(e,true)}/>
 }
 function useRail(ref,route,folded){
  const before=useRef(null)
  const measure=()=>{
   const rail=ref.current,container=rail.closest('.br')
   const nodes=[...rail.querySelectorAll('button [data-icon]'),container.nextElementSibling?.querySelector('#compose .paper'),container.querySelector('.br-column .br-heading,.tx-list,.bc-table,.ah-main .ah-title')].filter(Boolean)
   before.current=nodes.map(el=>[el,el.getBoundingClientRect().left])
  }
  useLayoutEffect(()=>{
   if(!before.current)return
   const pairs=before.current.map(([el,x])=>{
    const m=new DOMMatrix(getComputedStyle(el).transform)
    return [el,x-el.getBoundingClientRect().left+m.m41]
   })
   for(const [el,x] of pairs)if(x)settle(el,{transform:'translateX('+Math.sign(x)*Math.min(18,Math.abs(x))+'px)',opacity:.73},170)
   before.current=null
  },[folded])
  // Wait for layout to settle before tracking the active destination.
  // Reading geometry from an unmount callback forced style and layout
  // while React was part-way through replacing the document.
  React.useEffect(()=>{
   const rail=ref.current,doc=rail.ownerDocument
   const mark=rail.querySelector('[aria-current="page"] [data-cursor]')
   if(!mark)return
   const id=requestAnimationFrame(()=>{
    if(!mark.isConnected)return
    const y=mark.offsetParent.offsetTop-rail.scrollTop,prev=cursor.get(doc)
    if(prev&&prev.folded===folded&&prev.route!==route){
     const dy=prev.y-y
     if(dy)settle(mark,{transform:'translateY('+Math.sign(dy)*Math.min(52,Math.abs(dy))+'px)',opacity:.45},160)
    }
    cursor.set(doc,{route,folded,y})
   })
   return ()=>cancelAnimationFrame(id)
  },[route,folded])
  return measure
 }
 function useEntry(ref,which){
  useLayoutEffect(()=>{
   const node=ref.current
   if(!node)return
   const value=getComputedStyle(node)
   const m=new DOMMatrix(value.transform)
   settle(node,{opacity:Math.min(.85,Number(value.opacity)),transform:'translateY('+(m.m42||4)+'px)'})
  },[which])
 }
 const items={Seal,Button,Toolbar,WorkActions,Segmented,Disclosure,Divider,useRail,useEntry}
 registry.set(React,items)
 return items
}
const cursor=new WeakMap()
