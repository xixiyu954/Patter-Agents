'use strict'
const clamp=x=>Math.min(1,Math.max(0,x))
function brush([lo,hi],from,to){
 const a=Math.round(lo+(hi-lo)*clamp(Math.min(from,to)))
 const b=Math.round(lo+(hi-lo)*clamp(Math.max(from,to)))
 return b>a&&(a>lo||b<hi)?[a,b]:null
}
// An event is a timestamp, never an inferred work interval. Group nearby
// timestamps for hit testing and keep all their individual records.
function tracks(nodes,events,zoom,width){
 const byId=new Map(nodes.map(node=>[node.Id,{node,groups:[]}]))
 const valid=events.filter(e=>byId.has(e.NodeId)&&Number.isFinite(Date.parse(e.At)))
  .map(e=>({event:e,t:Date.parse(e.At)})).sort((a,b)=>a.t-b.t)
 if(!valid.length)return {count:0,range:[0,0],rows:[],total:0}
 const range=zoom||[valid[0].t,valid.at(-1).t]
 const [a,b]=range
 let count=0
 for(const {event,t} of valid){
  if(t<a||t>b)continue
  count++
  const groups=byId.get(event.NodeId).groups
  const percent=b>a?(t-a)*100/(b-a):50
  const prev=groups.at(-1)
  if(prev&&(percent-prev.percent)*width<2400)prev.events.push(event)
  else groups.push({percent,events:[event]})
 }
 return {count,range,rows:[...byId.values()].filter(row=>row.groups.length),total:valid.length}
}
module.exports={tracks,brush}
