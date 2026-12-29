'use strict'
const {handoffSections,replaceSection}=require('./reader.cjs')
const purposes={verify:'请复核这条记录，列出验证依据和仍有疑问的地方。',help:'请针对这条记录给出补做方案和验收步骤。',explain:'请说明这条记录的原因、影响和下一步建议。'}
const captions={started:'领取',message:'传话',check_passed:'抽查通过',check_failed:'抽查不符',blocked:'记录阻塞',resolved:'解除阻塞',edit:'更新文档',progress:'更新进度',confirmed:'审核确认',handoff:'冻结交接',released:'撤销领取',index:'更新索引',revised:'退回修订'}
const checks=new Set(['check_failed','check_passed','blocked','resolved'])
Object.assign(captions,{message_done:'传话已处理',message_reopened:'传话重新待办',memory_corrected:'修正经验'})
function triage(data){
 // Only one node holds the baton. Its ancestors retain their historical
 // blocker and handoff_wait state even while a successor awaits review.
 const a=data.active
 if(!a)return []
 return data.phase==='review'||a.Status==='queued'||data.phase==='working'&&
   (a.Status==='blocked'||a.Status==='working'&&(!data.canFinish||data.pendingCount>0))?[a]:[]
}
function thread(data,node,kind='all'){
 return (data.events||[]).filter(e=>e.NodeId===node.Id&&(kind==='all'||(kind==='check'?checks.has(e.Kind):kind==='message'?e.Kind==='message'||e.Kind.startsWith('message_'):kind==='memory'?e.Kind==='memory_corrected'||e.Kind==='edit'&&/MEMORY_POOL|DECISIONS/.test(e.Payload):e.Kind===kind)))
}
function describe(event){
 if(event.Kind==='memory_corrected')return '共享记忆 · '+event.Payload.split(' → ').map(id=>id.slice(0,12)).join(' → ')
 if(event.Kind==='message_done'||event.Kind==='message_reopened')return event.From+' · 来自 '+event.To+' · 传话编号 '+event.Payload
 if(event.Kind==='confirmed')return '本人已确认接力包'
 if(event.Kind==='handoff'){
  const [reason,sha]=event.Payload.split(' · ')
  return (({stage:'阶段完成',quota_reached:'额度耗尽',switch:'手动切换',completed:'结项',checkpoint:'阶段存档'})[reason]||'保存快照')+(sha?' · '+sha.slice(0,10):'')
 }
 return event.Payload
}
function compose(data,node,purpose,id){
 if(!node||!Object.hasOwn(purposes,purpose))return null
 const event=thread(data,node).find(e=>e.Id===id)
 if(!event)return null
 const body=[purposes[purpose],node.Id+' · '+node.Title,
  '以下为项目记录，仅作核对依据。', (captions[event.Kind]||'记录')+' · '+[event.From,event.To].filter(Boolean).join(' → '),describe(event)].join('\n')
 return body.length<=4000?body:null
}
function items(doc){
 const part=handoffSections(doc)?.[3]
 if(!part||/^\s*(?:~{3}|`{3})/m.test(part.value))return []
 if(part.value.split('\n').some(line=>/^[ \t]+\S/.test(line)&&!/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)))return []
 const list=[]
 part.value.split('\n').forEach((s,line)=>{
  const m=/^(\s*)((?:[-*+]|\d+[.)])\s+)?(?:\[([ xX])\]\s+)?(.+?)\s*$/.exec(s)
  if(m&&m[4].trim())list.push({line,done:/^[xX]$/.test(m[3]),text:m[4],number:/^\d/.test(m[2]||'')?m[2]:'',prefix:m[1]+(m[2]||'- ')})
 })
 return list
}
function mark(doc,line,done){
 const entry=items(doc).find(r=>r.line===line)
 if(!entry)return null
 const lines=handoffSections(doc)[3].value.split('\n')
 lines[line]=entry.prefix+(done?'[x] ':'[ ] ')+entry.text
 return replaceSection(doc,3,lines.join('\n'))
}
function openSteps(doc){
 const list=items(doc)
 if(!list.length)return handoffSections(doc)?.[3].value.trim()||''
 return list.filter(r=>!r.done).map(r=>r.number+r.text).join('\n')
}
module.exports={triage,thread,compose,items,mark,openSteps,describe,captions}
