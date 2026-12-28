'use strict'
const api=require('./api.cjs')
const agents=['Antigravity','Codex','Claude Code']
const labels={working:'进行中',blocked:'阻塞',handoff_wait:'待交接',queued:'待接手',review:'待审核',passed:'已交接',done:'已完成',checkpoint:'已存档',cancelled:'已撤销'}
const {handoffSections}=require('./reader.cjs')
const extract=(s,i)=>handoffSections(s)?.[i]?.value.trim()||''
const notices={start:'已领取，请先核对项目和交接记录。',pass:'已保存抽查依据。',fail:'已保留差异，任务已阻塞。',block:'已记录阻塞，可带着卡点交接。',resolve:'已解除阻塞，请重新抽查。',message:'已保存到本地收件箱，尚未发送。',decision:'决策已追加，历史原文已保留。',memory:'已追加到共享记忆。',handoff:'交接单已保存。',finish:'结项待审核。',freeze:'快照待审核。',transfer:'接力包待审核。',revise:'已退回原写者。',release:'已撤销本轮领取。',verify:'本阶段校验通过。',confirm:'审核已记录。',progress:'进度已保存。',index:'已更新文件索引和项目摘要。',focus:'已请求切换窗口，请核对项目后手动发送。'}
const consumed={progress:['percent','note'],handoff:['handoff','original'],pass:['check'],fail:['check'],message:['message','recipient'],block:['block'],memory:['memory'],decision:['decision'],start:['agent','goal','parent'],transfer:['agent','reason','summary','steps','evidence'],finish:['evidence'],freeze:[],release:[],revise:[],confirm:[]}
const transitions=new Set(['start','transfer','finish','freeze','release','revise','confirm'])
const reads=new Set(['status','snapshot'])
const selections=new Set(['recipient','reason','parent','agent'])
const isInput=(draft,key)=>!selections.has(key)&&!(key==='block'&&!draft.block)
const draftPage=key=>['message','recipient'].includes(key)?'messages':
 ['decision','memory'].includes(key)?'memory':
 ['handoff','original','summary','steps','evidence','reason'].includes(key)?'handoff':'flow'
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
 let s={favorites:service.favorites?.()||[],undo:null,data:null,draft:{},page:'flow',selected:'',notice:'',error:'',approved:false,confirm:'',stale:false,loading:true,busy:false,reading:false,workspace:'',allowed:null}
 const listeners=new Set()
 const update=patch=>{s={...s,...patch};for(const fn of listeners)fn(s)}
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
  const draft={...s.draft,[key]:value}
  if(key==='handoff'){
   if(value===s.data.handoff){delete draft.handoff;delete draft.original}
   else if(draft.original===undefined)draft.original=s.data.handoff
  }
  if(['message','decision','memory','check','evidence'].includes(key)&&!value)delete draft[key]
  const a=s.data?.active
  const original={percent:a?.Progress==null?null:String(a.Progress),note:a?.Summary||'',goal:s.data?.root?nameOf(s.data):null,
   summary:extract(draft.handoff??s.data?.handoff,0),steps:extract(draft.handoff??s.data?.handoff,3)}
  if(Object.hasOwn(original,key)&&value===original[key])delete draft[key]
  update({...reset,draft,undo:null})
 }
 async function copy(text,notice='已复制，请在官方客户端核对项目并手动发送。'){
  const key=s.data?.key
  try{await service.copy(text);if(key===s.data?.key)update({error:'',notice})}
  catch{if(key===s.data?.key)error('无法访问剪贴板，请选择原文手动复制。')}
 }
 async function run(action,params={},confirmed=false){
  if(s.busy)return
  const {data,draft}=s,{dirty,mismatch}=derive(s)
  const picker=action==='demo'||action==='choose'
  if(picker&&dirty&&!confirmed)return update({...reset,confirm:action,confirmParams:params})
  if(!picker&&!['status','restore'].includes(action)&&(s.stale||mismatch))return error('请先核对工作区和草稿。')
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
   if(action==='note'&&r.excerpt)nextDraft.memory=r.excerpt
   const incoming=r.phase==='review'||r.active?.Status==='queued'
   const nextPage=transitions.has(action)||picker||!same?incoming?'handoff':'flow':s.page
   const feedback={note:'笔记已载入草稿，核对后再加入记忆池。',dock:'已并排显示，可以随时还原窗口。'}
   update({data:r,draft:nextDraft,undo:null,stale:conflict&&Object.keys(nextDraft).some(k=>isInput(nextDraft,k)),
    allowed:picker||data?.key!==r.key?null:s.allowed,page:nextPage,selected:same?s.selected:'',
    notice:feedback[action]||notices[action]||(action==='status'&&data&&!conflict?'已刷新项目。':'')})
   if(r.guide&&listeners.size)await copy(r.guide)
  }catch(e){error(e.message||'操作未完成，请刷新。')}
  finally{update({busy:false,reading:false,loading:false})}
 }
 return {read:()=>s,favorite,confirmPicker:()=>s.confirm?run(s.confirm,s.confirmParams,true):undefined,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},run,workspace,edit,copy,
  allowProject(){update({...reset,allowed:s.data?.key})},approve(approved){update({approved:!!approved})},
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
  select(selected){update({selected:s.selected===selected?'':selected})},
  cancel(){update(reset)},move(page){if(!s.busy||s.reading)update({...reset,undo:null,page})}}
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
  return {...state,...derive(state),...vm,run,scroll,confirmPicker:async()=>{await vm.confirmPicker();scroll()},move(page){vm.move(page);scroll()}}
 }
}
module.exports={pathKey,createController,createHook,derive,overview,nameOf,validateProgress,agents,labels,extract}
