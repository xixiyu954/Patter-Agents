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
 function Journal({data,m,nodes,onPick,range,load}){
  const local=React.useMemo(()=>new Set(m.data.events.map(e=>e.Id)),[m.data.events])
  const [query,search]=useState(''),[filter,choose]=useState('all'),[count,more]=useState(10)
  const rows=React.useMemo(()=>require('./features/workbench/review942.cjs').journal(data,query,filter).filter(e=>!range||e.at!==null&&e.at>=range[0]&&e.at<=range[1]),[data,query,filter,range])
  const visible=new Set(nodes.map(n=>n.Id))
  return <div className="rw-journal" {...tid('journal')}>
   <div className="rw-line"><b>项目时间线 · {rows.length}</b><small>{range?'当前选区 · 不含未知时间':'跨任务记录 · 新到旧'}</small></div>
   <div className="rw-journal-filters">
    <input type="search" {...tid('journal-search')} value={query} maxLength={160} aria-label="筛选项目事件" placeholder="搜索任务、负责人、摘要或版本" onChange={e=>{search(e.target.value);more(10)}}/>
    <select aria-label="事件类型" {...tid('journal-kind')} value={filter} onChange={e=>{choose(e.target.value);more(10)}}>
     {Object.entries({all:'全部事件',task:'任务与状态',snapshot:'快照',approval:'接力审批',handoff:'交接',evidence:'抽查',message:'传话'}).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select>
   </div>
   {!rows.length&&<small>没有匹配的项目事件。可修改筛选或重置时间范围。</small>}
   <ol>{rows.slice(0,count).map((e,i)=><li key={e.id} data-group={e.group}>
    <div className="rw-line"><strong>{e.label}　{e.who}</strong><small>{e.at===null?'时间未知':new Date(e.at).toLocaleString('zh-CN')}</small></div>
    <div className="rw-actions">
     {e.node&&(visible.has(e.node)?<Btn id={'journal-node-'+i} onClick={()=>onPick(e.node,local.has(e.id)?new Set([e.id]):null)}>{e.node} · 查看节点</Btn>:<small>{e.node}</small>)}
     {e.sha&&<Btn id={'journal-snap-'+i} onClick={()=>{m.move('history');m.run('snapshot',{sha:e.sha})}}>查看快照 {e.sha.slice(0,10)}</Btn>}
     {e.title&&<small>{e.title}</small>}
    </div>
    {e.text&&<p>{e.text}</p>}
   </li>)}</ol>
   {rows.length>count&&<Btn id="journal-more" onClick={()=>more(count+20)}>继续查看 · 余 {rows.length-count} 条</Btn>}
   {data.eventCount>data.events.length&&<Btn id="journal-older" disabled={m.busy} onClick={load}>载入更早记录 · 已查 {data.events.length} / {data.eventCount}</Btn>}
   <small>来自项目日志与快照索引 · 交接与对应快照合并显示。仅记录本地接力审批。</small>
  </div>
 }
 return function Timeline({data:project,nodes,onPick,selected,m}){
  const [older,extend]=useState([])
  const data=React.useMemo(()=>older.length?{...project,events:[...project.events,...older]}:project,[older,project])
  const load=async()=>{
   const result=await m.inspect('journal',{offset:data.events.length})
   if(result?.rows.length&&result.total===data.eventCount)extend([...older,...result.rows])
  }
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
  if(!model.total)return <Journal {...{data,m,nodes,onPick,range,load}}/>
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
   <Journal {...{data,m,nodes,onPick,range,load}}/>
  </section>
 }
}
