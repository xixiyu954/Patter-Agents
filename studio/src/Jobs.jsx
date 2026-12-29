'use strict'
const {createJobsModel}=require('./features/tools/jobs-vm.cjs')
const statusText={idle:'待启动',starting:'正在启动',running:'采样中',stopping:'等待进程退出',
 cancelled:'已取消',complete:'已完成',timeout:'已超时',failed:'进程异常',protected:'低内存保护'}
const actionText={start:'开始诊断',cancel:'取消诊断',resume:'继续采样',restart:'重新采样'}
const time=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',fractionalSecondDigits:3})
module.exports=React=>{
 const {useState,useRef,useEffect}=React
 return function Jobs({call,go}){
  const model=useRef(null)
  const [{state,pending,problem},setView]=useState({})
  useEffect(()=>{
   const vm=createJobsModel(call,setView)
   model.current=vm
   const sync=()=>vm.visible(!document.hidden)
   sync()
   document.addEventListener('visibilitychange',sync)
   return ()=>{document.removeEventListener('visibilitychange',sync);vm.dispose()}
  },[call])
  const act=action=>model.current?.request(action)
  if(problem)return <div className="lv-row"><span role="alert" className="lv-fill">{problem}</span>
   <button type="button" onClick={()=>act()}>刷新诊断状态</button></div>
  if(!state)return <p role="status">正在读取诊断状态…</p>
  const {status,reader,jobId,ownerPid,pid,active,attempt,samples,target,canResume}=state
  const action=active?'cancel':!jobId?'start':canResume?'resume':'restart'
  const disabled=pending||status==='stopping'
  const last=samples.at(-1)
  const warn=['failed','protected','timeout'].includes(status)
  return <section className="lv-stack jobs942" aria-label="本地诊断">
   <div className="lv-row">
    <div className="lv-fill">
     <h3>主进程响应诊断</h3>
     <p>约 10 秒，记录 {target} 次进程间通信耗时与常驻内存。</p>
    </div>
    {canResume&&<button type="button" disabled={disabled} data-testid="jobs-restart" onClick={()=>act('restart')}>重新采样</button>}
    <button type="button" className={active?'lv-danger':'lv-primary'} data-testid={'jobs-'+action}
     disabled={disabled} onClick={()=>act(action)}>{actionText[action]}</button>
   </div>
   <div className="jobs942-process">
    <div className="lv-row">
     <b role="status" data-testid="jobs-status" data-status={status}
      className={warn?'lv-warn':active?'lv-pass':''}>{statusText[status]}</b>
     <span>淅语主进程 PID {ownerPid}</span>
     {pid&&<span>诊断进程 PID {pid}</span>}
     {attempt>1&&<span>第 {attempt} 段</span>}
     {jobId&&<span className="jobs942-count">{samples.length} / {target} 次</span>}
    </div>
    {jobId&&<progress value={samples.length} max={target} aria-label="已完成的采样次数"/>}
    {canResume&&<p>继续时会新建诊断进程，保留已有的 {samples.length} 次采样。重新采样会清空这组结果。</p>}
    {status==='protected'&&<p>可用内存低于 256 MiB，已停止诊断。请释放内存后再试。</p>}
    {state.auditError&&<p role="alert">本次进程已退出，但未能写入结束审计记录。</p>}
    {last&&<dl>
     <div><dt>最长往返</dt><dd>{Math.max(...samples.map(s=>s.rttMs)).toFixed(2)} <small>ms</small></dd></div>
     <div><dt>主进程最近占用</dt><dd>{last.mainMiB.toFixed(1)} <small>MiB</small></dd></div>
     <div><dt>诊断进程最近占用</dt><dd>{last.childMiB.toFixed(1)} <small>MiB</small></dd></div>
    </dl>}
   </div>
   <section className="lv-row lv-rule" data-testid="jobs-reader">
    <div className="lv-fill">
     <h3>项目快照 · 本机读取进程</h3>
     {reader?<p>PID {reader.pid||'待分配'}　{({idle:'空闲',reading:'正在读取',opening:'打开项目中'})[reader.state]}
     　已读取 {reader.reads} 次{reader.lastMs!=null?'　最近一次 '+reader.lastMs+' ms':''}</p>:<p>当前没有读取进程。查看快照时会按需启动。</p>}
     <small>仅管理本应用启动的读取进程。空闲 30 秒后自动释放，再次查看时恢复。不会中止冻结或写入。</small>
    </div>
    {reader&&reader.state!=='opening'&&<button type="button" data-testid="jobs-free" disabled={pending} onClick={()=>act('releaseReader')}>{reader.state==='idle'?'释放进程':'取消本次读取'}</button>}
    <button type="button" disabled={pending} onClick={()=>act()}>刷新</button>
   </section>
   <section aria-label="诊断终端" data-testid="jobs-log">
    <div className="lv-row"><b className="lv-fill">诊断终端</b><small>只读 · 最新记录在前</small></div>
    {last?<div className="jobs942-output" role="region" aria-label="采样记录" tabIndex={0}>
     <table aria-label="进程通信与内存">
      <thead><tr><th>时间</th><th>诊断 PID</th><th>往返 ms</th><th>主进程 MiB</th><th>诊断 MiB</th></tr></thead>
      <tbody>{samples.map((s,i)=><tr key={i}><td>{time.format(s.at)}</td><td>{s.pid}</td><td>{s.rttMs.toFixed(2)}</td><td>{s.mainMiB.toFixed(1)}</td><td>{s.childMiB.toFixed(1)}</td></tr>).reverse()}</tbody>
     </table>
    </div>:<p className="jobs942-note">{active?'正在等待首条采样记录。':'还没有采样记录。'} 可在采样期间切换页面，再回到这里查看结果。</p>}
   </section>
   <div className="lv-row lv-rule">
    <small className="lv-fill">仅运行淅语自带的诊断任务。退出应用时停止采样，清空本次结果。</small>
    <button type="button" onClick={()=>go(21)}>内存趋势</button>
   </div>
  </section>
 }
}
