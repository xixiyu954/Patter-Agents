'use strict'
const tid=id=>({'data-testid':'tx-client-'+id})
const {createUseClients}=require('./features/relay/client-state.cjs')
const amount=v=>Number(v||0).toLocaleString('zh-CN')
const time=v=>new Date(v).toLocaleTimeString('zh-CN',{hour12:false})
module.exports=(React,B)=>{
 const useClients=createUseClients(React)
 return function Clients(props){
  const {gw,busy}=props
  const {view,form,confirm,setConfirm,note,query,search,opened,expand,rows,site,name,change,begin,init,
   write,submit,copy,accept,list,refresh,choices,selected,backup,canSubmit}=useClients(props)
  const saving=busy==='clientAdd'||busy==='clientEdit'
  return <section className="gc-panel" aria-label="网关客户端">
   <div className="gc-nav">
    <B kind="flat" id="client-keys" aria-pressed={view==='keys'} onClick={()=>change('keys')}>客户端 · {list.length}</B>
    <B kind="flat" id="client-logs" aria-pressed={view==='logs'} onClick={()=>change('logs')}>请求明细</B>
    <span/><B n="refresh" title="刷新用量" disabled={busy} onClick={refresh}/>
    {view==='keys'&&!form&&<B kind="primary" id="client-new" disabled={busy||gw.needsRebind||!gw.running} onClick={init}>添加客户端</B>}
   </div>
   {note&&<p role="status" className="gc-note">{note}</p>}
   {view==='logs'?<>
    <input {...tid('search')} type="search" placeholder="搜索客户端、站点、模型、状态或请求 ID" aria-label="搜索网关请求" value={query} onChange={e=>search(e.target.value)}/>
    <div className="gc-list">{rows.map(r=><div key={r.id}>
     <button className="gc-trace" {...tid('request')} aria-expanded={opened===r.id} onClick={()=>expand(opened===r.id?'':r.id)}>
      <span>{time(r.started)}</span><b>{r.name}</b><span>{r.destination}</span>
      <span data-bad={r.code>=400}>{r.code||''} {r.status}</span><span>{amount(r.tokens)} tokens</span>
     </button>
     {opened===r.id&&<div className="gc-detail"><b>{r.model}</b>　{r.protocol}　{amount(r.ms)} ms<br/>{new Date(r.started).toLocaleString('zh-CN')}　{r.detail}<br/>请求 ID　{r.id}</div>}
    </div>)}
    {!rows.length&&<p className="gc-muted">{query?'无匹配记录':'转发后会在这里显示每次请求实际使用的站点。'}</p>}</div>
    <small>最近 100 次请求 · 仅显示必要信息。用请求 ID 对照响应头，展开可查实际通道和凭据编号。</small>
   </>:form?<form className="gc-form" onSubmit={e=>{e.preventDefault();submit()}}>
    <label>客户端名称<input autoFocus={!form.id} required {...tid('name')} readOnly={!!form.id||saving} maxLength={32} placeholder="例如，分镜工作台" value={form.name} onChange={e=>write({name:e.target.value})}/></label>
    <label>主通道<select {...tid('route')} value={selected} disabled={!!form.id||saving} onChange={e=>write({route:choices[+e.target.value],fallback:null})}>
     {selected<0&&<option value="-1" disabled>{name(form.route)} · 已失效</option>}
     {choices.map((c,i)=><option key={i} value={i}>{name(c)}</option>)}
    </select></label>
    {!form.id&&<label className="gc-span">上游 429 后的下一次新请求<select {...tid('fallback')} disabled={saving} value={form.fallback&&backup<0?-2:backup} onChange={e=>write({fallback:choices[+e.target.value]||null})}>
     {form.fallback&&backup<0&&<option value="-2" disabled>{name(form.fallback)} · 已失效</option>}
     <option value="-1">仍使用主通道</option>
     {choices.map((c,i)=>c.model===form.route.model&&c.keyId!==form.route.keyId?<option key={i} value={i}>冷却期内使用 {name(c)}</option>:null)}
    </select><small>原请求不重发。指定后备后，新请求可能发往另一站点并计费，冷却结束回到主通道。</small></label>}
    {[['daily','每日请求数',1,1000000],['rpm','每分钟请求数',1,6000],['concurrency','同时转发上限',1,4],['dailyTokens','每日 Token 上限 · 0 为不限',0,1000000000]].map(([id,n,min,max])=><label key={id}>{n}<input {...tid(id)} type="number" min={min} max={max} step="1" required readOnly={saving} value={form[id]} onChange={e=>write({[id]:e.target.value})}/></label>)}
    <small className="gc-span">按本机自然日统计实际转发，含上游拒绝。Token 按上游已报用量累计，达到后暂停新请求，在途可能超额。同名客户端沿用今日用量。</small>
    <div className="tx-foot gc-span"><B type="button" disabled={saving} onClick={()=>begin(null)}>取消</B><B type="submit" id="client-save" kind="primary" disabled={busy||!canSubmit}>{form.id?'保存限额':'创建客户端'}</B></div>
   </form>:<>
    <div className="gc-list">{list.map(c=><div key={c.id} className="gc-card" {...tid('row')}>
     <div><b>{c.name}</b><small>{c.disabled?'绑定已失效':c.until?'后备至 '+time(c.until):name(c.route)}</small>
     {c.fallback&&<small>后备　{site(c.fallback)}</small>}</div>
     <div><b>今日 {amount(c.today)} / {amount(c.daily)}</b><progress value={Math.min(c.today,c.daily)} max={c.daily} aria-label="今日请求用量"/><small>{amount(c.tokens)}{c.dailyTokens?' / '+amount(c.dailyTokens):''} tokens</small></div>
     <div><b>在途 {c.active} / {c.concurrency}</b><small>每分钟 {c.rpm} 次</small></div>
     <div className="gc-actions">
      <B id="client-copy" disabled={busy||c.disabled} onClick={()=>copy(c)}>复制</B>
      <B id="client-edit" disabled={busy||c.disabled} onClick={()=>begin(c)}>限额</B>
      <B id="client-rotate" disabled={busy||c.disabled} onClick={()=>setConfirm({id:c.id,name:c.name,rotate:true})}>轮换</B>
      <B id="client-revoke" disabled={busy} onClick={()=>setConfirm({id:c.id,name:c.name})}>撤销</B>
     </div></div>)}
     {!list.length&&<p className="gc-muted">为每个应用分配专属令牌，分别控制今日请求数、Token 和并发。网关默认令牌不受这些限额约束。</p>}
    </div>
    {confirm&&<div className="gc-nav" role="alert"><p>{confirm.name} 的旧令牌将无法发起新请求。在途请求继续。</p><span/><B onClick={()=>setConfirm(null)}>取消</B><B id="client-confirm" kind="danger" disabled={busy} onClick={accept}>确认{confirm.rotate?'轮换':'撤销'}</B></div>}
    <small>仅供本机使用。关闭网关会撤销全部临时令牌，保留用量与请求明细。默认令牌仅适合自用。</small>
   </>}
  </section>
 }
}