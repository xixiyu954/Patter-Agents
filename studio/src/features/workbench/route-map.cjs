'use strict'
const {pathKey}=require('./view-model.cjs')
const {projectTree,workerState,dependencies}=require('./topology.cjs')

// Layout local task ancestry and independently reported worker dependencies in
// separate lanes. A shared directory is never treated as a dependency.
const w=206,h=92,dx=259,dy=110,pad=18
function layout(data,sessions=[]){
 const nodes=[],edges=[],lanes=[]
 let width=0,height=0
 function lane(title,items){
  if(!items.length)return
  const start=height
  const ready=items.filter(n=>!n.inputs.length)
  for(const n of items){
   n.indegree=n.inputs.length
   n.rank=0
   n.targets=[]
  }
  for(const n of items)for(const e of n.inputs)e.from.targets.push(n)
  for(let i=0;i<ready.length;i++){
   const from=ready[i]
   for(const next of from.targets){
    next.rank=Math.max(next.rank,from.rank+1)
    if(--next.indegree===0)ready.push(next)
   }
  }
  // A cyclic or unresolved remainder cannot be shown as a valid sequence.
  // Preserve its members as individually inspectable rows.
  const columns=[]
  for(const n of items){
   if(n.indegree){n.rank=0;n.cycle=true}
   ;(columns[n.rank]??=[]).push(n)
  }
  const rows=Math.max(...columns.map(c=>c.length))
  for(const col of columns)col.forEach((n,i)=>{
   n.x=pad+n.rank*dx
   n.y=start+39+((rows-col.length)/2+i)*dy
   if(!n.cycle)for(const input of n.inputs)edges.push({...input,to:n})
   nodes.push(n)
  })
  width=Math.max(width,pad*2+(columns.length-1)*dx+w)
  height+=39+rows*dy
  lanes.push({title,start,size:items.length})
 }
 const root=projectTree(data)
 const rel=root.rows.map(row=>({...row,key:row.node.Id,actionable:root.needed.has(row.node.Id),missing:row.missing?[row.node.ParentId]:[],inputs:[]}))
 const index=new Map(rel.map(n=>[n.key,n]))
 for(const n of rel){
  const parent=index.get(n.node.ParentId)
  if(parent)n.inputs.push({from:parent,route:n.onPath})
 }
 lane('项目接力',rel)
 for(const session of sessions){
  if(!session.repoRoot||pathKey(session.repoRoot)!==pathKey(data.root)||!session.workers?.length)continue
  const team=session.workers.map(worker=>({
   key:JSON.stringify([session.fleetId,worker.workerId]),session,worker,inputs:[],missing:[],...workerState(worker)
  }))
  const actors=new Map(team.map(n=>[n.worker,n]))
  for(const n of team){
   for(const link of dependencies(session,n.worker)){
    const from=actors.get(link.worker)
    if(!from){n.missing.push(link.id);continue}
    const prior=n.inputs.find(e=>e.from===from)
    if(prior)prior.blocked||=link.blocked
    else n.inputs.push({from,blocked:link.blocked})
   }
  }
  lane((session.dispatchMode==='race'?'赛马':'分工')+' · '+session.goal,team)
 }
 return {nodes,edges,lanes,width,height,w,h}
}
function connector(e){
 const x=e.from.x+w,y=e.from.y+h/2,u=e.to.x,v=e.to.y+h/2
 const bend=(u-x)/2
 const d=e.to.rank-e.from.rank===1?
  'M'+x+' '+y+' C'+(x+bend)+' '+y+' '+(u-bend)+' '+v+' '+(u-6)+' '+v:
  'M'+x+' '+y+' h18 V'+(e.from.y-8)+' H'+(u-18)+' V'+v+' H'+(u-6)
 return d+' M'+(u-11)+' '+(v-4)+' l5 4 -5 4'
}
module.exports={layout,connector}
