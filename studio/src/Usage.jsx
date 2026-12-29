'use strict'
const names={chat:'对话',gateway:'网关',ensemble:'多模型协作',arena:'模型对比',unknown:'来源未知'}
const digits=new Intl.NumberFormat('zh-CN')
const amountFormat=new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:6})
const missing='未提供'
const number=value=>value==null?missing:digits.format(value)
const cost=(value,unit='¥')=>value==null?missing:unit+' '+(value>0&&value<.000001?'<0.000001':amountFormat.format(value))
const percent=value=>value==null?missing:value>0&&value<.001?'<0.1%':value<1&&value>.999?'>99.9%':Number((value*100).toFixed(1))+'%'
const pad=n=>String(n).padStart(2,'0')
function time(ms,date=false,zone=false){
 const d=new Date(ms),offset=-d.getTimezoneOffset()
 return (date?(d.getMonth()+1)+'/'+d.getDate()+' ':'')+pad(d.getHours())+':'+pad(d.getMinutes())+
  (zone?' UTC'+(offset<0?'-':'+')+pad(Math.floor(Math.abs(offset)/60))+':'+pad(Math.abs(offset)%60):'')
}
function period({start,end}){
 const changed=new Date(start).getTimezoneOffset()!==new Date(end).getTimezoneOffset()
 return time(start,true,changed)+' – '+time(end,true,changed)
}
function recorded(data,key,format=number){
 const value=data[key]
 return format(value)+(value!=null&&data.samples[key]<data.calls?'（部分）':'')
}
const sample=(n,total)=>n?number(n)+' / '+number(total)+' 次有记录':'无有效样本'
const routeLabel=r=>r.samples?number(r.hits)+' / '+number(r.samples)+' 次命中':'按路由日志计次'
function moveHour(event,i,choose){
 if(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return
 const next={Home:0,End:23,ArrowLeft:i-1,ArrowRight:i+1,ArrowUp:i-1,ArrowDown:i+1}[event.key]
 if(!Number.isInteger(next))return
 event.preventDefault()
 const index=Math.max(0,Math.min(23,next))
 choose(index)
 event.currentTarget.parentElement.children[index].focus()
}

module.exports=React=>{
 function Trend({data,busy,refresh}){
  const [key,pick]=React.useState('calls')
  const [chosen,choose]=React.useState(null)
  const {total,hours,routing,cacheField,available}=data
  const recent=hours.findLastIndex(h=>h.calls||h.routing.calls)
  const index=chosen??(recent<0?23:recent),current=hours[index]
  // Explicitly label the two independent measures. Never splice them together.
  const byRoute=!cacheField
  const rate=byRoute?routing.rate:total.cacheRate
  const metrics=[
   ['calls','调用次数',number(total.calls),!available?'日志不可用':total.calls?'失败 '+recorded(total,'failures'):'暂无调用记录'],
   ['tokens','Token 总量',number(total.tokens),sample(total.samples.tokens,total.calls)],
   ['spent','记录费用 · CNY',cost(total.spent),sample(total.samples.spent,total.calls)],
   ['cacheRate',byRoute?'路由缓存命中':'输入缓存命中',percent(rate),byRoute?routeLabel(routing):sample(total.samples.cached,total.calls)]
  ]
  const metric=metrics.find(m=>m[0]===key)[1]
  const values=hours.map(h=>key==='cacheRate'&&byRoute?h.routing.rate:h[key])
  const max=key==='cacheRate'?1:Math.max(0,...values)
  const format=key==='cacheRate'?percent:key==='spent'?cost:number
  const scale=values.every(v=>v==null)?'暂无有效样本':max===0?'所有记录为零':'上限 '+format(max)
  return <div className="u24-trend" data-testid="usage24-dashboard">
   <div className="lv-row">
    <h3>近 24 小时</h3><small className="lv-fill">本机时间　{period(data)}</small>
    <button data-testid="usage24-refresh" disabled={busy} onClick={refresh}>{busy?'读取中…':'刷新'}</button>
   </div>
   <div className="u24-metrics" role="group" aria-label="选择分时指标">
    {metrics.map(([id,name,value,hint])=><button key={id} data-testid={'usage24-metric-'+id} aria-pressed={key===id} onClick={()=>pick(id)}>
     <span>{name}</span><strong data-missing={value===missing}>{value}</strong><small>{hint}</small>
    </button>)}
   </div>
   <div className="u24-caption">
    <b>{metric} · 每小时</b>
    <small>{scale}　← → 选择时段</small>
   </div>
   <div className="u24-bars" role="group" aria-label={metric+'分时图，使用方向键、Home 或 End 选择'}>
    {hours.map((h,i)=>{
     const value=values[i]
     const label=period(h)+'，'+metric+' '+format(value)
     return <button key={i} data-testid={'usage24-hour-'+i} title={label} aria-label={label}
      aria-pressed={index===i} tabIndex={index===i?0:-1} onClick={()=>choose(i)} onKeyDown={event=>moveHour(event,i,choose)}>
      <span aria-hidden="true" data-kind={value==null?'absent':value===0?'zero':'data'} style={{'--height':(max>0?100*value/max:0)+'%'}}/>
      {i%4===0&&<small aria-hidden="true">{time(h.start)}</small>}
     </button>
    })}
   </div>
   <div className="u24-detail" role="status" aria-atomic="true" data-testid="usage24-detail">
    <b>{period(current)}</b>
    <span>{metric}　<strong>{format(values[index])}</strong></span>
    <small>{!available?'调用日志不可用':current.calls?number(current.calls)+' 次调用 · 失败 '+recorded(current,'failures')+' · 输入 '+recorded(current,'input')+' · 输出 '+recorded(current,'output')+' · '+(current.spent==null?'费用未提供':recorded(current,'spent',cost)):'本时段暂无调用记录'}</small>
    <small>输入缓存命中 {percent(current.cacheRate)}　·　路由缓存命中 {percent(current.routing.rate)}</small>
   </div>
   <div data-testid="usage24-source" className="u24-origin">
    <p>本机通道日志{data.sources.map(r=><span key={r.source}>　{names[r.source]} {number(r.calls)} 次</span>)}　·　仅供核对，部分 Token 和费用为本机估算。</p>
    <details><summary>来源、样本与计费口径</summary>
     {data.sources.map(r=><div key={r.source} className="u24-source-line">
      <b>{names[r.source]}</b><span>{number(r.calls)} 次</span><span>Token {recorded(r,'tokens')}</span><span>{recorded(r,'spent',cost)}</span>
     </div>)}
     <p>近 24 小时按刷新时刻向前分段，每段 60 分钟，含结束时刻。仅计本机有时间记录的通道调用。工具台本地推理按日汇总，单独列在本月用量中。</p>
     <p>输入 {recorded(total,'input')} · 输出 {recorded(total,'output')}。Token 总量仅计输入、输出都可用的调用。灰色虚线表示缺样，短实线表示零。旧日志中未能区分的占位零值按未提供处理。</p>
     <p>美元参考价（USD） {recorded(total,'usd',n=>cost(n,'US$'))}。月度提醒只使用本机记录的人民币费用，未换算或合并美元。实际费用以服务商账单为准。</p>
     <p>输入缓存命中 {percent(total.cacheRate)}。{cacheField?'有效样本的缓存读取量 '+number(total.cached)+' ÷ 同批输入 '+number(total.cacheBase)+' Token。仅采用输入内已缓存部分，不重复计入总量。':'此版用量日志未保存缓存 Token。'}</p>
     <p>路由缓存命中 {percent(routing.rate)}。{routing.samples?'本机路由日志中 '+routeLabel(routing)+'，共 '+number(routing.calls)+' 条记录。':'本机路由日志未提供有效样本。'}只按语义缓存命中标记计次，不计入通道调用与费用。</p>
    </details>
   </div>
  </div>
 }

 return function Usage({call,notice,go}){
  const [stats,show]=React.useState(null),[amount,change]=React.useState(''),[busy,lock]=React.useState(false)
  async function fetchUsage(save){
   if(busy)return
   if(save&&!amount.trim())return notice('请填写预算，填 0 可关闭提醒')
   lock(true)
   try{
    const data=await call(save?'budget':'state',save?{amount:Number(amount)}:{})
    show(data)
    if(save||!stats||amount===String(stats.amount))change(String(data.amount))
    if(save)notice(data.amount?'月度提醒已保存':'已关闭预算提醒')
   }catch(e){notice(e.message)}finally{lock(false)}
  }
  React.useEffect(()=>{fetchUsage(false)},[])
  if(!stats)return <button onClick={()=>fetchUsage(false)} disabled={busy}>{busy?'正在读取…':'重新读取用量'}</button>
  const {month}=stats
  return <div className="lv-stack u24">
   <Trend data={stats.last24} busy={busy} refresh={()=>fetchUsage(false)}/>
   <div className="u24-month">
    <div>
     <h3>本月用量</h3>
     <strong className={stats.over?'lv-warn':''}>{recorded(month,'spent',cost)}</strong>
     <p>通道调用 {number(month.calls)} 次 · 失败 {recorded(month,'failures')} · Token {recorded(month,'tokens')}</p>
    </div>
    <div>
     <div className="lv-row"><b className="lv-fill">工具台本地推理</b><button onClick={()=>go(17)}>本地模型 →</button></div>
     <p data-testid="usage-local">{number(stats.localCalls)} 次 · 输出 Token {stats.reported?number(stats.localTokens):missing} · 累计 {(stats.ms/1000).toFixed(2)} 秒</p>
     <small>{number(stats.reported)} 次返回用量。只记录次数、用量和时长。</small>
    </div>
   </div>
   <div className="u24-budget">
    <div><b>月度提醒</b>
     {stats.amount>0?<>{month.spent!=null?<><progress aria-label="本月已记录的费用与预算" max={stats.amount} value={Math.min(stats.amount,stats.spent)}/>
      <strong className={stats.over?'lv-warn':'lv-pass'}>{stats.over?'已超出 ':'按记录剩余 '}{cost(Math.abs(stats.amount-stats.spent)<1e-9?0:Math.abs(stats.amount-stats.spent))}</strong>
      {month.samples.spent<month.calls&&<small>　部分费用未提供</small>}</>:<p>本月费用未提供，暂时无法计算剩余预算。</p>}</>:<p>当前未设置预算。</p>}
    </div>
    <div className="lv-row"><label>每月预算（人民币）<input type="number" min="0" max="10000000" step="0.01" data-testid="usage-amount" disabled={busy} value={amount} onChange={e=>change(e.target.value)}/></label>
     <button className="lv-primary" data-testid="usage-save" disabled={busy} onClick={()=>fetchUsage(true)}>保存提醒</button>
    </div>
    <small>只在本页提醒，不会停止任务。填 0 可关闭。</small>
   </div>
  </div>
 }
}
