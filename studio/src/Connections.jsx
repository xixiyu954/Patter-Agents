'use strict'
const {connections,filterRows,present,chooseRoute,display}=require('./features/session/connections-model.cjs')
const tid=id=>({'data-testid':'connections-'+id})
const money=amount=>amount==null?'未知':'$'+amount.toFixed(2)
const ime=e=>e.nativeEvent?.isComposing||e.keyCode===229
const links=[['agents','CLI 管理'],['mcp','MCP 工具'],['relay','中转台'],['treasury','司库'],['accounts','账号管理']]
function updated(stamp){
 const time=Date.parse(stamp),now=Date.now()
 if(!Number.isFinite(time)||time<=0||time>now)return '同步时间未知'
 return (now-time>=1800000?'已过期 · ':'同步于 ')+new Date(time).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})
}
module.exports=function createConnections(React,Icon){
 const {useState,useRef,useMemo,useLayoutEffect}=React
 const BrandMark=require('./BrandMark.jsx')(React)
 const useChannelStatus=require('./use-channel-status.cjs')(React)
 function Active({p,go}){
  const {brand,windows,source,model,target,label,observed}=useChannelStatus(p)
  const branch=p.channel?.workerKind==='branch'
  return <div className="pn-active" {...tid('current')}>
   <div className="pn-brand">
    {branch?<Icon n="side"/>:<BrandMark {...brand} size={28}/>}
    <div><strong title={source+' · '+model}>{branch?'分支会话':p.channel?.local?source:model}</strong>
     <small title={target}>{label} · {p.channel?.local?model:target}</small></div>
   </div>
   {windows.map(w=><div key={w.id} className="pn-window" {...tid(w.id)}>
    <small>{w.label}</small>
    <b>{w.text}</b>
    {(w.amount!=null||w.reset)&&<small title={'当前通道回报 · '+observed}>{w.reset||'回报于 '+observed}</small>}
   </div>)}
   <button type="button" {...tid('model')} onClick={()=>go('model')} disabled={!!p.disabled}>选择模型<Icon n="small"/></button>
  </div>
 }
 function Details({row,p,go,ask,warn}){
  const local=row.kind==='local'
  const [model,setModel]=useState(row.model),[id,select]=useState('')
  const [busy,wait]=useState(false)
  const target=local?row:row.routes.find(r=>r.id===id)||row.routes[0]
  const selected=target?.active&&(!row.editable||model===row.model)
  const locked=busy||p.disabled||p.streaming||p.ready===false
  async function sync(){
   if(locked||!p.syncSite)return
   wait(true);warn('')
   try{await p.syncSite(row.id)}catch{warn('同步失败，可在司库检查站点设置。')}finally{wait(false)}
  }
  return <div className="pn-detail" {...tid('details')} role="region" aria-label="接入详情">
   <div className="pn-identity">
    <h3 title={row.name}>{row.name}</h3>
    {local?<span>{row.version||row.provider}</span>:<button type="button" {...tid('login')} disabled={!!locked} onClick={()=>go('login',row.id)}>网页登录<Icon n="small"/></button>}
   </div>
   {local?<div className="pn-info">
    <dl>
     <div><dt>接入方式</dt><dd>{row.mode}</dd></div>
     <div><dt>本机状态</dt><dd>{row.state}</dd></div>
     <div><dt>网关</dt><dd>{row.gateway}</dd></div>
    </dl>
    {row.editable&&<label>本机模型<input {...tid('local-model')} type="text" spellCheck={false} autoComplete="off" maxLength={120} value={model} onChange={e=>{setModel(e.target.value);warn('')}}/></label>}
    <p>{row.ready?'沿用本机 CLI 登录。登录状态由对应工具验证，调用可能联网计费。':row.state==='网关已接管'?'Codex 已连接网关。请先解除网关接管并重新扫描，或选择中转 API。':row.state==='仅管理'?'已检测到这个工具。目前支持安装与管理，暂未接入直接对话。':row.state==='未安装'?'请先在 CLI 管理中安装，然后重新扫描。':row.state==='已停用'?'请在 CLI 管理中启用智能体。':'请在 CLI 管理中核对安装与扫描结果。'}</p>
   </div>:<div className="pn-info">
    <div className="pn-balance">
     <span>站点余额 <b {...tid('balance')}>{money(row.balance)}</b></span>
     {row.ratio!=null&&<progress max="100" value={row.ratio} aria-label="站点余额比例"/>}
     <button type="button" {...tid('sync')} onClick={sync} disabled={!p.syncSite||!!locked}>{busy?'同步中…':'同步余额'}</button>
    </div>
    <small>{row.login} · {updated(row.stamp)}{row.enabled!=null?' · '+row.enabled+' 把启用密钥':''}</small>
    {target?<label>API 模型与分组
     <select {...tid('route')} value={row.routes.indexOf(target)} onChange={e=>{select(row.routes[e.target.selectedIndex]?.id);warn('')}}>
      {row.routes.map((c,i)=><option key={c.id} value={i}>{c.model} · {c.group}{c.factor!=='—'?' '+c.factor:''} · {c.active?'当前':c.state}</option>)}
     </select>
    </label>:<p>{row.state||'请先在司库配置中转站。'}</p>}
    {target&&<small>{[target.protocol,target.state,target.hint].filter(Boolean).join(' · ')}</small>}
   </div>}
   <div className="pn-actions">
    {local?!row.ready&&<button type="button" {...tid('manage')} onClick={()=>go('agents')}>管理智能体<Icon n="small"/></button>:
     <button type="button" {...tid('key')} disabled={!!locked} onClick={()=>go('key',row.id)}>添加密钥</button>}
    {target&&<button type="button" disabled={!!(locked||!target.ready||selected)} className="pn-primary" {...tid('choose')}
     onClick={e=>ask(target,local?model:target.model,e.currentTarget)}>{selected?'当前通道':locked?'处理中':!target.ready?target.state:'切换通道'}</button>}
   </div>
  </div>
 }
 return function Connections({p,go}){
  const data=useMemo(()=>connections(p),[p.agents,p.channels,p.sites,p.analytics,p.channel,p.agentScan,p.localRoute])
  const [kind,tab]=useState(()=>p.channel?.siteId&&!p.channel?.local?'pool':'local')
  const [query,search]=useState(''),[only,toggle]=useState(false),[sort,setSort]=useState('active'),[selection,select]=useState(null)
  const [prompt,ask]=useState(null),[error,warn]=useState('')
  const list=useRef(null),input=useRef(null),button=useRef(null),cancel=useRef(null),proceed=useRef(null),inner=useRef(null)
  const rows=useMemo(()=>{
   const filtered=filterRows(data[kind],query,only)
   const ready=row=>row.routes?row.routes.some(route=>route.ready):row.ready
   return filtered.sort((a,b)=>{
    if(sort==='name')return String(a.name||'').localeCompare(String(b.name||''),'zh-CN')||Number(b.active)-Number(a.active)
    if(sort==='ready')return Number(ready(b))-Number(ready(a))||Number(b.active)-Number(a.active)||String(a.name||'').localeCompare(String(b.name||''),'zh-CN')
    return Number(b.active)-Number(a.active)||Number(ready(b))-Number(ready(a))||String(a.name||'').localeCompare(String(b.name||''),'zh-CN')
   })
  },[data,kind,query,only,sort])
  const index=Math.max(0,rows.findIndex(r=>r.id===selection)),row=rows[index],local=kind==='local'
  const range=local?data.local:data.pool
  const readyCount=local?range.filter(r=>r.ready).length:range.reduce((count,r)=>count+(r.routes||[]).filter(route=>route.ready).length,0)
  const routeCount=local?range.length:range.reduce((count,r)=>count+(r.routes||[]).length,0)
  const activeRow=local?range.find(r=>r.active):range.find(r=>r.active)
  const rangeState=local?(p.agentScan==='pending'?'扫描中':p.agentScan==='failed'?'需要重新扫描':readyCount?'可直连':'暂无可用'):(range.length?(readyCount?'可选择':'需配置'):'未添加')
  const reset=(next=kind)=>{tab(next);search('');select(null);toggle(false);warn('')}
  const finish=()=>{ask(null);requestAnimationFrame(()=>{if(button.current?.isConnected)button.current.focus({preventScroll:true})})}
  const preview=(target,model,el)=>{
   try{warn('');button.current=el;ask(present(p,target,model))}
   catch(e){warn(e.message)}
  }
  const confirm=()=>{
   try{chooseRoute(p,prompt);go('close')}catch(e){warn(e.message);finish()}
  }
  useLayoutEffect(()=>{
   inner.current.inert=!!prompt
   if(prompt)cancel.current?.focus({preventScroll:true})
   else list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
  },[row?.id,prompt])
  const keys=e=>{
   if(ime(e))return
   if(e.key==='Escape'&&(prompt||query)){
    e.preventDefault();e.stopPropagation()
    if(prompt)finish()
    else{search('');input.current?.focus()}
    return
   }
   if(prompt){
    if(e.key==='Tab'){
     e.preventDefault();e.stopPropagation()
     if(e.target===cancel.current&&!proceed.current.disabled)proceed.current.focus()
     else cancel.current.focus()
    }
    return
   }
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){
    e.preventDefault();e.stopPropagation();input.current?.focus();input.current?.select();return
   }
   const focused=list.current?.contains(e.target)
   if(!focused&&e.target!==input.current)return
   if(!rows.length)return
   let target=index
   if(e.key==='ArrowDown')target=focused?Math.min(rows.length-1,index+1):0
   else if(e.key==='ArrowUp')target=focused?Math.max(0,index-1):rows.length-1
   else if(focused&&e.key==='Home')target=0
   else if(focused&&e.key==='End')target=rows.length-1
   else return
   e.preventDefault();e.stopPropagation()
   select(rows[target].id);warn('');list.current.children[target]?.focus()
  }
  return <section className="pn-connections" {...tid('root')} aria-label="本机接入" onKeyDown={keys}>
   <div className="pn-inner" ref={inner}>
    <Active p={p} go={go}/>
    <div className="pn-summary" data-testid="connections-summary" role="status" aria-label="接入概览">
     <div><span>范围</span><strong>{local?'本机 CLI':'额度池'}</strong></div>
     <div><span>可用</span><strong>{readyCount}<small> / {local?range.length:routeCount}</small></strong></div>
     <div><span>当前</span><strong title={activeRow?.name}>{activeRow?.name||'未选择'}</strong></div>
     <div className="pn-summary-state"><i data-state={rangeState==='可直连'||rangeState==='可选择'?'ready':rangeState==='扫描中'?'pending':'muted'} aria-hidden="true"/><span>{rangeState}</span></div>
    </div>
    <div className="pn-filter">
     <div className="pn-mode" role="group" aria-label="接入方式">
      <button type="button" {...tid('local')} aria-pressed={local} onClick={()=>reset('local')}>本机 CLI <span>{data.local.filter(r=>r.ready).length}/{data.local.length}</span></button>
      <button type="button" {...tid('pool')} aria-pressed={!local} onClick={()=>reset('pool')}>额度池 <span>{data.pool.length}</span></button>
     </div>
     <label className="pn-search"><Icon n="search"/>
      <input type="search" aria-label="查找接入" {...tid('search')} ref={input} autoComplete="off" spellCheck={false} maxLength={128}
       placeholder={local?'搜索智能体或提供方':'搜索站点、模型或分组'} value={query} onChange={e=>{select(null);search(e.target.value);warn('')}}/>
     </label>
     <select className="pn-sort" {...tid('sort')} aria-label="排序接入" value={sort} onChange={e=>{setSort(e.target.value);warn('')}}>
      <option value="active">当前优先</option>
      <option value="ready">可用优先</option>
      <option value="name">按名称</option>
     </select>
     <button type="button" className="pn-only" {...tid('only')} aria-pressed={only} onClick={()=>{toggle(!only);warn('')}}>{only&&<Icon n="check"/>}仅可选</button>
    </div>
    {error&&<p className="pn-error" role="alert">{error}</p>}
    {row?<div className="pn-split">
     <div className="pn-list" role="listbox" ref={list} aria-label={local?'本机智能体':'中转站额度池'}>
      {rows.map((r,i)=><button key={r.id} type="button" role="option" {...tid('row')} aria-selected={i===index} tabIndex={i===index?0:-1}
       onClick={()=>{select(r.id);warn('')}}>
       <BrandMark name={r.name} id={local?r.id:undefined} provider={local?r.provider:r.name} size={22}/>
       <span><strong title={r.name}>{r.name}</strong>
        <small>{local?r.state:money(r.balance)+' · '+(r.ready?r.routes.filter(v=>v.ready).length+' 条可选':r.state||'无可选通道')}</small>
       </span>
       {r.active&&<em>当前</em>}
      </button>)}
     </div>
     <Details key={JSON.stringify([kind,row.id,row.model])} row={row} p={p} go={go} ask={preview} warn={warn}/>
    </div>:<div className="pn-none">
     <strong>{query||only?'没有匹配的接入方式':!local?'暂未添加中转站':p.agentScan==='pending'?'正在扫描本机 CLI…':p.agentScan==='failed'?'未能读取本机智能体':'暂未检测到本机智能体'}</strong>
     <button type="button" {...tid('empty')} onClick={()=>query||only?reset():go(local?'agents':'treasury')}>{query||only?'清除筛选':local?'前往 CLI 管理':'前往司库配置'}</button>
    </div>}
    <div className="pn-footer" role="group" aria-label="接入管理">
     {links.map(([id,title])=><button key={id} type="button" {...tid(id)} onClick={()=>go(id)}>{title}<Icon n="small"/></button>)}
    </div>
   </div>
   {prompt&&<div className="pn-confirm">
    <div role="alertdialog" aria-label="确认切换通道" aria-modal="true">
     <h3>切换到{prompt.name}？</h3>
     <strong>{[display(prompt.model),prompt.group].filter(Boolean).join(' · ')}</strong>
     <p>{prompt.kind==='local'?'使用本机 CLI 的登录与权限，调用可能联网计费。':'使用所选站点的 API 密钥，调用可能消耗站点余额。'}草稿会保留，此操作不会发送消息。</p>
     {!!p.messages?.length&&<small>已有对话切换通道后，可能还需在驾驶舱确认交接。</small>}
     <div className="pn-actions">
      <button type="button" ref={cancel} {...tid('cancel')} onClick={finish}>取消</button>
      <button type="button" ref={proceed} {...tid('confirm')} disabled={!!p.disabled||p.streaming} className="pn-primary" onClick={confirm}>确认切换</button>
     </div>
    </div>
   </div>}
  </section>
 }
}
