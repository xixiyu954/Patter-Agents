'use strict'
const vm=require('./cockpit-accounts-model.cjs')
const {quotaStore}=require('./cockpit-quota.cjs')
const {safe,number,stamp,list,platformName}=vm
const tid=id=>({'data-testid':'cta-'+id})
const statuses={queued:'排队中',running:'进行中',cancelling:'正在取消',cancelled:'已取消',interrupted:'已中断',completed:'已完成',failed:'失败'}
const phases={available:'可用',unavailable:'暂不可用',failed:'查询失败',stale:'已过期'}
const agentIds={
 gemini:'gemini-cli',gemini_cli:'gemini-cli',claude:'claude-code',claude_code:'claude-code',claude_manager:'claude-code',
 cursor:'cursor-cli',kiro:'kiro-cli',antigravity_ide:'antigravity',qoder:'qoder-global',qoder_cn:'qoder-cn',
 workbuddy_ai:'workbuddy',trae:'trae-cli',trae_cn:'trae-cli',codebuddy_cn:'codebuddy',codebuddy_cn_cli:'codebuddy',minimaxcode:'minimax-code'
}
module.exports=function createCockpitAccounts(React,Icon){
 const {useState,useLayoutEffect,useRef}=React
 const BrandMark=require('./BrandMark.jsx')(React)
 function Button({id,icon,children,...props}){
  return <button type="button" {...(id?tid(id):{})} {...props}>{icon&&<Icon n={icon}/>}{children}</button>
 }
 function Confirm({request,close,commit}){
  const ref=useRef(null)
  useLayoutEffect(()=>{
   const node=ref.current,prior=document.activeElement
   node.showModal()
   node.querySelector('button').focus({preventScroll:true})
   return ()=>{node.close();if(prior?.isConnected)prior.focus({preventScroll:true})}
  },[])
  return <dialog ref={ref} className="cta-review" aria-label={request.title} aria-describedby="cta-review-message"
   onCancel={e=>{e.preventDefault();e.stopPropagation();close()}}
   onKeyDown={e=>{e.stopPropagation();if(e.key==='Escape'&&!e.nativeEvent?.isComposing){e.preventDefault();close()}}}>
   <h3>{request.title}</h3>
   <p id="cta-review-message">{request.detail}</p>
   <div className="cta-line">
    <Button id="cancel" onClick={close}>取消</Button>
    <Button id="confirm" className="cta-primary" onClick={commit}>确认{request.title}</Button>
   </div>
  </dialog>
 }
 function Window({row,name}){
  const {n,text,note}=vm.windowSummary(row)
  return <div className="cta-window">
   <span>{name}</span>
   {n===null?<span/>:<progress aria-label={name+'剩余额度'} max="100" value={n}/>}
   <b>{text}</b><small>{note}</small>
  </div>
 }
 function Quota({quota}){
  const when=stamp(quota.updatedAt),{status,windows,next}=vm.accountQuota(quota)
  const [,expire]=React.useReducer(n=>n+1,0)
  React.useEffect(()=>{
   if(next==null)return
   const timer=setTimeout(expire,Math.max(1,next-Date.now()+1))
   return ()=>clearTimeout(timer)
  },[next])
  return <div className="cta-quota" {...tid('windows')}>
   <small role="status">{phases[status]}{when?' · 更新于 '+when:''}</small>
   {windows.length?windows.map(w=><Window key={w.id} name={w.label} row={w}/>):<p>{status==='stale'?'快照已过期，请刷新额度。':status==='failed'?'额度查询失败，请稍后重试。':'服务方未提供额度明细。'}</p>}
  </div>
 }
 function Tags({row,ask}){
  const [text,edit]=useState('')
  const tag=text.trim(),valid=vm.validTag(tag)
  return <details className="cta-tags">
   <summary>管理标签</summary>
   <div className="cta-line">
    <input {...tid('tag-name')} value={text} maxLength={20} autoComplete="off" spellCheck={false} aria-label="标签名称" placeholder="输入标签原名" onChange={e=>edit(e.target.value)}/>
    <Button id="tag-add" disabled={!valid} onClick={()=>ask('tag',row,{tag,mode:'add'})}>添加</Button>
    <Button id="tag-remove" disabled={!valid} onClick={()=>ask('tag',row,{tag,mode:'remove'})}>移除</Button>
   </div>
   <p>{text&&!valid?'请以汉字、字母或数字开头，可包含空格、短横线和下划线。':'最多 20 个字符。移除标签时请填写原名。'}</p>
  </details>
 }
 function AccountTest({row,ask}){
  const [model,edit]=useState('')
  return <details className="cta-test">
   <summary>指纹评测</summary>
   <p>按这个账号实际支持的模型填写。评测会发送多次请求，可能计费。</p>
   <div className="cta-line">
    <input {...tid('benchmark-model')} value={model} aria-label="评测模型 ID" placeholder="模型 ID" spellCheck={false} autoComplete="off" maxLength={200} onChange={e=>edit(e.target.value)}/>
    <Button id="account-test" disabled={!vm.validModel(model)} onClick={()=>ask('startAccountTest',row,{model})}>核对评测</Button>
   </div>
  </details>
 }
  function AccountCard({a,bound,quota,platform,canSwitch,ask,read,selected,onSelect}){
   const expiry=a.expiresAt||a.subscriptionExpiresAt||a.subscription?.expiresAt
   const expiryText=expiry?('订阅有效期 '+stamp(expiry)):'订阅有效期未提供'
   return <article className="cta-account-card" {...tid('row')} data-selected={selected?'yes':'no'}>
    <div className="cta-card-top">
     <label className="cta-card-select" title={selected?'取消选择':'选择账号'}><input type="checkbox" aria-label={(selected?'取消选择':'选择账号')+' '+a.label} checked={selected} onChange={onSelect}/><span className="cta-card-check"/></label>
     <div className="cta-card-identity"><BrandMark id={agentIds[platform]||platform} name={platformName(platform)} size={24}/><div><b title={a.label}>{a.label}</b><small>{a.plan||'套餐未提供'} · {a.tags?.length?a.tags.join(' · '):'未添加标签'}</small></div></div>
     {(a.current||bound)&&<span className="cta-card-current" data-default={bound?"yes":"no"}>{bound?(a.current?"当前 · 默认":"默认实例"):"当前"}</span>}
    </div>
    <div className="cta-card-meta"><span>使用状态</span><b>{a.paused===true?'已暂停':a.paused===false?'可用':'状态未提供'}</b><span>{expiryText}</span></div>
    {quota?<Quota quota={quota}/>:<div className="cta-card-empty">额度尚未读取 · 点击“额度”查看本地快照，刷新会向服务方查询</div>}
    <div className="cta-card-actions">
     <Button id="quota" icon="level" title="查看额度" onClick={()=>read('quota',a)}>额度</Button>
     <Button id="refresh" icon="reset" title="联网刷新额度" onClick={()=>ask('refresh',a)}>刷新</Button>
     {canSwitch&&<Button className="cta-quiet" id="switch" icon="transfer" title="切换当前账号" onClick={()=>ask('switch',a)}>切换</Button>}
     {platform==='codex'&&<Button className="cta-quiet" icon="tag" title="管理标签" onClick={e=>e.currentTarget.closest('.cta-account-card')?.querySelector('.cta-tags summary')?.click()}>标签</Button>}
    </div>
    {platform==='codex'&&<><Tags row={a} ask={ask}/><AccountTest row={a} ask={ask}/></>}
   </article>
  }
 function Accounts({s,patch,read,ask}){
  const {info,platform,accounts,quotas}=s
  const [filter,search]=useState('')
  const [selected,select]=useState(()=>new Set())
  const results=accounts?.filter(a=>[a.label,a.plan,...a.tags].join(' ').toLowerCase().includes(filter.trim().toLowerCase()))
  useLayoutEffect(()=>{select(old=>old.size?new Set(accounts?.filter(a=>old.has(a.id)).map(a=>a.id)):old)},[accounts])
  return <>
   <div className="cta-line">
    <BrandMark id={agentIds[platform]||platform} name={platformName(platform)} size={22}/>
     <select aria-label="账号平台" {...tid('platform')} value={platform} onChange={e=>{
     search('');select(new Set());patch({platform:e.target.value,codex:null,accounts:null,quotas:new Map(),notice:'',error:''})
    }}>
     {info.platforms.map(id=><option key={id} value={id}>{platformName(id)}</option>)}
    </select>
     {accounts?.length>1&&<input type="search" aria-label="按显示名、套餐或标签筛选" placeholder="筛选账号" value={filter} onChange={e=>search(e.target.value)}/>}
    {platform==='codex'&&<Button id="codex-status" onClick={()=>read('codexStatus')}>默认实例状态</Button>}
    <Button className="cta-primary cta-right" id="load" onClick={()=>{search('');return read('accounts')}}>{accounts?'重新读取':'读取账号'}</Button>
   </div>
   {platform==='codex'&&s.codex&&<p className="cta-result" {...tid('codex-result')}>Codex · {s.codex.running?'运行中':'未运行'}　{s.codex.bound?safe(s.codex.account?.label,'已绑定账号'):'未绑定账号'}</p>}
   {!accounts?<div className="cta-empty">
    <Icon n="shield"/>
    <h3>查看 {platformName(platform)} 的本机账号</h3>
    <p>点击「读取账号」后显示脱敏名称、套餐和标签。<br/>查看额度和联网刷新需要单独操作。</p>
   </div>:!results.length?<div className="cta-empty">{accounts.length?'没有匹配的账号。':'暂无账号，请打开 Cockpit Tools 登录后重新读取。'}</div>:
    <div className="cta-section">
     <div className="cta-card-summary"><p>{results.length} 个账号 · 查看额度读取已有快照，联网刷新会向平台查询。</p><small>{selected.size?'已选 '+selected.size+' 个':'选择卡片左上角复核账号'}</small></div>
     {!vm.canSwitch(platform)&&<p>此平台需在 Cockpit Tools 桌面端切换账号。</p>}
     <div className="cta-account-grid">{results.map(a=><AccountCard key={a.id} a={a} bound={platform==="codex"&&s.codex?.bound===true&&s.codex.account?.id===a.id} quota={quotas.get(a.id)} platform={platform} canSwitch={vm.canSwitch(platform)} ask={ask} read={read} selected={selected.has(a.id)} onSelect={()=>select(old=>{const next=new Set(old);next.has(a.id)?next.delete(a.id):next.add(a.id);return next})}/>)}</div>
    </div>}
  </>
 }
 function Choose({id,title,rows,index,onChange}){
  return <select {...tid(id)} value={String(index)} aria-label={title} onChange={e=>onChange(Number(e.target.value))}>
   {rows.map((row,i)=><option value={i} key={i}>{safe(row.label,title+' '+(i+1))}</option>)}
  </select>
 }
 function Groups({pool,account,ask}){
  const [index,choose]=useState(0),[other,move]=useState(0)
  const group=pool.groups[index],inside=list(group?.ids).includes(account.id)
  const targets=pool.groups.filter(g=>g!==group&&!list(g.ids).includes(account.id))
  const target=targets[other]
  if(!group)return <p>没有可用分组，请在 Cockpit Tools 中管理分组。</p>
  return <>
   <div className="cta-line">
    <Choose id="group" title="分组" rows={pool.groups} index={index} onChange={i=>{choose(i);move(0)}}/>
    <small>{number(group.count)} 个账号 · {inside?'已加入':'未加入'}</small>
    <Button id={inside?'group-remove':'group-add'} onClick={()=>ask(inside?'groupRemove':'groupAdd',account,{group})}>{inside?'移出分组':'加入分组'}</Button>
   </div>
   {inside&&target&&<div className="cta-line">
    <Choose id="group-target" title="目标分组" rows={targets} index={other} onChange={move}/>
    <Button id="group-move" onClick={()=>ask('groupMove',account,{group,to:target})}>移动到此分组</Button>
   </div>}
  </>
 }
 function Pool({s,read,ask}){
  const {pool}=s
  const [index,choose]=useState(0)
  const account=pool?.accounts[index]
  const included=account&&pool.members.some(m=>m.id===account.id)
  return <>
   <div className="cta-line">
    <div className="cta-body"><h3>Codex API 服务池</h3><p>读取本机 Codex 账号、当前池成员和分组。</p></div>
    <Button id="load-pool" className="cta-primary" onClick={()=>{choose(0);read('pool')}}>读取服务池及分组</Button>
   </div>
   {!pool?<div className="cta-empty"><Icon n="group"/><h3>管理可参与请求分配的账号</h3><p>加入或移出服务池前，会单独确认。</p></div>:<>
    <div className="cta-section">
     <h3>池成员 · {pool.members.length}</h3>
     {!pool.members.length&&<p>当前服务池没有成员。</p>}
     {pool.members.map((m,i)=><div className="cta-line cta-item" key={m.id}>
      <b className="cta-body">{safe(m.label,'成员 '+(i+1))}</b>
      <small>{m.paused===true?'已暂停':m.paused===false?'未暂停':'状态未知'}</small>
      <Button id="remove" onClick={()=>ask('remove',m)}>移出服务池</Button>
     </div>)}
    </div>
    <div className="cta-section">
     <h3>账号与分组</h3>
     {!account?<p>请先在 Cockpit Tools 中登录 Codex。</p>:<>
      <div className="cta-line">
       <Choose id="pool-account" title="Codex 账号" rows={pool.accounts} index={index} onChange={choose}/>
       {included?<small>已在服务池</small>:<Button id="add" onClick={()=>ask('add',account)}>加入服务池</Button>}
      </div>
      <Groups key={account.id} {...{pool,account,ask}}/>
     </>}
    </div>
   </>}
  </>
 }
 function Binding({row,ask}){
  const [index,choose]=useState(0)
  const accounts=list(row.accounts),a=accounts[index]
  const bound=accounts.find(x=>x.id===row.accountId)
  return <div className="cta-item cta-line">
   <div className="cta-body"><b>{safe(row.label,platformName(row.driver))}</b>
    <p>{row.enabled?(row.bound?safe(bound?.label,'已绑定'):'未绑定'):'已停用'}</p>
   </div>
   {row.enabled&&accounts.length>0&&<>
    <Choose title="切换至" rows={accounts} id="binding-account" index={index} onChange={choose}/>
    <Button id="binding-switch" disabled={!a||row.accountId===a.id} onClick={()=>ask('providerSwitch',a,{binding:row})}>切换绑定</Button>
   </>}
  </div>
 }
 function TestTargets({targets,ask}){
  const [index,choose]=useState(0)
  if(!targets)return null
  if(!targets.length)return <p>没有可评测的服务方。也可以在 Codex 账号下填写模型 ID。</p>
  return <div className="cta-item">
   <p>仅测试一个目标。评测会发出多次真实请求，可能计费。</p>
   <div className="cta-line">
    <Choose title="评测目标" rows={targets} id="test-target" index={index} onChange={choose}/>
    <Button id="test-start" disabled={!targets[index]} onClick={()=>ask('startTest',targets[index])}>核对评测</Button>
   </div>
  </div>
 }
 function Batch({row,read,ask}){
  const mode=row.mode==='benchmark'?'基准评测':row.mode==='fingerprint'?'指纹检测':'评测'
  const status=Object.hasOwn(statuses,row.status)?statuses[row.status]:'状态未知'
  return <div className="cta-line cta-item">
   <div className="cta-body"><b>{mode} · {status}</b><small>　{stamp(row.createdAt)}</small>
    <p>共 {number(row.count)} 项 · 完成 {number(row.completed)} · 失败 {number(row.failed)}
     {stamp(row.finishedAt)&&' · 结束于 '+stamp(row.finishedAt)}</p>
   </div>
   {row.canCancel&&ask&&<Button id="test-stop" onClick={()=>ask('cancelTest',row)}>停止评测</Button>}
   {row.id&&read&&<Button id="test-result" onClick={()=>read('testResult',row)}>查看详情</Button>}
  </div>
 }
 function Records({s,read,patch,ask}){
  const {instances,providers,history,active,result}=s
  if(result)return <div className="cta-section">
   <Button id="record-back" icon="back" onClick={()=>patch({result:null})}>返回记录</Button>
   <Batch row={result}/>
   {!list(result.items).length?<p>未提供明细。</p>:list(result.items).map((item,i)=>
    <Window key={i} row={item} name={(i+1)+' · '+(Object.hasOwn(statuses,item.status)?statuses[item.status]:'状态未知')}/>)}
  </div>
  return <>
   <div className="cta-section">
    <div className="cta-line">
     <div className="cta-body"><h3>T3 Code 实例</h3><p>选择实例可查看服务方与账号绑定。</p></div>
     <Button id="instances" onClick={()=>read('instances')}>读取实例</Button>
     <Button id="providers" onClick={()=>read('providers')}>默认实例统计</Button>
    </div>
    {instances?.length===0&&<p>未发现实例。</p>}
    {instances?.map((it,i)=><div className="cta-line cta-item" key={it.id}>
     <b className="cta-body">{safe(it.label,'实例 '+(i+1))}{it.isDefault&&it.label!=='默认实例'?' · 默认':''}</b>
     <small>{it.running?'运行中':'未运行'}</small>
     <Button id="instance-providers" onClick={()=>read('providers',it)}>查看绑定</Button>
    </div>)}
    {providers&&<div className="cta-quota">
     <b>{safe(providers.instance?.label,providers.instance?'所选实例':'默认实例')} · {providers.data.running?'运行中':'未运行'}</b>
     {!list(providers.data.providers).length&&<p>未提供服务方统计。</p>}
     {list(providers.data.providers).map((p,i)=><p key={i}>{p.driver==='claudeAgent'?'Claude Agent':platformName(p.driver)}　账号 {number(p.accounts)} · 实例 {number(p.instances)} · 启用 {number(p.enabled)} · 绑定 {number(p.bound)}</p>)}
     {providers.instance&&list(providers.data.bindings).map(row=><Binding key={row.id} row={row} ask={ask}/>)}
    </div>}
   </div>
   <div className="cta-section">
    <div className="cta-line">
     <div className="cta-body"><h3>Pelican 评测</h3><p>读取历史或选择一个目标做指纹评测。</p></div>
     <Button id="test-targets" onClick={()=>read('testTargets')}>选择目标</Button>
     <Button id="active" onClick={()=>read('active')}>查看进行中</Button>
     <Button id="history" onClick={()=>read('history',0)}>读取历史</Button>
    </div>
    <TestTargets targets={s.targets} ask={ask}/>
    {active===null?<p>暂无进行中的评测。</p>:active&&<Batch row={active} read={read} ask={ask}/>}
    {history&&<>
     <div className="cta-line">
      <small className="cta-body">历史 · 第 {history.offset/20+1} 页</small>
      <Button disabled={!history.offset} onClick={()=>read('history',history.offset-20)}>上一页</Button>
      <Button disabled={!history.more||history.offset+20>9999} onClick={()=>read('history',history.offset+20)}>下一页</Button>
     </div>
     {!history.rows.length&&<p>此页没有记录。</p>}
     {history.rows.map((row,i)=><Batch key={i} row={row} read={read}/>)}
    </>}
   </div>
  </>
 }
 const sections=[['accounts','平台账号'],['pool','API 服务池'],['records','实例与评测']]
 return function CockpitAccounts({call,go}){
  const [s,set]=useState(()=>({...vm.initial(),panel:'accounts',busy:true}))
  const lock=useRef(false),live=useRef(false)
  const patch=changes=>set(prev=>({...prev,...changes}))
  async function perform(job){
   if(!live.current||lock.current)return
   lock.current=true
   patch({busy:true,notice:'',error:'',confirm:null})
   try{
    const result=await job()
    if(live.current)patch(result)
   }catch(e){
    if(live.current)patch({...(s.confirm?.action==='providerSwitch'?{providers:null}:{}),error:safe(e?.message,'请求未完成，请检查 Cockpit Tools 中的状态。')})
   }finally{
    lock.current=false
    if(live.current)patch({busy:false})
   }
  }
  const check=()=>perform(async()=>{
   patch({...vm.initial(),info:null,panel:'accounts'})
   const info=await vm.detect(call)
   return {info,platform:info.platforms.includes('codex')?'codex':info.platforms[0]||'',error:info.error}
  })
  useLayoutEffect(()=>{
   live.current=true
   let disposed=false
   queueMicrotask(()=>{if(!disposed)check()})
   return ()=>{disposed=true;live.current=false}
  },[])
  const read=(action,value)=>perform(()=>{
   // A new Codex enumeration replaces API member handles even if a later
   // groups read fails, so clear that list at the start of the transaction.
   if(action==='pool'||(action==='accounts'&&s.platform==='codex'))patch({pool:null})
   if(action==='accounts')patch({accounts:null,codex:null,quotas:new Map()})
   if(action==='codexStatus')patch({codex:null})
   if(action==='quota'){const quotas=new Map(s.quotas);quotas.delete(value?.id);patch({quotas})}
   if(action==='pool')patch({codex:null})
   if(action==='providers'||action==='instances')patch({providers:null})
   if(action==='testTargets')patch({targets:null})
   return vm.read(call,s,action,value)
  })
  const commit=()=>perform(async()=>{
   const {action,values}=s.confirm
   if(action==='switch')patch({accounts:null,codex:null,quotas:new Map(),pool:null})
   if(action==='refresh'){const quotas=new Map(s.quotas);quotas.delete(values.id);patch({quotas})}
   try{return await vm.apply(call,s,s.confirm)}
   finally{
    // The command can have taken effect even if its receipt was lost.
    if(action==='switch'||action==='refresh')quotaStore.clear(values.platform)
   }
  })
  const ask=(action,row,options)=>{
   if(lock.current||s.confirm)return
   try{patch({confirm:vm.prepare(s,action,row,options),notice:'',error:''})}
   catch(e){patch({error:safe(e?.message,'此操作不可用。')})}
  }
  const {info,platform,busy,panel}=s
  const ready=!!(info?.connected&&platform)
  const label=!info?(busy?'正在检查连接':'连接检查失败'):!info.installed?'未检测到 CLI':!info.connected?'桌面端未连接':!platform?'无可用平台':'已连接'
  const Page=panel==='records'?Records:panel==='pool'?Pool:Accounts
  return <div className="cta-root" {...tid('root')}>
   <fieldset disabled={busy} aria-busy={busy} aria-label="本机 Cockpit Tools">
    <div className="cta-line cta-top">
     <div className="cta-body">
      <h3>Cockpit Tools{info?.version&&<small>　{info.version}</small>}</h3>
      <small className="cta-state" {...tid('status')} data-ok={ready?'yes':'no'}>{label}{ready?' · '+info.platforms.length+' 个可用平台':''}</small>
     </div>
     <Button id="recheck" icon="reset" className="cta-quiet" onClick={check}>重新检查</Button>
     {info?.desktop&&<Button id="open" icon="arrow" onClick={()=>ask('open')}>打开 Cockpit Tools</Button>}
    </div>
    <div className="cta-flow">
     {(s.error||s.notice||busy)&&<div className="cta-message" role={s.error?'alert':'status'} {...tid('message')}>
      {s.error||s.notice||(info?'正在处理…':'正在检查本机连接…')}
     </div>}
     {!ready?!busy&&<div className="cta-empty">
      <Icon n="plug"/>
      <h3>{!info?.installed?'连接本机 Cockpit Tools':!info.connected?'请先启动桌面端':'未检测到兼容平台'}</h3>
      <p>{!info?.installed?'请在连接设置中检查官方命令行工具。':!info.connected?'打开 Cockpit Tools 完成登录，然后重新检查。':'请检查桌面端和命令行工具版本。'}</p>
      <Button id="connections" onClick={()=>go('connections')}>连接设置</Button>
     </div>:<>
      <div className="cta-tabs" role="group" aria-label="账号管理功能">
       {sections.map(([key,label])=><Button key={key} id={'panel-'+key} aria-pressed={panel===key}
        onClick={()=>patch({panel:key,notice:'',error:''})}>{label}</Button>)}
      </div>
      {panel==='pool'&&!info.platforms.includes('codex')?
       <div className="cta-empty">当前连接不支持 Codex 服务池。</div>:<Page {...{s,patch,read,ask}}/>}
     </>}
    </div>
    <div className="cta-line cta-footer">
     <small className="cta-body">账号登录与授权请在官方桌面端完成。</small>
     {ready&&<Button className="cta-quiet" id="connections" onClick={()=>go('connections')}>连接设置</Button>}
     <Button id="mcp" className="cta-quiet" onClick={()=>go('mcp')}>MCP 设置</Button>
    </div>
   </fieldset>
    {s.confirm&&<Confirm request={s.confirm} close={()=>patch({confirm:null})} commit={commit}/>}
  </div>
 }
}
