'use strict'

module.exports=function createChannelStatus(React,Icon,BrandMark){
 const useChannelStatus=require('./use-channel-status.cjs')(React)
 let QuotaActions
 return function ChannelStatus({p,openQuota}){
  const status=useChannelStatus(p)
  const {source,model,target,brand,state,label,balance,windows,observed,sync,cockpit,cockpitLabel,cockpitManual}=status
  const local=!!p.channel?.local
  if(local)QuotaActions??=require('./CockpitQuotaActions.jsx')(React,Icon)
  return <section className="cs-status" aria-label="当前通道与额度" data-testid="channel-status">
   <div className="cs-heading">
    <h2>通道与额度</h2>
    <span className="cs-state" data-state={state}>{label}</span>
   </div>
   <div className="cs-identity">
    {p.channel.workerKind==='branch'?<Icon n="split"/>:<BrandMark {...brand} size={28}/>}
    <div><b title={model}>{p.channel.local?source:model}</b><span title={source}>{p.channel.local?model:source}</span></div>
   </div>
   <div className="cs-route" title={target}>{target}</div>
   {local&&<div className="cs-cockpit" data-testid="cockpit-quota-panel">
    <div className="cs-cockpit-copy"><b>{cockpit?'Cockpit 额度快照':'Cockpit Tools'}</b><span>{cockpitLabel?(cockpitManual?'查看 ':'')+cockpitLabel:'手动读取本机快照'}</span></div>
    <QuotaActions status={status} openQuota={openQuota}/>
   </div>}
   {(balance||windows.length>0)&&<dl className="cs-usage" aria-label="当前通道额度">
    {balance&&<div className="cs-line cs-balance" title="站点总余额与个人额度分开计算">
     <dt>站点余额</dt>
     <dd data-testid="cs-balance">{balance.label}
      <button type="button" className="cs-refresh" aria-label="同步当前站点余额" disabled={!balance.canSync}
       title="同步当前站点余额" data-testid="cs-sync" onClick={sync}><Icon n="sync"/></button>
     </dd>
     {balance.stamp&&<dd className="cs-when">{balance.stale?'已过期 · ':''}上次同步 {balance.stamp}</dd>}
    </div>}
    {windows.map(w=><div className="cs-line" key={w.id} data-testid={'cs-'+w.id}>
      <dt>{w.label}</dt><dd data-known={w.amount!=null}>{w.text}</dd>
      {w.amount!=null&&<dd className="cs-track"><progress aria-label={w.label+'剩余'} max="100" value={w.amount} aria-valuetext={w.text}/></dd>}
      {(w.reset||w.amount!=null)&&<dd className="cs-when">{w.reset||'重置时间未提供'}</dd>}
    </div>)}
   </dl>}
   {!local&&<div className="cs-note">{observed?'通道回报 · '+observed:'重置时间未提供'}</div>}
  </section>
 }
}
