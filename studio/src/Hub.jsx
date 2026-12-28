'use strict'
const {createHubApi,createRoomVM}=require('./features/hub/api.cjs')
const {teams,statuses,batches,stage,adopted,handoff}=require('./live/hub-core.cjs')
const {engines}=require('./plan')
const labels={jobs:'分工',notes:'共享笔记',reviews:'复核'}
const date=n=>new Date(n).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
const test=id=>({'data-testid':'hub-'+id})
const css=(...args)=>args.filter(Boolean).join(' ')
const initial={title:'',prompt:'',role:'',engine:'native',dependsOn:[]}
const toggle=(values,key)=>values.includes(key)?values.filter(v=>v!==key):[...values,key]
const glyphs={
 room:'M4 21V6l12-3v18M2 21h9m4 0h7M16 7h4v14M12 12v1',edit:'M14 5l5 5M4 20l5-1L21 7l-5-5L4 14z',
 time:'M12 2a10 10 0 1 1-.01 0M12 6v6l4 2',board:'M3 4h18v16H3zM9 4v16m6-16v16',
 archive:'M3 4h18v4H3zm2 4v12h14V8M10 12h4',note:'M4 3h16v12l-5 6H4zM8 8h8m-8 4h5m2 9v-6h5',
 clone:'M7 8h13v13H7zM4 16V3h12',send:'M3 4l18 8-18 8 3-8zM6 12h15',saved:'M5 3h14v18l-7-5-7 5z',
 loop:'M20 9a9 9 0 1 0-1 8M20 3v6h-6',link:'M10 7H7a5 5 0 0 0 0 10h3m4-10h3a5 5 0 0 1 0 10h-3M8 12h8',
 up:'m6 15 6-6 6 6',down:'m6 9 6 6 6-6',forward:'m9 6 6 6-6 6',
 node:'M12 3a9 9 0 1 0 .01 0M12 9a3 3 0 1 0 .01 0',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
}
module.exports=function createHubView(React,Icon){
 const {useState,useRef,useEffect,useLayoutEffect}=React
 const I=require('./Desktop.jsx').glyphs(React,glyphs,Icon)
 const {Button,Toolbar}=require('./Desktop.jsx').kit(React)
 function B({id,n,children,kind='',title,...props}){
  return <Button kind={kind||"quiet"} {...(id?test(id):{})} title={title} aria-label={!children?title:undefined} className={css('ah-b',kind,!children&&'ah-icon')} {...props}>{n&&<I n={n}/>}{children}</Button>
 }
 function Rain({room=false}){
  return <svg aria-hidden="true" className={room?'ah-house':'ah-rain'} viewBox={room?'0 0 68 50':'0 0 820 100'} fill="none" preserveAspectRatio={room?'xMidYMid meet':'none'} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
   {room?<><path className="ah-draw" d="M7 1v17l22-12 27 15v23H35V29h-8v15H8V23"/><circle cx="7" cy="20.5" r="3" fill="var(--surface)"/><circle cx="56" cy="21" r="3" fill="var(--surface)"/></>:
   <><path className="ah-draw" d="M8 1v16c0 40 15 49 51 49h142c30 0 31-22 49-22 23 0 12 35 37 35 18 0 20-23 39-23h255c27 0 36-21 56-21 24 0 32 31 61 31h97q17 0 17 -3"/><g fill="var(--base)"><circle cx="8" cy="78" r="7"/><circle cx="812" cy="78" r="7"/></g></>}
  </svg>
 }
 function Dialog({title,close,children,wide=false,drawer=false,error,busy=false}){
  const ref=useRef(),dismiss=useRef()
  dismiss.current=close
  useLayoutEffect(()=>{
   const before=document.activeElement,node=ref.current
   node.showModal()
   const first=node.querySelector('[data-focus]')
   if(first)first.focus()
   const esc=e=>{
    if(e.key==='Tab'){
     const controls=[...node.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary')].filter(el=>el.checkVisibility()&&el.getClientRects().length)
     const end=controls.at(-1)
     if(controls.length&&((e.shiftKey&&document.activeElement===controls[0])||(!e.shiftKey&&document.activeElement===end))){
      e.preventDefault();(e.shiftKey?end:controls[0]).focus()
     }
    }
    if(e.key==='Escape'&&document.querySelectorAll('dialog[open]').length===1){
     e.preventDefault();e.stopPropagation()
     if(!e.isComposing&&e.keyCode!==229)dismiss.current()
    }
   }
   window.addEventListener('keydown',esc,true)
   return ()=>{window.removeEventListener('keydown',esc,true);node.close();if(before?.isConnected)before.focus({preventScroll:true})}
  },[])
  return <dialog ref={ref} className={css('ah-dialog',wide&&'wide',drawer&&'drawer')} onCancel={e=>{e.preventDefault();close()}} aria-labelledby="ah-heading">
   <div className="ah-bar"><h2 id="ah-heading">{title}</h2><B n="close" title="关闭" id={drawer?'close-detail':'close'} disabled={busy} onClick={close}/></div>
   {error&&<p className="ah-error" role="alert">{error}</p>}{children}
  </dialog>
 }
 function Create({last,source,onCreate,onReuse,cancel,busy,error,draft}){
  const [hint,explain]=useState('')
  const [template,pick]=useState('lead')
  const [name,setName]=useState(source?source.title+' · 副本':'')
  const [goal,setGoal]=useState(source?.goal||'')
  const [notes,setNotes]=useState(true)
  const ready=!!name.trim()&&!!goal.trim()
  const rows=source?source.tasks.map(t=>[t.id,t.role,t.title]):teams[template].rows
  const send=e=>{e.preventDefault();if(!busy&&ready)onCreate({template,title:name,goal,notes})}
  return <section className="ah-creation"><form onSubmit={send} className="ah-create-form" onKeyDown={e=>{
   if(e.key==='Enter'&&e.target.tagName==='TEXTAREA'&&!e.shiftKey&&!e.isComposing&&!e.nativeEvent.isComposing&&e.keyCode!==229)send(e)
  }}>
   <div className="ah-line"><h1>{source?'复用分工':'新建房间'}</h1><span className="ah-spacer"/>
    {!source&&<B kind="plain" id="blank" n="plus" aria-pressed={template==='blank'} onClick={()=>pick('blank')}>空白新建</B>}
   </div>
   <Rain/>
   <div className="ah-create-cols">
    <div className="ah-stack"><label onMouseEnter={()=>explain('同一项目可建立多个独立房间')} onMouseLeave={()=>explain('')}>房间名<input {...test('title')} autoComplete="off" required placeholder="给这次协作起个名字" value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
     <label>协作目标<textarea {...test('goal')} required rows={4} value={goal} maxLength={4000} placeholder="想一起完成什么？写下目标和交付要求。" onChange={e=>setGoal(e.target.value)}/></label>
     {!!draft&&!source&&<B kind="quiet" onClick={()=>setGoal(draft.slice(0,4000))}>带入工作室草稿{draft.length>4000?'前 4000 字':''}</B>}
    </div>
    <div><h3 onMouseEnter={()=>explain('选择模板后可继续调整每个角色')} onMouseLeave={()=>explain('')}>谁来分工</h3>
     {!source&&<div className="ah-teams" role="group" aria-label="分工模板">{Object.entries(teams).filter(([id])=>id!=='blank').map(([id,x])=><button type="button" {...test('team-'+id)} key={id} aria-pressed={id===template} onClick={()=>pick(id)}>
      <span className="ah-radio"/><strong>{x.name}</strong><span>{x.caption}</span></button>)}</div>}
     <div className="ah-people">{rows.length?rows.map(([id,role,title])=><span key={id} title={title}><I n="node"/>{role}</span>):'进入房间后，按需要添加角色。'}</div>
     {last&&!source&&<B n="loop" kind="plain" onClick={()=>onReuse(last)}>沿用上次分工</B>}
     {source&&<><p className="ah-muted">保留角色、指令和依赖，清空状态与成果。</p><label className="ah-check"><input type="checkbox" checked={notes} onChange={e=>setNotes(e.target.checked)}/>带入共享笔记（排除私密项）</label></>}
    </div>
   </div>
   {error&&<p role="alert" className="ah-error">{error}</p>}
   <div className="ah-create-actions"><small>{hint}</small><span className="ah-spacer"/>{cancel&&<B kind="plain" onClick={cancel}>返回房间</B>}<B type="submit" kind="primary" disabled={!ready||busy} id="create">开始协作<I n="arrow"/></B></div>
  </form></section>
 }
 function Text({children}){return <div className="ah-text">{children}</div>}
 function Tag({value}){return <span className="ah-tag" data-stage={value}>{statuses[value]}</span>}
 function Participant({index}){return <b aria-hidden="true" className="ah-num">{String(index+1).padStart(2,'0')}</b>}
 function Columns({room,selected,choose,graph,onAdd,onTab,onGraph}){
  const [more,fold]=useState({})
  const board=useRef(null)
  useLayoutEffect(()=>{
   if(!board.current)return
   const el=board.current.querySelector('[aria-pressed=true]')
   if(!el)return
   const host=board.current.getBoundingClientRect(),item=el.getBoundingClientRect()
   if(item.left<host.left||item.right>host.right)board.current.scrollLeft+=item.left-host.left-3
  },[selected,room.rev,graph])
  const blank={
   ready:['暂无待开始的分工','新增角色',onAdd],
   working:['选择准备好的分工开始协作','查看依赖',onGraph],
   review:['提交一份成果后即可复核','查看复核',()=>onTab('reviews')],
   done:['通过复核的成果会留在这里','查看记录',()=>onTab('reviews')]
  }
  const cards=(ids)=>ids.map(id=>{
   const item=room.tasks.find(t=>t.id===id),st=stage(room,item)
   const before=room.tasks.filter(t=>item.dependsOn.includes(t.id))
   return <button key={id} className="ah-ticket" aria-pressed={item.id===selected} onClick={()=>choose(item)} data-status={st} data-hub-task={id}>
    <span><Participant index={room.tasks.indexOf(item)}/>{item.role}</span>
    <strong>{item.title}</strong>
    {before.length>0&&<small><I n="link"/>{before.filter(t=>!!t.handover[id]).length} / {before.length} 已交接</small>}
    {item.results.length>0&&<small>{item.adopted?'已采用 V'+item.adopted:'V'+item.results.length+(item.results.at(-1).feedback?' · 已退回':'')}</small>}
   </button>
  })
  const groups=[['ready','待开始'],['working','并行'],['review','待复核'],['done','完成']]
  if(!room.tasks.length)return <div className="ah-empty"><I n="hub"/><h3>还没有分工</h3>{!room.archived&&<B kind="primary" onClick={onAdd}>新增角色</B>}</div>
  if(graph)return <div className="ah-graph" {...test('map')}>{batches(room).map((ids,i)=><section key={i}>
   <h3>第 {i+1} 批 <small>{ids.length>1?'可并行':''}</small></h3>
   {ids.map(id=>{
    const item=room.tasks.find(t=>t.id===id)
    return <div key={id} className="ah-dep">
     <div className="ah-paths">{item.dependsOn.map(d=>{
      const prev=room.tasks.find(t=>t.id===d)
      return <B key={d} kind="quiet" onClick={()=>choose(prev)} n={prev.handover[id]?'check':'link'}>{prev.title}</B>
     })}{item.dependsOn.length>0&&<I n="arrow"/>}</div>
     {cards([id])}<Tag value={stage(room,item)}/>
    </div>
   })}
  </section>)}</div>
  return <div className="ah-board" ref={board} tabIndex={0} aria-label="分工看板，可左右滚动" {...test('board')}>{groups.map(([key,name])=>{
   const items=room.tasks.filter(t=>{const st=stage(room,t);return st===key||st==='waiting'&&key==='ready'})
   return <section key={key} data-lane={key}><h3><i/>{name}<small>{items.length}</small></h3>{cards(items.slice(0,more[key]?items.length:3).map(x=>x.id))}
    {items.length>3&&<B kind="plain" onClick={()=>fold({...more,[key]:!more[key]})}>{more[key]?'收起':'+'+(items.length-3)+' 项'}</B>}
    {!items.length&&<div className="ah-none"><p>{blank[key][0]}</p>{(!room.archived||key!=='ready')&&<B kind="quiet" onClick={blank[key][2]}>{blank[key][1]}</B>}</div>}
   </section>
  })}</div>
 }
 return function Hub({back,repo,night,toggleTheme,disabled,setup,getReply,transfer,draft,memory}){
  const [room,setRoom]=useState(null),[rooms,setRooms]=useState([]),[loaded,ready]=useState(false)
  const [page,view]=useState('jobs'),[selected,select]=useState(''),[graph,map]=useState(false)
  const [modal,open]=useState(''),[source,clone]=useState(null),[fresh,newRoom]=useState(false)
  const [query,search]=useState(''),[filter,show]=useState('active'),[drawer,expand]=useState(false)
  const [narrow,compact]=useState(()=>matchMedia('(max-width:1239px)').matches)
  const [msg,error]=useState(''),[busy,setBusy]=useState(''),[row,edit]=useState(initial),[text,write]=useState('')
  const [sensitive,hide]=useState(false),[withNotes,include]=useState(false),[note,compose]=useState(''),[target,mention]=useState('')
  const [privateNote,restrict]=useState(false),[ver,version]=useState(1),[to,route]=useState([]),[due,deadline]=useState('')
  const [sender,sendBack]=useState('')
  const [info,inspect]=useState(null),[previous,compare]=useState(1),[conflict,changed]=useState(false)
  const mounted=useRef(true),lock=useRef(false)
  const task=room?.tasks.find(t=>t.id===selected)||room?.tasks[0]
  const space=repo?repo.split(/[\\/]/).filter(Boolean).at(-1):'个人空间'
  const readonly=room?.archived
  const call=React.useMemo(()=>createHubApi(repo),[repo])
  const model=React.useMemo(()=>createRoomVM(call),[call])
  const request=(action,p={})=>call(action,{id:room?.id,rev:room?.rev,...p})
  const close=()=>{if(!lock.current){open('');error('');inspect(null);changed(false)}}
  const choose=(t,side=true)=>{
   select(t?.id||'');version(t?.adopted||t?.results.length||1);expand(!!t&&side);error('')
   if(memory.repo===repo)memory.task=t?.id
  }
  const setPage=p=>{view(p);expand(false);error('')}
  const enter=(r,id)=>{
   const switched=r?.id!==room?.id
   if(switched){compose('');mention('');restrict(false);setPage('jobs');map(false)}
   memory.repo=repo;memory.room=r?.id
   setRoom(r)
   const t=r?.tasks.find(t=>t.id===id)||r?.tasks[0]
   choose(t,!switched&&drawer)
   newRoom(!r);clone(null)
  }
  const update=r=>{
   const {rev,id,title,saved,archived,updated}=r
   setRooms(old=>[{rev,id,title,saved,archived,updated},...old.filter(x=>x.id!==id)])
  }
  const perform=async(name,fn)=>{
   if(lock.current)return
   const owner=lock.current={};setBusy(name);error('')
   try{await fn()}catch(e){
    if(mounted.current&&lock.current===owner){
     const message=e.message||'协作中心暂时不可用'
     error(message)
     if(message.includes('已有更新'))changed(true)
    }
   }finally{if(lock.current===owner){lock.current=false;if(mounted.current)setBusy('')}}
  }
  const init=()=>perform('list',async()=>{
   const result=await model.initial(memory.repo===repo?memory.room:null)
   if(mounted.current&&result){setRooms(result.items);enter(result.data,memory.repo===repo?memory.task:null);ready(true)}
  })
  useEffect(()=>{
   mounted.current=true;init()
   const m=matchMedia('(max-width:1239px)'),sync=()=>compact(m.matches)
   m.addEventListener('change',sync)
   return ()=>{
    mounted.current=false
    m.removeEventListener('change',sync)
    lock.current=false;model.invalidate();model.cancel().catch(()=>{})
   }
  },[])
  const selectRoom=(item,reuse=false)=>perform('read',async()=>{
   const r=await call('read',{id:item.id})
   if(!mounted.current)return
   if(reuse){clone(r);newRoom(true)}else enter(r)
   open('')
  })
  const save=(action,p={},after)=>perform(action,async()=>{
   const r=await request(action,p)
   if(!mounted.current)return
   enter(r,action==='task'&&!p.task?r.tasks.at(-1).id:selected)
   update(r);open('');changed(false);after?.(r)
  })
  const refresh=()=>perform('read',async()=>{
   const r=await request('read')
   if(!mounted.current)return
   update(r);enter(r,selected);changed(false)
   if(!['submit','revise'].includes(modal))open('')
   else error('已载入最新版本，你的文字已保留。请核对新状态再提交。')
  })
  const ask=(kind,notes=false)=>perform(kind,async()=>{
   include(notes)
   const result=await request(kind==='model'?'prepare':'preview',{task:task?.id,notes})
   inspect(result);open(kind)
  })
  const infer=()=>perform('infer',async()=>{
   const p={task:task.id,token:info.token,id:room.id,rev:room.rev}
   try{
    const r=await model.infer(p)
    if(mounted.current){enter(r,selected);update(r);open('');inspect(null)}
   }catch(e){inspect({...info,token:null});throw e}
  })
  const stop=()=>{model.cancel().catch(()=>error('请求已结束，请核对结果'))}
  const title=room?.title||'新建房间'
  const active=task&&stage(room,task),readyTask=['ready','working'].includes(active)
  const result=task?.results[ver-1]
  const recipients=room?.tasks.filter(t=>t.dependsOn.includes(task?.id)&&!task.handover[t.id])||[]
  const showTask=(mode,t=task)=>{
   edit(mode==='add'?initial:{...t});error('');open(mode)
  }
  const review=()=>{compare(ver===1?2:ver-1);open('compare')}
  const confirm=(name)=>{route(recipients.map(t=>t.id));deadline('');open(name)}
  const draftKey=kind=>[repo,room?.id,task?.id,kind].join('|')
  const writeResult=kind=>{
   const val=memory.edits?.[draftKey(kind)]
   write(val?.text||'');hide(val?.private||false);open(kind);error('')
  }
  const cache=(value,privateFlag=sensitive)=>{
   write(value);hide(privateFlag)
   memory.edits||={}
   memory.edits[draftKey(modal)]={text:value,private:privateFlag}
  }
  const field=(key,extra)=>({value:row[key],onChange:e=>edit({...row,[key]:e.target.value}),...extra})
  const detail=task&&<section className="ah-detail" key={task.id} aria-label="分工详情">
   <div className="ah-line"><Tag value={active}/><span className="ah-spacer"/>
    {!readonly&&['ready','waiting'].includes(active)&&<B id="edit" kind="plain" n="edit" onClick={()=>showTask('edit')}>编辑</B>}
    {!readonly&&active==='working'&&<B id="assign" kind="plain" n="edit" onClick={()=>showTask('assign')}>改派</B>}
   </div>
   <h2>{task.title}</h2>
   <span className="ah-muted">{task.role} · {engines[task.engine]}</span>
   <Text>{task.prompt}</Text>
   {task.dependsOn.length>0&&<div className="ah-chunk"><h4>前置交接</h4>{task.dependsOn.map(id=>{
    const x=room.tasks.find(t=>t.id===id),link=x.handover[task.id]
    return <div key={id}><button className="ah-related" onClick={()=>choose(x)}><I n={link?'check':'link'}/><span>{x.title}<small>{link?(link.received?'已签收 V':'待签收 V')+link.version+(link.deadline?' · '+link.deadline:''):x.adopted?'已采用，等待交接':'等待采用'}</small></span><I n="forward"/></button>
     {link&&!link.received&&!readonly&&task.status==='ready'&&<div className="ah-line"><B id={'receipt-'+id} kind="quiet" onClick={()=>save('receipt',{task:selected,from:id})}>签收</B><B id={'decline-'+id} kind="quiet" onClick={()=>{sendBack(id);write('');open('decline')}}>拒收退回</B></div>}</div>
   })}</div>}
   {active==='waiting'&&<div className="ah-notice">前置成果交接后可开始。</div>}
   {task.results.length>0&&<div className="ah-chunk">
    <div className="ah-line"><h4>交付物</h4><span className="ah-spacer"/>{task.results.length>1&&<B id="compare" n="clone" kind="plain" onClick={review}>版本比较</B>}</div>
    <div className="ah-versions">{task.results.map((r,i)=><B kind="quiet" key={i} aria-pressed={i+1===ver} onClick={()=>version(i+1)}>V{i+1}{task.adopted===i+1?' ✓':''}</B>)}</div>
    {result&&<><small>{result.source}{result.private?' · 私密':''} · {date(result.at)}</small><Text>{result.text}</Text>
     {result.feedback&&<p className="ah-notice">退回意见 · {result.feedback}</p>}</>}
   </div>}
   {task.adopted&&<p className="ah-ok" {...test('accepted')}><I n="check"/>已采用 V{task.adopted}{Object.keys(task.handover).length?' · 已交接 '+Object.keys(task.handover).length+' 项':''}</p>}
   {task.returns.length>0&&<div className="ah-notice">拒收记录 · {task.returns[0].role} · V{task.returns[0].version}<Text>{task.returns[0].text}</Text></div>}
   {Object.entries(task.handover).map(([id,v])=><small key={id} className="ah-receipt">{room.tasks.find(t=>t.id===id)?.role} · {v.received?'已签收 '+date(v.received):'待签收'}{v.deadline?' · '+v.deadline:''}</small>)}
   {!readonly&&<div className="ah-stack ah-actions">
    {readyTask&&<>{active==='ready'&&<B id="start" kind="primary" n="arrow" onClick={()=>save('start',{task:selected})}>开始分工</B>}
     <B id="submit" kind={active==='working'?'primary':''} n="edit" onClick={()=>writeResult('submit')}>手填成果</B>
     <B id="model" n="box" onClick={()=>ask('model')}>调用本机模型</B>
     {active==='working'&&!task.results.length&&<B kind="plain" onClick={()=>save('reset',{task:selected})}>撤回开始</B>}</>}
    {result&&!task.adopted&&<B id="accept" kind="primary" n="check" onClick={()=>confirm('accept')}>采用 V{ver}</B>}
    {active==='review'&&<B id="revise" onClick={()=>writeResult('revise')}>退回最新版本</B>}
    {task.adopted&&recipients.length>0&&<B id="handover" kind="primary" onClick={()=>confirm('handover')}>交接给下游</B>}
   </div>}
   {!!task.results.length&&<details><summary>复核记录</summary>{room.events.filter(e=>e.taskId===task.id).map((e,i)=><p key={i}><small>{date(e.at)}</small>　{e.event}</p>)}</details>}
   <details><summary>关联笔记 · {room.notes.filter(n=>n.target===task.id).length}</summary>{room.notes.filter(n=>n.target===task.id).map(n=><Text key={n.id}>{n.text}</Text>)}<B kind="plain" onClick={()=>{mention(task.id);setPage('notes')}}>查看共享笔记</B></details>
  </section>
  const dialogProps={close,busy:!!busy,error:msg}
  const confirmButton=(label,fn,blocked=false)=><div className="ah-end"><B kind="plain" onClick={close} disabled={!!busy}>取消</B><B kind="primary" id="confirm" disabled={!!busy||blocked} onClick={fn}>{label}</B></div>
  const noteOption=<label className="ah-check"><input type="checkbox" disabled={!!busy} checked={withNotes} onChange={e=>ask(modal,e.target.checked)}/>带入共享笔记，排除私密项与其他角色专属笔记</label>
  function dialog(){
   if(!modal)return narrow&&drawer&&task&&page==='jobs'&&!fresh?<Dialog title="分工详情" drawer close={()=>expand(false)}>{detail}</Dialog>:null
   const wrap=(heading,body,wide=false)=><Dialog key={modal} {...dialogProps} title={heading} wide={wide}>
    {conflict&&<B onClick={refresh}>刷新房间并保留输入</B>}{body}</Dialog>
   if(modal==='rooms'){
    const list=rooms.filter(r=>(filter==='saved'?r.saved:r.archived===(filter==='archived'))&&r.title.toLowerCase().includes(query.trim().toLowerCase()))
    return wrap('项目房间',<>
     <input type="search" aria-label="搜索房间" data-focus placeholder="搜索房间名" value={query} onChange={e=>search(e.target.value)}/>
     <div className="ah-line">{[['active','进行中'],['saved','已存模板'],['archived','已归档']].map(([k,t])=><B key={k} kind="plain" aria-pressed={k===filter} onClick={()=>show(k)}>{t}</B>)}</div>
     <div className="ah-list">{list.map(r=><button key={r.id} className="ah-related" onClick={()=>selectRoom(r,filter==='saved')}><I n={filter==='saved'?'clone':'room'}/><span>{r.title}</span><small>{filter==='saved'?'复用':date(r.updated)}</small></button>)}
      {!list.length&&<p className="ah-muted">暂无匹配的房间</p>}</div>
     <B kind="primary" n="plus" onClick={()=>{clone(null);newRoom(true);close()}}>新建房间</B>
    </>)
   }
   if(modal==='archive')return wrap('归档房间',<><p>「{room.title}」将移入已归档。保留所有交接与成果，恢复后可以继续协作。</p>{confirmButton('确认归档',()=>save('archive',{archived:true}))}</>)
   if(modal==='remove')return wrap('移除角色',<><p>确认移除「{task.role}」及其分工「{task.title}」？</p>{confirmButton('移除',()=>save('remove',{task:selected}))}</>)
   if(['edit','add','assign'].includes(modal)){
    const simple=modal==='assign',adding=modal==='add'
    return wrap(simple?'调整执行角色':adding?'新增角色':'编辑分工',<>
     <div className="ah-pair">
      <label>角色<input data-focus {...test('jobrole')} maxLength={40} placeholder="例如  设计师" {...field('role')}/></label>
      <label>舰队执行端<select {...field('engine')}>{Object.entries(engines).map(([id,v])=><option key={id} value={id}>{v}</option>)}</select></label>
     </div>
     {!simple&&<><label>分工名称<input {...test('jobtitle')} maxLength={80} placeholder="需要交付什么？" {...field('title')}/></label>
      <label>任务指令<textarea {...test('instruction')} rows={4} maxLength={4000} placeholder="写清目标、边界和验收条件" {...field('prompt')}/></label>
      <h4>前置分工 <small>不选即可独立开始</small></h4>
      <div className="ah-checks">{room.tasks.filter(x=>adding||x.id!==selected).map(x=><label className="ah-check" key={x.id}>
       <input type="checkbox" checked={row.dependsOn.includes(x.id)} onChange={()=>edit({...row,dependsOn:toggle(row.dependsOn,x.id)})}/>{x.title}</label>)}</div></>}
     {modal==='edit'&&<B kind="danger" onClick={()=>open('remove')}>移除角色</B>}
     {confirmButton(simple?'确认改派':'保存分工',()=>simple?save('assign',{task:selected,engine:row.engine,role:row.role}):save('task',{task:adding?null:selected,row}),!row.role.trim()||!row.title.trim()||!row.prompt.trim())}
    </>)
   }
   if(modal==='decline')return wrap('拒收退回',<>
    <label>拒收原因<textarea data-focus rows={4} {...test('text')} value={text} onChange={e=>write(e.target.value)} maxLength={1000}/></label>
    <p className="ah-muted">已采用版本保留，重新交接前本项不能开始。</p>
    {confirmButton('退回上游',()=>save('decline',{task:selected,from:sender,text}),!text.trim())}
   </>)
   if(modal==='submit'||modal==='revise'){
    const submit=modal==='submit',key=draftKey(modal)
    const reply=submit?getReply?.():''
    return wrap(submit?'手填成果':'退回修改',<>
     <p>{task.role} · {task.title}</p>
     <label>{submit?'成果内容':'退回原因'}<textarea {...test('text')} data-focus maxLength={submit?20000:2000} rows={8} value={text} onChange={e=>cache(e.target.value)} placeholder={submit?'粘贴或输入成果，提交后等待复核':'写下需要改进的地方，原版会保留'}/></label>
     {submit&&<>{typeof reply==='string'&&!!reply&&reply.length<=20000&&<B kind="quiet" onClick={()=>cache(reply)}>带入最近一条助手回复</B>}
      <label className="ah-check"><input type="checkbox" checked={sensitive} onChange={e=>cache(text,e.target.checked)}/>标为私密，不带入模型和舰队</label></>}
     {confirmButton(submit?(active==='review'?'另存为新版本':'提交复核'):'确认退回',()=>save(submit&&active==='review'?'alternative':modal,{text,task:selected,private:sensitive},()=>{delete memory.edits[key]}),!text.trim())}
    </>)
   }
   if(modal==='compare'){
    const column=(num,set)=><div><select value={num} aria-label="对照版本" onChange={e=>set(+e.target.value)}>{task.results.map((r,i)=><option key={i} value={i+1}>V{i+1} · {r.source}</option>)}</select><Text>{task.results[num-1]?.private?'私密成果已隐藏，请返回原分工核对。':task.results[num-1]?.text}</Text>
     {!task.results[num-1]?.private&&task.results[num-1]?.feedback&&<p className="ah-notice">退回意见 · {task.results[num-1].feedback}</p>}</div>
    return wrap('版本比较',<><h3>{task.title}</h3><div className="ah-pair ah-comparison">{column(previous,compare)}{column(ver,version)}</div>
     {task.adopted||readonly?<B onClick={close}>关闭</B>:<div className="ah-end"><B onClick={()=>{version(previous);confirm('accept')}}>采用左侧 V{previous}</B><B kind="primary" id="accept" onClick={()=>confirm('accept')}>采用右侧 V{ver}</B></div>}</>,true)
   }
   if(modal==='accept'||modal==='handover'){
    const adopting=modal==='accept'
    return wrap(adopting?'确认采用 V'+ver:'交接成果',<>
     <Text>{adopting?result?.text:adopted(task).text}</Text>
     {adopting&&<p className="ah-muted">采用后锁定该版本，保留其余版本以便比较。</p>}
     {!!recipients.length&&<><h4>交接给下游</h4>{recipients.map(x=><label key={x.id} className="ah-check"><input type="checkbox" checked={to.includes(x.id)} onChange={()=>route(toggle(to,x.id))}/>{x.role} · {x.title}</label>)}
      <label>交接期限（可选）<input type="date" value={due} onChange={e=>deadline(e.target.value)}/></label></>}
     {confirmButton(adopting?to.length?'采用并交接':'确认采用':'确认交接',()=>save(modal,{task:selected,targets:to,deadline:due,version:ver}),!adopting&&!to.length)}
    </>)
   }
   if(modal==='model')return wrap('调用本机模型',info.chosen?<><h3>{info.model}</h3><small>{info.endpoint} · {info.protocol}</small>
    {noteOption}<Text>{info.prompt}</Text><small>仅向上方本机地址提交所示内容。生成后进入待复核。</small>
    {busy==='infer'?<div role="status" className="ah-line">正在生成…<B onClick={stop}>取消生成</B></div>:info.token?<B id="infer" kind="primary" disabled={!!busy} onClick={infer}>确认生成</B>:<B onClick={()=>ask('model',withNotes)}>重新预览</B>}</>:<>
     <p>请在工具台探测并选择本机模型，随后回到协作中心继续。也可以先手填成果。</p><B id="setup" kind="primary" onClick={setup}>前往本机模型</B></>)
   if(modal==='preview')return wrap('送往工作室预览',<>
    <p>{info.goal}</p>
    {noteOption}
    <div className="ah-list">{info.rows.map(r=><section key={r.id}><h3>{r.title}</h3><small>{engines[r.engine]} · {r.dependsOn.length?'等待 '+r.dependsOn.map(d=>room.tasks.find(x=>x.id===d).title).join('、'):'可独立开始'}</small><Text>{r.prompt}</Text></section>)}</div>
    <p className="ah-notice">{draft?'当前草稿将被替换，可在返回草稿后撤销。':''}只带入上述分工。复核并确认后才会交给舰队，执行结果需手动带回。</p>
    <B id="transfer" kind="primary" disabled={disabled||!!busy} onClick={()=>perform('transfer',async()=>{
     const checked=await request('preview',{notes:withNotes})
     transfer(checked)
    })}>确认并预览分工</B></>,true)
  }
  const listRooms=()=>{show(room?.archived?'archived':'active');search('');open('rooms');error('')}
  const create=(p)=>save(source?'clone':'create',{...p,...(source?{id:source.id,rev:source.rev}:{})},r=>{setPage('jobs');choose(r.tasks[0],false)})
  const freshView=fresh||!room
  const reviewing=room?.tasks.filter(t=>t.results.length).sort((a,b)=>Number(!!a.adopted)-Number(!!b.adopted))
  return <main className="ah-main" aria-label="协作中心">
   <Toolbar className="ah-head">
    <span className="ah-breadcrumb" title={repo||'未绑定工作区'}>{space}</span><I n="forward"/>
    <B kind="plain" id="rooms" n="room" onClick={listRooms}>{freshView?'协作中心':title}<I n="down"/></B>
    <B n="plus" title="新建房间" id="new" onClick={()=>{newRoom(true);clone(null);error('')}}/>
    <span className="ah-spacer"/>
    {!freshView&&<>
     {!readonly&&<B id={room.saved?'saved':'save-template'} n="saved" kind="plain" aria-pressed={room.saved} onClick={()=>save('template',{saved:!room.saved})}>{room.saved?'已存模板':'存为模板'}</B>}
     <B id="clone" kind="plain" n="clone" onClick={()=>{clone(room);newRoom(true)}}>复用</B>
     {readonly?<B id="restore" n="loop" onClick={()=>save('archive',{archived:false})}>恢复</B>:<B id="archive" kind="plain" n="archive" onClick={()=>open('archive')}>归档</B>}
    </>}
    {back}<B id="theme" n={night?'sun':'moon'} title="切换主题" onClick={toggleTheme}/>
   </Toolbar>
   {!loaded?<div className="ah-empty">{msg||'正在读取项目…'}{msg&&<B onClick={init}>重试</B>}</div>:freshView?
    <Create key={source?.id||'new'} last={rooms[0]} onReuse={r=>selectRoom(r,true)} source={source} busy={!!busy} onCreate={create} cancel={room?()=>{newRoom(false);clone(null);error('')}:null} error={msg} draft={draft}/>:
    <div className="ah-room">
     <div className="ah-room-head"><Rain room/><div className="ah-title"><h1>{title}{readonly&&<small>已归档 · 只读</small>}</h1><p title={room.goal}>{room.goal}</p></div>
      {!readonly&&<B id="preview" n="send" kind="primary" disabled={disabled||!!busy||!room.tasks.some(t=>!t.adopted)} onClick={()=>ask('preview')}>预览分工</B>}
     </div>
     <div className="ah-tabs"><div className="ah-nav">{Object.entries(labels).map(([k,t])=><button key={k} {...test(k)} aria-pressed={page===k} onClick={()=>setPage(k)}>{t}{k==='reviews'&&room.tasks.some(t=>t.status==='review')&&<b>{room.tasks.filter(t=>t.status==='review').length}</b>}</button>)}</div>
      <span className="ah-spacer"/>
      {page==='jobs'&&<><div className="ah-segment"><B kind="plain" id="kanban" n="board" aria-pressed={!graph} onClick={()=>map(false)}>看板</B><B kind="plain" id="graph" n="hub" aria-pressed={graph} onClick={()=>map(true)}>依赖</B></div>
       {!readonly&&<B id="newtask" n="plus" onClick={()=>showTask('add')} disabled={room.tasks.length>=12}>新增角色</B>}</>}
     </div>
     {msg&&!modal&&<div role="alert" className="ah-error">{msg}{conflict&&<B onClick={refresh}>刷新</B>}<B n="close" title="隐藏提示" onClick={()=>error('')}/></div>}
     {page==='jobs'?<div className="ah-grid">
      <div className="ah-roles"><h3>角色 <small>{room.tasks.length}</small></h3>
       {room.tasks.map((t,i)=><button key={t.id} data-hub-role={t.id} className="ah-role" aria-pressed={selected===t.id} onClick={()=>choose(t)}>
        <Participant index={i}/><span><strong>{t.role}</strong><small>{t.title}</small></span><Tag value={stage(room,t)}/></button>)}
       {!room.tasks.length&&<p className="ah-muted">添加角色后可安排分工。</p>}
       <details><summary>协作记录</summary>{room.events.map((e,i)=><p key={i}><small>{date(e.at)}</small><br/>{e.task} {e.event}</p>)}</details>
      </div>
      <Columns key={room.id} onGraph={()=>map(true)} onTab={setPage} room={room} graph={graph} selected={selected} choose={choose} onAdd={()=>showTask('add')}/>
      {!narrow&&(detail||<div className="ah-empty">选择角色查看详情</div>)}
     </div>:page==='notes'?<div className="ah-flow">
      {!readonly&&<div className="ah-note-form">
       <textarea {...test('note')} value={note} maxLength={4000} placeholder="写下决定、引用或待确认事项…" aria-label="笔记内容" onChange={e=>compose(e.target.value)}/>
       <div className="ah-line"><select aria-label="关联角色" value={target} onChange={e=>mention(e.target.value)}><option value="">@ 全部角色</option>{room.tasks.map(t=><option key={t.id} value={t.id}>@ {t.role}</option>)}</select>
        <label className="ah-check"><input type="checkbox" checked={privateNote} onChange={e=>restrict(e.target.checked)}/>私密，不随提示发送</label>
        <span className="ah-spacer"/><B kind="primary" id="addnote" disabled={!note.trim()||!!busy} onClick={()=>save('note',{text:note,target,private:privateNote},()=>compose(''))}>添加笔记</B></div>
      </div>}
      {room.notes.map(n=><article key={n.id}><small>{date(n.at)}　@ {room.tasks.find(t=>t.id===n.target)?.role||'全部角色'} {n.private?' · 私密':''}</small><Text>{n.text}</Text></article>)}
      {!room.notes.length&&<p className="ah-muted">笔记仅保存在当前房间。调用前可选择带入共享笔记。</p>}
     </div>:<div className="ah-flow">{reviewing.length?reviewing.map(t=><article key={t.id}>
      <div className="ah-line"><Tag value={stage(room,t)}/><h3>{t.title}</h3><span className="ah-spacer"/>
       <B onClick={()=>{setPage('jobs');choose(t)}}>查看分工<I n="forward"/></B></div>
      <small>{t.role} · {t.adopted?'已采用 V'+t.adopted:'最新 V'+t.results.length} · {date((adopted(t)||t.results.at(-1)).at)}</small><Text>{(adopted(t)||t.results.at(-1)).private?'私密成果已隐藏，请返回原分工核对。':(adopted(t)||t.results.at(-1)).text}</Text>
     </article>):<div className="ah-empty"><I n="check"/>提交成果后，在这里比较和复核。</div>}</div>}
    </div>}
   {dialog()}
  </main>
 }
}
