'use strict'
const test=name=>({'data-testid':'pz-'+name})
const mb=n=>(Number(n||0)/1048576).toLocaleString('zh-CN',{maximumFractionDigits:1})+' MB'
const when=iso=>new Date(iso).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
module.exports=function polish(React,Icon){
 const {useEffect,useState,useRef}=React
 function useTask(){
  const [busy,setBusy]=useState(false),[error,warn]=useState(''),lock=useRef(false)
  async function task(fn){
   if(lock.current)return
   lock.current=true;setBusy(true);warn('')
   try{await fn()}catch(e){warn(e.message||'操作未完成，请重试')}
   finally{lock.current=false;setBusy(false)}
  }
  return {busy,task,error}
 }
 function ErrorLine({text}){return text?<div role="alert" className="pz-error">{text}</div>:null}
 function Lead({label,title,children,flag=false}){
  return <div className="pz-lead" data-flag={flag}>
   <div><span>{label}</span><h3>{title}</h3><p>{children}</p></div>
   <svg aria-hidden="true" viewBox="0 0 276 128" preserveAspectRatio="xMaxYMax meet" fill="none" stroke="currentColor">
    <circle cx="196" cy="40" r="24" stroke="none" fill="var(--pz-gold)" opacity=".65"/>
    <path d="M5 99Q65 82 96 50Q111 38 127 54Q160 85 189 92L255 102H5Z" fill="currentColor" stroke="none" opacity=".10"/>
    <path d="M15 98C63 95 97 74 124 69C141 66 156 84 193 71C240 55 238 38 276 28V102H15Z" fill="currentColor" stroke="none" opacity=".17"/>
    <path d="M46 100Q90 93 127 82T201 91Q240 91 276 64V102H46Z" fill="currentColor" stroke="none" opacity=".24"/>
    <path d="M0 102H276M101 109h74m-45 6h26m41-4h45m-36 6h17M58 58q5-2 10 2 3-6 8-7M85 37q5-1 8 1 1-4 6-5" opacity=".55" strokeLinecap="round"/>
    <path d="M55 96h43l-6 6H64ZM75 95V70q-2 14-12 22h12M78 77q2 11 11 15H78Z" fill="currentColor" strokeLinejoin="round"/>
   </svg>
  </div>
 }
 function Stats({items}){
  return <div className="pz-stats">{items.map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
 }
 function Status({children,warn=false}){return <span className="pz-status" data-flag={warn}>{children}</span>}
 function Health({call,go}){
  const [state,set]=useState(),{task,busy,error}=useTask()
  const read=async action=>set(await call(action))
  useEffect(()=>{
   task(()=>read('state'))
   const id=setInterval(()=>{if(!document.hidden)task(()=>read('state'))},15000)
   return ()=>clearInterval(id)
  },[call])
  if(!state)return <section><ErrorLine text={error}/><button disabled={busy} onClick={()=>task(()=>read('state'))}>{busy?'正在读取启动记录…':'重新读取'}</button></section>
  const {session:r,check,samples,history}=state
  const ok=check?check.ok:r.quickCheckResult==='ok'
  const mem=samples.at(-1),values=samples.map(s=>s.rssBytes)
  const hi=Math.max(...values),lo=Math.min(...values),span=Math.max(hi-lo,1048576)
  const points=values.map((v,i)=>[i*600/Math.max(1,values.length-1),54-46*(v-lo)/span].join(',')).join(' ')
  return <>
   <Lead label="启动检查" title={!ok?'资料库需要复核':r.pendingOpsFound?'有中断的操作待核对':r.uncleanShutdown?'上次退出未完成':r.firstBoot?'首次启动，资料库就绪':'上次已正常退出'} flag={!ok||r.uncleanShutdown}>
    {r.pendingOpsFound?'已暂停 '+r.pendingOpsFound+' 项操作，未自动重发。':'本次启动于 '+when(r.recoveredAt)+'，没有自动重发任务。'}
   </Lead>
   <ErrorLine text={error}/>
   <section>
    <div className="pz-row"><h3>资料库</h3><Status warn={!ok}>{ok?'一致性检查通过':'请先备份'}</Status><div className="pz-space"/>
     <button {...test('check')} disabled={busy} onClick={()=>task(()=>read('check'))}><Icon n="reset"/>{busy?'检查中…':'重新检查'}</button></div>
    {check&&<p role="status" {...test('checked')}>最近一次检查　{when(check.at)}</p>}
    <Stats items={[['启动时的写入日志',mb(r.walSizeBytes)],['中断待核对',r.pendingOpsFound+' 项'],['自动重发',r.opsReplayed+' 项']]}/>
   </section>
   <section>
    <div className="pz-row"><h3>主进程内存</h3><div className="pz-space"/><button onClick={()=>go(21)}>查看内存趋势<Icon n="arrow"/></button></div>
    <p>驻留内存 {mb(mem.rssBytes)}　·　堆内存 {mb(mem.heapUsedBytes)}　·　每 15 秒采样一次，共 {state.count} 次</p>
    {values.length>1?<svg className="pz-plot" role="img" aria-label={'最近 '+values.length+' 次驻留内存，最低 '+mb(lo)+'，最高 '+mb(hi)} viewBox="0 0 600 60" preserveAspectRatio="none">
      <path d="M0 14H600M0 34H600M0 54H600" stroke="var(--line)" strokeDasharray="3 4"/>
      <polyline points={points} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none" strokeLinejoin="round"/>
     </svg>:<small>收集到第二个样本后显示趋势。</small>}
   </section>
   <section><div className="pz-row"><h3>最近启动</h3><div className="pz-space"/><small>最多显示 5 条</small></div>
    {history.map((h,i)=><div className="pz-line" key={h.recovered_at}><span>{when(h.recovered_at)}</span><div className="pz-space"/><span>{h.unclean_shutdown?'上次退出未完成':i===0&&r.firstBoot?'首次启动':'上次正常退出'}</span><Status warn={h.quick_check_result!=='ok'}>{h.quick_check_result==='ok'?'正常':'需检查'}</Status></div>)}
   </section>
  </>
 }
 function Excerpt({text,query}){
  const index=text.toLowerCase().indexOf(query.trim().toLowerCase())
  if(index<0)return text
  const end=index+query.trim().length
  return <>{text.slice(0,index)}<mark>{text.slice(index,end)}</mark>{text.slice(end)}</>
 }
 function Document({call,cache,insert}){
  const {busy,error,task}=useTask(),[doc,update]=useState(()=>cache.current.citations||{body:'',query:'',name:''})
  const {body,query,name,result}=doc
  const [history,logs]=useState([])
  const refresh=async()=>logs((await call('state')).history)
  useEffect(()=>{refresh().catch(()=>{})},[call])
  const save=change=>{
   const next={...doc,result:null,...change}
   update(next);cache.current.citations=next
  }
  const open=()=>task(async()=>{const file=await call('file');if(!file.canceled)save(file)})
  const find=()=>task(async()=>{
   const result=await call('find',{body,query})
   save({result});await refresh()
  })
  return <>
   <section>
    <div className="pz-row"><h3>{name||'原始资料'}</h3><div className="pz-space"/>
     {body&&<button disabled={busy} onClick={()=>save({name:'',body:'',query:''})}>清空</button>}
     <button disabled={busy} {...test('file')} onClick={open}><Icon n="folder"/>打开文件</button>
    </div>
    <textarea aria-label="原始资料" {...test('body')} value={body} readOnly={busy} rows={result?4:7} spellCheck={false}
      placeholder={'粘贴正文或从电子表格复制带表头的多行数据。\n\n用空行分段，单独一行 --- 换页。'} onChange={e=>save({body:e.target.value,name:''})}/>
    <p>支持 UTF-8 编码的 TXT、Markdown 和 TSV 文件，最大 192 KB。正文只在本窗口处理。</p>
    <div className="pz-row pz-query"><input type="search" aria-label="检索关键词" {...test('query')} value={query} readOnly={busy} maxLength={120}
     placeholder="输入关键词，空格分隔的词需同时出现" onChange={e=>save({query:e.target.value})} onKeyDown={e=>{
      if(e.key==='Enter'&&!e.nativeEvent.isComposing&&e.keyCode!==229&&body.trim()&&query.trim()){e.preventDefault();find()}
     }}/>
     <button className="lv-primary" {...test('find')} onClick={find} disabled={!body.trim()||!query.trim()||busy}><Icon n="search"/>{busy?'处理中…':'查找出处'}</button>
    </div>
    <ErrorLine text={error}/>
   </section>
   {result&&<section {...test('results')}>
    <div className="pz-row"><h3 role="status">{result.hits.length?'找到 '+result.hits.length+' 条相关内容':'没有匹配内容'}</h3><div className="pz-space"/><Status>本机检索 · 零费用</Status></div>
    <p>已检查 {result.pages} 页、{result.tables} 张表格和 {result.chunks} 条记录。{result.hits.length?'最多显示 6 条，引用前请核对原文。':'试试正文中出现过的词。'}</p>
    {result.hits.map(hit=><article key={hit.chunkId}>
     <div className="pz-row"><b>{hit.badge}</b><div className="pz-space"/>
      <button {...test('insert')} onClick={()=>insert([name,hit.badge,hit.snippet].filter(Boolean).join(' '))}>引用到草稿<Icon n="arrow"/></button>
     </div>
     <blockquote><Excerpt text={hit.snippet} query={query}/></blockquote>
     <details><summary>查看原文校验值</summary><code>SHA-256　{hit.contentSha256}</code></details>
    </article>)}
   </section>}
   <details><summary>最近操作记录</summary>
    {!history.length&&<p>检索后可查看本机记录。记录不含关键词或正文。</p>}
    {history.map((h,i)=><div key={i} className="pz-line"><span>{when(h.updated_at)}</span><div className="pz-space"/><span>{h.block_reason?'待核对':h.phase==='completed'?'已完成':'处理中'}</span><span>{['INTERRUPTED_REVIEW','UNCONFIRMED_COST'].includes(h.block_reason)?'费用待核对':h.actual_cents+' 分'}</span></div>)}
   </details>
  </>
 }
 function Merge({call}){
  const [state,setState]=useState({folders:{}}),{task,busy,error}=useTask()
  const refresh=async()=>setState(await call('state'))
  const [pending,track]=useState(false),[stopping,stop]=useState(false)
  const act=(action,params)=>task(async()=>{
   track(action==='plan'||action==='export')
   stop(false)
   try{await call(action,params)}finally{track(false);stop(false);await refresh()}
  })
  useEffect(()=>{task(refresh)},[call])
  useEffect(()=>{if(state.busy){const id=setTimeout(()=>task(refresh),700);return ()=>clearTimeout(id)}},[state])
  const {folders,preview:r,receipt}=state,wait=busy||state.busy
  return <>
   <Lead label="独立副本" title={receipt?'资料已另存':r?'请核对预检结果':'先比较，再合并'}>
    两个来源均为只读。同名文件内容不同时，两份都保留。
   </Lead>
   <section>
    <div className="pz-row"><h3>选择离线资料</h3><div className="pz-space"/>
     {(folders.base||folders.incoming)&&<button disabled={wait} onClick={()=>act('clear')}>清空选择</button>}
    </div>
    <p>请使用已退出应用后备份的目录，避开当前安装与资料、链接和正在写入的数据库。</p>
    {['base','incoming'].map((slot,i)=><div key={slot} className="pz-line">
     <span className="pz-num">0{i+1}</span><div className="pz-space"><b>{i?'待并入资料':'基础资料'}</b><p>{folders[slot]||'尚未选择'}</p></div>
     <button {...test(slot)} disabled={wait} onClick={()=>act('choose',{slot})}><Icon n="folder"/>{folders[slot]?'更换目录':'选择目录'}</button>
    </div>)}
    <div className="pz-row">{(pending||state.cancellable)&&<button {...test('cancel')} disabled={stopping} onClick={async()=>{
     stop(true)
     try{const result=await call('cancel');if(!result.requested)stop(false)}catch{stop(false)}
    }}>{stopping?'正在取消…':'取消操作'}</button>}<div className="pz-space"/><button className={r?'':'lv-primary'} {...test('plan')} disabled={wait||!folders.base||!folders.incoming} onClick={()=>act('plan')}>{wait?'处理中…':r?'重新预检':'只读预检'}</button></div>
   </section>
   <ErrorLine text={error||state.lastError}/>
   {r&&<section {...test('plan-result')}>
    <div className="pz-row"><h3>合并预览</h3><div className="pz-space"/><small>基础 {r.prodFileCount} 个文件　·　待并入 {r.previewFileCount} 个文件</small></div>
    <Stats items={[['新增文件',r.newFiles],['内容相同',r.identicalFiles],['同名有差异',r.conflictFiles]]}/>
    {r.conflictFiles>0&&<><p>同名文件按下面的名称保留。{r.conflictFiles>60?'仅显示前 60 条。':''}</p>
     <div className="pz-conflicts">{r.conflicts.map(x=><div className="pz-line" key={x.rel}><span>{x.rel}</span><Icon n="arrow"/><span>{x.dest}</span></div>)}</div></>}
    <p>选好保存位置后，将再次核对两个来源，再创建独立的 Patter-Merged 文件夹。</p>
    <div className="pz-row"><div className="pz-space"/><button className="lv-primary" {...test('export')} disabled={wait} onClick={()=>act('export')}>选择位置并另存<Icon n="arrow"/></button></div>
   </section>}
   {receipt&&<section {...test('saved')} role="status">
    <h3>已保存新副本</h3><p>新增 {receipt.filesMerged} 个文件，保留 {receipt.conflictsPreserved} 组差异。</p>
    <code>{receipt.output}</code>
   </section>}
  </>
 }
 function Version({call,go}){
  const [state,set]=useState(),{task,busy,error}=useTask()
  const read=()=>task(async()=>set(await call('state')))
  useEffect(()=>{read()},[call])
  if(!state)return <section><ErrorLine text={error}/><button disabled={busy} onClick={read}>{busy?'正在读取版本…':'重新读取'}</button></section>
  const rows=[
   ['迁移顺序',state.schemasOK,state.schemaCount+' 组迁移'],
   ['新增资料表',state.tablesOK,state.tablesOK?'四组关键表存在':'缺少关键表']
  ]
  return <>
   <Lead label="本机验收版" title={'Patter　'+state.version}>核验时间　{when(state.attestedAt)}</Lead>
   <section>
    <div className="pz-row"><h3>核验清单</h3><div className="pz-space"/><button onClick={read} disabled={busy}><Icon n="reset"/>重新核对</button></div>
    <ErrorLine text={error}/>
    {rows.map(([name,ok,detail])=><div className="pz-line" key={name}><b className="pz-item">{name}</b><p className="pz-space">{detail}</p><Status warn={!ok}>{ok?'通过':'需复核'}</Status></div>)}
   </section>
   <section {...test('release-scope')}><h3>发布条件</h3><p>重新核对只检查迁移顺序和资料表。Windows 签名与智能应用控制需要在目标设备上单独验证。本机版未开放自动更新。</p></section>
   <section><h3>仅在本机检查</h3><p>程序不会上传资料、修改更新源或发布版本。可继续检查程序文件是否与构建清单相符。</p>
    <div className="pz-row"><button className="lv-primary" onClick={()=>go(22)}>前往构建检查<Icon n="arrow"/></button><button onClick={()=>go(23)}>健康与恢复</button></div>
   </section>
  </>
 }
 const views={23:Health,24:Document,25:Merge,26:Version}
 return function Polish(props){
  const View=views[props.round]
  return <div className="pz"><View {...props}/></div>
 }
}
