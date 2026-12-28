'use strict'
const {water,siteRows,filterSites,keyGroups,groupName,amount,lotIssue}=require('./treasury-state.cjs')
const strategies={balanced:['均衡','综合成本和响应速度选择线路。'],cost:['成本优先','优先使用价格最低的可用线路。'],latency:['速度优先','优先选择响应快的线路。'],priority:['按优先级','按站点的优先级调度。']}
const titles={site:'添加中转站',key:'添加 API 密钥',calibrate:'校准余额',lot:'记一笔充值',remove:'删除中转站',revoke:'移除密钥'}
const tid=id=>({'data-testid':'bt-'+id})
const cash=(value,format)=>Number.isFinite(value)?format(value):'—'
exports.createTreasury=(React,Icon)=>{
 const {useLayoutEffect,useState,useEffect,useRef,useMemo}=React
 function Modal({mode,night,busy,onClose,submit,err,children}){
  const ref=useRef()
  useLayoutEffect(()=>{
   const el=ref.current,origin=document.activeElement
   el.showModal()
   el.querySelector('input:not([disabled])')?.focus()
   return ()=>{el.close();if(origin?.isConnected)origin.focus({preventScroll:true})}
  },[])
  const danger=mode==='remove'||mode==='revoke'
  return <div className={'br bt-layer '+(night?'night':'day')}>
   <dialog className="bt-modal" ref={ref} aria-labelledby="bt-title" onKeyDown={e=>{
     e.stopPropagation()
     if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.preventDefault();if(!busy)onClose()}
    }} onCancel={e=>{e.preventDefault();if(!busy)onClose()}}>
    <form onSubmit={e=>{e.preventDefault();if(!busy)submit()}} autoComplete="off">
     <header><h2 id="bt-title">{titles[mode]}</h2><button type="button" aria-label="关闭" onClick={onClose} disabled={busy}><Icon n="close"/></button></header>
     <fieldset disabled={!!busy}>{children}</fieldset>
     {err&&<p role="alert">{err}</p>}
     <footer><button type="button" onClick={onClose} disabled={busy}>取消</button>
      <button {...tid('submit')} className={danger?'bt-danger':'bt-primary'} type="submit" disabled={busy}>{busy?'处理中…':danger?'确认'+titles[mode].slice(0,2):'保存'}</button>
     </footer>
    </form>
   </dialog>
  </div>
 }
 const field=(name,label,value,set,placeholder='',type='text')=><label>{label}<input name={name} type={type} autoComplete={type==='password'?'new-password':'off'} placeholder={placeholder} value={value} onChange={e=>set(e.target.value)} spellCheck={false}/></label>
 const amounts=(a,setA,b,setB)=><div className="bt-pair">{field('paidCny','实付金额（元）',a,setA,'可填 0')}{field('receivedUsd','到账额度（美元）',b,setB,'大于 0')}</div>
 function QuickAdd(p){
  const {mode,targetSiteId:id,paidCny:a,receivedUsd:b}=p
  const groups=keyGroups(p.groups,id,p.targetGroupId)
  const submit=()=>{
   if(!p.available)return p.setErr('本机服务未连接，请稍后重试。')
   if(mode==='site'){
    if(!p.siteName.trim())return p.setErr('请填写中转站名称。')
    try{
     const url=new URL(p.baseUrl.trim())
     if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error()
    }catch{return p.setErr('请填写完整的 HTTP 或 HTTPS 根地址，去掉账号、密码与查询参数。')}
    if((a.trim()||b.trim())&&lotIssue(a,b))return p.setErr(lotIssue(a,b))
   }else{
    if(!p.sites.some(s=>s.id===id))return p.setErr('请选择可用的站点。')
    if(mode==='key'){
     if(p.apiKey.trim().length<8)return p.setErr('请填写完整的密钥，至少 8 位。')
     if(p.targetGroupId&&!groups.some(g=>g.id===p.targetGroupId))return p.setErr('分组已变更，请重新选择。')
    }
    if(mode==='calibrate'&&amount(p.calUsd)===null)return p.setErr('请输入余额，余额为零时请填 0。')
   }
   return p.submit()
  }
  return <Modal {...p} night={p.bridgeNight} submit={submit}>
   {mode==='site'?<>
    {p.firstSite&&<p>先创建中转站，保存后即可为它添加密钥。</p>}
    {field('siteName','站点名称',p.siteName,p.setSiteName,'例如 我的中转站')}
    {field('baseUrl','根地址（省略 /v1）',p.baseUrl,p.setBaseUrl,'https://')}
    <label>面板类型<select name="panelKind" value={p.panelKind} onChange={e=>p.setPanelKind(e.target.value)}>
     <option value="sub2api">Sub2API</option><option value="new-api">New API</option><option value="one-api">One API</option><option value="generic-openai">OpenAI 兼容</option>
    </select></label>
    <p>首次充值（可选）</p>{amounts(a,p.setPaidCny,b,p.setReceivedUsd)}
   </>:<>
    <label>所属站点<select value={id} name="site" onChange={e=>{
     const sid=e.target.value
     p.setTargetSiteId(sid);p.setTargetGroupId('');p.setApiKey('');p.setErr('')
     p.setCalUsd(String(p.sites.find(s=>s.id===sid)?.balanceUsd??''))
    }}>{p.sites.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {mode==='key'?<>
     <label>限定分组<select name="group" value={p.targetGroupId} onChange={e=>p.setTargetGroupId(e.target.value)}>
      {p.targetGroupId&&!groups.some(g=>g.id===p.targetGroupId)&&<option disabled value={p.targetGroupId}>分组已变更，请重新选择</option>}<option value="">全部分组</option>{groups.map(g=><option key={g.id} value={g.id}>{g.label}</option>)}
     </select></label>
     {field('label','密钥名称',p.keyLabel,p.setKeyLabel)}
     {field('apiKey','API 密钥',p.apiKey,p.setApiKey,'粘贴密钥','password')}
     <p>使用 Windows 在本机加密保存。关闭窗口后清空未保存的输入。</p>
    </>:<>{field('balance','当前余额（美元）',p.calUsd,p.setCalUsd)}<p>保存后将替换该站点的余额记录。</p></>}
   </>}
  </Modal>
 }
 function SiteAction({p,action,onClose}){
  const {mode,id,name}=action
  const [a,A]=useState(''),[b,B]=useState(''),[note,N]=useState(''),[err,error]=useState(''),[busy,wait]=useState(false)
  async function submit(){
   if(mode==='lot'&&lotIssue(a,b))return error(lotIssue(a,b))
   wait(true)
   try{
    if(mode==='lot')await p.onAddLot(id,amount(a),amount(b),note.trim())
    else if(mode==='revoke')await p.onDeleteKey(id)
    else await p.onDeleteSite(id,name)
    onClose()
   }catch{error('操作未完成，请稍后重试。');wait(false)}
  }
  return <Modal {...{mode,night:p.bridgeNight,busy:busy||p.busy,onClose,err,submit}}>
   <strong>{name}</strong>
   {mode==='lot'?<>{amounts(a,A,b,B)}{field('note','备注（可选）',note,N)}</>:<p>{mode==='remove'?'删除后将无法继续使用此站点及其关联密钥。':'此密钥将无法再用于发起请求。'}此操作无法撤销。</p>}
  </Modal>
 }
 const BrandMark=require("./BrandMark.jsx")(React)
 function Site({p,row,ask}){
  const {pool,keys,lots,groups}=row,{siteId:id,siteName:name}=pool
  const status=p.health(pool),pct=water(pool.balanceRatio)
  const [open,show]=useState(false)
  const button=(key,title,fn,cls='')=><button {...tid(key)} className={cls} disabled={!!p.busy} onClick={fn}>{title}</button>
  return <section className="bt-site" data-testid="pt-quota-provider-card">
   <header>
    <BrandMark name={name} provider={name} size={25}/>
    <div className="bt-domain"><h3>{name}</h3><span title={pool.baseUrl}>{pool.baseUrl}</span></div>
    <span className="bt-health" data-tone={status.tone}>{status.label}</span>
    <div className="bt-amount">{cash(pool.balanceUsd,p.usd)}
     {pct!==null&&<div className="bt-meter" role="meter" aria-label="余额占比" aria-valuemin="0" aria-valuemax="100" aria-valuenow={pct}><i style={{width:pct+'%'}}/></div>}
    </div>
   </header>
   <div className="bt-data">
    <span>启用密钥 <b>{pool.enabledKeyCount??0}</b></span><span>分组 <b>{groups.length}</b></span>
    <span>每美元 <b>{cash(pool.unitPriceCnyPerUsd,v=>p.cny(v,4))}</b></span>
    <span>近 7 天支出 <b>{cash(pool.spend7dCny,p.cny)}</b></span>
   </div>
   <div className="bt-actions">
    <button data-testid={/digitalcats/i.test(name)?'pt-channel-config-digitalcats':'bt-config'} className="bt-tint" disabled={!!p.busy} onClick={()=>p.onOpenAddKey(id)}>添加密钥</button>
    {button('sync','同步余额',()=>p.onSyncSite(id))}
    {button('login','登录',()=>p.onOpenLogin(id))}
    {button('probe','检测',()=>p.onProbeSite(id))}
    {button('calibrate','校准',()=>p.onOpenCalibrate(id))}
    {button('add-lot','记充值',()=>ask({mode:'lot',id,name}))}
    <button {...tid('details')} aria-expanded={open} onClick={()=>show(!open)}>{open?'收起':'详情'}<Icon n="small"/></button>
   </div>
   {open&&<div className="bt-details">
    {keys.length===0?<span>还没有添加密钥</span>:keys.map(k=><div className="bt-key" key={k.id}>
     <b>{k.label}</b><span>{k.enabled?'已启用':'已停用'} · ••••{String(k.keyTail||'').slice(-4)}</span>
     {button('test-key','测活',()=>p.onTestKey(k.id))}
     {button('delete-key','移除',()=>ask({mode:'revoke',id:k.id,name:k.label}),'bt-red')}
    </div>)}
    <div>{pool.panelKind}　并发 {pool.userConcurrency??'—'}　充值 {lots.length} 笔　余额折合 {cash(pool.estimatedBalanceCny,p.cny)}</div>
    {!!groups.length&&<details><summary>分组与倍率</summary>{groups.map(g=><span key={g.id}>{groupName(g)}　</span>)}</details>}
    {button('delete-site','删除中转站',()=>ask({mode:'remove',id,name}),'bt-red')}
   </div>}
  </section>
 }
 function Policy({p}){
  const data=p.analytics,settings=data?.settings,strategy=settings?.strategy||'balanced'
  const trend=data?.dailyTrend||[],max=Math.max(.01,...trend.flatMap(d=>[d.officialCny||0,d.paidCny||0]))
  const toggle=(id,k,label)=><button role="switch" {...tid(id)} disabled={!settings||!!p.busy} aria-checked={!!settings?.[k]} onClick={()=>p.onUpdatePoolSettings({[k]:!settings[k]})}>{label}<i/></button>
  return <aside className="bt-side">
   <section><h3>调度偏好</h3>
    <div data-testid="pt-schedule-pref" className="bt-policies" data-state={strategy}>
     {Object.entries(strategies).map(([id,[label]])=><button key={id} data-testid={'pt-schedule-pref-'+id} data-state={strategy===id?'selected':'idle'} aria-pressed={strategy===id} disabled={!settings||!!p.busy} onClick={()=>p.onUpdatePoolSettings({strategy:id})}>{label}</button>)}
    </div>
    <p>{settings?strategies[strategy]?.[1]:'暂未获取配置，请刷新重试。'}</p>
    {toggle('key-failover','autoKeyFailover','密钥失效时自动切换')}
    {toggle('relay-failover','autoRelayFailover','允许切换中转站')}
   </section>
   <section><h3>最近七天</h3>
    <div className="bt-cost"><b>{cash(data?.total7dPaidCny,p.cny)}</b><span>节省 {cash(data?.total7dSavingCny,p.cny)}</span></div>
    {trend.length>0&&<div className="bt-bars">{trend.map(d=><div key={d.date} title={d.date+'　实付 '+cash(d.paidCny,p.cny)+'　官方 '+cash(d.officialCny,p.cny)}>
     <div><i style={{height:(d.officialCny||0)*100/max+'%'}}/><i style={{height:(d.paidCny||0)*100/max+'%'}}/></div><span>{d.label?.slice(-2)||d.date.slice(-2)}</span>
    </div>)}</div>}
    <p>今日调用 {data?.todayCalls??'—'} 次　{data?.todayTokens?.toLocaleString()??'—'} tokens</p>
   </section>
  </aside>
 }
 function Page(p){
  const a=p.analytics,ref=useRef()
  const [term,search]=useState(''),[filter,select]=useState('all'),[action,ask]=useState(null)
  const rows=useMemo(()=>siteRows(p),[a,p.sites,p.lots,p.keys,p.groups])
  const matches=filterSites(rows,term,filter)
  useEffect(()=>{
   const find=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'&&!document.querySelector('dialog[open]')){e.preventDefault();ref.current?.select()}}
   window.addEventListener('keydown',find)
   return ()=>window.removeEventListener('keydown',find)
  },[])
  return <div className="bt-page" data-testid="surface-treasury">
   <div className="bt-wrap">
    <div className="bt-heading"><h1>额度与账单</h1>
     <button onClick={p.onRefresh} disabled={!!p.busy}><Icon n="reset"/>刷新</button>
     <button onClick={p.onInspectAll} disabled={!!p.busy||!rows.length}>全部巡检</button>
     <button {...tid('add-site')} onClick={p.onOpenAddSite} className="bt-primary" disabled={!!p.busy}>＋ 添加中转站</button>
    </div>
    <div className="bt-summary">
     <div><span>站点总余额</span><b data-testid="pt-quota-total">{a?.balanceSiteCount?cash(a.totalBalanceUsd,p.usd):'待同步'}</b></div>
     <div><span>可核验资产</span><b>{cash(a?.verifiableAssetCny,p.cny)}</b></div>
     <div><span>今日实付</span><b>{cash(a?.todayPaidCny,p.cny)}</b></div>
     <div><span>今日节省</span><b>{cash(a?.todaySavingCny,p.cny)}</b></div>
    </div>
    <div className="bt-board">
     <div data-testid="pt-quota-provider-list">
      <div className="bt-tools">
       <h3>中转站 <span>{matches.length}</span></h3>
       <label><Icon n="search"/><input ref={ref} {...tid('search')} aria-label="搜索中转站" placeholder="站点、地址或密钥名称" value={term} onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.stopPropagation();search('')}}}/></label>
       <select {...tid('filter')} aria-label="站点状态" value={filter} onChange={e=>select(e.target.value)}>
        <option value="all">全部状态</option><option value="missing">缺少密钥</option><option value="low">低额预警</option><option value="cooldown">冷却中</option>
       </select>
      </div>
      {!matches.length&&<div className="bt-empty" {...tid('empty')} role="status">{rows.length?<>没有匹配的中转站<button {...tid('reset')} onClick={()=>{select('all');search('')}}>清除筛选</button></>:<><p>还没有中转站，添加一个站点后即可管理密钥、余额和巡检。</p><button {...tid('add-site-empty')} className="bt-primary" onClick={p.onOpenAddSite} disabled={!!p.busy}>＋ 添加第一个中转站</button></>}</div>}
      {matches.map(row=><Site key={row.pool.siteId} p={p} row={row} ask={ask}/>)}
     </div>
     <Policy p={p}/>
    </div>
   </div>
   {action&&<SiteAction p={p} action={action} onClose={()=>ask(null)}/>}
  </div>
 }
 return {Page,QuickAdd}
}
