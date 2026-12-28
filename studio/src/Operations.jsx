'use strict'
exports.createOperations=(React,Icon)=>{
 const {useRef,useLayoutEffect}=React
 function Layer({p,title,id,approval,children}){
  const dialog=useRef()
  useLayoutEffect(()=>{
   const el=dialog.current,origin=document.activeElement
   el.showModal()
   el.querySelector(approval?'header button:last-child':'input:not(:disabled)')?.focus({preventScroll:true})
   return ()=>{el.close();if(origin?.isConnected)origin.focus({preventScroll:true})}
  },[])
  return <div className={'br bo-scope '+(p.night?'night':'day')}>
   <dialog ref={dialog} aria-label={title} className={'bo-dialog '+(approval?'bo-approval':'bo-launch')} data-testid={id}
    onKeyDown={e=>{
     if(e.key==='Escape'&&!e.nativeEvent.isComposing){e.stopPropagation();e.preventDefault();if(!p.busy)p.onClose()}
     if(e.ctrlKey||e.metaKey)e.stopPropagation()
    }} onCancel={e=>{e.preventDefault();if(!p.busy)p.onClose()}}>
    {children}
   </dialog>
  </div>
 }
 function Approvals(p){
  return <Layer p={p} title="审批请求" id="p6-approval-drawer" approval>
   <section className="bo-queue" data-dialog="approvals">
    <header><h2><Icon n="shield"/>审批请求</h2><span>{p.pending.length}</span>
     <button onClick={p.onRefresh}><Icon n="reset"/>刷新</button>
     <button onClick={p.onClose}>收起</button>
    </header>
    {!p.pending.length?<div className="bo-clear">
     <span><Icon n="check"/></span><h3>没有待处理的请求</h3>
     <p>启动舰队、创建工作树或合并代码时，可以在这里逐项核对操作范围。</p>
    </div>:<div className="bo-stream">
     {p.pending.map(item=>{
      const name=item.payload?.toolName||item.actionType||'tool.execute'
      const meta=p.label(name,item.actionType),busy=p.decidingIds.includes(item.id)
      return <article key={item.id} data-approval-id={item.id} data-focus={item.id===p.focusId}>
       <div className="bo-type"><b data-tone={meta.tone}>{meta.badge}</b><span>{p.remaining(item.expiresAt)||name}</span></div>
       <h3>{item.payload?.requesterLabel||name}</h3>
       {item.targetDisplay&&<code>{item.targetDisplay}</code>}
       {item.payload?.riskNotice&&<p className="bo-risk">{item.payload.riskNotice}</p>}
       {item.payload?.previewSnippet&&<details open={p.pending.length<=2}><summary>请求详情</summary><pre>{item.payload.previewSnippet}</pre></details>}
       <footer>
        <button className="bo-reject" data-action="reject" disabled={busy} onClick={()=>p.onDecide(item.id,'reject','用户拒绝本次请求')}>{busy?'处理中…':'拒绝本次'}</button>
        <button className="bo-primary" data-action="approve" disabled={busy} onClick={()=>p.onDecide(item.id,'approve')}>{busy?'处理中…':'批准执行'}</button>
       </footer>
      </article>
     })}
    </div>}
    <div className="bo-note">每次批准仅对当前请求有效。收起面板不会自动批准。</div>
   </section>
  </Layer>
 }
 const available=a=>a?.installed&&a.enabled!==false
 function Member({p,row,race}){
  const choices=p.choices(row),current=choices.find(c=>c.id===row.channelId&&(c.modelId||"")===(row.modelId||""))
  const update=patch=>p.patchRow(row.uid,patch,race)
  const pick=id=>{
   const choice=choices.find(c=>c.id===id)
   if(choice)update({channelId:choice.id,modelId:choice.modelId||''})
  }
  return <article className="bo-member" data-on={!race||row.enabled}>
   {race?<label className="bo-share"><input type="checkbox" checked={row.enabled} onChange={e=>update({enabled:e.target.checked})}/>{row.title}</label>:
    <div className="bo-identity">
     <input aria-label="任务编号" value={row.id} maxLength={32} onChange={e=>update({id:e.target.value})} placeholder="编号"/>
     <input aria-label="任务标题" value={row.title} placeholder="任务标题" onChange={e=>update({title:e.target.value})}/>
     {p.splitRows.length>1&&<button aria-label={'移除 '+row.id} title="移除任务" onClick={()=>p.removeRow(row.uid)}><Icon n="trash"/></button>}
    </div>}
   {!race&&<textarea aria-label={'分工说明 '+row.id} value={row.prompt} placeholder="补充这项任务的要求" rows={2} onChange={e=>update({prompt:e.target.value})}/>}
   <div className="bo-source">
    <select aria-label={'执行智能体 '+row.title} value={row.engine} onChange={e=>p.changeEngine(row,e.target.value,race)}>
     <option value="native">内置智能体</option>
     <option value="codex_cli" disabled={!available(p.codex)}>Codex CLI{!available(p.codex)&&' · 不可用'}</option>
     <option value="claude_cli" disabled={!available(p.claude)}>Claude Code{!available(p.claude)&&' · 不可用'}</option>
    </select>
    <select aria-label={'模型与来源 '+row.title} title={current?.label} value={current?row.channelId:""} onChange={e=>pick(e.target.value)}>
     {!current&&<option disabled value="">通道变更，请重新选择</option>}
     {choices.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}
    </select>
   </div>
   {!race&&p.splitRows.length>1&&<div className="bo-deps">
    <span>前置任务</span>
    {p.splitRows.filter(r=>r.uid!==row.uid).map(r=>{
     const chosen=row.dependsOn.includes(r.uid)
     return <button key={r.uid} title={r.title} aria-pressed={chosen} onClick={()=>update({dependsOn:chosen?row.dependsOn.filter(id=>id!==r.uid):row.dependsOn.concat(r.uid)})}>{chosen&&<Icon n="check"/>}{r.id||r.title||'未命名'}</button>
    })}
    {!row.dependsOn.length&&<small>可并行</small>}
   </div>}
  </article>
 }
 function Launch(p){
  const list=useRef(),race=p.mode==='race',rows=race?p.raceRows:p.splitRows
  const reason=(race&&p.workerCount<2?'请至少选择两个方案':'')||p.blockReason
  const all=engine=>p.splitRows.filter(row=>row.engine!==engine).forEach(row=>p.changeEngine(row,engine,false))
  const change=mode=>{p.setErrText('');p.setMode(mode);list.current.scrollTop=0}
  const add=()=>{p.addSplitRow();requestAnimationFrame(()=>list.current?.querySelector('article:last-child input')?.select())}
  return <Layer p={p} title="新建舰队" id="p6-fleet-launch-modal">
   <section className="bo-config" ref={p.modalRef}>
    <header><h2><Icon n="ship"/>新建舰队</h2>
     <button data-testid="launch-split" aria-pressed={!race} disabled={p.busy} onClick={()=>change('split')}>分工协作</button>
     <button data-testid="launch-race" aria-pressed={race} disabled={p.busy} onClick={()=>change('race')}>多模型比选</button>
     <button aria-label="关闭" disabled={p.busy} onClick={p.onClose}><Icon n="close"/></button>
    </header>
    <fieldset className="bo-grid" disabled={p.busy} onChange={()=>{if(p.errText)p.setErrText('')}}>
     <section>
      <h3>任务设置</h3>
      <label>本机 Git 仓库
       <div className="bo-repo"><input value={p.repoRoot} onChange={e=>p.setRepoRoot(e.target.value)} placeholder="选择 Git 仓库或粘贴路径"/>
        <button aria-label="选择 Git 仓库" title="选择 Git 仓库" onClick={p.pickRepo}><Icon n="folder"/></button></div>
      </label>
      <label>总目标<textarea value={p.goal} onChange={e=>p.setGoal(e.target.value)} placeholder="描述本次要交付的结果" rows={3}/></label>
      {race?<label>统一提示词<textarea value={p.racePrompt} onChange={e=>p.setRacePrompt(e.target.value)} placeholder="留空则使用总目标" rows={3}/></label>:
       <><label className="bo-share"><input type="checkbox" checked={p.shareResults} onChange={e=>p.setShareResults(e.target.checked)}/>交接前置任务的成果</label>
       <p>{p.shareResults?'后续执行端会收到前置摘要和文件名，可能包含项目内容。代码仍需独立审阅。':'开启后，会将前置摘要和文件名传给直接后续任务。'}</p></>}
      <div className="bo-stages"><strong>预计执行顺序</strong><p>{p.dependencyError?'请检查循环或缺失的前置任务':p.stages.join(' → ')||'未选方案'}</p></div>
      <p>每项任务使用独立工作树，最多同时执行 3 项。{p.failover?'已开启 429 自动切换。':'未开启 429 自动切换。'}内置模型按实际线路计费，本机执行沿用 CLI 配置与权限。</p>
     </section>
     <section ref={list}>
      {p.budgetPanel}
      <div className="bo-members"><h3>{race?'参与比选':'任务分工'} <small>{p.workerCount} / {race?3:6}</small></h3>
      {!race&&<button onClick={add} data-testid="launch-add" disabled={rows.length>=6}><Icon n="plus"/>添加任务</button>}</div>
      {race?<p>让不同执行端独立处理相同的要求，完成后再比较差异。</p>:
       <div className="bo-presets">{[['dev','研发交付'],['research','调研成稿'],['debug','故障排查']].map(([id,label])=><button key={id} onClick={()=>p.applyTemplate(id)}>{label}</button>)}
        {available(p.codex)&&<button onClick={()=>all('codex_cli')}>全用 Codex</button>}
        {available(p.claude)&&<button onClick={()=>all('claude_cli')}>全用 Claude</button>}
        {p.previousRows&&<button onClick={p.undo}>撤销套用</button>}
       </div>}
      {rows.map(row=><Member key={row.uid} {...{p,row,race}}/>)}
     </section>
    </fieldset>
    <footer>
     <span role={p.errText||reason?'alert':'status'}>{p.errText||reason||(p.busy?'正在等待审批…':'每项操作需单独审批，启动后可能产生费用。')}</span>
     {p.busy?<button data-testid="reopen-approvals" onClick={p.onOpenApprovals}>查看审批</button>:<button onClick={p.onClose}>取消</button>}
     <button data-testid="p6-confirm-launch-fleet" className="bo-primary" onClick={p.submit} disabled={!!reason||p.busy}>{p.busy?'等待审批':'申请启动'} · {p.workerCount} 项</button>
    </footer>
   </section>
  </Layer>
 }
 return {Launch,Approvals}
}
