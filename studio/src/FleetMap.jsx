'use strict'
const {layout,connector}=require('./features/workbench/route-map.cjs')
const tid=id=>({'data-testid':'fleet-map-'+id})
const clamp=n=>Math.min(1.4,Math.max(.65,n))
const title=r=>r.worker?.title||r.node?.Title||r.key
const detail=r=>r.node?.Blocker||r.node?.Summary||r.node?.NextSteps?.join('\n')||r.worker?.branchName||''
module.exports=function createMap(React,{Icon,Mark,HudIcon}){
 const {useMemo,useRef,useLayoutEffect,useState}=React
 return function FleetMap({m,p,openMail,inspect,choose,leave,pin,setPin}){
  const frame=useRef(null),drag=useRef(null)
  const [zoom,scale]=useState(0),[width,resize]=useState(0)
  const graph=useMemo(()=>layout(m.data,p.sessions),[m.data,p.sessions])
  const {nodes,edges,lanes,w,h}=graph
  const current=nodes.find(n=>n.active)
  const selected=nodes.find(n=>n.key===(pin||m.selected))||current||nodes[0]
  const ratio=zoom||Math.max(.85,Math.min(1,(width-12)/(graph.width||1)))
  const urgent=nodes.filter(n=>n.worker?['bad','warn'].includes(n.tone):n.actionable)
  const messages=nodes.filter(n=>n.pending)
  const next=urgent[(urgent.indexOf(selected)+1)%urgent.length]
  const nextMail=messages[(messages.indexOf(selected)+1)%messages.length]
  useLayoutEffect(()=>{
   const el=frame.current
   if(!el)return
   const r=new ResizeObserver(()=>resize(el.clientWidth))
   resize(el.clientWidth);r.observe(el)
   return ()=>r.disconnect()
  },[])
  function center(n=selected){
   const el=frame.current
   if(!n||!el)return
   el.scrollTo({left:Math.max(0,(n.x+w/2)*ratio-el.clientWidth/2),top:Math.max(0,(n.y+h/2)*ratio-el.clientHeight/2)})
  }
  useLayoutEffect(()=>{center()},[selected?.key,selected?.x,selected?.y,ratio,width])
  useLayoutEffect(()=>{
   const el=frame.current,scroller=el?.closest('.hud-body')
   if(!scroller||scroller.clientHeight>610)return
   const handle=requestAnimationFrame(()=>{
    const nav=scroller.querySelector('.rw-nav')
    const toolbar=el.previousElementSibling
    const top=toolbar.getBoundingClientRect().top-scroller.getBoundingClientRect().top
    scroller.scrollTop+=top-(nav?.offsetHeight||0)-22
   })
   return ()=>cancelAnimationFrame(handle)
  },[])
  function focus(n){
   if(!n)return
   setPin(n.node?'':n.key)
   if(n.node&&m.selected!==n.key)m.select(n.key)
   center(n)
  }
  function keyDown(e,n){
   if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return
   const i=nodes.indexOf(n),out=edges.find(edge=>edge.from===n),up=edges.find(edge=>edge.to===n)
   const dest={Home:nodes[0],End:nodes.at(-1),ArrowUp:nodes[i-1],ArrowDown:nodes[i+1],
    ArrowLeft:up?.from,ArrowRight:out?.to}[e.key]
   if(!dest||!nodes.includes(dest))return
   e.preventDefault();e.stopPropagation()
   frame.current.querySelectorAll('.ft-vertex')[nodes.indexOf(dest)]?.focus({preventScroll:true})
   focus(dest)
  }
  function pan(e){
   if(e.button!==0||e.pointerType==='touch'||e.target.closest('button'))return
   const el=e.currentTarget
   drag.current={pointer:e.pointerId,x:e.clientX+el.scrollLeft,y:e.clientY+el.scrollTop}
   el.setPointerCapture(e.pointerId)
   el.dataset.drag='true'
  }
  function motion(e){
   const d=drag.current
   if(d?.pointer===e.pointerId)e.currentTarget.scrollTo(d.x-e.clientX,d.y-e.clientY)
  }
  function stop(e){
   if(drag.current?.pointer===e.pointerId){
    drag.current=null
    delete e.currentTarget.dataset.drag
   }
  }
  if(!selected)return <button type="button" onClick={leave}>返回任务</button>
  const id=n=>n.worker?'worker-'+n.worker.workerId:n.node.Id
  const action=n=>n.worker?choose(n.session,n.worker,'output',true):inspect(n.key)
  const incoming=edges.filter(e=>e.to===selected)
  return <section className="ft-map" {...tid('view')} aria-label="任务关系图">
   <div className="ft-mapbar">
    <strong>任务关系图</strong><small>{nodes.length} 项 · {edges.length} 条连线</small>
    <div className="ft-maptools">
     {!!next&&<button type="button" {...tid('next')} title="依次定位本项目需要处理的任务" onClick={()=>focus(next)}>定位待办 · {urgent.length}</button>}
     {!!nextMail&&<button type="button" {...tid('next-mail')} title="依次定位留有待处理传话的节点" onClick={()=>focus(nextMail)}>传话来源 · {messages.length}</button>}
     {current&&<button type="button" {...tid('current')} onClick={()=>{setPin('');m.select('');center(current)}}>当前</button>}
     <button type="button" {...tid('minus')} aria-label="缩小任务图" disabled={ratio<=.65} onClick={()=>scale(clamp(ratio-.15))}>−</button>
     <button type="button" {...tid('fit')} title="恢复自动缩放，长路径可平移" onClick={()=>{scale(0);center()}}>{Math.round(100*ratio)}%</button>
     <button type="button" {...tid('plus')} aria-label="放大任务图" disabled={ratio>=1.4} onClick={()=>scale(clamp(ratio+.15))}>＋</button>
     <button type="button" {...tid('close')} aria-label="关闭任务图" onClick={leave}><Icon n="close"/></button>
    </div>
   </div>
   {(m.watchError||p.fleetStale)&&<small role="status" className="rw-reason">{m.watchError?'项目接力':'成员任务'}同步中断，图中保留上次记录。</small>}
   <div className="ft-mapview" ref={frame} onPointerDown={pan} onPointerMove={motion} onLostPointerCapture={stop}
     onPointerCancel={stop} onPointerUp={stop} {...tid('viewport')}>
    <div className="ft-mapbox" style={{width:Math.ceil(graph.width*ratio),height:Math.ceil(graph.height*ratio)}}>
     <div className="ft-plane" style={{width:graph.width,height:graph.height,transform:'scale('+ratio+')'}}>
      {lanes.map(l=><div key={l.start} className="ft-lane" style={{top:l.start}}><b>{l.title}</b><span>{l.size} 项</span></div>)}
      <svg width={graph.width} height={graph.height} aria-hidden="true">
       {edges.map((e,i)=><path key={i} data-type={e.blocked?'blocked':e.route?'route':'normal'} data-near={e.from===selected||e.to===selected} d={connector(e)}/>)}
      </svg>
      {nodes.map(n=><button type="button" key={n.key} {...tid(id(n))} aria-pressed={selected===n} aria-current={n.active?'step':undefined}
       title={[title(n),detail(n)].filter(Boolean).join(' · ')} className="ft-vertex" data-tone={n.tone} data-live={n.active}
       style={{left:n.x,top:n.y,width:w,height:h}} onKeyDown={e=>keyDown(e,n)} onClick={()=>focus(n)} onDoubleClick={()=>action(n)}>
       <span>{n.node?<Mark id={n.node.Agent.toLowerCase().replace(' ','-')} name={n.node.Agent} size={19}/>:<Icon n="split"/>}
        <strong>{n.node?.Agent||p.engine(n.worker.engine)}</strong><em>{n.label}</em></span>
       <b>{n.node?detail(n)||title(n):title(n)}</b>
       <small>{n.cycle?'依赖待核对':n.missing.length?'上游未载入':n.node?(n.active?'当前 · ':'')+n.node.Id:n.worker.branchName||n.worker.taskId}
        {n.pending>0&&<i><HudIcon n="message"/>{n.pending}</i>}
        {n.node&&<span>{n.node.Progress}%</span>}</small>
       {n.node&&<u style={{width:n.node.Progress+'%'}}/>}
      </button>)}
     </div>
    </div>
   </div>
   <div className="ft-readout" data-tone={selected.tone} {...tid('detail')} aria-live="polite">
    <div className="rw-line"><b>{selected.node?.Id||'成员任务'} · {title(selected)}</b><em>{selected.label}</em></div>
    {detail(selected)&&<p>{detail(selected)}</p>}
    <div className="rw-actions">
     {incoming.map(e=><button type="button" key={e.from.key} onClick={()=>focus(e.from)} title={title(e.from)}>
      {e.blocked?'等待':'上游'} · {e.from.node?.Id||title(e.from)}</button>)}
     {selected.missing.length>0&&<small>未载入上游 · {selected.missing.join('、')}</small>}
     {selected.cycle&&<small>前置关系疑似循环，请核对依赖</small>}
     {selected.pending>0&&<button type="button" {...tid('mail')} onClick={()=>openMail(selected.key)}>待处理传话 · {selected.pending}</button>}
     {selected.active&&(m.working||m.review||m.queued)&&<button type="button" {...tid('handoff')} onClick={()=>m.move('handoff')}>
      {m.review?'审核接力包':m.queued?'查看接力包':m.blocked?'带着卡点交接':'准备接力'}</button>}
     <button type="button" className="pp-main" {...tid('inspect')} onClick={()=>action(selected)}>{selected.worker?'打开成员任务':'查看节点记录'}</button>
    </div>
   </div>
   <small className="ft-mapkey">蓝线为当前接力路径，虚线表示等待前置。拖动空白处平移，双击节点打开记录。</small>
   {m.data.count>m.data.nodes.length&&<small>图中载入最近 {m.data.nodes.length} / {m.data.count} 个接力节点。</small>}
  </section>
 }
}
