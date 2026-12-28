'use strict'
const {createHook,agents,labels,extract,nameOf,validateProgress}=require('./features/workbench/view-model.cjs')
const tid=id=>({'data-testid':'relay-'+id})
const ids={'Claude Code':'claude-code',Codex:'codex',Antigravity:'antigravity'}
const {filterRows}=require('./features/workbench/reader.cjs')
const docNames=['交接单','决策','记忆']
const time=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})

module.exports=function createWorkbenchPanel(React,Icon,BrandMark){
 const useWorkbench=createHook(React)
 function Btn({id,primary,icon,children,...rest}){
  return <button type="button" {...tid(id)} className={primary?'pp-main':''} {...rest}>{icon&&<Icon n={icon}/>}{children}</button>
 }
 function Mark({agent,size=24}){
  return <BrandMark id={ids[agent]} name={agent} size={size}/>
 }
 function Section({title,tag,children}){
  return <section className="rw-section"><div className="rw-line"><h3>{title}</h3>{tag&&<small>{tag}</small>}</div>{children}</section>
 }
 const {Archive,Inbox,HandoffEditor,Search}=require('./RelayReaders.jsx')(React,{Btn,Section,Icon,Mark,tid})
 function Flow({m}){
  const {data,select,selected}=m
  const [query,search]=React.useState('')
  const rows=filterRows(data.nodes,query)
  const byId=new Map(data.nodes.map(n=>[n.Id,n]))
  return <Section title="任务分支" tag={(data.count>data.nodes.length?'最近 120 / ':'')+data.count+' 个节点'}>
   {data.nodes.length>2&&<Search id="find-branch" label="查找任务、执行人或卡点" value={query} set={search}/>}
   {!rows.length&&<div className="rw-blank">没有匹配的分支<Btn id="reset-branches" onClick={()=>search('')}>清除筛选</Btn></div>}
   <div className="rw-tree">
    {rows.map(n=>{
     let depth=0,parent=byId.get(n.ParentId)
     while(parent&&depth<4){depth++;parent=byId.get(parent.ParentId)}
     const current=n.Id===data.active?.Id,expanded=selected===n.Id
     const state=n.Status==='queued'&&data.phase==='review'?'待审核':labels[n.Status]||n.Status
     return <div key={n.Id} style={{'--nest':query?0:depth}} className="rw-branch">
      <button type="button" className={'rw-node'+(current?' current':'')} data-state={n.Status} aria-expanded={expanded}
       {...tid('node-'+n.Id)} onClick={()=>select(expanded?'':n.Id)}>
       <Mark agent={n.Agent} size={25}/>
       <span className="rw-node-copy"><b title={n.Title}>{n.Title||n.Agent}</b><small>{n.Agent} · {n.Id}</small></span>
       <span className="rw-meter"><span>{n.Progress}%</span><progress max="100" value={n.Progress} aria-label={n.Agent+' '+n.Id+' 进度'}/></span>
       <span className="rw-label">{state}</span><Icon n={expanded?'down':'small'}/>
      </button>
      {expanded&&<div className="rw-detail"><b>{n.Id}　{n.Title}</b><p>{n.Summary||'尚未记录进度说明'}</p>
       {n.Blocker&&<p>卡点　{n.Blocker}</p>}<small>{n.ParentId?'从 '+n.ParentId+' 分出':'起始任务'} · {state}</small></div>}
     </div>
    })}
   </div>
  </Section>
 }
 function Empty({run,repo,m}){
  const canStartHere=typeof repo==='string'&&/^[a-z]:[\\/].+/i.test(repo)&&repo.length<=1024
  return <div className="rw-welcome">
   <div className="rw-intro"><div className="rw-marks">{agents.map(a=><Mark key={a} agent={a} size={32}/>)}</div>
    <h3>接续项目进度</h3>
    <p>把进度、卡点和已验证的结果保存在项目里。切换智能体时，先核对文件差异，再确认交接。</p>
    {repo&&<small className="rw-path" title={repo}>当前工作区　{repo}</small>}
    <div className="rw-actions">{canStartHere&&<Btn id="choose-current" icon="folder" primary onClick={()=>run('choose',{initial:repo})}>从当前工作区打开</Btn>}
     <Btn id="choose" icon="folder" primary={!canStartHere} onClick={()=>run('choose')}>{canStartHere?'其他文件夹':'选择项目文件夹'}</Btn>
     <Btn id="demo" onClick={()=>run('demo')}>体验独立示例</Btn></div>
    <small>首次使用会询问是否初始化。示例单独保存在本机，项目路径可在页内查看。</small>
   </div>
   {m.favorites.length>0&&<Favorites m={m}/>}
   {!m.favorites.length&&<Section title="导出任务" tag="示例 · 三位参与者">
    {agents.map((a,i)=><div className="rw-example" key={a}><Mark agent={a}/><b>{a}</b>
      <span>{['确认导出字段','核对分页','等待大文件样本'][i]}</span><small>{['已交接','已完成','阻塞'][i]}</small></div>)}
   </Section>}
  </div>
 }
 function Diff({text,title}){
  const [count,more]=React.useState(100)
  if(!text)return <small>{title} · 无变化</small>
  const rows=text.split('\n')
  return <details open={true}><summary>{title} · {rows.length} 行变更</summary>
   <pre>{rows.slice(0,count).map((row,i)=><span key={i} className={row.startsWith('+')?'rw-add':'rw-del'}>{row+'\n'}</span>)}</pre>
   {rows.length>count&&<button type="button" onClick={()=>more(count+300)}>继续查看 · 剩余 {rows.length-count} 行</button>}
  </details>
 }
 const {Favorites,Windows,Notes}=require('./RelayTools.jsx')(React,{Btn,Mark,Search,tid})
 return function Workbench({cache,body,repo}){
  const m=useWorkbench(cache,repo,body)
  const {data,draft,active,blocked,review,queued,working,busy,loading,run,edit,agent,targetKey,move,page,
   dirty,approved,approve,phase,stale,confirm,notice,error,clear,mismatch,different}=m
  const [utility,openUtility]=React.useState('')
  const [noteQuery,findNote]=React.useState('')
  const utilityButton=React.useRef(null)
  React.useLayoutEffect(()=>{openUtility('');findNote('')},[data?.key])
  React.useLayoutEffect(()=>{if(confirm||stale||mismatch||data?.docked)openUtility('')},[confirm,stale,mismatch,data?.docked])
  const toggle=key=>e=>{utilityButton.current=e.currentTarget;openUtility(old=>old===key?'':key)}
  const field=(k,label,value='',max=1200,rows=2,placeholder='')=>{
   const props={...tid('input-'+k),maxLength:max,value:draft[k]??value,onChange:e=>edit(k,e.target.value),placeholder}
   return <label>{label}
    {rows?<textarea rows={rows} {...props}/>:<input inputMode={k==='percent'?'numeric':undefined} {...props}/>}</label>
  }
  const options=(k,label,items,value)=><label>{label}
   <select {...tid('input-'+k)} value={draft[k]??value} onChange={e=>edit(k,e.target.value)}>
   {items.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
  const target=label=>options(targetKey,label,agents.filter(a=>a!==data.owner).map(a=>[a,a]),agent)
  function start(){
   return <Section title={active?'开始下一项任务':'领取第一个任务'}>
    {field('goal','任务名称',nameOf(data),160,0)}
    <div className="rw-cols">{target('写者')}{active&&options('parent','起点',[['','独立任务'],...data.nodes.filter(n=>n.Status!=='cancelled').map(n=>[n.Id,n.Id+' · '+n.Agent])],'')}</div>
    <div className="rw-actions"><Btn id="start" primary disabled={!(draft.goal??nameOf(data)).trim()}
     onClick={()=>run('start',{agent,body:draft.goal??nameOf(data),parent:draft.parent||''})}>领取并开始</Btn></div>
   </Section>
  }
  function current(){
   const percent=draft.percent??active.Progress,note=draft.note??active.Summary??''
   return <>
    <div className={'rw-current'+(blocked?' blocked':'')}>
     <div className="rw-line"><span className="rw-current-title"><Mark agent={active.Agent} size={32}/><span><h3>{active.Title}</h3>
      <small>{active.Agent}　·　{active.Id}　·　{active.Progress}%</small></span></span>
      <Btn id={blocked?'handoff-now':'handoff-open'} primary icon="branch" onClick={()=>move('handoff')}>{blocked?'带着卡点交接':'准备接力'}</Btn></div>
     {blocked&&<p className="rw-reason">{active.Blocker}</p>}
     <div className="rw-actions">
      {blocked&&<Btn id="resolve" onClick={()=>run('resolve')}>解除阻塞</Btn>}
      <Btn id="guide" icon="copy" onClick={()=>run('guide')}>开工指令</Btn>
      <Btn id="stop" icon="copy" onClick={()=>run('stop')}>收尾指令</Btn>
     </div>
     {data.guide&&<pre>{data.guide}</pre>}
    </div>
    <div className="rw-pair rw-tasks"><div className="rw-stack"><Flow m={m}/></div>
    <div className="rw-stack">
    {!blocked&&!data.canFinish&&<Section title="现场抽查" tag={active.PacketHash?'修改文件前先核对上轮成果':'结项前必填'}>
     {active.Evidence?.length>0&&<pre>{active.Evidence.join('\n')}</pre>}
     {field('check','核验依据','',1200,2,'例如，已重跑分页测试，3 项通过')}
     <div className="rw-actions"><Btn id="pass" primary disabled={!draft.check?.trim()} onClick={()=>run('pass',{body:draft.check})}>抽查通过</Btn>
     <Btn id="fail" disabled={!draft.check?.trim()} onClick={()=>run('fail',{body:draft.check})}>发现不符</Btn></div>
    </Section>}
    {data.canFinish&&<p className="rw-success">已核验　{data.lastCheck?.Payload}</p>}
    <Section title="更新进度" tag={active.Progress+'% 已记录'}>
     <div className="rw-pct">{field('percent','完成 %',String(active.Progress),2,0)}{field('note','进展说明',active.Summary||'',1500,2)}</div>
     {!validateProgress(percent)&&<p role="alert">请输入 0 到 99 的整数，结项后自动记为 100%。</p>}
     <div className="rw-actions"><Btn id="progress" primary disabled={!validateProgress(percent)||!note.trim()||draft.percent===undefined&&draft.note===undefined} onClick={()=>run('progress',{percent:Number(percent),body:note})}>保存进度</Btn>
      {!blocked&&draft.block===undefined&&<Btn id="show-block" onClick={()=>edit('block','')}>标记阻塞</Btn>}</div>
     {!blocked&&draft.block!==undefined&&<>{field('block','卡在哪里？')}<div className="rw-actions"><Btn id="block" disabled={!draft.block.trim()} onClick={()=>run('block',{body:draft.block})}>记录卡点</Btn></div></>}
     <details><summary>撤销领取</summary><p>只有文件、进度和记录都未变化时才能撤销。</p><Btn id="release" onClick={()=>run('release')}>确认撤销</Btn></details>
    </Section></div></div>
   </>
  }
  function audit(){
   const from=data.nodes.find(n=>n.Id===active.ParentId)?.Agent
   const reason=({quota_reached:'额度耗尽',stage:'阶段完成',switch:'手动切换',checkpoint:'阶段存档',completed:'结项'})[active.Reason]
   return <div className="rw-pair rw-audit"><Section title={review?(data.closing?'审核结项':queued?'审核接力包':'审核快照'):'等待 '+active.Agent+' 接手'} tag={active.Id}>
    <div className="rw-line"><b>{active.Title}</b><small>{data.branch}　·　快照 {data.snapshot?.slice(0,10)}</small></div>
    <dl className="rw-review">
     <dt>{queued?'交接对象':'负责人'}</dt>
     <dd className="rw-writer">{queued&&from&&<><Mark agent={from} size={18}/>{from}<Icon n="arrow"/></>}<Mark agent={active.Agent} size={18}/>{active.Agent}　{reason}</dd>
     <dt>进展</dt><dd>{active.Summary||extract(data.handoff,0)}</dd>
     <dt>下一步</dt><dd>{active.NextSteps?.join('\n')||extract(data.handoff,3)}</dd>
     <dt>验证证据</dt><dd>{active.Evidence?.join('\n')||'尚未验证，请先抽查。'}</dd>
    </dl>
    {active.Blocker&&<p className="rw-reason">保留阻塞　{active.Blocker}</p>}
    {review&&<label className="rw-tick"><input type="checkbox" {...tid('reviewed')} checked={approved} onChange={e=>approve(e.target.checked)}/>我已核对项目、变更、证据和{queued?'接手者':'快照'}</label>}
    <div className="rw-actions">
     {review?<Btn id="confirm" primary disabled={!approved} onClick={()=>run('confirm')}>确认审核</Btn>
      :<Btn id="take" primary onClick={()=>run('start',{agent:active.Agent})}>由 {active.Agent} 接手</Btn>}
     <Btn id="verify" onClick={()=>run('verify')}>检查一致性</Btn>
     <Btn id="revise" onClick={()=>run('revise')}>退回修订</Btn>
    </div>
   </Section>
   <Section title={review?'核对变更':'交接原文'} tag={review?'与上一轮对照':'已审核'}>
    <details open={!review}><summary>接力包原文与传话</summary><pre className="rw-packet">{data.packet}</pre></details>
    {review&&data.diff.map((text,i)=><Diff key={active.PacketHash+i} title={docNames[i]} text={text}/>)}
   </Section></div>
  }
  function handoff(){
   if(!working)return <Section title="当前交接单"><pre>{data.handoff}</pre><div className="rw-actions"><Btn id="to-flow" onClick={()=>move('flow')}>回到任务</Btn></div></Section>
   const changed=draft.handoff!==undefined,ready=!changed&&data.handoffReady
   const summary=draft.summary??extract(draft.handoff??data.handoff,0),steps=draft.steps??extract(draft.handoff??data.handoff,3)
   const evidence=draft.evidence||''
   return <div className="rw-pair rw-transfer">
    <HandoffEditor m={m}/>
    <Section title="冻结并交接" tag="暂停其他写入后操作">
     {blocked&&<p className="rw-reason">卡点将一并交给下一位　{active.Blocker}</p>}
     <div className="rw-cols">{target('接手者')}{options('reason','切换原因',[['quota_reached','额度耗尽'],['stage','阶段完成'],['switch','手动切换']],'quota_reached')}</div>
     {field('summary','本轮摘要',summary,1500)}
     {field('steps','下一步 · 每行一项',steps,3000)}
     {field('evidence','验证证据 · 结项时必填','',4000)}
     {!ready&&<small>{changed?'请先保存上方交接单。':'请更新交接单，内容须与本轮开始时不同。'}</small>}
     <div className="rw-actions">
      <Btn id="transfer" primary disabled={!ready||!summary.trim()||!steps.trim()} onClick={()=>run('transfer',{agent,reason:draft.reason||'quota_reached',summary,steps,evidence})}>冻结并交给 {agent}</Btn>
      <Btn id="freeze" disabled={!ready} onClick={()=>run('freeze')}>仅存快照</Btn>
      {data.canFinish?<Btn id="finish" disabled={!ready||!evidence.trim()} onClick={()=>run('finish',{evidence})}>提交结项</Btn>
      :<Btn id="back-check" onClick={()=>move('flow')}>{blocked?'处理阻塞':'先抽查再结项'}</Btn>}
     </div>
     <small>冻结后请审核变更和接力包。确认后，下一位才能领取。</small>
    </Section></div>
  }
  function messages(){
   return <div className={working?'rw-pair rw-inbox':'rw-stack'}>
    {working&&<Section title="记录传话" tag={data.owner+' → '+agent}>
     {target('接收者')}
     {field('message','要转达的内容','',4000,3,'请下一位留意什么？')}
     <div className="rw-actions"><Btn id="message" primary disabled={!draft.message?.trim()} onClick={()=>run('message',{body:draft.message,agent})}>保存传话</Btn>
     <small>仅写入项目收件箱，由你手动转发。</small></div>
    </Section>}
    <Inbox m={m}/>
   </div>
  }
  function memory(){
   return <><Search id="find-memory" label="搜索已载入的决策、经验和摘要" value={noteQuery} set={findNote}/><div className="rw-pair rw-notes">
    {['decision','memory'].map(k=><Section key={k} title={k==='memory'?'共享经验':'决策账本'} tag={k==='decision'?'保留原话 · 只追加':'项目内共享'}>
     <Notes text={k==='decision'?data.decisions:data.memory} query={noteQuery}/>
     {working&&<>{field(k,k==='decision'?'添加原话 · 自动编号':'记录已验证的经验','',4000)}
      {draft[k]?.length>4000&&<p role="alert">摘录超过 4000 字，请保留需要共享的部分。</p>}
      <div className="rw-actions"><Btn id={k} primary disabled={!draft[k]?.trim()||draft[k].length>4000} onClick={()=>run(k,{body:draft[k]})}>{k==='decision'?'追加决策':'加入记忆池'}</Btn>
      {k==='memory'&&<Btn id="note" icon="notes" disabled={!!draft.memory?.trim()} onClick={()=>run('note')}>从 Markdown 预览</Btn>}</div></>}
    </Section>)}
    <Section title="项目摘要"><Notes text={data.summary||'更新索引或冻结后可查看项目摘要。'} query={noteQuery}/>
    {working&&<div className="rw-actions"><Btn id="index" icon="refresh" onClick={()=>run('index')}>更新文件索引和摘要</Btn></div>}
    <small>摘要按文件与记录整理，长文只显示末尾。完整记录保存在项目的 .workbench 目录。</small></Section></div></>
  }
  function project(){
   const edited=dirty&&m.pending.has(page)&&!stale&&!mismatch
   const oldDraft=stale?Object.entries(draft).filter(([k])=>k!=='original').map(([,v])=>v).join('\n\n'):''
   const tabs=[['flow','任务'],['handoff',review?'待审核':queued?'待接手':'交接单'],['messages','传话'+(data.messages.length?' · '+data.messages.length:'')],['memory','记忆'],['history','快照']]
   return <>
    <fieldset disabled={m.reading} aria-label="项目操作">
    <div className="rw-project">
     <div className="rw-line">
      <span className="rw-project-name"><Icon n="folder"/><strong title={data.root}>{data.demo?'Atlas · 示例':nameOf(data)}</strong>
       <small className="rw-git" title={data.branch}><Icon n="branch"/>{data.branch}</small>
       <span className={'rw-state'+(blocked?' blocked':'')}>{phase}</span></span>
      <div className="rw-actions rw-project-tools">
       {!stale&&!mismatch&&!data.docked&&<Btn id="clients" aria-expanded={utility==='clients'} onClick={toggle('clients')}>客户端窗口</Btn>}
       <Btn id="favorites" aria-expanded={utility==='favorites'} onClick={toggle('favorites')}>常用项目</Btn>
       <Btn id="choose" disabled={!!data.docked} onClick={()=>run('choose')}>切换项目</Btn>
       <Btn id="refresh" icon="refresh" onClick={()=>run('status')}>刷新</Btn></div>
     </div>
     <div className="rw-meta">
      <small className="rw-path" title={data.root}>{data.demo?'演示数据 · '+nameOf(data):data.root}</small>
      {m.reading?<small role="status">正在读取本机项目…</small>:
       edited?<span className="rw-draft"><small title="退出后将清除未保存的输入">草稿未保存</small><Btn id="clear" onClick={m.clearPage}>清除此页</Btn></span>:
       notice?<span className="rw-draft"><small role="status" className="rw-feedback" title={notice}>{notice}</small>
        {m.undo&&<Btn id="undo" onClick={m.undoClear}>撤销</Btn>}</span>:
       <small>{active?time(active.UpdatedAt)+' 更新':'尚未开始'}</small>}</div>
    </div>
    {utility==='favorites'&&<Favorites m={m}/>}
    {utility==='clients'&&!mismatch&&!stale&&!data.docked&&<Windows m={m}/>}
    {data.docked&&<div className="rw-line"><small>正在与 {data.docked} 并排显示</small><Btn id="restore-pair" onClick={()=>run('restore')}>还原窗口</Btn></div>}
    {confirm&&<div className="rw-warn"><p>切换项目会清除未保存的输入。若取消选目录，草稿将保留。</p><div className="rw-actions">
     <Btn id="discard" onClick={m.confirmPicker}>放弃草稿并继续</Btn><Btn id="keep" onClick={m.cancel}>保留草稿</Btn></div></div>}
    </fieldset>
    {stale?<div className="rw-warn"><b>项目或共享文档已更新</b><p>旧草稿已保留，复制需要的内容后再使用最新记录。</p><pre>{oldDraft}</pre>
     <div className="rw-actions"><Btn id="copy-stale" icon="copy" onClick={()=>m.copy(oldDraft,'原草稿已复制。')}>复制原草稿</Btn><Btn id="discard-stale" onClick={clear}>丢弃旧草稿并使用最新记录</Btn></div></div>:mismatch?
     <div className="rw-warn"><b>接力目录和当前工作区不同</b><p>当前工作区　{repo}</p><p>接力目录　{data.root}</p>
      <div className="rw-actions"><Btn id="allow" onClick={m.allowProject}>继续使用此接力目录</Btn></div></div>:<>
     {different&&<small className="rw-reason">仅操作上方已确认的接力目录。</small>}
     <div role="group" aria-label="项目接力视图" className="pp-segment rw-nav" onKeyDown={event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||event.nativeEvent.isComposing)return
      event.preventDefault()
      const i=tabs.findIndex(([k])=>k===page)
      const n=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length
      event.currentTarget.children[n].focus({preventScroll:true});move(tabs[n][0])
     }}>{tabs.map(([key,label])=>
      <button key={key} type="button" {...tid('tab-'+key)} tabIndex={page===key?0:-1} aria-pressed={page===key} data-draft={m.pending.has(key)||undefined}
       aria-label={m.pending.has(key)?label+'，有未保存的草稿':undefined} onClick={()=>move(key)}><Icon n={{flow:'branch',handoff:'notes',messages:'message',memory:'folder',history:'history'}[key]}/>{label}</button>)}</div>
     <fieldset disabled={m.reading} aria-label={tabs.find(([key])=>key===page)?.[1]}>
     {page==='messages'?messages():page==='memory'?memory():page==='history'?<Archive m={m}/>:review||queued?page==='handoff'?audit():<>
       <div className="rw-line"><strong>{review?'请核对冻结的内容':'等待 '+active.Agent+' 接手'}</strong>
        <Btn id="view-audit" primary onClick={()=>move('handoff')}>{review?'查看待审核内容':'查看接力包'}</Btn></div>
       <Flow m={m}/></>:page==='handoff'?handoff():working?current():<div className={active?'rw-pair rw-start':'rw-start'}>{start()}{active&&<Flow m={m}/>}</div>}
     </fieldset>
    </>}
   </>
  }
  return <div className="rw" {...tid('panel')} onKeyDown={e=>{
   if(utility&&e.key==='Escape'&&!e.nativeEvent.isComposing&&!confirm){
    e.preventDefault();e.stopPropagation();openUtility('');utilityButton.current?.focus()
   }
  }}>
   {error&&<div role="alert" className="rw-warn">{error}<div className="rw-actions"><Btn id="retry" onClick={()=>run('status')}>刷新</Btn></div></div>}
   {busy&&loading&&<div className="rw-blank" role="status"><Icon n="folder"/>正在读取本机项目…</div>}
   {busy&&!loading&&!m.reading&&<div className="rw-busy" role="status"><span>正在核对本机项目…</span></div>}
   <fieldset disabled={busy&&!m.reading} aria-busy={busy}>{!loading&&(data?project():<Empty run={run} repo={repo} m={m}/>)}</fieldset>
  </div>
 }
}
