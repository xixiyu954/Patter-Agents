'use strict'
const {kinds,analyze}=require('./plan')
const {createPanel,ruleKey,fromMemo}=require('./decisions-view.jsx')
const {notifyDecisions}=require('./decisions.cjs')
const tabs=[['library','shelf','记忆'],['decisions','shield','项目规则'],['flows','split','工作流'],['lab','pulse','验证室']]
const tests=[
 ['项目路由','当前资料库'],['依赖分批','本地演练'],['记忆存储','当前资料库'],['读写边界','本地演练'],
 ['工作流编排','本地演练'],['数据库响应','当前资料库'],['网页动作回放','本地演练'],['工具注册','本地演练'],
 ['模型与预算','本地试算'],['语音打断','本地演练'],['离线合并','本地演练'],['评测一致性','本地演练'],
 ['引用核对','本地演练'],['唤醒与补偿','本地演练'],['远程审批','本地演练'],['模块加载','当前程序'],
 ['本地优先','本地演练'],['脚本预检','本地演练'],['协作黑板','本地演练'],['审计记录','本地演练'],
 ['内存趋势','本地演练'],['迁移复验','内存数据库']
]
const tid=name=>({'data-testid':name})
const {createDeskApi,createCollectionVM}=require('./features/desk/api.cjs')
const stamp=t=>new Date(t).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
exports.createDeskView=function(React,Icon,api=createDeskApi()){
 const {useState,useEffect,useRef}=React
 const Decisions=createPanel(React,Icon)
 function Quote(){
  const [form,set]=useState({units:'',price:'',limit:''})
  const [msg,say]=useState('')
  const input=(key,label,id,placeholder)=><label>{label}<input {...tid('cost-'+id)} type="number" min={0} step={key==='units'?1:'any'} placeholder={placeholder}
   value={form[key]} onChange={e=>{set({...form,[key]:e.target.value});say('')}}/></label>
  return <form className="ds-quote" onSubmit={async e=>{
   e.preventDefault()
   try{
    const r=await api.quote({units:Number(form.units),price:Number(form.price),limit:Number(form.limit)})
    say('预估 $'+r.estimated+' · '+(r.allowed?'预算内':'超出预算'))
   }catch(err){say(err.message)}
  }}>
   <strong>手动试算</strong><p>按单一费率估算，未读取账户或实际账单。</p>
   <div className="ds-row">{input('units','用量（Token）','tokens','1000')}{input('price','每千 Token 美元','price','0.01')}{input('limit','预算（美元）','limit','5')}</div>
   <div className="ds-row"><button className="ds-soft" type="submit" {...tid('cost-test')}>计算费用</button>{msg&&<strong role="status" {...tid('cost-result')}>{msg}</strong>}</div>
  </form>
 }
 function Lab({openTool}){
  const [results,setResults]=useState({}),[active,select]=useState(1),[running,setRunning]=useState(0)
  const alive=useRef(true)
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false}},[])
  const passed=Object.values(results).filter(r=>r.ok).length
  const done=Object.keys(results).length
  const run=async ids=>{
   if(running)return
   if(ids.length>1)setResults({})
   for(const id of ids){
    if(!alive.current)break
    setRunning(id)
    let row
    try{row={...await api.inspect(id),ok:true}}catch(e){row={detail:e.message,ok:false}}
    if(!alive.current)break
    setResults(old=>({...old,[id]:row}))
   }
   if(alive.current)setRunning(0)
  }
  const selected=results[active]
  return <div className="ds-lab">
   <div className="ds-row ds-hero">
    <div><strong>回归检查</strong><p>用样本核对边界，实际操作请进入工具台。这里不会启动模型或设备。</p></div>
    <div className="spacer"/><span role="status" {...(done===22&&!running?tid('lab-done'):{})}>{running?'检查第 '+running+' 项':done?passed+' / '+done+' 通过':'共 22 项'}</span>
    <button {...tid('inspect-all')} className="primary" disabled={!!running} onClick={()=>run(tests.map((_,i)=>i+1))}><Icon n="pulse"/>检查全部</button>
   </div>
   <div className="ds-columns ds-tests">
    <div className="ds-list" aria-label="检查项目">{tests.map(([name,type],i)=>{
     const r=results[i+1]
     return <button key={name} {...tid('round-'+(i+1))} aria-pressed={active===i+1} onClick={()=>select(i+1)}>
      <small>{String(i+1).padStart(2,'0')}</small><span>{name}</span>
      <small className={r?(r.ok?'ds-pass':'ds-fail'):''}>{i+1===running?'检查中':r?r.ok?'通过':'未通过':type}</small>
     </button>
    })}</div>
    <div className="ds-detail" key={active}>
     <div className="ds-row"><span className="ds-badge">{tests[active-1][1]}</span><div className="spacer"/><small>第 {active} 轮</small></div>
     <h3>{tests[active-1][0]}</h3>
     {selected?<div className={'ds-outcome'+(selected.ok?'':' ds-fail')} role="status">
      <strong>{selected.ok?'检查通过 · '+selected.ms+' ms':'本项未通过'}</strong><p>{selected.detail}</p></div>:
      <p>运行这一项可查看实测结果和适用范围。离线演练通过，只代表样例符合预期。</p>}
     <button className="ds-soft" {...tid('check-current')} disabled={!!running} onClick={()=>run([active])}>{selected?'重新检查':'检查此项'}</button>
     {openTool&&require('./Tools.jsx').items.some(item=>item[0]===active)&&<button type="button" className="primary ds-tool" onClick={()=>openTool(active)}>进入工具台 <Icon n="arrow"/></button>}
     {active===9&&<Quote/>}
    </div>
   </div>
  </div>
 }
 function Collection({tab,repo,draft,plan,insert,restore,editing,disabled,notes,setNotes,selectTab}){
  const memo=tab==='library',domain=memo?'library':'flows'
  const [revising,revise]=useState(null)
  const [layer,scope]=useState(repo?'project':'global')
  const [query,search]=useState('')
  const noteKey=layer==='global'?'global':'project:'+repo
  const note=revising?.value??notes[noteKey]??''
  const setNote=value=>revising?revise({...revising,value}):setNotes(all=>({...all,[noteKey]:value}))
  const [response,list]=useState(null),[busy,setBusy]=useState(false),[message,say]=useState('')
  const [error,setError]=useState(''),[confirm,ask]=useState(null),[preview,dry]=useState(null)
  const model=React.useMemo(()=>createCollectionVM(api,domain,repo),[domain,repo])
  const packet={layer,repo,query:memo?query.trim():''}
  const payload=editing?{goal:plan.goal,kind:plan.kind,rows:plan.rows}:null
  const issue=editing?analyze(plan.rows,plan.goal).error:''
  async function refresh(){
   setError('')
   try{await model.read(packet,list)}catch(e){setError(e.message)}
  }
  useEffect(()=>{
   list(null);ask(null);say('')
   const timer=setTimeout(refresh,query.trim()?160:0)
   return ()=>{clearTimeout(timer);model.invalidate()}
  },[query,layer,model])
  async function perform(action,item){
   if(busy)return
   setBusy(true);setError('');say('');ask(null)
   try{
    await model.perform(action,{...packet,id:item?.id,updatedAt:item?.updatedAt,...(memo?{text:note}:payload)},r=>{
     if(action==='open')return restore(r)
     if(action==='preview'){dry(r);return}
     if(memo&&layer==='project'&&['edit','remove'].includes(action))notifyDecisions(repo)
     list(r)
     if(action==='edit'){revise(null);say('记忆与检索索引已更新')}
     else if(action==='save'){
      if(memo){setNote('');if(query)search('')}
      say(memo?'已保存到当前范围':'已存为一份新的工作流')
     }else say('已删除')
    })
   }catch(e){setError(e.message)}
   finally{setBusy(false)}
  }
  const current=repo?repo.split(/[\\/]/).filter(Boolean).at(-1):'全局'
  const confirmBtn=(item,remove)=><div className="ds-confirm" role="group">
   <p>{remove?'确认从本机删除这条记录？':'打开将替换当前草稿和分工。只载入计划，不执行任务。'}</p>
   <div className="ds-row"><button onClick={()=>ask(null)}>取消</button>
    <button {...tid(remove?'delete-confirm':'flow-confirm')} className={remove?'ds-fail':'ds-soft'} onClick={()=>perform(remove?'remove':'open',item)}>{remove?'确认删除':'替换并打开'}</button></div>
  </div>
  const records=response?.items||[]
  return <>
   <div className="ds-row ds-scope">
    <strong>资料范围</strong>
    {memo?<div className="ds-toggle">
     <button disabled={busy||!repo} title={repo||'请先在首页选择工作区'} {...tid('layer-project')} onClick={()=>{revise(null);scope('project');search('')}} aria-pressed={layer==='project'}>当前项目</button>
     <button disabled={busy} {...tid('layer-global')} onClick={()=>{revise(null);scope('global');search('')}} aria-pressed={layer==='global'}>全局</button>
    </div>:<span title={repo} className="ds-badge">{current}</span>}
    <span>{memo&&layer==='project'?current:!repo?'未选择工作区，保存在本机全局范围':'仅当前范围可见'}</span>
   </div>
   <div className="ds-columns">
    <div className="ds-entry">
     {memo?<><strong>{revising?'编辑这条记忆':'记下一段资料'}</strong>
      <textarea aria-label="新记忆" maxLength={16384} rows={5} placeholder="例如，项目约束、写作偏好或一段原文…" {...tid('memo-new')} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/>
      <div className="ds-row"><small>{note.length} / 16384</small><div className="spacer"/>{revising&&<button disabled={busy} onClick={()=>revise(null)}>取消修改</button>}<button {...tid('memo-save')} disabled={busy||!note.trim()} className="primary" onClick={()=>revising?perform('edit',revising):perform('save')}>{revising?'保存修改':'保存记忆'}</button></div>
      <p>仅在本机保存，部分敏感字段会被遮盖。插入草稿后，派发前请检查内容。</p></>:
     <><strong>{editing?'当前分工':'复用已保存的分工'}</strong>
      {editing?<><p className="ds-goal">{plan.goal}</p>
       <div className="ds-row"><small>{kinds[plan.kind]} · {plan.rows.filter(r=>r.enabled).length} 项任务</small></div>
       <div className="ds-row ds-flow-actions">
        <button className="ds-soft" disabled={busy||!!issue} {...tid('flow-test')} onClick={()=>perform('preview')}>本地预演</button>
        <button className="primary" disabled={busy||!!issue} {...tid('flow-save')} onClick={()=>perform('save')}>另存工作流</button>
       </div>
       {issue&&<p className="ds-fail">{issue}</p>}
       {preview?<div {...tid('flow-success')} className="ds-outcome"><strong>编排通过 · 未派发</strong>
        {preview.batches.map((group,i)=><p key={i}>第 {i+1} 批　{group.map(id=>plan.rows.find(r=>r.id===id)?.title).join('、')}</p>)}</div>:
        <p>按依赖关系预演顺序，不产生模型结果。只保存目标、任务与执行端类型，复用时需重新复核。</p>}</>:
       <p>从首页点「先规划」，在分工页打开「工作流」即可预演或保存。重新载入后可以继续编辑。</p>}</>}
     {message&&<div className="ds-note" role="status">{message}</div>}
    </div>
    <div className="ds-records">
     <div className="ds-row"><strong>{memo?'本地记忆':'已保存'}</strong><div className="spacer"/><small>{response?response.total+' 条'+(response.total>records.length?' · 仅显示最近 '+records.length+' 条':''):'读取中'}</small></div>
     {memo&&<input type="search" {...tid('memo-filter')} aria-label="搜索记忆" value={query} maxLength={128} disabled={busy} placeholder="按原文搜索记忆…" onChange={e=>search(e.target.value)}/>}
     <div className="ds-scroll">
      {response&&!records.length&&<div {...tid('empty-'+domain)} className="ds-empty"><Icon n={memo?'shelf':'split'}/>{query?'没有匹配的记忆':memo?'还没有记忆':'还没有保存的工作流'}</div>}
      {records.map(r=><article key={r.id} {...tid(memo?'memo-item':'flow-item')}>
       <div className="ds-row"><small>{memo?(r.excerpt?'匹配原文':'记忆'):(kinds[r.kind]||'待检查')+' · '+r.count+' 项'}</small><div className="spacer"/><small>{stamp(r.updatedAt)}</small></div>
       <p className={r.excerpt?'ds-excerpt':''}>{memo?(r.excerpt||r.text):r.goal}</p>
       {r.excerpt&&<details><summary>查看全文</summary><p>{r.text}</p></details>}
       {confirm?.id===r.id?confirmBtn(r,confirm.remove):
        <div className="ds-row">{memo&&<button className="ds-quiet" disabled={busy||!!revising} {...tid('memo-edit')} onClick={()=>{say('');revise({...r,value:r.text})}}>编辑</button>}<button className="ds-quiet" {...tid(memo?'memo-remove':'flow-remove')} disabled={busy||!!revising} onClick={()=>ask({id:r.id,remove:true})}>删除</button><div className="spacer"/>
         {memo&&repo&&layer==='project'&&<button className="ds-quiet" disabled={busy||!!revising} {...tid('memo-rule')} onClick={()=>{
          const key=ruleKey(repo),pending=notes[key]
          if(pending&&(pending.text||pending.source||pending.id||pending.memoId)){say('请先在项目规则中保存或清空未完成的草稿。');return}
          setNotes(all=>({...all,[key]:fromMemo(r)}));selectTab('decisions')
         }}>设为规则…</button>}
         {memo?<button {...tid('memo-insert')} className="ds-soft" disabled={busy||editing||disabled} title={editing?'请先返回草稿':''} onClick={()=>insert(r.excerpt||r.text,layer==='global'?'全局记忆':'项目记忆')}>{editing?'返回草稿后可插入':r.excerpt?'插入摘录':'插入草稿'}</button>:
          <button {...tid('flow-load')} className="ds-soft" disabled={busy||disabled} onClick={()=>draft.trim()||editing?ask({id:r.id,remove:false}):perform('open',r)}>打开分工<Icon n="arrow"/></button>}
        </div>}
      </article>)}
     </div>
    </div>
   </div>
   {error&&<div className="ds-row ds-fail" role="alert">{error}<button onClick={refresh}>重新读取</button></div>}
  </>
 }
 return function Desk({initial,...props}){
  const [tab,set]=useState(initial)
  return <div className="ds">
   <div className="ds-tabs" role="group" aria-label="工作室工具">
    {tabs.map(([id,n,label])=><button key={id} {...tid('tab-'+id)} aria-pressed={tab===id} onClick={()=>set(id)}><Icon n={n}/>{label}</button>)}
   </div>
   {tab==='lab'?<Lab openTool={!props.editing?props.openTool:null}/>:tab==='decisions'?<Decisions key={props.repo||''} {...props}/>:<Collection key={tab+'-'+props.repo} {...props} tab={tab} selectTab={set}/>}
  </div>
 }
}
