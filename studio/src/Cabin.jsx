'use strict'
const {waiting,routeRows,chart,jobStatus,continuation,batchPlan,sections}=require('./cabin-model.cjs')
const {scanText,locate,historyRows,currentIncident,actionable}=require('./workspace-model.cjs')
const test=id=>({'data-testid':'tx-'+id})
const fmt=n=>Number(n||0).toLocaleString('zh-CN')
const cash=n=>Number.isFinite(n)?'$'+n.toFixed(2):'未提供额度'
const stamp=n=>new Date(n).toLocaleTimeString('zh-CN',{hour12:false})
const when=n=>new Date(n).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})+' '+stamp(n)
const active=r=>r?.state==='waiting'||r?.state==='stream'
const names={routes:'通道',usage:'用量',history:'输出记录'}
const icons={
 edit:'M4 16 16 4l4 4L8 20H4zM14 6l4 4',split:'M5 4v13l-3-3m3 3 3-3M5 8h10a3 3 0 0 1 3 3v8m-3-3 3 3 3-3',
 tune:'M3 6h4m4 0h10M3 18h10m4 0h4M7 4h4v4H7zM13 16h4v4h-4z',
 radar:'M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12l8-8m-3 1 1-3h4v4l-3 1',
 pulse:'M2 12h5l3-8 4 16 3-8h5',
 archive:'M4 3h16v18H4zM8 8h8m-8 4h8m-8 4h5',star:'M12 3l2.9 5.8 6.5.9-4.7 4.6 1.1 6.5-5.8-3-5.8 3 1.1-6.5-4.7-4.6 6.5-.9Z',
 right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',key:'M13 14a6 6 0 1 0-3-3l-7 7v3h4v-3h3zM17 7h.2',
 transfer:'M3 7h17l-4-4m5 14H4l4 4',refresh:'M19 3v6h-6M19 9a8 8 0 1 0 0 7',
 copy:'M8 8h12v13H8zM4 16V3h12',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
 plug:'M8 2v6m8-6v6M5 8h14v3a7 7 0 0 1-14 0zM12 18v4',
 close:'M5 5l14 14M5 19 19 5',clock:'M12 3a9 9 0 1 0 .1 0M12 7v5l3 2',
 start:'M6 3l14 9-14 9z', tag:'M3 3h9l9 9-9 9-9-9zM8 8h.1',
 stop:'M5 5h14v14H5z',sort:'M4 6h16M7 12h10m-6 6h2'
}
const {createRelayHooks}=require('./features/relay/use-relay.cjs')
module.exports=function factory(React,Icon){
 const {useState,useEffect,useLayoutEffect,useRef,useMemo}=React
 const {Button,Toolbar,Divider,Segmented,useEntry}=require('./Desktop.jsx').kit(React)
 const BrandMark=require("./BrandMark.jsx")(React)
 const I=require('./Desktop.jsx').glyphs(React,icons,Icon)
 function B({id,n,kind='',children,title,...p}){
  return <Button kind={kind||"quiet"} {...(id?test(id):{})} className={'tx-btn '+kind+(children?'':' icon')} title={title} aria-label={!children?title:undefined} {...p}>{n&&<I n={n}/>}{children}</Button>
 }
 const Clients=require("./GatewayClients.jsx")(React,B)
 const {useRelay}=createRelayHooks(React)
 function Dialog({title,wide,close,blocked,destructive=false,children,message}){
  const node=useRef(null)
  useLayoutEffect(()=>{
   const el=node.current,before=document.activeElement
   el.showModal()
   const focus=el.querySelector(destructive?'[data-cancel]':'[data-focus]')
   focus?.focus()
   return ()=>{el.close();if(before?.isConnected)before.focus({preventScroll:true})}
  },[])
  return <dialog ref={node} className={'tx-dialog'+(wide?' wide':'')} aria-labelledby="tx-title"
    onCancel={e=>{e.preventDefault();if(!blocked&&!destructive)close()}}
    onKeyDown={e=>{
     if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();if(!blocked&&!destructive)close()}
     if(e.key==='Tab'){
      const keys=[...node.current.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea,select')].filter(n=>n.checkVisibility())
      const first=keys[0],last=keys.at(-1)
      if(first&&(e.shiftKey&&document.activeElement===first||!e.shiftKey&&document.activeElement===last)){e.preventDefault();(e.shiftKey?last:first).focus()}
     }
    }} onClick={e=>{if(!destructive&&!blocked&&e.target===node.current){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}}}>
    <div className="tx-head"><h2 id="tx-title">{title}</h2><span/>{!destructive&&<B n="close" title="关闭" disabled={blocked} onClick={close}/>}</div>
    {message&&<p role="alert" className="tx-warning">{message}</p>}{children}
   </dialog>
 }
 function Trend({points}){
  const top=Math.max(1,...points.map(x=>x.tokens))
  const pointsXY=points.map((x,i)=>[points.length===1?250:i*492/(points.length-1)+4,51-45*x.tokens/top])
  const trace=pointsXY.map((p,i)=>(i?'L':'M')+p.join(' ')).join(' ')
  return <svg className="tx-trend" viewBox="0 0 500 56" preserveAspectRatio="none" aria-label="Token 用量趋势" role="img">
   <defs><linearGradient id="txGradient" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".19"/><stop offset="1" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
   {points.length>1&&<path d={trace+'L496 56 H4Z'} fill="url(#txGradient)"/>}
   <path d={trace} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
   {pointsXY.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={points[i].tokens?2.7:1.5} fill="currentColor"><title>{points[i].day+' · '+fmt(points[i].tokens)}</title></circle>)}
  </svg>
 }
 function Usage({data}){
  const [days,setDays]=useState(7)
  const series=chart(data.week,new Date(),days)
  const total=k=>series.reduce((n,x)=>n+x[k],0)
  return <section className="tx-panel tx-usage">
   <div className="tx-head"><h2>站点用量</h2><small>更新于 {stamp(data.updated)}</small><span/><Segmented name="用量范围" className="tx-seg" buttonClass="tx-btn" value={days} change={setDays} options={[[1,"今天"],[7,"7 天"],[30,"30 天"]]} format={k=>"usage-"+k}/></div>
   <div className="tx-metrics">{[['请求','calls'],['Token','tokens'],['记录费用','cost'],['失败','failures']].map(([n,k])=><div key={k}><small>{n}</small><strong>{k==='cost'?'¥'+total(k).toFixed(2):fmt(total(k))}</strong></div>)}</div>
   <p className="tx-label">按日统计 · Token</p>
   {total('calls')?<Trend points={series}/>:<p className="tx-note">这段时间还没有请求记录。</p>}
   <p>统计当前资料库的用量日志。部分服务未上报 Token 或费用，转发请求的价格以站点账单为准。</p>
   <table><thead><tr>{['日期','请求','Token','记录费用','失败'].map(k=><th key={k}>{k}</th>)}</tr></thead>
    <tbody>{series.slice().reverse().map(x=><tr key={x.day}><td>{x.day}</td><td>{fmt(x.calls)}</td><td>{fmt(x.tokens)}</td><td>¥{Number(x.cost).toFixed(2)}</td><td>{fmt(x.failures)}</td></tr>)}</tbody>
   </table>
  </section>
 }
 const Entry=React.memo(function Entry({r,chosen,load,used}){
  return <button {...test('record')} className="tx-route tx-entry" aria-pressed={chosen} onClick={()=>load(r.id)}>
   <i className={'tx-dot '+(r.state==='done'?'good':active(r)?'live':'warn')}/>
   <div><b>{r.model}</b><small>{jobStatus(r)} · {r.retain?fmt(r.chars)+' 字':'仅状态'}</small>
   <small>{when(r.started)} · {r.source==='gateway'?'外部':'工作室'}{used?' · 已转草稿':actionable(r)?' · 可续写':''}</small></div>
  </button>
 })
 function Result({r,prefs,op,save,open,saved,view,used}){
  const previous=useRef(view.position?.id===r.id?view.position:null).current
  const [index,turn]=useState(previous?.index??(r.state==='done'?0:Number.MAX_SAFE_INTEGER)),[follow,setFollow]=useState(previous?.follow??active(r))
  const [needle,find]=useState(''),[hit,select]=useState(0)
  const parts=useMemo(()=>sections(r.text||'',10000),[r.text]),max=Math.max(0,parts.length-1)
  const pos=Math.min(index,max),ref=useRef(),box=useRef(),restored=useRef(false)
  const matches=useMemo(()=>scanText(r.text||'',needle),[r.text,needle])
  const query=needle.trim(),valid=matches.count&&hit>=0&&hit<matches.count
  const spot=valid?locate(parts,matches.hits[hit]):null
  const marked=spot?.index===pos
  const segment=parts[pos]||'',end=marked?spot.offset+query.length:0
  const canResume=!!r.retain&&!active(r)&&!r.overflow&&!!r.text?.trim()
  useLayoutEffect(()=>{
   const el=ref.current
   if(!el)return
   if(previous&&!restored.current){
    el.scrollTop=previous.scrollTop
    box.current.scrollTop=previous.panel||0
    if(view.focus==='tx-body')el.focus({preventScroll:true})
    restored.current=true
   }else if(follow||index===Number.MAX_SAFE_INTEGER){
    turn(max)
    el.scrollTop=el.scrollHeight
   }
   view.position={id:r.id,index:follow?max:pos,follow,scrollTop:el.scrollTop,panel:box.current.scrollTop}
  },[r.text,follow,max,pos])
  useLayoutEffect(()=>{
   if(!query||!matches.count||hit<0)return
   const target=locate(parts,matches.hits[hit]??matches.hits[0])
   if(pos!==target.index){turn(target.index);return}
   const el=ref.current,mark=el?.querySelector('mark')
   if(mark)el.scrollTop+=mark.getBoundingClientRect().top-el.getBoundingClientRect().top-el.clientHeight/2
  },[hit,needle,marked])
  const go=i=>{setFollow(false);select((i+matches.count)%matches.count)}
  const jump=n=>{select(-1);setFollow(false);turn(n);if(ref.current)ref.current.scrollTop=0}
  const bottom=()=>{
   select(-1);turn(max);setFollow(active(r))
   requestAnimationFrame(()=>{const el=ref.current;if(el){el.scrollTop=el.scrollHeight;el.focus({preventScroll:true})}})
  }
  const label=r.overflow?'正文保存不完整，可导出已收到的部分':!r.retain?'仅记录状态，未保存正文':r.chars?'已在本机保存 '+fmt(r.chars)+' 字':'尚未收到可保存的正文'
  return <section ref={box} className="tx-details tx-output" onScroll={e=>{if(view.position?.id===r.id)view.position.panel=e.currentTarget.scrollTop}}>
   <div className="tx-head"><BrandMark model={r.model} size={22}/><h2>{r.model}</h2><span/><strong className={'tx-state '+(r.state==='done'?'good':active(r)?'':'warn')}>{jobStatus(r)}</strong></div>
   <p>{r.source==='gateway'?'外部智能体':'工作室'} · {r.protocol} · {when(r.started)}{r.http?' · HTTP '+r.http:''}</p>
   <div className="tx-stats"><div><small>首包</small><b>{r.first==null?(active(r)?'等待数据':'未收到'):((r.first-r.started)/1000).toFixed(1)+' 秒'}</b></div><div><small>接收</small><b>{fmt(Math.ceil(r.bytes/1024))} KB</b></div><div><small>最后更新</small><b>{stamp(r.updated)}</b></div></div>
   <div className="tx-note">{label}{waiting(r,prefs)?' · 仍在等待上游，请勿重复提交。':''}{used?' · 已追加到草稿':actionable(r)&&canResume?' · 可从末尾续写，尚未重发':!active(r)&&r.state!=='done'?' · 未自动重发':''}</div>
   {r.text?<><div className="tx-head tx-reader">
    <div className="tx-search"><I n="search"/><input type="search" {...test('find-text')} placeholder="查找正文" aria-label="查找已保留的正文" maxLength={180} value={needle}
     onChange={e=>{setFollow(false);select(0);find(e.target.value)}} onKeyDown={e=>{
      if(e.nativeEvent.isComposing||e.keyCode===229)return
      if(e.key==='Enter'&&matches.count){e.preventDefault();go(hit<0?0:hit+(e.shiftKey?-1:1))}
      if(e.key==='Escape'&&needle){e.preventDefault();e.stopPropagation();find('')}
     }}/>{query&&<small role="status">{matches.count?(hit<0?'–':hit+1)+'/'+matches.count+(matches.capped?'+':''):'无匹配'}</small>}</div>
    {query?<><B n="left" title="上一处 · Shift + Enter" disabled={!matches.count} onClick={()=>go(hit<0?matches.count-1:hit-1)}/><B n="right" title="下一处 · Enter" disabled={!matches.count} onClick={()=>go(hit+1)}/></>:
    <><B n="left" title="上一段" disabled={!pos} onClick={()=>jump(pos-1)}/><small>{pos+1} / {parts.length} 段</small>
    <B n="right" title="下一段" disabled={pos>=max} onClick={()=>jump(pos+1)}/></>}
    <span/><B kind="flat" id={canResume&&actionable(r)?'breakpoint':'tail'} onClick={bottom}>{canResume&&actionable(r)?'定位断点':'回到底部'}</B></div>
    <pre tabIndex={0} {...test('body')} aria-label="正文" ref={ref} onScroll={e=>{
     const el=e.currentTarget
     if(view.position?.id===r.id)view.position.scrollTop=el.scrollTop
     if(el.scrollTop+el.clientHeight<el.scrollHeight-24)setFollow(false)
    }}>{marked?<>{segment.slice(0,spot.offset)}<mark>{segment.slice(spot.offset,end)}{end>segment.length?parts[pos+1]?.slice(0,end-segment.length):''}</mark>{segment.slice(end)}</>:segment}</pre>
    <div className="tx-row">
     {canResume&&<B id="resume" kind="primary" n="edit" onClick={()=>open('resume')}>{actionable(r)?'从断点续写':'准备续写'}</B>}
     <B id="saveparts" n="download" disabled={!!op} onClick={()=>save(true)}>分段导出</B>
     <B id="save" disabled={!!op} onClick={()=>save(false)}>导出 TXT</B>
     <B disabled={!!op} onClick={()=>save(false,'md')}>导出 MD</B>
    </div></>:<p>没有可导出的正文。请检查记录设置和上游响应，确认原任务状态后再决定是否重试。</p>}
   {saved&&<p className="tx-note" {...test('saved')}>已保存 {saved.parts} 份 · {saved.path}</p>}
   {!active(r)&&<div><B id="discard" kind="flat danger" onClick={()=>open('discard')}>移除此记录</B></div>}
  </section>
 }
 return function ScopedCabin(props){
  return <Cabin key={JSON.stringify([props.work.repo,props.work.session])} {...props}/>
 }
 function Cabin({p,restore,append,work,back:backLink,command}){
  const view=work.view,used=work.used||(work.used=new Set())
  const [recordQuery,searchHistory]=useState(view.recordQuery||''),[modeHistory,filterHistory]=useState(view.modeHistory||'all')
  const {channels=[],sites=[],analytics,channel,draft,disabled,night}=p
  const relay=useRelay(view)
  const {page,setPage:pageTo,data,record,load,saved,busy,error,fail,msg,notify,modal,show,modify,perform,update}=relay
  const [mode,filter]=useState(view.mode||'all')
  const [term,search]=useState(view.term||''),[selected,pick]=useState(view.selected||channel?.id||'')
  const [width,resize]=useState(()=>{try{return Math.min(420,Math.max(240,Number(localStorage.getItem('patter92.width'))||320))}catch{return 320}})
  const [draftPrefs,edit]=useState({}),[alias,rename]=useState('')
  const [expanded,reveal]=useState(view.expanded||[]),[group,setGroup]=useState(view.group||''),[goal,setGoal]=useState(''),[count,setCount]=useState(3)
  const [offset,turn]=useState(view.offset||0),[resume,write]=useState('')
  const input=useRef(),list=useRef(),root=useRef()
  const prefs=data?.prefs,gw=data?.gateway||{running:false}
  const rows=useMemo(()=>prefs?routeRows(channels,sites,prefs,term,mode):[],[channels,sites,prefs,term,mode])
  const visible=useMemo(()=>group?rows.filter(x=>(x.alias||x.c.siteName)===group):rows,[rows,group])
  const range=visible.slice(offset,offset+60)
  const groups=new Map()
  for(const x of range){
   const k=x.alias||x.c.siteName
   if(!groups.has(k))groups.set(k,[])
   groups.get(k).push(x)
  }
  const chosen=range.find(x=>x.id===selected)||range[0]
  const current=chosen?.c,site=sites.find(s=>s.id===current?.siteId),pool=analytics?.pools?.find(x=>x.siteId===site?.id)
  const pct=Number.isFinite(pool?.balanceRatio)&&chosen?.balance!=null?Math.max(0,Math.min(100,100*(1-pool.balanceRatio))):null
  const state=gw.running?'运行中':busy==='start'?'启动中':error&&modal==='launch'?'启动失败':'未启动'
  useLayoutEffect(()=>{
   Object.assign(view,{page,selected,term,mode,group,offset,expanded,recordQuery,modeHistory,caption:page==='history'&&modeHistory==='attention'?'需处理':names[page]})
  })
  useLayoutEffect(()=>{
   if(!data)return
   if(list.current)list.current.scrollTop=(page==='history'?view.historyScroll:view.routesScroll)||0
   if(['tx-body','tx-record'].includes(view.focus))return
   const el=[...root.current.querySelectorAll('[data-testid]')].find(x=>x.dataset.testid===view.focus)
   el?.focus({preventScroll:true})
  },[!!data,page])
  useEffect(()=>{
   const keys=e=>{
    if(e.defaultPrevented||e.isComposing||e.keyCode===229||document.querySelector('dialog[open]'))return
    const slash=e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.target.closest?.('input,textarea,select,[contenteditable=true]')
    const find=(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'
    if((slash||find)&&page!=='usage'){
     const target=(find&&root.current.querySelector('[data-testid=tx-find-text]'))||input.current
     if(target){e.preventDefault();target.focus();target.select()}
    }
   }
   window.addEventListener('keydown',keys)
   return ()=>window.removeEventListener('keydown',keys)
  },[page])
  const open=name=>{
   fail('');notify('')
   if(name==='settings')edit({...prefs})
   if(name==='split'){setGoal(draft);setCount(3)}
   if(name==='alias')rename(chosen.alias)
   if(name==='resume'){
    if(!record?.retain||!record.text?.trim()||active(record)||record.overflow){fail('没有可用于续写的正文');return}
    write(continuation(record))
   }
   show(name)
  }
  const dirty=modal==='settings'&&Object.keys(draftPrefs).some(k=>String(draftPrefs[k])!==String(prefs[k]))||
   modal==='split'&&goal!==draft||modal==='alias'&&alias!==chosen?.alias||modal==='resume'&&record?.text&&resume!==continuation(record)
  const [back,reset]=useState('')
  const close=()=>{
   if(relay.locked())return
   if(dirty){reset(modal);show('unsaved');fail('');return}
   show('');fail('')
  }
  const selectRoute=()=>{
   if(!current||disabled||!chosen.ready||chosen.balance===0)return
   if(!p.choose(current)){fail('当前任务还在执行，暂时不能切换');return}
   pick(current.id);show('')
  }
  function arrow(e){
   if(e.nativeEvent.isComposing)return
   if(!['ArrowDown','ArrowUp','Enter'].includes(e.key))return
   const entries=[...list.current.querySelectorAll('[data-testid=tx-route]')]
   if(!entries.length)return
   e.preventDefault()
   if(e.key==='Enter'){if(chosen?.ready&&chosen.balance!==0&&!disabled)open('select');return}
   const i=entries.findIndex(x=>x.getAttribute('aria-pressed')==='true')
   const el=entries[Math.max(0,Math.min(entries.length-1,i+(e.key==='ArrowDown'?1:-1)))]
   el.click();el.focus({preventScroll:true});el.scrollIntoView({block:'nearest'})
  }
  useEffect(()=>{if(data&&offset&&offset>=visible.length)turn(0)},[!!data,visible.length,offset])
  const changeQuery=s=>{search(s);turn(0);reveal([])}
  const switchMode=v=>{filter(v);turn(0);reveal([])}
  const cluster=Array.from(new Set(rows.map(x=>x.alias||x.c.siteName)))
  const panel=()=>!chosen?<div className="tx-details tx-empty"><I n="radar"/><h2>未找到匹配的通道</h2><p>尝试按站点、模型或分组筛选。</p><B onClick={()=>{changeQuery('');switchMode('all');setGroup('')}}>清空筛选</B></div>:
   <section className="tx-details" key={chosen.id}>
    <div className="tx-head"><BrandMark name={current.model} model={current.model} size={30}/>
     <div className="tx-topic"><p>{current.siteName} · {chosen.group||'默认分组'}</p><h2>{current.model}</h2></div><span/>
     <B n="star" id="pin" title={chosen.star?'取消置顶':'置顶通道'} aria-pressed={chosen.star} onClick={()=>modify({pins:chosen.star?prefs.pins.filter(x=>x!==chosen.id):[chosen.id,...prefs.pins]})}/>
    </div>
    <div className="tx-row">
     {chosen.ready?<B id="select" kind="primary" n="transfer" disabled={!!busy||disabled||current.id===channel?.id||chosen.balance===0} onClick={()=>open('select')}>{current.id===channel?.id?'当前通道':chosen.balance===0?'余额用尽':'切换通道'}</B>:
      <B id="configure" kind="primary" n="key" onClick={()=>p.configureSite(current.siteId)}>{current.keyId?'检查配置':'配置密钥'}</B>}
     <B n="tag" onClick={()=>open('alias')}>分组</B>
     <B disabled={disabled} onClick={()=>relay.sync(p.syncSite,current.siteId)}>同步余额</B>
     <B kind="flat" onClick={()=>p.navigate('treasury')}>管理站点<I n="right"/></B>
    </div>
    <div className="tx-stats">
     <div><small>站点余额</small><b className={chosen.low?'warn':''}>{cash(chosen.balance)}</b></div>
     <div><small>计费倍率</small><b>{chosen.factor||'未提供'}</b></div>
     <div><small>上次探测</small><b>{Number.isFinite(site?.lastProbeLatencyMs)?site.lastProbeLatencyMs+' ms':'未探测'}</b></div>
    </div>
    {pct!=null&&<div className="tx-meter"><progress value={pct} max={100} className={pct>=95?'hot':pct>=80?'warm':''}/><small>已用 {pct.toFixed(0)}%</small></div>}
    {chosen.low&&<p className="tx-note warn">低余额提醒 · 当前站点余额已达设定阈值。</p>}
    <div className="tx-fields">
     <div><span>协议</span><b>{current.protocol||'待探测'}</b></div>
     <div><span>通道状态</span><b>{chosen.ready?'可选 · 尚需实际请求验证':current.keyId?'暂不可用':'待配置密钥'}</b></div>
     <div><span>同步时间</span><b>{site?.balanceUpdatedAt?when(site.balanceUpdatedAt):'尚未同步'}</b></div>
     <div><span>自定义分组</span><b>{chosen.alias||'未分组'}</b></div>
    </div>
    <div className="tx-head"><h3>全部站点 · 近 7 天用量</h3><span/><B kind="flat" onClick={()=>pageTo('usage')}>查看明细<I n="right"/></B></div>
    {data.week.some(x=>x.calls&&chart(data.week).some(d=>d.day===x.day))?<Trend points={chart(data.week)}/>:<p className="tx-note">还没有本周的请求记录。实际调用后，这里会显示 Token 趋势。</p>}
   </section>
  const content=useRef(null)
  useEntry(content,data?page:'loading')
  const tools=<div className="tx-head tx-tools">
   <span/><B id="split" n="split" onClick={()=>open('split')} disabled={disabled}>拆分长任务</B>
   <B id="settings" n="tune" title="中转保护设置" onClick={()=>open('settings')}/>
   <B id="refresh" kind={busy==="refresh"?"dt-busy":"quiet"} aria-busy={busy==="refresh"} n="refresh" title="刷新本机记录与站点数据" disabled={!!busy} onClick={()=>relay.refresh(p.refreshData)}/></div>
  const move=n=>{
   const value=Math.max(240,Math.min(420,Math.round(n)))
   resize(value)
   try{localStorage.setItem('patter92.width',String(value))}catch{}
  }
  const separator=<Divider size={width} commit={move} className="tx-divider" label="调整列表宽度" variable="--tx-list"/>
  const routes=<div className="tx-split">
   <div className="tx-list"><div className="tx-search"><I n="search"/><input type="search" {...test('search')} placeholder="搜索模型、站点、分组" aria-label="搜索通道" ref={input} value={term} onChange={e=>changeQuery(e.target.value)} onKeyDown={arrow}/></div>
    <div className="tx-filters"><select aria-label="可用状态" value={mode} onChange={e=>switchMode(e.target.value)}>
     <option value="all">全部状态</option><option value="ready">可用通道</option><option value="star">已置顶</option><option value="low">余额偏低</option><option value="missing">待配置或停用</option></select>
     <select aria-label="筛选分组" value={group} onChange={e=>{setGroup(e.target.value);turn(0);reveal([])}}><option value="">所有分组</option>{cluster.map(k=><option key={k} value={k}>{k}</option>)}</select>
    </div>
    <div className="tx-routes" ref={list} onScroll={e=>{view.routesScroll=e.currentTarget.scrollTop}}>
     {Array.from(groups,([name,items])=><section key={name}><button className="tx-group" onClick={()=>reveal(expanded.includes(name)?expanded.filter(x=>x!==name):[...expanded,name])} aria-expanded={!expanded.includes(name)}><I n="right"/>{name}<span>{items.length}</span></button>
      {!expanded.includes(name)&&items.map(x=><button {...test('route')} key={x.id} className="tx-route" aria-pressed={chosen?.id===x.id} onKeyDown={arrow} onClick={()=>pick(x.id)} title={x.c.model+' · '+x.c.siteName+' · '+(x.group||'默认')}>
       <BrandMark size={21} model={x.c.model} state={x.ready?"enabled":"missing"}/>
       <div><b>{x.star?'★ ':''}{x.c.model}</b><small>{x.group||x.c.siteName} · {x.factor||'倍率未知'}</small></div>
       <em>{channel?.id===x.id?'当前':!x.c.keyId?'待配钥':!x.ready?'停用':x.low?'低余额':'可用'}</em>
      </button>)}
     </section>)}
    </div>
    <div className="tx-head tx-pages"><small>{visible.length?offset+1+'–'+(offset+range.length):0} / {visible.length} 条</small><span/>
     <B n="left" title="上一页" disabled={!offset} onClick={()=>{turn(offset-60);pick('');list.current.scrollTop=0}}/>
     <B n="right" title="下一页" disabled={offset+60>=visible.length} onClick={()=>{turn(offset+60);pick('');list.current.scrollTop=0}}/></div>
   </div>
   {separator}{data&&panel()}
  </div>
  const options=[
   ['headerSec','等待响应头 · 秒',30,3600],['idleSec','连续空闲 · 秒',30,3600],
   ['limit','输出 Token 上限',0,131072,256],['threshold','低余额提醒 · 美元',0,100000],
   ['port','网关端口',0,65535,1024]
  ]
  const invalid=options.find(([k,,lo,hi,min])=>draftPrefs[k]===''||!Number.isInteger(+draftPrefs[k])||+draftPrefs[k]<lo||+draftPrefs[k]>hi||(min&&+draftPrefs[k]&&+draftPrefs[k]<min))
  const buttons=(label,fn,off=false,danger=false,id='confirm')=><div className="tx-foot">
   <B data-cancel="" disabled={!!busy} onClick={close}>取消</B>
   <B id={id} kind={danger?'danger':'primary'} disabled={!!busy||off} onClick={fn}>{busy?'请稍候…':label}</B></div>
  const dialog=(title,children,wide=false,destructive=false)=><Dialog key={modal} {...{title,wide,close,destructive}} blocked={!!busy} message={error}>{children}</Dialog>
  const canStart=chosen?.ready&&chosen.balance!==0
  const label=c=>c?[c.siteName,c.groupName,c.model].filter(Boolean).join(' · '):'无'
  const isProtected=prefs?.captureGateway
  const [ack,dismiss]=useState(view.ack)
  const banner=currentIncident((data?.items||[]).filter(r=>!used.has(r.id)),ack)
  const filtered=useMemo(()=>historyRows(data?.items||[],recordQuery,modeHistory,used),[data?.items,recordQuery,modeHistory,used])
  const visibleRecord=record&&filtered.some(x=>x.id===record.id)
  const clear=()=>{filterHistory('all');searchHistory('');requestAnimationFrame(()=>input.current?.focus())}
  const history=<div className="tx-split">
   <div className="tx-list">
    <div className="tx-search"><I n="search"/><input type="search" {...test('history-search')} ref={input} placeholder="模型、来源、时间或状态" aria-label="搜索输出记录" value={recordQuery} onChange={e=>searchHistory(e.target.value)}/></div>
    <div className="tx-head tx-history"><select {...test('history-filter')} aria-label="按记录状态筛选" value={modeHistory} onChange={e=>filterHistory(e.target.value)}>
     {Object.entries({all:'所有记录',attention:'需处理',active:'进行中',cut:'已中断',done:'已完成',failed:'不可续写',draft:'已转草稿'}).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select><span/><small role="status">{filtered.length} 条</small>{(recordQuery||modeHistory!=='all')&&<B kind="flat" n="close" title="清除筛选" onClick={clear}/>}</div>
    <div className="tx-routes" ref={list} onScroll={e=>{view.historyScroll=e.currentTarget.scrollTop}}>
     {filtered.map(r=><Entry key={r.id} r={r} used={used.has(r.id)} chosen={record?.id===r.id} load={load}/>)}
    </div>
    <small className="tx-history">本机保留最近 20 条 · 最长 30 天</small></div>
   {separator}{visibleRecord?<Result prefs={prefs} key={record.id} r={record} view={view} used={used.has(record.id)} op={busy} save={(split,format)=>relay.save(record.id,split,format)} open={open} saved={saved}/>:
    <div className="tx-details tx-empty"><I n="archive"/>{!filtered.length&&(recordQuery||modeHistory!=='all')?
      <><h2>没有符合条件的记录</h2><p>这里按模型、来源、时间和状态查找。查找正文请先选择记录。</p><B id="clear-history" onClick={clear}>清除筛选</B></>:
      <><h2>{data?.items.length?'选择一条请求':'暂无输出记录'}</h2><p>在这里检查中断位置、导出已收到的正文，或把结尾带回工作室续写。</p>{!data?.items.length&&<B onClick={()=>open('settings')}>管理记录选项</B>}</>}</div>}
  </div>
  const renderDialog=()=>{
   if(modal==='clients')return dialog('客户端与请求',<Clients {...{gw,channels,sites,perform,busy,update}}/>,true)
   if(modal==='unsaved')return dialog('放弃本次修改？',<>
    <p>本次编辑尚未应用，保留编辑可以回到刚才的内容。</p>
    <div className="tx-foot"><B data-cancel="" onClick={()=>show(back)}>保留编辑</B><B id="leave" kind="danger" onClick={()=>show('')}>放弃修改</B></div>
   </>,false,true)
   if(modal==='settings')return dialog('中转保护',<>
    <div className="tx-form">{options.map(([k,l,lo,hi,min])=><label key={k}>{l}
     <input type="number" {...test(k)} value={draftPrefs[k]} min={lo} max={hi} step={1} aria-invalid={invalid?.[0]===k} onChange={e=>edit({...draftPrefs,[k]:e.target.value})}/>
     <small>{min?(k==='port'?'0 自动':'0 不限制')+' 或 '+min:lo}–{hi}</small></label>)}</div>
    <p>上限只缩短过长的请求，可能截断回复。端口在下次启动网关时生效。</p>
    <div className="tx-check">{[['capture','记录工作室模型正文'],['captureGateway','记录外部智能体经本网关的正文'],['streamChat','非流式 Chat 兼容 · 单份纯文本由网关流式接收，再合并为 JSON']].map(([k,l])=><label key={k}>
     <input type="checkbox" {...test(k==='captureGateway'?'captureExternal':k)} checked={draftPrefs[k]} onChange={e=>edit({...draftPrefs,[k]:e.target.checked})}/>{l}</label>)}</div>
    <p>兼容模式需上游支持流式，不改变外部命令时限。正文可能包含敏感内容。仅在本机保存，每次最多约 400 万字，关闭后新请求仅记录状态。旧记录可单独移除。</p>
    {invalid&&<p className="tx-warning" role="alert">请检查「{invalid[1]}」数值范围</p>}
    {buttons('应用',()=>modify({...Object.fromEntries(options.map(([k])=>[k,+draftPrefs[k]])),capture:draftPrefs.capture,captureGateway:draftPrefs.captureGateway,streamChat:draftPrefs.streamChat}),!!invalid,false,'apply')}
   </>,true)
   if(modal==='alias'&&current)return dialog('设置站点分组',<>
    <p>{current.siteName} 的所有通道将归入同一组，留空恢复原分组。</p>
    <input type="text" data-focus="" value={alias} aria-label="分组名" maxLength={32} placeholder="分组名称" onChange={e=>rename(e.target.value)}/>
    {buttons('保存',()=>{setGroup('');turn(0);modify({aliases:{...prefs.aliases,[current.siteId]:alias.trim()}})})}</>)
   if(modal==='select'&&current)return dialog('切换工作室通道',<>
    <p>当前 · {label(channel)}</p><strong>{label(current)}</strong>
    <p>只影响后续的工作室请求。{gw.running?'本机网关仍绑定原通道，在途 '+gw.active+' 项不受影响。':'外部客户端需另行启动网关。'}</p>
    {buttons('确认切换',selectRoute,!canStart||disabled)}</>)
   if(modal==='launch'&&current)return dialog('启动本机网关',<>
    <strong>{label(current)}</strong>
    <p>仅监听 127.0.0.1。使用临时令牌的本机应用会消耗该通道额度，退出软件后失效。请勿将令牌交给不信任的程序。</p>
    <p className="tx-note">{isProtected?'已启用外部正文记录，可在输出记录中找回收到的部分。':'当前仅记录请求状态。需要找回中断内容时，请先在中转保护里勾选外部正文记录。'}</p>
    {buttons('启动网关',()=>relay.start(current),!canStart)}</>)
   if(modal==='stop')return dialog('停止本机网关',<>
    <p>当前有 {gw.active} 项请求正在转发。停止后将断开连接，已保存的内容仍可在输出记录中查看。</p>
    {buttons('停止网关',relay.stop,false,true)}</>,false,true)
   if(modal==='rotate')return dialog('更换临时令牌',<>
    <p>旧令牌将无法发起新请求。更换后需要重新复制并更新外部客户端。</p>
    {buttons('更换令牌',relay.rotate,false,true)}</>,false,true)
   if(modal==='discard'&&record)return dialog('移除本机记录',<>
    <p>将移除 {record.model} 的这次请求和已保存的 {fmt(record.chars)} 字正文，无法撤销。已导出的文件会保留。</p>
    {buttons('移除记录',()=>relay.discard(record.id),false,true)}</>,false,true)
   if(modal==='resume')return dialog('准备续写',<>
    <p>仅引用末尾最多 2,400 字。请补充原任务目标并检查敏感内容，再追加到工作室草稿。需要你手动发送。</p>
    <textarea data-focus="" aria-label="续写草稿" value={resume} onChange={e=>write(e.target.value)}/>
    {buttons('追加到草稿',()=>{if(!disabled&&record?.text?.trim()&&resume.trim())append(resume,record.id)},disabled||!resume.trim()||!record?.text?.trim())}</>,true)
   if(modal==='split')return dialog('拆分长任务',<>
    <p>将一份长输出拆成有先后关系的阶段。每阶段交付一个模块，再把结果交给下一步。先在计划里检查分工与依赖。</p>
    <textarea data-focus="" {...test('goal')} value={goal} maxLength={8000} placeholder="输入完整目标和交付物" aria-label="任务目标" onChange={e=>setGoal(e.target.value)}/>
    <div className="tx-head"><h3>阶段数</h3><span/><div className="tx-seg">{[2,3,4,5,6,7,8].map(n=><B key={n} aria-pressed={count===n} onClick={()=>setCount(n)}>{n}</B>)}</div></div>
    {buttons('预览计划',()=>restore(batchPlan(goal,count)),disabled||!goal.trim()||goal.length>8000)}</>,true)
  }
  return <main className="tx-wrap" ref={root} onFocus={e=>{if(e.target.dataset.testid)view.focus=e.target.dataset.testid}}>
   <Toolbar className="tx-head tx-top"><h1>中转台</h1>{backLink}<span/>
    <Segmented className="tx-seg" buttonClass="tx-btn" name="中转台视图" options={Object.entries(names)} value={page} change={pageTo} format={k=>'tx-'+k}/>
    <span/><B id="command" kind="flat" n="search" onClick={command} title="快速操作 · Ctrl K"/>
    <B id="theme" n={night?'sun':'moon'} title={night?'切换浅色':'切换深色'} kind="flat" onClick={p.toggleTheme}/></Toolbar>
   {data?<div className="tx-frame" style={{'--tx-list':width+'px'}}>
    <div className="dt-utility"><div className="tx-badge"><i className={'tx-dot '+(gw.running?'good':'')}/>{state}</div>{tools}</div>
    {banner&&page!=='history'&&<div className="tx-head tx-note tx-banner"><I n="pulse"/>{jobStatus(banner)} · {banner.retain?'已存 '+fmt(banner.chars)+' 字':'仅状态'} · {when(banner.updated)}<span/><B kind="flat" onClick={()=>{filterHistory('all');searchHistory('');pageTo('history');load(banner.id)}}>查看记录</B><B kind="flat" n="close" title="忽略本次提示" onClick={()=>{view.ack={id:banner.id,updated:banner.updated};dismiss(view.ack)}}/></div>}
    <div ref={content} className="dt-routing" data-surface={page} aria-busy={!!busy}>{page==='routes'?routes:page==='history'?history:<Usage data={data}/>}</div>
    <div className="tx-bar">
     <div className="tx-sign"><I n="plug"/></div>
     {gw.running?<><div className="tx-info">{gw.needsRebind&&<strong role="alert">通道已变更，请停止并重新绑定</strong>}<b {...test('endpoint')}>{gw.url}</b>
      <small><span {...test('bound-model')}>{gw.model}</span> · {sites.find(s=>s.id===gw.siteId)?.name||'绑定站点'} · 在途 {gw.active} · {isProtected?'记录正文':'仅状态'}</small></div>
      <B title="复制 API 地址" n="copy" onClick={()=>relay.copyAddress(gw.url)}/>
      <B id="clients" n="key" onClick={()=>open("clients")}>客户端{gw.clients?.length?" · "+gw.clients.length:""}</B>
      <B id="token" n="key" disabled={!!busy||!!gw.needsRebind} onClick={relay.copy}>默认令牌</B>
      <B n="refresh" disabled={!!gw.needsRebind} title="更换令牌" onClick={()=>open('rotate')}/>
      <B id="stop" n="stop" onClick={()=>open('stop')}>停止</B></>:
     <><div className="tx-info"><b>本机网关</b><small>{canStart?'将绑定 '+current.model+' · '+current.siteName:'选择可用通道，将外部智能体接入本机中转'}</small></div>
      <B kind="flat" onClick={()=>open('settings')}>{isProtected?'记录外部正文':'仅记录状态'}</B>
      <B id="launch" kind="primary" n="start" disabled={!canStart||!!busy} onClick={()=>open('launch')}>启动网关</B></>}
    </div>

    {modal&&renderDialog()}
   </div>:<div className="tx-empty">{error?<B onClick={()=>perform('retry',update)}>重新载入</B>:<span role="status" className="dt-loading">正在读取本机数据…</span>}</div>}
   {!modal&&(error||msg)&&<div className={'tx-toast'+(error?' tx-warning':'')} role={error?'alert':'status'}>{error||msg}<B kind="flat" n="close" title="关闭" onClick={()=>{fail('');notify('')}}/></div>}
  </main>
 }
}
