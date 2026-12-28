'use strict'

module.exports=function createCockpitQuotaActions(React,Icon){
 return function CockpitQuotaActions({status,openQuota,compact=false}){
  const {cockpit,cockpitBusy:busy,cockpitError:error,cockpitPlatform:platform,cockpitOptions:options,
   cockpitSelected:selected,cockpitLabel:label,cockpitManual:manual,loadCockpit}=status
  const [confirm,setConfirm]=React.useState(null)
  const checking=!!cockpit&&confirm===cockpit
  const prefix=compact?'sk-brief-':'cs-cockpit-'
  const group=compact?'sk-cockpit-':'cs-cockpit-'
  function load(values){setConfirm(null);void loadCockpit(values)}
  return <>
   {options.length>0&&<div className={group+'actions'}>
    <select className={prefix+'manage'} style={{maxWidth:'100%',colorScheme:'inherit'}}
     aria-label="选择查看额度的账号，不切换登录" data-testid="cockpit-quota-account" disabled={busy}
     value={selected} onChange={event=>load({index:Number(event.target.value)})}>
     <option disabled value="-1">选择查看账号</option>
     {options.map((name,i)=><option key={i} value={i}>{name}</option>)}
    </select>
    {manual&&<small>仅查看</small>}
   </div>}
   <div className={group+'actions'} aria-busy={busy} data-query={!!platform&&!!openQuota||checking}
    onKeyDown={event=>{
     if(checking&&event.key==='Escape'){
      event.preventDefault();event.stopPropagation();setConfirm(null)
      const groupNode=event.currentTarget
      queueMicrotask(()=>groupNode?.querySelector('[data-testid="cockpit-quota-refresh"]')?.focus())
     }
    }}>
    {checking&&<button type="button" key="cancel" autoFocus className={prefix+'manage'} onClick={()=>setConfirm(null)}>取消</button>}
    {platform&&<button type="button" key={checking?'confirm':'query'} className={prefix+'refresh'} data-testid="cockpit-quota-refresh" disabled={busy}
     aria-label={checking?'确认联网刷新额度':cockpit?'刷新额度':'读取额度，刷新本机快照'}
     title={checking?'确认向服务方查询 '+label+' 的最新额度':cockpit?'向服务方查询最新额度，需确认':'仅读取 Cockpit Tools 本机快照'}
     onClick={()=>checking?load({refresh:true,expected:confirm}):cockpit?setConfirm(cockpit):load()}>
     <Icon n="sync"/>{busy?'读取中…':checking?'确认联网':cockpit?'刷新额度':'读取额度'}</button>}
    {!checking&&openQuota&&<button type="button" className={prefix+'manage'} onClick={openQuota}>账号管理</button>}
   </div>
   {cockpit&&!checking&&<div className="cs-snapshot">
    <span>{status.observed?'更新于 '+status.observed:'更新时间未知'}</span>
    <button type="button" data-testid="cockpit-quota-reread" disabled={busy}
     title="重新读取 Cockpit Tools 的本机快照，不联网" onClick={()=>load()}>重读本机</button>
   </div>}
   {(checking||error||!platform)&&<span className={group+'error'} data-notice={checking||status.cockpitStale} role="status">
    {checking?'将联网查询 '+label+' 的额度。':status.cockpitStale?
      (compact?'可重读本机或联网刷新。':'本机快照已过期，可重读或联网刷新。'):error||'此通道暂不支持本机额度读取。'}
   </span>}
  </>
 }
}
