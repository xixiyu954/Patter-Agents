'use strict'
const api=require('./api.cjs')
const {compose,openSteps}=require('./desk.cjs')
const agents=['Antigravity','Codex','Claude Code']
const labels={working:'进行中',blocked:'阻塞',handoff_wait:'待交接',queued:'待接手',review:'待审核',passed:'已交接',done:'已完成',checkpoint:'已存档',cancelled:'已撤销'}
const {handoffSections}=require('./reader.cjs')
const extract=(s,i)=>handoffSections(s)?.[i]?.value.trim()||''
const notices={start:'已领取，请先核对项目和交接记录。',pass:'已保存抽查依据。',fail:'已保留差异，任务已阻塞。',block:'已记录阻塞，可带着卡点交接。',resolve:'已解除阻塞，请重新抽查。',message:'已保存到本地收件箱，尚未发送。',decision:'决策已追加，历史原文已保留。',memory:'已追加到共享记忆。',handoff:'交接单已保存。',finish:'结项待审核。',freeze:'快照待审核。',transfer:'接力包待审核。',revise:'已退回原写者。',release:'已撤销本轮领取。',verify:'本阶段校验通过。',confirm:'审核已记录。',progress:'进度已保存。',index:'已更新文件索引和项目摘要。',focus:'已请求切换窗口，请核对项目后手动发送。'}
Object.assign(notices,{handle:'已在本分支标为已处理，原话保留。',reopen:'已重新列入本分支待处理。',correct:'已追加修正，旧经验保留在原文中，后续摘要不再摘录。'})
const consumed={progress:['percent','note'],handoff:['handoff','original'],pass:['check'],fail:['check'],message:['message','recipient'],block:['block'],memory:['memory'],decision:['decision'],start:['agent','goal','parent'],transfer:['agent','reason','summary','steps','evidence','picks'],finish:['evidence','picks'],freeze:['picks'],release:[],revise:[],confirm:[]}
const transitions=new Set(['start','transfer','finish','freeze','release','revise','confirm'])
consumed.correct=['memory','correction']
consumed.memory.push('citation')
consumed.message.push('replyTo')
consumed.transfer.push('mailSelection')
const reads=new Set(['status','snapshot'])
const selections=new Set(['recipient','reason','parent','agent'])
const isInput=(draft,key)=>!selections.has(key)&&!(key==='block'&&!draft.block)
const draftPage=key=>['message','recipient','replyTo'].includes(key)?'messages':
 ['decision','memory','correction','citation'].includes(key)?'memory':
 ['handoff','original','summary','steps','evidence','reason','picks','mailSelection'].includes(key)?'handoff':'flow'
