'use strict'
const tid=name=>({'data-testid':name})
const time=at=>new Date(at).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
const blank=i=>({title:'用例 '+i,expected:'',before:'',after:''})
module.exports=React=>{
 const {useState,useEffect,useRef}=React
 const CompareMode=require('./video-compare.jsx')(React)
 const Usage=require('./Usage.jsx')(React)
 function Compare({call,notice,draft,getReply,insert,go,cache}){
  const [form,set]=useState(()=>cache.current.eval||{name:'结果对照',rule:'contains',rows:[blank(1)]})
  const [history,list]=useState([]),[result,report]=useState(null),[busy,lock]=useState(false),[remove,ask]=useState('')
  const [bulk,paste]=useState('')
  const resultRef=useRef()
  useEffect(()=>{call('history').then(list).catch(e=>notice(e.message))},[])
  function update(next){
   const f={...form,...next}
   cache.current.eval=f
   report(null);set(f)
  }
  const field=(i,k,v)=>update({rows:form.rows.map((r,j)=>j===i?{...r,[k]:v}:r)})
  async function perform(action,id){
   if(busy)return
   lock(true)
   try{
    const r=await call(action,action==='evaluate'?form:{id})
    if(action==='delete'){
     list(r);ask('');if(id===result?.id){report(null);delete cache.current.eval;set({name:'结果对照',rule:'contains',rows:[blank(1)]})}
     notice('已删除这次评测')
    }else{
     if(action==='read')update({name:r.name,rule:r.rule,rows:r.rows})
     report(r);list(await call('history'))
     requestAnimationFrame(()=>resultRef.current?.scrollIntoView({block:'nearest'}))
    }
   }catch(e){notice(e.message)}finally{lock(false)}
  }
  const load=()=>{
   const rows=bulk.trim().split(/\r?\n/).map(s=>s.split('\t'))
   if(!bulk.trim()||rows.length>100||rows.some(r=>r.length!==4||r.some(v=>!v.trim())))return notice('请粘贴一至一百行，每行四列，列之间用制表符分隔')
   update({rows:rows.map(([title,expected,before,after])=>({title,expected,before,after}))});paste('');notice('已填入 '+rows.length+' 条用例，检查后再运行')
  }
  const missing=form.rows.some(r=>['title','expected','before','after'].some(k=>!r[k].trim()))
  return <div className="lv-stack">
   <div className="lv-row">
    <label className="lv-fill">评测名称<input {...tid('eval-name')} disabled={busy} value={form.name} maxLength={80} onChange={e=>update({name:e.target.value})}/></label>
    <label>通过条件<select {...tid('eval-rule')} disabled={busy} value={form.rule} onChange={e=>update({rule:e.target.value})}><option value="contains">包含期望内容</option><option value="exact">与期望完全相同</option></select></label>
   </div>
   <details className="lv-import"><summary>从表格批量粘贴</summary>
    <p>按「名称、期望、原结果、新结果」四列从表格中复制，不包含表头。最多 100 行。</p>
    <textarea aria-label="批量粘贴" rows={3} value={bulk} maxLength={524288} onChange={e=>paste(e.target.value)}/>
    <button disabled={busy||!bulk.trim()} onClick={load}>替换当前用例</button>
   </details>
   {form.rows.map((r,i)=><fieldset key={i} disabled={busy} className="lv-card lv-stack">
    <div className="lv-row"><span className="lv-index">{String(i+1).padStart(2,'0')}</span>
     <input {...tid('case-name-'+i)} aria-label="用例名称" className="lv-fill" value={r.title} maxLength={80} onChange={e=>field(i,'title',e.target.value)}/>
     {form.rows.length>1&&<button onClick={()=>update({rows:form.rows.filter((_,j)=>j!==i)})}>移除</button>}
    </div>
    <label>期望内容<textarea {...tid('expected-'+i)} rows={2} maxLength={16384} placeholder="例如，交付日期为 8 月 15 日" value={r.expected} onChange={e=>field(i,'expected',e.target.value)}/></label>
    <div className="lv-grid">{['before','after'].map((k,j)=><label key={k}>{j?'新结果':'原结果'}
     <textarea {...tid(k+'-'+i)} rows={3} value={r[k]} maxLength={16384} onChange={e=>field(i,k,e.target.value)} placeholder={j?'填入这次的输出':'填入上次的输出'}/>
    </label>)}</div>
    <div className="lv-row"><small>填入新结果</small>
     <button onClick={()=>draft.trim()?field(i,'after',draft):notice('草稿为空，可先在首页填写或直接粘贴结果')}>用当前草稿</button>
     <button onClick={()=>{const text=getReply();if(typeof text!=='string'||!text.trim())return notice('当前会话还没有完整答复');if(text.length>16384)return notice('答复较长，请手动选取要对照的段落');field(i,'after',text)}}>用上次回复</button>
    </div>
   </fieldset>)}
   <div className="lv-row">
    <button disabled={busy||form.rows.length>=100} {...tid('case-add')} onClick={()=>update({rows:[...form.rows,blank(form.rows.length+1)]})}>＋ 添加用例</button><div className="spacer"/>
    <button disabled={busy} className="lv-primary" {...tid('eval-run')} onClick={()=>missing?notice('请先填全用例名称、期望内容与两份结果'):perform('evaluate')}>{busy?'正在处理…':'运行并保存对照'}</button>
   </div>
   <small>以去掉首尾空白后的正文逐字核对。保存到本机的记录包含输入原文，可从历史删除。</small>
   {result&&<div ref={resultRef} className="lv-card lv-stack" {...tid('eval-verdict')}>
    <div className="lv-row"><b className={result.ok?'lv-pass':'lv-warn'}>{result.ok?'全部通过':'仍需复核'}</b><span>{result.pass} / {result.count} 通过</span><div className="spacer"/><small>{time(result.at)}</small></div>
    <div className="lv-row"><span className="lv-badge">{result.improved} 项改善</span><span className={'lv-badge '+(result.regressions?'lv-warn':'')}>{result.regressions} 项回退</span><small>前后判定一致性 κ　{result.kappa===null?'类别不足':result.kappa.toFixed(3)}</small></div>
    {result.rows.map((row,i)=><div key={i} className="lv-row lv-rule"><span className="lv-fill">{row.title}</span><span>{row.prev?'通过':'未通过'} → <b className={row.next?'lv-pass':'lv-warn'}>{row.next?'通过':'未通过'}</b></span></div>)}
    <div className="lv-row"><button onClick={()=>insert(result.name+'　'+result.pass+'/'+result.count+' 通过，'+result.regressions+' 项回退。\n'+result.rows.filter(r=>!r.next).map(r=>'待改进 · '+r.title).join('\n'))}>把结论插入草稿</button>
    <button onClick={()=>go(22)}>查看构建检查 →</button></div>
   </div>}
   {history.length>0&&<div className="lv-stack"><h3>最近评测</h3>{history.map(h=><div key={h.id} className="lv-row lv-rule">
    <span className="lv-fill">{h.name}　<small>{time(h.at)}</small></span><b>{h.pass} / {h.count}</b>
    <button disabled={busy} {...tid('eval-open')} onClick={()=>perform('read',h.id)}>重开</button>
    {remove===h.id?<><button onClick={()=>ask('')}>取消</button><button className="lv-danger" {...tid('eval-confirm')} onClick={()=>perform('delete',h.id)}>确定删除</button></>:<button {...tid('eval-delete')} onClick={()=>ask(h.id)}>删除</button>}
   </div>)}</div>}
  </div>
 }
 function Health({round,call,notice,go}){
  const [report,set]=useState(null),[busy,lock]=useState(false)
  const check=async()=>{lock(true);try{set(await call('check'))}catch(e){notice(e.message)}finally{lock(false)}}
  useEffect(()=>{check()},[])
  return <div className="lv-stack"><div className="lv-row">
    <strong className={'lv-summary '+(report?.ready?'lv-pass':'lv-warn')} {...tid('health-result')}>{busy?'正在核对…':report?.ready?'本机检查通过':report?'有项目待处理':'检查未完成'}</strong>
    <div className="spacer"/><button onClick={check} disabled={busy} {...tid('health-check')}>重新检查</button></div>
   {report&&<><div className="lv-card lv-health">{report.items.map(x=><div key={x.name} className="lv-row lv-rule">
    <span className={'lv-mark '+(x.ok?'lv-pass':'lv-warn')}>{x.ok?'✓':'!'}</span><b>{x.name}</b><span className="lv-fill">{x.value}</span>
    {!x.ok&&x.name==='最近评测'&&<button onClick={()=>go(12)}>做对照</button>}
    {!x.ok&&x.name==='运行负载'&&<button onClick={()=>go(21)}>看负载</button>}</div>)}</div>
    <small>检测于 {time(report.at)}　·　{report.version}</small></>}
   <div className="lv-row">{round===16?<><button onClick={()=>go(21)}>内存趋势</button><button onClick={()=>go(22)}>构建检查</button></>:<p>检查本机程序文件、独立存储和最近一次自定义评测。通过后仍需人工验收，不触发上传或更新。</p>}</div>
  </div>
 }
 function Watch({call,notice}){
  const [data,set]=useState(null),[ceiling,limit]=useState(''),[mb,size]=useState(8),[seconds,duration]=useState(10),[busy,lock]=useState(false)
  const ref=useRef(0)
  const act=async (action='state',params={})=>{
   const token=++ref.current
   if(action!=='state')lock(true)
   try{
    const r=await call(action,params)
    if(ref.current===token)set(r)
   }catch(e){notice(e.message)}finally{if(action!=='state')lock(false)}
  }
  useEffect(()=>{act();return ()=>{ref.current++}},[])
  useEffect(()=>{
   if(busy||!data)return
   const t=setTimeout(()=>act(),data.active?500:2000)
   return ()=>clearTimeout(t)
  },[busy,data])
  if(!data)return <button onClick={()=>act()}>读取内存数据</button>
  const {samples,alarm,job,active}=data
  const latest=samples.at(-1),max=Math.max(10,...samples.map(s=>s.heap))*1.2
  const xy=samples.map((s,i)=>((i+1)*584/samples.length)+','+(116-110*s.heap/max))
  const statuses={idle:'未启动',running:'运行中',paused:'已暂停',cancelled:'已取消',complete:'已完成',timeout:'已超时停止',failed:'启动失败',protected:'已自动停止以释放内存'}
  return <div className="lv-stack"><div className="lv-card lv-stack" {...tid('watch-stats')}>
   <div className="lv-row"><strong className={'lv-summary '+(alarm?'lv-warn':'lv-pass')}>{latest.heap} MB</strong><small>主进程堆</small><div className="spacer"/><span className="lv-badge">{alarm?'内存告警':'正常'}</span></div>
   <svg viewBox="0 0 600 125" className="lv-spark" aria-label="最近三分钟内存趋势" role="img">
    {[18,51,84,117].map(y=><path key={y} d={'M0 '+y+'H600'} stroke="var(--line)" strokeDasharray="3 6"/>)}
    <polygon points={'0,116 0,'+xy[0].split(',')[1]+' '+xy.join(' ')+' 584,116'} fill="var(--accent)" opacity=".08"/>
    <polyline points={'0,'+xy[0].split(',')[1]+' '+xy.join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2.5"/>
    <circle cx={584} cy={xy.at(-1).split(',')[1]} r="4" fill="var(--accent)"/>
   </svg>
   <div className="lv-row"><small>{samples.length} 次采样　·　每 2 秒一次</small><div className="spacer"/><small>进程驻留 {latest.rss} MB　·　系统可用 {data.free} MB</small></div>
   <div className="lv-row"><label>堆内存告警上限（MB）<input type="number" min="64" max="4096" value={ceiling||data.ceiling} onChange={e=>limit(e.target.value)}/></label>
    <button onClick={()=>act('limit',{mb:Number(ceiling||data.ceiling)})} disabled={busy}>保存上限</button></div>
  </div>
  <div className="lv-card lv-stack"><div className="lv-row"><b>隔离压力测试</b><div className="spacer"/><span {...tid('watch-status')}>{statuses[job.status]}</span></div>
   <p>只在单独线程分配测试内存。堆内存告警或系统可用量过低时会释放测试负载，暂停也会在两分钟后自动结束。</p>
   <div className="lv-row"><label>测试占用<select disabled={active} value={mb} onChange={e=>size(+e.target.value)}>{[8,16,32].map(m=><option key={m} value={m}>{m} MB</option>)}</select></label>
    <label>时长<select disabled={active} value={seconds} onChange={e=>duration(+e.target.value)}>{[5,10,30,60].map(s=><option key={s} value={s}>{s} 秒</option>)}</select></label>
    <div className="spacer"/>{active?<><button disabled={busy} {...tid('watch-pause')} onClick={()=>act(job.status==='paused'?'resume':'pause')}>{job.status==='paused'?'继续':'暂停'}</button><button disabled={busy} className="lv-danger" {...tid('watch-stop')} onClick={()=>act('stop')}>停止</button></>:<button disabled={busy||alarm} className="lv-primary" {...tid('watch-start')} onClick={()=>act('start',{mb,seconds})}>启动测试</button>}</div>
   {job.seconds&&<><progress max={job.seconds*1000} value={job.elapsed}/><small>{job.cycles} 次循环 · {(job.elapsed/1000).toFixed(1)} 秒 · 负载峰值 {job.mb} MB</small></>}
  </div></div>
 }
 return function Insights(props){
  return props.round===9?<Usage {...props}/>:props.round===12?<CompareMode><Compare {...props}/></CompareMode>:props.round===21?<Watch {...props}/>:<Health {...props}/>
 }
}
