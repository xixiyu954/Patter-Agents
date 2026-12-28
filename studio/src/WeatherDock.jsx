'use strict'

module.exports=function(React,Icon,BrandMark){
 const {useRef,useState,useLayoutEffect}=React
 const useChannelStatus=require('./use-channel-status.cjs')(React)
 const QuotaActions=require('./CockpitQuotaActions.jsx')(React,Icon)
 function Brief({p,label,show,openQuota}){
  const status=useChannelStatus(p)
  const {source,model,windows,brand,state,cockpitLabel,cockpitManual}=status
  const local=!!p.channel.local
  const known=windows.filter(item=>item.amount!=null||item.reset||item.text&&item.text!=='未提供')
  const visible=known.slice(0,2)
  const reading=status.cockpitBusy
  const noQuota=!visible.length
  const balance=!local&&status.balance?'站点余额 '+status.balance.label+(status.balance.stale?' · 已过期':''):''
  const message=reading?'正在读取额度…':local&&status.cockpitStale?'本机快照已过期':local&&status.cockpitPlatform&&!status.cockpit&&!status.cockpitError?'尚未读取本机额度':balance||'暂无可用额度数据'
  const summary=cockpitLabel?(cockpitManual?'查看 ':'')+cockpitLabel:label
  return <div className="sk-brief-wrap" data-local={local}><button type="button" className="sk-brief" onClick={show} aria-expanded="false" aria-label={[label,p.channel.local?source:model,cockpitLabel,noQuota?message:'',...visible.map(w=>w.label+' '+w.text),p.pending>0?p.pending+' 项待审批':'','展开'].filter(Boolean).join('，')} data-testid="expand-details">
   <span className="sk-route">{p.channel.workerKind==='branch'?<Icon n="split"/>:<BrandMark {...brand} size={20}/>}<b>{p.channel.local?source:model}</b><Icon n="small"/></span>
   {noQuota?<span className="sk-await">{message}</span>:<span className="sk-load">
    {visible.map(item=><span key={item.id||item.label} title={item.reset}>
     <small>{item.label}</small><strong>{item.text}</strong>
     {item.amount!=null&&<progress aria-label={item.label+'剩余'} max="100" value={item.amount}/>}
     {item.reset&&<small className="sk-reset">{item.reset}</small>}
    </span>)}
   </span>}
   <span className="sk-next"><i data-state={state}/>{summary}{known.length>visible.length?' · 查看全部':''}{p.pending>0?' · '+p.pending+' 项待审批':''}</span>
  </button>
   {local&&<div className="sk-foot"><QuotaActions compact status={status} openQuota={openQuota}/></div>}
   {!local&&status.balance?.canSync&&<div className="sk-foot"><button type="button" className="sk-brief-refresh" onClick={status.sync}><Icon n="sync"/>同步站点余额</button></div>}
  </div>
 }
 return function WeatherDock({p,cabin=false,children,openQuota}){
  const [open,setOpen]=useState(false)
  const root=useRef(null),move=useRef(false)
  const label=cabin?'额度与近期会话':'额度与执行检查'
  function toggle(){move.current=true;setOpen(v=>!v)}
  useLayoutEffect(()=>{
   if(move.current){move.current=false;root.current?.querySelector('[data-testid="'+(open?'collapse':'expand')+'-details"]')?.focus({preventScroll:true})}
  },[open])
  if(cabin&&p.messages?.length)return children
  return <div ref={root} className="sk-dock" data-page={cabin?'cockpit':'studio'} data-open={open} onKeyDown={e=>{
    if(open&&e.key==='Escape'&&!e.defaultPrevented&&!e.nativeEvent.isComposing){e.preventDefault();e.stopPropagation();toggle()}
   }}>
   {!open?<Brief p={p} label={label} show={toggle} openQuota={openQuota}/>:<>
    <button type="button" className="sk-collapse" aria-label="收起详情" data-testid="collapse-details" aria-expanded="true" onClick={toggle}><Icon n="down"/>收起</button>
    {children}
   </>}
  </div>
 }
}
