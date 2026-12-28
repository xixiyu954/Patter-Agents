'use strict'
const {requestDecisions}=require('./decisions.cjs')
const tid=id=>({'data-testid':'rule-'+id})
const empty={text:'',source:''}
const stateName={revoked:'已撤销',stale:'来源已变更',active:'有效'}
const timestamp=t=>new Date(t).toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
exports.ruleKey=repo=>'decisions:'+repo
exports.fromMemo=r=>{
 const full=r.excerpt||r.text
 const excerpt=Array.from(full).slice(0,480).join('').slice(0,480)
 return {
  text:excerpt.isWellFormed()?excerpt:excerpt.slice(0,-1),trimmed:excerpt.length<full.length||!!r.excerpt,
  source:'项目记忆 · '+timestamp(r.updatedAt),memoId:r.id,memoUpdatedAt:r.updatedAt
 }
}
exports.createPanel=(React,Icon)=>{
 const {useState,useEffect,useRef}=React
 function Provenance({repo,item}){
  const [data,set]=useState(null),[busy,wait]=useState(false)
  const [error,fail]=useState('')
  async function fetch(mode,offset=0){
   if(busy)return
   if(data?.mode===mode&&!offset){set(null);return}
   wait(true);fail('')
   try{
    const r=await requestDecisions(repo,mode,{id:item.id,offset})
    set({...r,mode,items:offset?[...data.items,...r.items]:r.items})
   }catch(e){fail(e.message);set(null)}
   finally{wait(false)}
  }
  return <>
   <div className="ds-row rule-links">
    <button disabled={busy} aria-expanded={data?.mode==='history'} {...tid('history')} onClick={()=>fetch('history')}>版本记录</button>
    {item.memoId&&<button disabled={busy||item.state==='stale'} aria-expanded={data?.mode==='origin'} {...tid('origin')} onClick={()=>fetch('origin')}>查看来源原文</button>}
   </div>
   {error&&<small className="ds-fail" role="alert">{error}</small>}
   {data?.mode==='history'&&<div className="rule-history" {...tid('versions')}>
    {data.items.map((version,i)=><div key={version.revision}>
     <small>v{version.revision} · {version.state==='revoked'?'撤销':i?'历史版本':stateName[version.state]} · {timestamp(version.updatedAt)}</small>
     <p>{version.text}</p><small>来源　{version.source}</small>
    </div>)}
    {data.items.length<data.total&&<button className="ds-soft" disabled={busy} onClick={()=>fetch('history',data.items.length)}>查看更多版本</button>}
   </div>}
   {data?.mode==='origin'&&<p className="ds-excerpt" {...tid('original')} tabIndex={0}>{data.text}</p>}
  </>
 }
 return function DecisionPanel({repo,notes,setNotes}){
  const key=exports.ruleKey(repo)
  const draft=notes[key]||empty
  const write=next=>setNotes(all=>({...all,[key]:next}))
  const change=updates=>write({...draft,...updates})
  const [busy,setBusy]=useState(false),[message,say]=useState(''),[error,fail]=useState('')
  const [query,search]=useState(''),[filter,show]=useState('active'),[page,setPage]=useState(null)
  const [confirm,ask]=useState(null),[serial,refresh]=useState(0),[offset,move]=useState(0)
  const locked=useRef(false),input=useRef(null)
  const reset=()=>{search('');move(0);refresh(n=>n+1);setPage(null)}
  useEffect(()=>{
   if(!repo)return
   let live=true
   ask(null);setPage(null)
   const id=setTimeout(async()=>{
    try{
     const result=await requestDecisions(repo,'list',{filter,query,offset})
     if(live){
      if(!result.total&&offset){move(0);return}
      setPage(result)
     }
    }catch(e){if(live)fail(e.message)}
   },query.trim()?140:0)
   return ()=>{live=false;clearTimeout(id)}
  },[serial,repo,filter,query,offset])
  useEffect(()=>{if(draft.memoId||draft.id)input.current?.focus()},[draft.memoId,draft.id])
  async function save(action,item){
   if(locked.current)return
   locked.current=true
   setBusy(true);fail('');say('')
   try{
    const {id,revision,text,source,memoId,memoUpdatedAt}=item
    const r=await requestDecisions(repo,action,{id,revision,text,source,memoId,memoUpdatedAt})
    if(action==='revoke'){
     say('规则已撤销。可从「全部」查看历史或恢复。')
    }else{
     write(empty);show('active')
     say('已确认 v'+r.revision+'。交接时可手动选择。')
    }
    reset()
   }catch(e){fail(e.message)}
   finally{locked.current=false;setBusy(false);ask(null)}
  }
  if(!repo)return <div className="ds-empty rule-empty" {...tid('no-project')}>
   <Icon n="folder"/><strong>先选择项目文件夹</strong>
   <p>在工作室或驾驶舱选择工作区后，可以为该项目确认规则。规则不会保存到全局。</p>
  </div>
  const editing=!!draft.id
  const dirty=!!(draft.text||draft.source||draft.memoId||editing)
  const submit=editing?draft.state==='revoked'?'确认恢复':'确认修订':'确认规则'
  const resetEditor=()=>{write(empty);say('');fail('');input.current?.focus()}
  return <>
   <div className="ds-row ds-scope rule-scope"><Icon n="folder"/><strong>仅当前工作区</strong><span title={repo}>{repo}</span></div>
   <div className="ds-columns rule-columns">
    <form className="ds-entry rule-editor" onSubmit={e=>{e.preventDefault();if(!e.nativeEvent?.isComposing&&draft.text.trim()&&draft.source.trim())save(editing?'edit':'save',draft)}}>
     <label htmlFor="rule-text"><strong>{editing?(draft.state==='revoked'?'恢复':'修订')+' v'+draft.revision:draft.memoId?'从记忆确认规则':'新建项目规则'}</strong></label>
     <textarea id="rule-text" {...tid('text')} ref={input} maxLength={480} rows={4} disabled={busy} placeholder="例如，只标注授权状态，不移动素材。" value={draft.text} onChange={e=>change({text:e.target.value})} required/>
     <div className="ds-row"><small>{draft.trimmed?'已截取部分内容，请核对':''}</small><div className="spacer"/><small>{draft.text.length} / 480</small></div>
     <label htmlFor="rule-source">来源或决定依据</label>
     <input id="rule-source" {...tid('source')} maxLength={160} disabled={busy} placeholder="例如，制作复盘 · 第三项决定" value={draft.source} onChange={e=>change({source:e.target.value})} required/>
     {draft.memoId&&<small className="rule-link-note">已关联项目记忆。原文更新或删除后，此规则会自动停用。</small>}
     {editing&&draft.memoId&&<div role="status">{draft.state==='stale'&&<p>原文有变化。请回到记忆核对后重新确认，或单独填写新来源。</p>}<button type="button" className="ds-soft" disabled={busy} onClick={()=>change({source:'',memoId:null,memoUpdatedAt:null})}>改为独立来源</button></div>}
     <div className="ds-row rule-submit">
      {dirty&&<button type="button" disabled={busy} {...tid('reset')} onClick={resetEditor}>{editing?'取消修改':'清空'}</button>}
      <div className="spacer"/>
      <button type="submit" className="primary" {...tid('save')} disabled={busy||!draft.text.trim()||!draft.source.trim()||draft.state==='stale'&&!!draft.memoId}>{submit}</button>
     </div>
     <p>{editing?'修订或恢复会生成新版本，旧引用需要重新核对。':'仅在本机保留版本记录。交接时只引用你勾选的正文，来源与原文不会自动发送。'}</p>
     {message&&<div className="ds-note" role="status">{message}</div>}
    </form>
    <section className="ds-records" aria-label="已确认的项目规则">
     <div className="ds-row">
      <div className="ds-toggle" role="group" aria-label="规则状态">
       {[['active','有效'],['all','全部']].map(([value,label])=><button key={value} {...tid(value)} disabled={busy} aria-pressed={filter===value} onClick={()=>{show(value);move(0);fail('')}}>{label}</button>)}
      </div>
      <div className="spacer"/><small aria-live="polite">{page?page.total+' 条':error?'读取失败':'读取中'}</small>
     </div>
     <input type="search" {...tid('filter')} maxLength={128} aria-label="搜索项目规则" placeholder="搜索规则或来源" value={query} disabled={busy} onChange={e=>{search(e.target.value);move(0);fail('')}}/>
     <div className="ds-scroll" key={offset+'-'+query+'-'+filter+'-'+serial}>
      {page&&!page.total&&<div className="ds-empty" {...tid('empty')}><Icon n="shelf"/>{query?'没有匹配的规则':filter==='active'?'暂无有效规则':'尚未确认规则'}</div>}
      {page?.items.map(r=><article key={r.id+'-'+r.revision} {...tid('item')}>
       <div className="ds-row"><small className={r.state==='active'?'ds-pass':''}>{stateName[r.state]} · v{r.revision}</small><div className="spacer"/><small>{timestamp(r.updatedAt)}</small></div>
       <p>{r.text}</p><small className="rule-origin">来源　{r.source}</small>
       <Provenance repo={repo} item={r}/>
       {confirm===r.id?<div className="ds-confirm" role="group" aria-label="撤销项目规则"><p>撤销后不能再引用此版本，已发内容不受影响。</p><div className="ds-row">
        <button disabled={busy} onClick={()=>ask(null)}>取消</button>
        <button disabled={busy} {...tid('confirm')} className="ds-fail" onClick={()=>save('revoke',r)}>确认撤销</button></div></div>:
       <div className="ds-row rule-actions">
        {r.state!=='revoked'&&<button className="ds-quiet" {...tid('revoke')} disabled={busy||draft.id===r.id} onClick={()=>ask(r.id)}>撤销</button>}<div className="spacer"/>
        <button className="ds-soft" {...tid('edit')} title={dirty?'请先保存或清空编辑中的规则':''} disabled={busy||dirty} onClick={()=>{fail('');say('');write(r);ask(null)}}>{r.state==='revoked'?'恢复…':r.state==='stale'?'核对来源':'修订'}</button>
       </div>}
      </article>)}
     </div>
     {page?.total>50&&<div className="ds-row"><button disabled={busy||!offset} onClick={()=>move(offset-50)}>上一页</button><small>{offset+1}–{offset+page.items.length}</small><button disabled={busy||offset+50>=page.total} onClick={()=>move(offset+50)}>下一页</button></div>}
    </section>
   </div>
   {error&&<div className="ds-row ds-fail" role="alert">{error}<button onClick={()=>{fail('');reset()}}>重新读取</button></div>}
  </>
 }
}

