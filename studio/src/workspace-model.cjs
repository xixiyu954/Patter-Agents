'use strict'
const {jobStatus}=require('./cabin-model.cjs')
const key=s=>String(s??'').normalize('NFKC').toLowerCase().trim()
const tokens=s=>key(s).split(/\s+/).filter(Boolean)
function ranked(all,query,recent=[]){
 const q=key(query),words=tokens(q)
 return all.map(item=>{
  const label=key(item.label),index=label+' '+key(item.terms)
  if(!words.every(w=>index.includes(w)||item.fallback?.(w)))return null
  const priority=!q?1:label===q?0:label.startsWith(q)?1:label.includes(q)?2:3
  const order=recent.indexOf(item.id)
  return {item,priority,order:order<0?999:order}
 }).filter(Boolean).sort((a,b)=>a.priority-b.priority||a.order-b.order).map(x=>x.item)
}
function remember(list,id,cap=6){
 return [id,...list.filter(x=>x!==id)].slice(0,cap)
}
function routeMemory(slot,repo,session){
 if(!Array.isArray(slot.current?.stack)||slot.current.repo!==repo||slot.current.session!==session)
  slot.current={repo,session,stack:[],recent:[],view:{},starters:{current:{}}}
 return slot.current
}
function scanText(source,q,limit=5000){
 const term=q.trim().slice(0,180)
 const hits=[]
 if(!term)return {hits,count:0,capped:false}
 // Escaped literal expression so original UTF-16 indexes survive case folding.
 const matcher=new RegExp(term.replace(/[.*+?^$()|[\]\\]/g,'\\$&'),'giu')
 for(const m of source.matchAll(matcher)){
  if(hits.length===limit)return {hits,count:hits.length,capped:true}
  hits.push(m.index)
 }
 return {hits,count:hits.length,capped:false}
}
function locate(parts,n){
 let offset=n
 for(let index=0;index<parts.length;index++){
  if(offset<parts[index].length)return {index,offset}
  offset-=parts[index].length
 }
 return {index:Math.max(0,parts.length-1),offset:parts.at(-1)?.length||0}
}
const active=r=>['waiting','stream'].includes(r.state)
const interrupted=r=>['cut','limit','header','idle','error','cancelled'].includes(r.state)
const actionable=r=>interrupted(r)&&r.retain!==0&&r.chars>0&&!r.overflow
const matches=(r,mode,used)=>mode==='cut'?interrupted(r):mode==='active'?active(r):
 mode==='attention'?actionable(r)&&!used.has(r.id):mode==='draft'?used.has(r.id):
 mode==='done'?r.state==='done':mode==='failed'?interrupted(r)&&!actionable(r):true
function historyRows(items,q,mode,used=new Set()){
 const words=tokens(q)
 return items.filter(r=>{
  if(!matches(r,mode,used))return false
  const date=new Date(r.started)
  const time=Number.isFinite(r.started)?[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')+' '+date.toLocaleTimeString('zh-CN',{hour12:false}):''
  const index=key([r.model,r.protocol,jobStatus(r),r.http,r.source==='gateway'?'外部智能体 网关':'工作室',time,used.has(r.id)?'已加入草稿':actionable(r)?'需处理 续写':''].join(' '))
  return words.every(w=>index.includes(w))
 })
}
function currentIncident(items,ack){
 const first=items.find(actionable)
 return first&&(!ack||first.updated>ack.updated||first.updated===ack.updated&&first.id!==ack.id)?first:null
}
function keepRows(prev,next){
 const before=new Map(prev.map(r=>[r.id,r]))
 let changed=prev.length!==next.length
 const rows=next.map((r,i)=>{
  const old=before.get(r.id)
  if(old&&Object.keys(r).every(k=>old[k]===r[k])){
   if(old!==prev[i])changed=true
   return old
  }
  changed=true
  return r
 })
 return changed?rows:prev
}
module.exports={ranked,remember,routeMemory,scanText,locate,historyRows,currentIncident,keepRows,actionable,interrupted}
