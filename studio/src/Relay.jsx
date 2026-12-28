'use strict'
const tid=id=>({'data-testid':'relay-'+id})
const stamp=ms=>new Date(ms).toLocaleString('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const short=id=>id.slice(0,16).match(/.{4}/g).join(' ')
const labels={memory:'记忆',flow:'工作流',card:'黑板卡片'}
const statuses={pending:'待审批',approved:'已通过',denied:'已驳回',stale:'原卡已变化',expired:'已过期',published:'已存入记忆'}
const localTime=ms=>{const d=new Date(ms);return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
module.exports=React=>{
 const {useState,useRef,useEffect}=React
 function Confirm({id,children,primary=false,danger=false,disabled,detail,run}){
  const [open,set]=useState(false)
  if(!open)return <button {...tid(id)} disabled={disabled} className={primary?'lv-primary':danger?'lv-danger':''} onClick={()=>set(true)}>{children}</button>
  return <div className="lv-row lv-card">
   <span className="lv-fill">{detail}</span>
   <button onClick={()=>set(false)}>取消</button>
   <button {...tid('confirm')} className={danger?'lv-danger':'lv-primary'} disabled={disabled} onClick={()=>{set(false);run()}}>确认{children}</button>
  </div>
 }
 function Body({children}){return <div style={{whiteSpace:'pre-wrap',maxHeight:200,overflow:'auto'}}>{children}</div>}
 function Clock({data,act,busy,insert}){
  const [text,write]=useState(''),[date,setDate]=useState(()=>localTime(Date.now()+30*60000)),[interval,repeat]=useState(0)
  return <>
   {data.alerts.length>0&&<div className="lv-stack">
    <h3>未读提醒 · {data.alerts.length}</h3>
    {data.alerts.map(a=><div key={a.id} className="lv-card lv-row">
      <div className="lv-fill"><strong>{a.text}</strong><p>{stamp(a.time)}{a.count>1?' · 已合并 '+a.count+' 次':''}</p></div>
      <button onClick={()=>insert(a.text)}>带回草稿</button>
      <button onClick={()=>act('read',{id:a.id})}>标为已读</button>
    </div>)}
   </div>}
   <div className="lv-stack lv-card">
    <label>提醒事项<input {...tid('reminder')} maxLength={300} placeholder="例如，收齐测试记录后检查交付清单" value={text} onChange={e=>write(e.target.value)}/></label>
    <div className="lv-row">
     <label>首次提醒 · 本机时间<input {...tid('when')} type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/></label>
     <label>重复<select {...tid('interval')} value={interval} onChange={e=>repeat(Number(e.target.value))}>
      {[[0,'仅一次'],[1,'每分钟'],[15,'每 15 分钟'],[60,'每小时'],[1440,'每 24 小时'],[10080,'每 7 天']].map(([n,name])=><option key={n} value={n*60000}>{name}</option>)}
     </select></label>
     <button className="lv-primary" {...tid('schedule')} disabled={busy||!text.trim()||!date}
      onClick={async()=>{if(await act('schedule',{text,due:new Date(date).getTime(),interval},'已设置提醒'))write('')}}>添加提醒</button>
    </div>
    <div className="lv-row"><small>快捷选择</small>{[5,30,60].map(n=><button key={n} onClick={()=>setDate(localTime(Date.now()+n*60000))}>{n} 分钟后</button>)}</div>
    <p>应用运行时提醒，退出、锁屏或休眠期间错过的次数会在回来时合并。系统通知隐藏正文，未读内容保留在这里。</p>
    {!data.system&&<div role="alert">当前无法显示系统通知，请在此查看站内提醒。</div>}
   </div>
   <div className="lv-row"><h3 className="lv-fill">本机计划 · {data.reminders.filter(r=>r.due).length} 项待办</h3><button onClick={()=>act('list')}>刷新</button></div>
   {!data.reminders.length&&<p>添加第一项提醒后，可在这里查看时间和取消计划。</p>}
   {data.reminders.map(r=><div key={r.id} className="lv-row lv-rule">
     <div className="lv-fill"><strong>{r.text}</strong><p>{r.due?stamp(r.due):'已完成'}{r.interval?' · 每 '+r.interval/60000+' 分钟':''}</p></div>
     <button onClick={()=>{write(r.text);setDate(localTime(Date.now()+10*60000));repeat(r.interval)}}>复用</button>
     <Confirm id="cancel" detail={r.due?'停止后续提醒，保留已到期的未读事项。':'移出已完成列表。'} danger run={()=>act('cancel',{id:r.id})}>{r.due?'取消计划':'移除记录'}</Confirm>
   </div>)}
  </>
 }

 function Bridge({data,act,go,busy}){
  const [id,select]=useState(''),[to,pick]=useState(''),[text,write]=useState('')
  const card=data.cards.find(c=>c.id===id)
  return <>
   <div className="lv-card lv-stack">
    <h3>申请将卡片存入本机记忆</h3>
    <p>限指定设备审批，有效期 24 小时。通过后由发起人确认入库一次。不会执行命令、启动舰队或授予其他权限。</p>
    {!data.cards.length?<div><button onClick={()=>go(19)}>在黑板添加卡片</button></div>:
     <div className="lv-row">
      <label>待审卡片<select {...tid('review-card')} value={id} onChange={e=>select(e.target.value)}>
       <option value="">选择黑板卡片</option>{data.cards.map(c=><option key={c.id} value={c.id}>{c.title} · 第 {c.version} 版</option>)}
      </select></label>
      <label>审批设备<select {...tid('review-peer')} value={to} onChange={e=>pick(e.target.value)}>
       <option value="">{data.peers.length?'选择设备指纹':'等待另一台设备连接'}</option>
       {data.peers.map(p=><option value={p} key={p}>{short(p)}</option>)}
      </select></label>
      <Confirm key={id+to} primary id="request" disabled={busy||!card||!to}
       detail="将卡片标题、角色及正文分享给目录成员，只有指定设备能签批。"
       run={()=>act('request',{id,version:card.version,to},'审批请求已写入目录')}>发起审批</Confirm>
     </div>}
    {card&&<Preview data={card}/>}
    {!data.peers.length&&<p>对方连接后点击「收发更新」获取设备指纹。</p>}
   </div>
   {data.requests.map(r=>{
    const outgoing=r.by===data.device
    return <div className="lv-stack lv-card" key={r.id}>
     <div className="lv-row"><span className="lv-badge" {...tid('request-status')}>{statuses[r.status]}</span><strong className="lv-fill">{r.title} · 第 {r.version} 版</strong>
      <small>{outgoing?'交给 ':'来自 '}{short(outgoing?r.to:r.by)}</small></div>
     <Body>{r.text}</Body>
     <p>{r.owner} · {stamp(r.time)} 发起 · {stamp(r.expires)} 到期</p>
     {!outgoing&&r.status==='pending'&&<div className="lv-row">
      <Confirm danger id="deny" disabled={busy} detail="驳回后发起人需重新申请。" run={()=>act('decide',{id:r.id,decision:'deny'})}>驳回</Confirm>
      <Confirm primary id="approve" disabled={busy} detail="允许发起人将这版卡片存入对方的工作室记忆一次。" run={()=>act('decide',{id:r.id,decision:'approve'})}>批准入库</Confirm>
     </div>}
     {outgoing&&r.status==='approved'&&<div><Confirm primary id="publish" disabled={busy} detail="将这版卡片写入当前范围的记忆，并用完此次批准。" run={()=>act('publish',{id:r.id})}>存入记忆</Confirm></div>}
     {!outgoing&&r.status==='approved'&&<p>已签批，由发起人收取回复后确认写入。</p>}
    </div>
   })}
   <div className="lv-card lv-stack">
    <div className="lv-row"><h3 className="lv-fill">目录留言</h3><button onClick={()=>go(11)}>分享资料</button></div>
    <div className="lv-row">
     <input aria-label="留言内容" {...tid('message')} maxLength={2000} value={text} placeholder="发送给所有目录成员" onChange={e=>write(e.target.value)}/>
     <button {...tid('send')} disabled={busy||!text.trim()} onClick={async()=>{if(await act('send',{text}))write('')}}>发送留言</button>
    </div>
    {data.messages.map(m=><div key={m.id} className="lv-rule">
     <small>{m.by===data.device?'本机':short(m.by)} · {stamp(m.time)} {m.queued?'待同步':''}</small><Body>{m.text}</Body>
    </div>)}
   </div>
  </>
 }
 return function Relay(props){
  const {round,call,notice,insert}=props
  const [data,show]=useState(null),[busy,wait]=useState(false),[error,say]=useState('')
  const active=useRef(false),mounted=useRef(false)
  async function act(action,params={},message=''){
   if(active.current)return
   active.current=true
   const silent=action==='list'&&!!data
   if(!silent){wait(true);say('');notice('')}
   try{
    const r=await call(action,params)
    if(!mounted.current)return
    if(action==='draft')insert(r.draft)
    else show(r)
    if(!silent)notice(r.canceled?'已取消选择':r.offline?'目录不可用，恢复后请重试收发':message)
    return r
   }catch(e){if(mounted.current)say(e.message)}
   finally{active.current=false;if(mounted.current)wait(false)}
  }
  useEffect(()=>{
   mounted.current=true
   act('list')
   return ()=>{mounted.current=false}
  },[call])
  useEffect(()=>{
   if(round!==14||!data)return
   const timer=setTimeout(()=>act('list'),5000)
   return ()=>clearTimeout(timer)
  },[round,data,busy])
  const all={...props,data,act,busy}
  return <div className="lv-stack" aria-busy={busy}>
   {!!error&&<div className="lv-row lv-card" role="alert"><span className="lv-fill">{error}</span>
     <button onClick={()=>{say('');act('list')}}>刷新</button></div>}
   {!data?busy&&<p>正在读取本机资料…</p>:round===14?<Clock {...all}/>:round===19?<Board {...all}/>:!data.connected?<Connect {...all}/>:<>
    <Channel {...all}/>{round===11?<Sync {...all}/>:<Bridge {...all}/>}
   </>}
  </div>
 }
 function Card({item,act,go,busy}){
  const [mode,set]=useState(''),[text,edit]=useState(item.text),[to,assign]=useState(''),[note,write]=useState('')
  const {id,title,owner,version,history}=item
  const payload={id,owner,version}
  const last=[...history].reverse().find(h=>h.action==='transfer')
  return <div className="lv-card lv-stack">
   <div className="lv-row"><span className="lv-badge">{owner}</span><strong className="lv-fill">{title}</strong><small>第 {version} 版 · {stamp(item.time)}</small></div>
   {mode==='edit'?<label>更新进展<textarea {...tid('edit-body')} value={text} onChange={e=>edit(e.target.value)} rows={4} maxLength={16384}/></label>:<Body>{item.text}</Body>}
   {last&&<div><small>{last.from} 交给 {last.to}</small>{last.note&&<div>{last.note}</div>}</div>}
   {mode==='transfer'&&<>
    <label>接手角色<input {...tid('owner-next')} placeholder="填写接手角色或同事称呼" value={to} onChange={e=>assign(e.target.value)} maxLength={40}/></label>
    <label>交接说明<input {...tid('note')} maxLength={500} value={note} onChange={e=>write(e.target.value)} placeholder="下一步要核对什么？"/></label>
   </>}
   <div className="lv-row">
    {mode?<><button onClick={()=>{set('');edit(item.text)}}>取消</button>
     {mode==='transfer'?<button className="lv-primary" {...tid('hand')} disabled={busy||!to.trim()||to.trim()===owner} onClick={()=>act('transfer',{...payload,to,note},'已移交')}>确认移交</button>:
       <button className="lv-primary" disabled={busy||!text.trim()||text===item.text} onClick={()=>act('edit',{...payload,text},'已保存进展')}>保存进展</button>}
    </>:<>
     <button {...tid('transfer')} onClick={()=>set('transfer')}>移交角色</button>
     <button {...tid('edit')} onClick={()=>set('edit')}>更新进展</button>
     <button {...tid('draft')} onClick={()=>act('draft',{id,version})}>带回草稿</button>
     <button onClick={()=>go(15)}>协作审批</button>
     <Confirm danger id="archive" detail="将卡片移出黑板，已有审批会失效。" run={()=>act('archive',payload)}>归档</Confirm>
    </>}
   </div>
   {history.length>0&&<details><summary>最近 {history.length} 次变更</summary>{[...history].reverse().map(h=><p key={h.version}>
    {stamp(h.time)} · {h.action==='transfer'?h.from+' → '+h.to:h.from+' 更新进展'} {h.note}</p>)}</details>}
  </div>
 }
 function Board(props){
  const {data,act,repo,busy,go}=props
  const [title,name]=useState(''),[owner,assign]=useState('策划'),[text,write]=useState(''),[flow,pick]=useState(''),[filter,find]=useState('')
  const items=data.cards.filter(c=>!filter||[c.owner,c.title,c.text].some(s=>s.includes(filter.trim())))
  return <>
   <div className="lv-stack lv-card">
    <div className="lv-row"><label style={{flexGrow:2}}>卡片标题<input {...tid('title')} value={title} maxLength={100} placeholder="例如，复核发布清单" onChange={e=>name(e.target.value)}/></label>
     <label>负责角色<input {...tid('owner')} value={owner} maxLength={40} onChange={e=>assign(e.target.value)}/></label></div>
    <label>工作内容<textarea {...tid('body')} value={text} maxLength={16384} rows={3} placeholder="记录进展、依据和下一步，便于接手" onChange={e=>write(e.target.value)}/></label>
    <div className="lv-row"><button {...tid('create')} className="lv-primary" disabled={busy||![title,text,owner].every(x=>x.trim())}
      onClick={async()=>{if(await act('create',{title,owner,text},'卡片已保存')){name('');write('');find('')}}}>添加卡片</button>
     <span className="lv-muted">{repo?'当前项目':'全局'} · 角色仅标识分工，本机可代为更新。</span></div>
    {!!data.flows.length&&<div className="lv-row lv-rule"><select {...tid('flow')} value={flow} onChange={e=>pick(e.target.value)} aria-label="选择工作流">
     <option value="">选择工作流，按分工生成卡片</option>{data.flows.map(f=><option key={f.id} value={f.id}>{f.goal.slice(0,70)}</option>)}
    </select><button disabled={!flow||busy} onClick={async()=>{if(await act('fromFlow',{id:flow},'已按启用分工添加卡片'))pick('')}}>拆成卡片</button></div>}
   </div>
   <div className="lv-row"><h3>协作中 · {items.length}</h3><input value={filter} aria-label="查找卡片" placeholder="按角色、标题或内容查找" onChange={e=>find(e.target.value)}/>
    <button onClick={()=>act('list')}>刷新</button><button onClick={()=>go(11)}>跨端同步</button>
   </div>
   {!items.length&&<p>{filter?'没有找到匹配的卡片。':'可在这里管理各角色的进展，也可以从工作流拆分分工。'}</p>}
   {items.map(item=><Card key={item.id+item.version} item={item} {...props}/>)}
  </>
 }
 function Connect({act,busy,repo,round,go}){
  const [passphrase,set]=useState('')
  return <div className="lv-card lv-stack">
   <h3>用共享文件夹连接两台设备</h3>
   <p>在本机选择专用目录，再让另一台设备打开同一目录或它的同步副本。两端使用相同口令。首次连接会初始化加密文件，已有协作目录会校验口令。</p>
   <div className="lv-row">
    <label>共享口令<input {...tid('passphrase')} type="password" autoComplete="off" placeholder="至少 10 个字符，建议使用随机长口令" maxLength={256} value={passphrase} onChange={e=>set(e.target.value)}/></label>
    <button {...tid('connect')} className="lv-primary" disabled={busy||passphrase.trim().length<10} onClick={()=>{act('connect',{passphrase});set('')}}>{busy?'正在连接…':'选择目录并连接'}</button>
   </div>
   <p>本机绑定{repo?'当前项目':'全局资料'}。口令不会保存，重启后需重新连接。每位持有口令和目录的成员都能读取已分享内容，请单独传递口令。应用只读写目录内的协作文件。</p>
   {round===15&&<div className="lv-row"><p>先在黑板准备待审卡片，审批只允许将原卡内容存入发起端记忆。</p><button onClick={()=>go(19)}>打开黑板</button></div>}
  </div>
 }
 function Channel({data,act,busy,repo}){
  return <div className="lv-card lv-list">
   <div className="lv-row"><span className="lv-badge">{data.offline?'目录不可用':'已解锁'}</span>
    <span className="lv-fill">{repo?'当前项目':'全局'} · 其他设备 {data.peers.length} 台</span>
    <button className="lv-primary" {...tid('sync')} disabled={busy} onClick={()=>act('sync',{},'已检查协作目录')}>{data.offline?'重试同步':'收发更新'}</button>
    <button {...tid('lock')} disabled={busy} onClick={()=>act('lock')}>锁定</button>
   </div>
   <details><summary>本机指纹 · {short(data.device)}</summary>
    <p>目录 · {data.root}</p><p>本机 · {data.device}</p>{data.peers.map(id=><p key={id}>协作端 · {id}</p>)}
   </details>
   <p>手动收发。目录成员均可解密，审批前请与对方核对设备指纹。</p>
   {data.offline&&<div role="alert">请恢复原目录后重试。当前有 {data.queued} 条加密记录保留在本机等待写入。</div>}
   {data.invalid>0&&<div role="alert">跳过 {data.invalid} 个损坏或尚未同步完整的文件，请核对目录后重试。</div>}
  </div>
 }
 function Preview({data}){
  if(!data)return <p>已删除</p>
  return <Body>{data.goal?[data.goal,...data.rows.map(r=>r.title+' · '+r.prompt)].join('\n\n'):[data.title,data.owner,data.text,data.handoff?.note].filter(Boolean).join('\n')}</Body>
 }
 function CompareVersions({entry:e}){
  const [only,filter]=useState(false)
  const columns=e.current&&e.data
  if(!columns)return <div className="lv-stack">
   {e.current&&<div><small>本机</small><Preview data={e.current}/></div>}
   <div><small>收到的版本</small><Preview data={e.data}/></div>
  </div>
  const line=(name,get)=>[name,get(e.current)??'',get(e.data)??'']
  const fields=e.kind==='flow'?[line('目标',d=>d.goal),line('类型',d=>d.kind),
   ...Array.from({length:Math.max(e.current.rows?.length||0,e.data.rows?.length||0)},(_,i)=>line('任务 '+(i+1),d=>{
    const row=d.rows?.[i]
    return row?[row.title,row.prompt,'状态 · '+(row.enabled===false?'停用':'启用'),'执行端 · '+(row.engine||'默认'),'依赖 · '+(row.dependsOn?.join('、')||'无')].join('\n'):''
   }))]:e.kind==='memory'?[line('正文',d=>d.text)]:[
   line('标题',d=>d.title),line('负责人',d=>d.owner),line('正文',d=>d.text),line('交接人',d=>d.handoff?.from),line('交接说明',d=>d.handoff?.note)]
  const changed=fields.filter(([,a,b])=>a!==b)
  return <div className="pv-compare">
   <div className="lv-row"><b className="lv-fill">{changed.length?'有 '+changed.length+' 项内容不同':'所列内容一致'}</b>
    {changed.length>0&&<button {...tid('diff')} aria-pressed={only} onClick={()=>filter(!only)}>{only?'显示全部':'只看差异'}</button>}
   </div>
   <div className="pv-pair"><small>本机</small><small>收到的版本</small></div>
   {(only?changed:fields).map(([label,a,b])=>(a||b)?<div key={label} data-changed={a!==b}>
    <small>{label}</small><div className="pv-pair"><Body>{a||'未填写'}</Body><Body>{b||'未填写'}</Body></div>
   </div>:null)}
   {e.kind==='flow'&&<details><summary>查看完整工作流字段</summary><div className="pv-pair">{[e.current,e.data].map((d,i)=><pre key={i}>{JSON.stringify(d,null,2)}</pre>)}</div></details>}
  </div>
 }
 function Sync({act,data,busy,go}){
  const [selected,pick]=useState('')
  const item=data.items.find(i=>i.id===selected)
  return <>
   <div className="lv-card lv-stack">
    <h3>分享一项资料</h3>
    <div className="lv-row">
     <select aria-label="选择资料" {...tid('pick')} value={selected} onChange={e=>pick(e.target.value)}>
      <option value="">选择工作流、记忆或黑板卡片</option>
      {data.items.map(i=><option key={i.id} value={i.id}>{labels[i.kind]} · {i.label}</option>)}
     </select>
     <Confirm key={selected} id="push" primary disabled={busy||!item} detail={'目录成员可读取该项全部内容。'+(item?.kind==='flow'?'包含未启用的分工。':'')}
      run={()=>act('push',{kind:item.kind,id:item.id},'已写入加密目录')}>加密分享</Confirm>
    </div>
    <p>只分享所选项的当前版本。更新内容后需再次分享，另一端点击「收发更新」并确认接收。</p>
    {!data.items.length&&<div><button onClick={()=>go(19)}>先创建黑板卡片</button></div>}
    {data.removed.map(row=><div key={row.key} className="lv-row">
      <span className="lv-fill">本机已移除的{labels[row.kind]} · {row.key.slice(0,8)}</span>
      <Confirm id="withdraw" danger detail="仅发送删除标记，其他设备可选择保留。" run={()=>act('withdraw',{id:row.local,confirm:true})}>同步移除</Confirm>
    </div>)}
   </div>
   <div className="lv-row"><h3 className="lv-fill">待接收 · {data.inbox.length}</h3><button onClick={()=>go(15)}>消息与审批</button></div>
   {!data.inbox.length&&<p>暂时没有新资料。另一端写入后，点击「收发更新」查看。</p>}
   {data.inbox.map(e=><div key={e.id} className="lv-card lv-list">
     <div className="lv-row"><span className="lv-badge">{labels[e.kind]}</span>
      <small className="lv-fill">{short(e.by)} · {stamp(e.time)}</small>{e.conflict&&<strong className="lv-warn">版本冲突</strong>}</div>
     {e.conflict&&<div className="pv-delta" {...tid('conflict')}><b>{e.reason}</b><span>已阻止覆盖</span><code title={e.conflictId}>编号 {e.conflictId.slice(4,12)}</code></div>}
     <CompareVersions entry={e}/>
     <div className="lv-row"><button onClick={()=>act('ignore',{id:e.id})}>{e.current?'保留本机':'忽略'}</button>
      {e.data&&<button {...tid('apply')} className="lv-primary" disabled={busy} onClick={()=>act('apply',{id:e.id,copy:true},'已保存到本机')}>{e.current||e.conflict?'另存副本':'保存到本机'}</button>}
      {e.current&&!e.conflict&&<Confirm danger id="overwrite" detail="将覆盖本机这项资料，请先核对两侧内容。" run={()=>act('apply',{id:e.id,confirm:true})}>{e.data?'更新本机':'移除本机'}</Confirm>}
     </div>
   </div>)}
  </>
 }
}
