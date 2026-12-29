'use strict'
const {tracks,brush}=require('./features/workbench/timeline.cjs')
const {captions}=require('./features/workbench/desk.cjs')
const pad=n=>String(n).padStart(2,'0')
function stamp(t,ms=false){
 const d=new Date(t)
 return (d.getMonth()+1)+'/'+d.getDate()+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':')+(ms?'.'+String(d.getMilliseconds()).padStart(3,'0'):'')
}
const color=e=>['blocked','check_failed'].includes(e.Kind)?'blocked':['check_passed','resolved','confirmed'].includes(e.Kind)?'checked':e.Kind.startsWith('message')?'message':'other'
module.exports=function timeline(React,{tid,Btn,Mark}){
 const {useState,useRef,useLayoutEffect}=React
 return function Timeline({data,nodes,onPick,selected}){
  const [range,zoom]=useState(null),[width,resize]=useState(480),[hint,say]=useState(''),[drag,setDrag]=useState(null)
  const bar=useRef(null)
  const model=tracks(nodes,data.events||[],range,width)
  const [a,b]=model.range
  const fine=b-a<10000
  const at=x=>stamp(Math.round(a+(b-a)*x),fine)
  useLayoutEffect(()=>{
   if(!bar.current)return
   const observer=new ResizeObserver(entries=>resize(Math.floor(entries[0].contentRect.width)))
   observer.observe(bar.current)
   return ()=>observer.disconnect()
  },[!!model.total])
  if(!model.total)return <small>这些节点还没有可定位时间的事件。</small>
  const reset=()=>{zoom(null);setDrag(null);say('');onPick('')}
  function x(e){
   const r=bar.current.getBoundingClientRect()
   return Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width)))
  }
  function finish(e){
   if(!drag)return
   setDrag(null)
   const last=x(e)
   if(Math.abs(drag.start-last)*width<8)return
   const next=brush(model.range,drag.start,last)
   if(next){zoom(next);say('');onPick('')}
  }
  return <section className="rw-time" {...tid('timeline')}>
   <div className="rw-line"><span className="rw-key"><span>接力记录</span><span>传话</span><span>核验与确认</span><span>阻塞</span></span>
    <span className="rw-actions"><small>{model.count} / {model.total} 条</small><Btn id="reset-time" disabled={!range} onClick={reset}>重置范围</Btn></span></div>
   <div className="rw-axis-head">
    <small>节点 · 负责人</small>
    <div ref={bar} className="rw-ruler" {...tid('ruler')} onDoubleClick={reset}
     onPointerDown={e=>{if(e.button!==0||!e.isPrimary)return;e.currentTarget.setPointerCapture(e.pointerId);setDrag({start:x(e),end:x(e)})}}
     onPointerMove={e=>{if(drag)setDrag({...drag,end:x(e)})}} onPointerUp={finish}
     onPointerCancel={()=>setDrag(null)}>
     <small>{at(0)}</small>{width>510&&<small>{at(.5)}</small>}<small>{at(1)}</small>
     {drag&&<i style={{left:Math.min(drag.start,drag.end)*100+'%',width:Math.abs(drag.end-drag.start)*100+'%'}}/>}
    </div>
   </div>
   <div className="rw-axis-rows">
    {model.rows.map(({node:n,groups})=><div className="rw-axis-row" key={n.Id} data-active={n.Id===selected}>
     <button type="button" className="rw-axis-name" onClick={()=>onPick(n.Id)} aria-label={'查看 '+n.Id+' '+n.Agent+' 全部记录'} title={n.Title}>
      <Mark agent={n.Agent} size={18}/><span><b>{n.Agent}</b><small>{n.ParentId?n.ParentId+' → ':''}{n.Id}</small></span>
     </button>
     <div className="rw-track">
      {groups.map(({percent,events})=>{
       const event=events.find(e=>color(e)==='blocked')||events.at(-1)
       const label=n.Id+' · '+stamp(Date.parse(events[0].At),fine)+' · '+events.slice(0,4).map(e=>captions[e.Kind]||'记录').join('、')+(events.length>4?' 等 '+events.length+' 条':'')
       return <button type="button" className="rw-point" key={event.Id} style={{left:percent+'%'}}
        data-mark={color(event)} aria-label={label} onFocus={()=>say(label)} onBlur={()=>say('')}
        onPointerEnter={()=>say(label)} onPointerLeave={()=>say('')}
        onClick={()=>onPick(n.Id,new Set(events.map(e=>e.Id)))}>
        <i>{events.length>1?events.length:''}</i>
       </button>
      })}
     </div>
    </div>)}
   </div>
   {!model.count&&<small>这个时间段内没有事件。请重置后重新选择。</small>}
   <small className="rw-hint">{drag?at(Math.min(drag.start,drag.end))+' — '+at(Math.max(drag.start,drag.end)):hint||'拖选上方时间刻度放大，双击恢复。点击事件查看原记录，空白时段表示没有记录。'}</small>
   {data.eventCount>data.events.length&&<small>范围限于项目最近 {data.events.length} 条记录。</small>}
  </section>
 }
}