const pathKey=s=>(s||'').trim().replaceAll('/','\\').replace(/\\+$/,'').toLowerCase()
const validateProgress=n=>/^\d{1,2}$/.test(String(n))
const nameOf=r=>r.root.split(/[\\/]/).filter(Boolean).at(-1)
function overview(state,repo){
 const {data,stale,busy,error,workspace}=state||{}
 if(!data)return {title:'项目接力',detail:'查看任务分支、记录卡点或交给下一位'}
 if(pathKey(repo)!==workspace||repo&&pathKey(repo)!==pathKey(data.root))
  return {title:'项目接力',detail:'接力项目与当前工作区不同，请先核对目录'}
 if(stale||error)return {title:'项目接力 · 待核对',detail:'请刷新并核对项目记录和草稿'}
 if(busy)return {title:'项目接力',detail:'正在核对本地项目…'}
 const {active,phase,dirty,blocked}=derive(state)
 const title=['项目接力',data.demo?'Atlas 示例':nameOf(data),phase,dirty?'有草稿':''].filter(Boolean).join(' · ')
 const detail=active?['上次查看',active.Agent,active.Progress+'%',blocked?active.Blocker:active.Title].filter(Boolean).join(' · '):'还没有领取任务'
 return {title,detail,blocked}
}
function derive(s){
 const {data,draft,page,workspace,allowed}=s
 const active=data?.active,review=data?.phase==='review',queued=active?.Status==='queued',working=data?.phase==='working',blocked=active?.Status==='blocked'
 const targetKey=page==='messages'?'recipient':'agent'
 const agent=draft[targetKey]||agents.find(a=>a!==data?.owner)
 const different=!!data&&!!workspace&&pathKey(data.root)!==workspace
 const mismatch=different&&allowed!==data.key
 const phase=review?'待审核':queued?'待接手':labels[active?.Status]||'待领取'
 const pending=new Set(Object.keys(draft).filter(k=>isInput(draft,k)).map(draftPage))
 return {active,review,queued,working,blocked,agent,targetKey,different,mismatch,phase,pending,dirty:pending.size>0}
}
function createController(service=api){
 let s={visits:{},favorites:service.favorites?.()||[],undo:null,data:null,draft:{},page:'flow',selected:'',notice:'',error:'',approved:false,confirm:'',stale:false,loading:true,busy:false,reading:false,workspace:'',allowed:null}
 const listeners=new Set()
 // Unsubmitted annotation text never goes to project files, storage or IPC.
 const noteDrafts=new Map()
 let navigation=0
 const update=patch=>{
  const next={...s,...patch}
  if(next.page!=='history'||patch.data&&!patch.focusFile)next.focusFile=null
  if(patch.favorites||patch.data||patch.checkedAt){
   const d=next.data,keep=new Set([...next.favorites.map(pathKey),pathKey(d?.root)])
   next.visits=Object.fromEntries(Object.entries(next.visits).filter(([k])=>keep.has(k)))
   if(d?.visit&&!d.demo&&(!patch.data||patch.checkedAt))next.visits[pathKey(d.root)]=require('./review942.cjs').pinSummary(d,next.checkedAt)
  }
  if(next.selected!==s.selected||next.page!==s.page||next.data?.key!==s.data?.key||
     next.data?.revision!==s.data?.revision||Object.hasOwn(patch,'mailSource')){
   navigation++
   if(!Object.hasOwn(patch,'tracePage'))next.tracePage=null
  }
  s=next
  for(const fn of listeners)fn(s)
 }
 const reset={error:'',notice:'',confirm:'',confirmParams:null,approved:false}
 function favorite(remove){
  if(s.busy)return
  const {data,favorites}=s,root=remove||data?.root
  if(!root||(!remove&&(data.demo||s.stale||derive(s).mismatch)))return
  const next=favorites.filter(p=>pathKey(p)!==pathKey(root))
  if(!remove){
   if(next.length>=6)return error('常用项目最多 6 个，请先取消一个固定项。')
   next.unshift(root)
  }
  try{service.storeFavorites(next)}catch{return error('无法保存常用项目。请检查本机存储空间。')}
  update({...reset,favorites:next,notice:remove?'已取消固定，项目文件保留。':'已固定到常用项目。'})
 }
 const error=message=>update({...reset,error:message})
 function workspace(value){
  const key=pathKey(value)
  if(s.workspace!==key)update({...reset,workspace:key,allowed:null,undo:null})
 }
 function edit(key,value){
  if(s.busy||s.stale)return
  if(key==='recipient'&&s.draft.replyTo)return
  const draft={...s.draft,[key]:value}
  if(key==='agent'&&draft.mailSelection&&draft.mailSelection.agent!==value){
   delete draft.mailSelection
   return update({...reset,draft,undo:null,notice:'已切换接手者，随包传话恢复为该接手者最近 8 条。'})
  }
  if(key==='handoff'){
   if(value===s.data.handoff){delete draft.handoff;delete draft.original}
   else if(draft.original===undefined)draft.original=s.data.handoff
  }
  if(['message','decision','memory','check','evidence'].includes(key)&&!value)delete draft[key]
  const a=s.data?.active
  const original={percent:a?.Progress==null?null:String(a.Progress),note:a?.Summary||'',goal:s.data?.root?nameOf(s.data):null,
   summary:extract(draft.handoff??s.data?.handoff,0),steps:openSteps(draft.handoff??s.data?.handoff)}
  if(Object.hasOwn(original,key)&&value===original[key])delete draft[key]
  update({...reset,draft,undo:null})
 }
 async function copy(text,notice='已复制，请在官方客户端核对项目并手动发送。'){
  const key=s.data?.key
  try{await service.copy(text);if(key===s.data?.key)update({error:'',notice})}
  catch{if(key===s.data?.key)error('无法访问剪贴板，请选择原文手动复制。')}
 }
 // Only the visible fleet asks for a read. Never block typing, reset a review
 // checkbox or discard a draft just because the same revision was observed.
 let watching=null
 function observe(){
  const {data}=s
  if(watching||!data||s.busy||s.stale||s.confirm||derive(s).mismatch)return watching
  watching=Promise.resolve().then(()=>service.call('status',data,{})).then(r=>{
   if(s.data!==data)return
   const checkedAt=Date.now()
   if(!r)return update({watchError:'项目不可用，请手动刷新。',checkedAt})
   if(r.key===data.key&&r.revision===data.revision&&r.reviewChanged===data.reviewChanged&&r.packetChanged===data.packetChanged)
    return update({checkedAt,watchError:''})
   const same=r.key===data.key
   const moved=!same||data.active?.Id!==r.active?.Id
   update({...reset,data:r,watchError:'',checkedAt,stale:derive(s).dirty,undo:null,mailSource:null,
    selected:same&&r.nodes?.some(n=>n.Id===s.selected)?s.selected:'',allowed:same?s.allowed:null,
    draft:derive(s).dirty||!moved?s.draft:{},page:moved?'flow':s.page,
    notice:same&&moved&&r.active?'接力已转到 '+r.active.Id+' · '+r.active.Agent+'，请核对交接状态。':'共享记录已更新，请核对最新进度。'})
  }).catch(()=>{if(s.data===data)update({watchError:'共享记录读取失败，显示上次记录。'})}).finally(()=>{watching=null})
  return watching
 }
 async function waitForObservation(data){
  await watching
  if(data!==s.data){error('共享记录刚刚更新，请核对后重试。');return false}
  return true
 }
 async function run(action,params={},confirmed=false){
  if(s.busy)return
  const {data,draft}=s,{dirty,mismatch}=derive(s)
  const picker=action==='demo'||action==='choose'
  if(picker&&dirty&&!confirmed)return update({...reset,confirm:action,confirmParams:params})
  if(!picker&&!['status','restore'].includes(action)&&(s.stale||mismatch))return error('请先核对工作区和草稿。')
  if(data?.reviewChanged&&(action==='start'||action==='confirm'))return error('冻结后记录已变动，请先核对并退回修订。')
  if(data?.needsIntake&&['message','memory','decision','correct'].includes(action))return error('请先抽查接手现场，草稿已保留。')
  if(action==='message'&&draft.replyTo){
   if(params.agent!==draft.replyTo.From||!params.body?.trim())return error('请填写回复，并核对原发送者。')
   params={...params,refId:draft.replyTo.Id}
  }
  if(draft.mailSelection){
   if(action==='transfer'){
    if(params.agent!==draft.mailSelection.agent)return error('接手者已变更，请重新核对随包传话。')
    params={...params,mailIds:draft.mailSelection.ids.join(',')||'none'}
   }else if(action==='freeze'||action==='finish')return error('手选传话仅用于换人接力。请先恢复默认传话范围。')
  }
  if(action==='correct'){
   if(!draft.correction||!draft.memory?.trim())return error('请选择要修正的经验并填写新结论。')
   params={body:draft.memory,hash:draft.correction.id}
  }
  if((action==='memory'||action==='note')&&draft.correction)return error('请先处理正在修正的经验。')
  if(draft.citation){
   if(action==='note'||action==='correct')return error('请先处理正在引用的传话。')
   if(action==='memory'){
    if(!draft.memory?.trim()||params.body!==draft.memory)return error('请核对引用的原话，并填写已验证的结论。')
    params={body:draft.memory,refId:draft.citation.Id}
   }
  }
  if(draft.picks?.length&&consumed[action]?.includes('picks'))params={...params,picks:draft.picks.map(n=>n.id).join(',')}
  if(transitions.has(action)&&Object.keys(draft).some(k=>isInput(draft,k)&&!consumed[action].includes(k)))
   return error('还有未保存的输入。请先处理带圆点的页面，再继续。')
  if(action==='note'&&draft.memory?.trim())return error('请先保存已输入的经验，再选择笔记。')
  if(action==='confirm'){
   if(!s.approved||!data?.active?.PacketHash)return error('请先核对当前接力包。')
   params={hash:data.active.PacketHash}
  }
  if(action==='progress'){
   const n=draft.percent??params.percent
   if(!validateProgress(n))return error('请输入 0 到 99 的整数。审核结项后会记为 100%。')
   params={...params,percent:Number(n)}
  }
  // A local tab switch never calls the host. Keep all edits and further
  // requests locked while a read is in flight, including in a reopened HUD.
  update({...reset,busy:true,reading:!!data&&!s.stale&&!mismatch&&reads.has(action)})
  try{
   // Reserve the form before waiting so a second click cannot replace the submitted draft.
   if(watching&&!await waitForObservation(data))return
   if(derive(s).mismatch&&!mismatch&&!picker)return error('工作区已切换，请核对项目后重试。')
   const r=await service.call(action,data,params)
   if(r?.canceled)return
   if(action==='restore'&&r?.restored){
    update({data:{...data,docked:'',windows:null},notice:'已还原窗口。'})
    return
   }
   if(!r){if(dirty)return update({...reset,undo:null,stale:true,error:'未找到原项目，请先复制并保留草稿。'});update({data:null,undo:null,stale:false,draft:{},selected:'',allowed:null});return}
   const same=data?.key===r.key&&data?.active?.Id===r.active?.Id
   const conflict=!picker&&dirty&&(s.stale||!same||(action==='status'&&data.revision!==r.revision))
   const nextDraft=picker||transitions.has(action)||(!dirty&&!same)?{}:{...draft}
   for(const k of consumed[action]||[])delete nextDraft[k]
   if(action==='correct'&&nextDraft.picks){
    nextDraft.picks=nextDraft.picks.filter(n=>n.id!==params.hash)
    if(!nextDraft.picks.length)delete nextDraft.picks
   }
   if(action==='note'&&r.excerpt)nextDraft.memory=r.excerpt
   const incoming=r.phase==='review'||r.active?.Status==='queued'
   const nextPage=transitions.has(action)||picker||!same?incoming?'handoff':'flow':s.page
   const feedback={note:'笔记已载入草稿，核对后再加入记忆池。',dock:'已并排显示，可以随时还原窗口。'}
   update({data:r,draft:nextDraft,checkedAt:Date.now(),watchError:'',undo:null,mailSource:null,mailScope:picker||!same?'project':s.mailScope,stale:conflict&&Object.keys(nextDraft).some(k=>isInput(nextDraft,k)),
    allowed:picker||data?.key!==r.key?null:s.allowed,page:nextPage,
    selected:!picker&&data?.key===r.key&&(same||action==='status')&&(!r.nodes||r.nodes.some(n=>n.Id===s.selected))?s.selected:'',
    notice:feedback[action]||notices[action]||(action==='status'&&data&&!conflict?'已刷新项目。':'')})
   if(r.guide&&listeners.size)await copy(r.guide)
  }catch(e){error(e.message||'操作未完成，请刷新。')}
  finally{update({busy:false,reading:false,loading:false})}
 }
 async function inspect(action,params){
   if(!['source','snapshot','attention','journal'].includes(action))return null
   const {data}=s
   if(!data||s.busy||s.confirm||s.stale||derive(s).mismatch)return null
   update({busy:true,reading:true,error:'',notice:''})
   try{
    if(watching&&!await waitForObservation(data))return null
    if(derive(s).mismatch)return null
    const result=await service.call(action,data,params)
    return data===s.data&&!derive(s).mismatch?result:null
   }catch(e){error(e.message||'没有取得可核对的版本。');return null}
   finally{update({busy:false,reading:false})}
 }
 async function compareArtifact(file){
  const {data}=s,sha=data?.snapshot,ticket=navigation
  if(!sha||!data.artifacts?.includes(file)||s.page!=='handoff')return
  const result=await inspect('snapshot',{sha})
  if(!result?.archive||ticket!==navigation||result.archive.sha!==sha)return
  const current=await inspect('source',{sha,file})
  if(current&&ticket===navigation&&s.data===data&&current.sha===sha&&current.file===file)
   update({...reset,page:'history',focusFile:current,data:{...data,archive:result.archive}})
 }
 async function refreshPin(root){
  const k=pathKey(root),v=s.visits[k]
  if(!v?.visit||s.busy||k===pathKey(s.data?.root)||!s.favorites.some(p=>pathKey(p)===k))return
  const r=await inspect('attention',{refId:v.visit})
  if(s.visits[k]!==v)return
  const visits={...s.visits}
  if(r?.visit===v.visit&&pathKey(r.root)===k)visits[k]=r
  else delete visits[k]
  update({visits})
 }
 async function lookup(params){
   const {data}=s
   if(!data||s.busy||s.stale||derive(s).mismatch)return null
   update({busy:true,reading:true,error:'',notice:''})
   try{
    if(watching&&!await waitForObservation(data))return null
    if(derive(s).mismatch)return null
    const result=await service.call('lookup',data,params)
    return s.data===data&&!derive(s).mismatch?result:null
   }catch(e){error(e.message||'未能读取历史，请刷新后再试。');return null}
   finally{update({busy:false,reading:false})}
 }
 async function loadTrace(id,kind='all',offset=0,refId){
  const ticket=navigation
  if(!s.data?.nodes?.some(n=>n.Id===id)||!refId&&(s.selected!==id||s.page!=='flow'))return false
  const result=await lookup({scope:'trace_'+kind,body:id,offset,...(refId?{refId}:{})})
  if(!result||navigation!==ticket||result.rows.some(e=>e.NodeId!==id))return false
  if(refId&&!(result.rows.length===1&&result.rows[0].Id===refId&&result.rows[0].Kind==='message'))return false
  update({...reset,page:'flow',selected:id,tracePage:{...result,id,kind,refId,revision:s.data.revision},
   mailSource:refId?{id,revision:s.data.revision,events:new Set([refId])}:null})
  return true
 }
 const evidence=()=>s.tracePage?{...s.data,events:s.tracePage.rows}:s.data
 return {read:()=>s,inspect,noteDrafts,compareArtifact,refreshPin,viewPins:()=>update({pinRequest:(s.pinRequest||0)+1}),favorite,confirmPicker:()=>s.confirm?run(s.confirm,s.confirmParams,true):undefined,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},run,workspace,edit,copy,
  allowProject(){update({...reset,allowed:s.data?.key})},approve(approved){update({approved:!!approved})},
  observe,lookup,loadTrace,
  leaveTrace(){
   if(!s.busy)update({tracePage:null,mailSource:null})
  },
  togglePick(note){
   if(!s.data||s.busy||s.stale||derive(s).mismatch||s.data.phase!=='working')return
   const draft={...s.draft},rows=draft.picks||[]
   const next=rows.some(n=>n.id===note.id)?rows.filter(n=>n.id!==note.id):[...rows,note]
   if(next.length>4||next.reduce((a,n)=>a+n.length,0)>4000)return error('请减少选择，最多 4 条，合计 4000 字。')
   if(next.length)draft.picks=next
   else delete draft.picks
   update({...reset,draft,undo:null})
  },
  correcting(note){
   if(!s.data||s.busy||s.stale||derive(s).mismatch||s.data.phase!=='working')return false
   const draft={...s.draft}
   if(note){
    if(draft.memory||draft.correction||draft.citation||note.kind!=='MEMORY_POOL.md'||note.length>4000)return false
    draft.correction=note
   }else delete draft.correction
   update({...reset,draft,page:'memory',undo:null})
   return true
  },
  chooseMail(agent,ids){
   if(!s.data||s.busy||s.stale||derive(s).mismatch||s.page!=='handoff'||s.data.phase!=='working'||agent!==derive(s).agent)return
   const draft={...s.draft}
   if(ids===null)delete draft.mailSelection
   else if(ids.length<=8&&new Set(ids).size===ids.length)draft.mailSelection={agent,ids:ids.slice()}
   else return error('最多选择 8 条不同的传话。')
   update({...reset,draft,undo:null})
  },
  citeMail(msg){
   const {data,draft}=s
   if(!data||s.busy||s.stale||derive(s).mismatch||data.phase!=='working'||draft.memory||draft.citation||draft.correction||
    !msg?.InBranch||msg.To!==data.owner||msg.From===data.owner||!agents.includes(msg.From)||!/^[a-f0-9]{32}$/.test(msg.Id))return false
   update({...reset,page:'memory',draft:{...draft,citation:msg},undo:null,notice:'已关联原话。请单独填写核实过的结论。'})
   return true
  },
  detachCitation(){
   if(s.busy||s.stale)return
   const draft={...s.draft}
   delete draft.citation
   update({...reset,draft,undo:null})
  },
  detachReply(){
   if(s.busy||s.stale)return
   const draft={...s.draft}
   delete draft.replyTo
   update({...reset,draft,undo:null})
  },
  reply(msg){
   const {data,draft}=s
   if(!data||s.busy||s.stale||derive(s).mismatch||data.phase!=='working'||draft.message||
    !msg.InBranch||msg.To!==data.owner||msg.From===data.owner||!agents.includes(msg.From))return false
   if(draft.replyTo)return false
   update({...reset,page:'messages',draft:{...draft,recipient:msg.From,replyTo:msg},undo:null,notice:'已关联原话，仅保存你的回复正文。'})
   return true
  },
  recall(nodeId,eventId){
   const {data,draft}=s
   if(!data||s.busy||s.stale||derive(s).mismatch||data.phase!=='working'||draft.memory||draft.correction||draft.citation)return false
   const e=evidence().events?.find(e=>e.Id===eventId&&e.NodeId===nodeId&&e.Kind==='check_passed')
   if(!e||!data.nodes.some(n=>n.Id===nodeId))return false
   const memory=['来源 '+nodeId+' · '+e.From+' · '+e.At,'抽查依据 '+e.Payload].join('\n')
   if(memory.length>4000)return false
   update({...reset,undo:null,page:'memory',draft:{...draft,memory},notice:'已带入抽查记录，核对后再加入共享记忆。'})
   return true
  },
  prepare(nodeId,to,purpose,eventId){
   const {data,draft}=s
   if(!data||s.busy||s.stale||derive(s).mismatch||data.phase!=='working'||!agents.includes(to)||to===data.owner)return false
   if(draft.message||draft.replyTo)return false
   const message=compose(evidence(),data.nodes.find(n=>n.Id===nodeId),purpose,eventId)
   if(!message)return false
   update({...reset,undo:null,page:'messages',mailScope:'project',mailSource:null,draft:{...draft,recipient:to,message},notice:'仅带入选中的一条记录，请核对后保存。'})
   return true
  },
  clearPage(){
   if(s.busy||s.stale)return
   const pageOf=k=>k==='agent'&&s.data?.phase==='working'?'handoff':draftPage(k)
   const draft=Object.fromEntries(Object.entries(s.draft).filter(([k])=>pageOf(k)!==s.page))
      const removed=Object.fromEntries(Object.entries(s.draft).filter(([k])=>pageOf(k)===s.page))
   update({...reset,draft,undo:Object.keys(removed).length?{removed,page:s.page,revision:s.data?.revision,key:s.data?.key}:null,notice:'已清除此页草稿。'})
  },
  undoClear(){
   const undo=s.undo
   if(!undo||s.busy||s.stale||s.page!==undo.page||s.data?.key!==undo.key||s.data?.revision!==undo.revision||derive(s).mismatch)return
   update({...reset,undo:null,draft:{...s.draft,...undo.removed},notice:'已恢复本页草稿。'})
  },
  clear(){if(!s.busy)update({...reset,undo:null,draft:{},stale:false,notice:'已清空草稿。'})},
  locateEvent(id){
   const item=s.data?.events?.find(e=>e.Id===id)
   if(s.busy||!item||!s.data.nodes.some(n=>n.Id===item.NodeId))return
   update({...reset,selected:item.NodeId,page:'flow',mailSource:{id:item.NodeId,revision:s.data.revision,events:new Set([id])}})
  },
  locateMail(msg){
   if(s.busy||!s.data)return
   if(!s.data.events.some(e=>e.Id===msg.Id&&e.NodeId===msg.NodeId&&e.Kind==='message'))
    return loadTrace(msg.NodeId,'message',0,msg.Id)
   update({...reset,selected:msg.NodeId,page:'flow',mailSource:{id:msg.NodeId,revision:s.data.revision,events:new Set([msg.Id])}})
  },
  select(selected){update({selected:s.selected===selected?'':selected,mailSource:null})},
  cancel(){update(reset)},move(page,mailScope='project',origin=''){if(!s.busy||s.reading)update({...reset,undo:null,page,mailScope,origin,mailSource:null})}}
}
function createHook(React){
 const {useState,useLayoutEffect}=React
 return function useWorkbench(cache,repo,body){
  const [vm]=useState(()=>cache.current.vm??(cache.current.vm=createController()))
  const [state,render]=useState(vm.read)
  useLayoutEffect(()=>{
   const off=vm.subscribe(render)
   vm.workspace(repo)
   render(vm.read())
   vm.run('status')
   return ()=>{off();vm.approve(false)}
  },[vm,repo])
  function scroll(){if(body.current)body.current.scrollTop=0}
  const run=async(action,params)=>{
   await vm.run(action,params)
   const next=vm.read()
   if(next.error||next.stale||next.data?.key!==state.data?.key||next.data?.active?.Id!==state.data?.active?.Id||
      action==='choose'||action==='demo'||transitions.has(action))scroll()
  }
  return {...state,...derive(state),...vm,run,scroll,confirmPicker:async()=>{await vm.confirmPicker();scroll()},move(page,scope,origin){vm.move(page,scope,origin);scroll()}}
 }
}
module.exports={pathKey,createController,createHook,derive,overview,nameOf,validateProgress,agents,labels,extract}
