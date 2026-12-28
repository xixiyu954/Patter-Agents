'use strict'
// One unit of work consumes one member's minutes. Previous attempts stay charged.
function estimate(group){
 const {items,hours=items.length/2}=group
 if(!items?.length||items.length>12||new Set(items.map(r=>r.id)).size!==items.length)throw Error('需要 1–12 项不同的分工')
 const limit=Math.round(hours*60)
 if(!Number.isFinite(hours)||hours<.25||hours>960||Math.abs(limit-hours*60)>.000001)throw Error('请设置 0.25 到 960 小时的预算，精确到整分钟')
 let planned=0,critical=0,peak=0
 const done=new Set(),waves=[]
 while(done.size<items.length){
  const wave=items.filter(r=>!done.has(r.id)&&(r.deps||[]).every(d=>done.has(d)))
  if(!wave.length)throw Error('请检查缺失的前置任务或循环依赖')
  let duration=0
  for(const {id,minutes=30,spent=0} of wave){
   if(!id||!Number.isSafeInteger(minutes)||minutes<1||minutes>57600||!Number.isSafeInteger(spent)||spent<0||spent>57600)throw Error('单项预计时间应为正整数分钟')
   planned+=minutes+spent;duration=Math.max(duration,minutes);done.add(id)
  }
  peak=Math.max(peak,wave.length);critical+=duration;waves.push(duration)
 }
 return {limit,planned,remaining:limit-planned,critical,peak,waves}
}
function validate(group){
 const result=estimate(group)
 if(result.remaining<0)throw Error('超过工时预算 '+(-result.remaining)+' 分钟，请调整工时或分工')
 return result
}
module.exports={estimate,validate}