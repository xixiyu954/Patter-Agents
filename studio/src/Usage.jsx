'use strict'
module.exports=React=>function Usage({call,notice,go}){
 const [stats,show]=React.useState(null),[amount,change]=React.useState(''),[busy,lock]=React.useState(false)
 async function fetchUsage(save){
  if(save&&!amount.trim())return notice('请填写预算，填 0 可关闭提醒')
  lock(true)
  try{
   const data=await call(save?'budget':'state',save?{amount:Number(amount)}:{})
   show(data);change(String(data.amount))
   if(save)notice(data.amount?'月度提醒已保存':'已关闭预算提醒')
  }catch(e){notice(e.message)}finally{lock(false)}
 }
 React.useEffect(()=>{fetchUsage(false)},[])
 if(!stats)return <button onClick={()=>fetchUsage(false)} disabled={busy}>{busy?'正在读取…':'重新读取用量'}</button>
 const money=n=>'¥ '+n.toFixed(4)
 return <div className="lv-stack">
  <div className="lv-row"><h3>本月用量</h3><div className="spacer"/><button disabled={busy} onClick={()=>fetchUsage(false)}>刷新</button></div>
  <div className="lv-grid">
   <div className="lv-card lv-stack"><b>工作室账目</b>
    <strong className={'lv-summary '+(stats.over?'lv-warn':'')}>{money(stats.spent)}</strong>
    <p>{stats.calls} 次调用　·　{stats.tokens} Token　·　{stats.failures} 次失败</p>
    <small>取自本机已记录的渠道用量，不读取服务商账户。</small></div>
   <div className="lv-card lv-stack"><b>工具台本地推理</b><strong className="lv-summary">{stats.localCalls} 次</strong>
    <p data-testid="usage-local">{stats.localTokens} 个输出 Token　·　累计 {(stats.ms/1000).toFixed(2)} 秒</p><small>{stats.reported} 次返回用量。只记次数、用量和时长。</small>
   </div>
  </div>
  <div className="lv-card lv-stack"><b>月度提醒</b>
   {stats.amount>0?<><progress max={stats.amount} value={Math.min(stats.amount,stats.spent)}/><strong className={stats.over?'lv-warn':'lv-pass'}>{stats.over?'已超出 ':'剩余 '}{money(Math.abs(stats.amount-stats.spent))}</strong></>:<p>当前未设置预算。</p>}
   <div className="lv-row"><label>每月预算（人民币）<input type="number" min="0" step="0.01" data-testid="usage-amount" value={amount} onChange={e=>change(e.target.value)}/></label>
   <button className="lv-primary" data-testid="usage-save" disabled={busy} onClick={()=>fetchUsage(true)}>保存提醒</button></div>
   <small>只在本页显示剩余和超支提示。取自已记录的费用，不会停止任务。填 0 可关闭。</small></div>
  <div className="lv-row"><button onClick={()=>go(17)}>本地模型 →</button></div>
 </div>
}
