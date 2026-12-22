'use strict'
const {kinds,engines,recommend,analyze,toFleet}=require('./plan')
const workflow=require('./workflow')
const tools=require('./Tools.jsx')
const icons={...tools.icons,...require('./art/icons'),grid:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v5H3zM14 15h7v5h-7z',ship:'M2 15l10-4 10 4-4 6M6 21l-4-6M6 13V6h12v7M12 11v8M9 6V3h6v3M2 21q3-2 5 0 2-2 5 0 3-2 5 0 2-2 5 0',undo:'M9 4L3 10l6 6M4 10h11a6 6 0 0 1 0 12',gear:'M11 2h2l1 3 3 1 3-1 1 3-2 2v4l2 2-1 3-3-1-3 1-1 3h-2l-1-3-3-1-3 1-1-3 2-2v-4L3 8l1-3 3 1 3-1zM8 12a4 4 0 1 0 8 0 4 4 0 0 0-8 0',check:'m5 12 5 5 10-11',coins:'M4 7a8 4 0 1 1 16 0 8 4 0 1 1-16 0m0 0v10a8 4 0 0 0 16 0V7M4 12a8 4 0 0 0 16 0',stop:'M5 5h14v14H5z'}
const seeds=[
 ['video','film','短片脚本','开场、分镜与旁白','围绕江南的雨，写一支 60 秒短片脚本。给出前 3 秒的开场、六个分镜、旁白和收尾。'],
 ['dev','code','研发交付','功能实现与测试','为桌面端新增会话搜索与标签筛选。给出接口、实现、边界测试与验收清单。'],
 ['research','search','选题调研','对比资料与观点','调研城市声音如何影响短视频叙事。对比三种拍摄方法，附可查证的来源和反例。'],
 ['fix','pulse','故障排查','复现、定位与修复','排查导出大文件时界面卡顿的问题。整理复现步骤，定位原因并给出回归测试。']
]
const effort={off:'关闭',medium:'均衡',high:'深入',xhigh:'极深'}
const budgets={32:'32K',128:'128K',256:'256K',1000:'1M'}
const route=[['pen','草稿'],['split','分工'],['eye','复核'],['shield','审批'],['flag','执行']]
const composing=e=>e.nativeEvent?.isComposing||e.isComposing||e.keyCode===229
const tid=id=>({'data-testid':id})
const read=(key,fallback)=>{try{return localStorage.getItem('patter63.'+key)||fallback}catch{return fallback}}
const persist=(key,value)=>{try{localStorage.setItem('patter63.'+key,value)}catch{}}
exports.read=read
exports.persist=persist
exports.createStudio=function(React){
 const {useState,useEffect,useLayoutEffect,useRef}=React
 function Icon({n}){return <i data-icon={n}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[n]}/></svg></i>}
 const Landscape=React.memo(function Landscape(){
  return <div className="scene" aria-hidden="true"><img className="lake sunlit" alt="" src="./assets/lake-day.svg"/><img className="lake moonlit" alt="" src="./assets/lake-night.svg"/></div>
 })
 function Rail({step,back}){
  return <ol className="rail" aria-label="任务进度">{route.map(([n,label],i)=>{
   const content=<><Icon n={n}/>{label}</>
   return <li key={n} aria-current={i===step?'step':undefined} className={i<step?'done':''}>{i<step&&back?<button onClick={()=>back(i)}>{content}</button>:content}</li>
  })}</ol>
 }
 function Sheet({name,title,close,children}){
  const ref=useRef()
  useLayoutEffect(()=>{
   const el=ref.current,before=document.activeElement
   el.showModal()
   // Saving temporarily disables the focused action. Handle Escape even when
   // Chromium moves focus outside the dialog during that time.
   const escape=e=>{
    if(e.key!=='Escape'||composing(e)||!el.open||document.querySelector('.p6-approval-drawer'))return
    e.preventDefault();e.stopPropagation();close()
   }
   window.addEventListener('keydown',escape,true)
   el.querySelector('input[type=search],button[aria-pressed=true],.ps-option')?.focus()
   return ()=>{window.removeEventListener('keydown',escape,true);el.close();if(before?.isConnected)before.focus({preventScroll:true})}
  },[name])
  return <dialog ref={ref} className={name==="tools"?"ps-sheet ps-tools":"ps-sheet"} id="panel" {...tid('sheet-'+name)} aria-labelledby="ps-sheet-title" onKeyDown={e=>{if(e.key==="Escape"&&!composing(e)){e.preventDefault();e.stopPropagation();close()}}} onCancel={e=>{e.preventDefault();close()}}
   onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()}}}>
    {name!=="tools"&&<div className="heading"><h2 id="ps-sheet-title">{title}</h2><button className="ps-icon" aria-label="关闭" onClick={close}><Icon n="close"/></button></div>}
    <div id="body">{children}</div>
  </dialog>
 }
 function Frame({children,night,step,tools,side,back,extra={}}){
  return <div {...tid('studio')} {...extra} className={'ps '+(night?'night':'day')} data-step={step}>
   <header><div className="brand"><Icon n="rain"/>Patter<span>淅语</span></div>{tools}</header>
   <aside aria-label="常用工具">{side}</aside>
   <main id="ps-main" tabIndex="-1"><Rail step={step} back={back}/>{children}</main>
  </div>
 }
 const Tools=tools.createTools(React,Icon)
 const DeskView=require('./Desk.jsx').createDeskView(React,Icon)
 function Studio(p){
  const {draft,setDraft,repo,session,channel,disabled,plan,setPlan,stage,setStage,night,toggleTheme}=p
  const [sheet,setSheet]=useState('')
  const [query,setQuery]=useState(''),[index,setIndex]=useState(0)
  const [sample,setSample]=useState(''),[insert,setInsert]=useState(null)
  const field=useRef(null),focusNext=useRef(false),selection=useRef(null)
  const goal=draft.trim()
  const editing=stage==='plan'&&plan&&plan.goal===goal&&plan.session===session&&plan.repo===repo
  const current=editing?1:0
  const close=()=>setSheet('')
  const show=which=>{setQuery('');setIndex(0);setSheet(which)}
  const newTask=()=>{close();p.newTask();setNotes({});setDraft('');setPlan(null);setInsert(null);setStage('compose')}
  const goBack=()=>{focusNext.current=true;setStage('compose')}
  const [tab,setTab]=useState('library')
  const [tool,setTool]=useState(()=>Number(read('tool',0)))
  const cache=useRef({})
  useEffect(()=>{cache.current={}},[repo,session])
  const selectTool=n=>{setTool(n);persist('tool',String(n))}
  const openTool=n=>{if(n!=null)selectTool(n);selection.current=null;show('tools')}
  const toolInsert=t=>{
   if(disabled||editing||!field.current)return
   selection.current=[draft.length,draft.length]
   add((draft&& !draft.endsWith('\n')?'\n':'')+t,'工具台')
  }
  // Unsubmitted notes stay in this window, separately per scope.
  const [receipt,receiptState]=useState(null)
  useEffect(()=>{
   if(!p.ready||editing)return
   let disposed=false
   window.patter.studioDesk({domain:'review',action:'peek'}).then(r=>{
    if(!disposed&&r.ok)receiptState(r.data.pending?r.data.id:null)
   }).catch(()=>{})
   return ()=>{disposed=true}
  },[p.ready,editing])
  const acknowledge=async()=>{
   const r=await window.patter.studioDesk({domain:'review',action:'finish',id:receipt}).catch(()=>null)
   if(r?.ok)receiptState(null)
  }
  const [notes,setNotes]=useState({})
  const showDesk=(initial=editing?'flows':'library')=>{setTab(initial);show('desk')}
  const restore=r=>{
   const next=workflow.changeKind(workflow.start(r.goal,repo,session),r.kind)
   setStage('plan');setPlan({...next,rows:r.rows,selected:r.rows.find(item=>item.enabled)?.id||r.rows[0].id})
   setDraft(r.goal);setInsert(null);close()
  }
  const openPlan=()=>{
   if(!goal||disabled)return
   if(!plan||plan.goal!==goal||plan.repo!==repo||plan.session!==session)setPlan(workflow.start(goal,repo,session))
   setStage('plan');close()
  }
  useLayoutEffect(()=>{
   if(!editing&&focusNext.current){field.current?.focus({preventScroll:true});focusNext.current=false}
  },[editing])
  useEffect(()=>{
   const keys=e=>{
    if(e.defaultPrevented||e.isComposing||document.querySelector('dialog[open],.p6-modal-backdrop,#p6-channel-popover,.p6-approval-drawer'))return
    if(e.key==='Escape'&&editing){e.preventDefault();goBack()}
    if(!editing&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();show('command')}
   }
   window.addEventListener('keydown',keys,true)
   return ()=>window.removeEventListener('keydown',keys,true)
  },[editing])
  const change=value=>{setDraft(value);setInsert(null);if(plan&&value.trim()!==plan.goal)setPlan(null)}
  function add(text,source=''){
   if(disabled)return
   const el=field.current
   const [a,b]=selection.current||[el.selectionStart,el.selectionEnd]
   const next=draft.slice(0,a)+text+draft.slice(b)
   setInsert({original:draft,next,a,b,source,prior:plan});setDraft(next);setPlan(null);setSample('');close()
   requestAnimationFrame(()=>{el.focus();el.setSelectionRange(a+text.length,a+text.length);selection.current=null})
  }
  function undoSeed(){
   if(!insert||draft!==insert.next)return
   const {original,a,b}=insert
   change(original)
   if(insert.prior?.session===session&&insert.prior?.repo===repo)setPlan(insert.prior)
   requestAnimationFrame(()=>{field.current.focus();field.current.setSelectionRange(a,b)})
  }
  const action=(n,label,fn,keys)=>({n,label,fn,keys})
  const commands=sheet!=='command'?[]:[
   action('shelf','从模板起稿',()=>show('templates')),action('tune','推理与上下文',()=>show('settings')),
   action('shelf','资料库 · 搜索记忆',()=>showDesk('library')),action('split','打开工作流',()=>showDesk('flows')),action('pulse','本地验证室',()=>showDesk('lab')),
   action('folder','选择工作区',p.pick),action('inbox','会话记录',p.history),action('ship','舰队与工作树',()=>p.navigate('ops')),
   action('grid','项目看板',()=>p.navigate('kanban')),action('coins','司库与额度',()=>p.navigate('treasury')),
   action('group','智能体与技能',()=>p.navigate('skills')),action('gear','应用设置',()=>p.navigate('ops',true)),
   action('rain','切回驾驶舱',p.legacy),action('help','键盘与帮助',()=>show('help')),
   action('box','工具台 · 总览',()=>openTool(0)),...tools.items.map(item=>action(item[2],'工具台 · '+item[1],()=>openTool(item[0]),item))
  ].filter(c=>c.label.toLowerCase().includes(query.trim().toLowerCase())||Array.isArray(c.keys)&&tools.matches(c.keys,query))
  const run=c=>{if(c){close();c.fn()}}
  const titles={tools:'工具台',desk:'资料与工具',command:'快速操作',templates:'从模板起稿',settings:'运行参数',help:'使用工作室',new:'新建会话'}
  const quick=(k,n,title,fn,attrs={})=><button key={k} {...tid('studio-'+k)} {...attrs} onClick={fn}><Icon n={n}/>{title}</button>
  const topicButtons=seeds.map(([k,n,t,s,text])=><button key={k} data-seed={k==='research'?'compare':k==='video'?'script':k} {...tid('seed-'+k)}
    disabled={disabled} title={text} onClick={()=>add(text)} onMouseEnter={()=>setSample(text)} onMouseLeave={()=>setSample('')}
    onFocus={()=>setSample(text)} onBlur={()=>setSample('')}><Icon n={n}/><strong>{t}</strong><small>{s}</small></button>)
  const settings=<><label>思考深度</label><div id="depth">{Object.entries(effort).map(([key,t])=><button key={key} {...tid('effort-'+key)} aria-pressed={key===p.effort} onClick={()=>p.setEffort(key)}>{t}</button>)}</div>
    <label>上下文窗口</label><div id="capacity">{Object.entries(budgets).map(([key,t])=><button key={key} {...tid('budget-'+key)} aria-pressed={Number(key)===p.budget} onClick={()=>p.setBudget(Number(key))}>{t}</button>)}</div>
    <p>实际支持的档位取决于当前模型。本地规划不占用额度。</p></>
  return <Frame step={current} night={night} back={goBack}
   tools={<>
    <button id="folder" disabled={disabled||!!editing} onClick={p.pick} title={repo||'选择工作区'}><Icon n="folder"/><span id="folderName">{repo?repo.split(/[\\/]/).filter(Boolean).at(-1):'选择工作区'}</span><Icon n="down"/></button>
    <div className="spacer"/>
    {!editing&&<button className="ps-search" {...tid('studio-command')} onClick={()=>show('command')}><Icon n="search"/>快速操作 <kbd>Ctrl K</kbd></button>}
    <button className="ps-ready" data-ready={p.ready?'yes':'no'} onClick={p.approvals} title="查看待处理审批"><Icon n="shield"/>{p.pending?'待审批 '+p.pending:'审批'}</button>
    {quick('agents','group','智能体',()=>p.navigate('skills'),{id:'agents'})}
    {quick('theme',night?'sun':'moon','',toggleTheme,{title:night?'切换浅色':'切换深色','aria-label':'切换主题',className:'ps-icon'})}
   </>}
   side={<>
    {quick('new','plus','新建',()=>draft?show('new'):newTask(),{id:'blank',disabled})}
    {quick('history','inbox','会话',p.history)}
    {!editing&&quick('templates','shelf','模板',()=>show('templates'),{id:'library'})}
    {quick('desk','shelf','资料库',()=>showDesk(),{title:'记忆、已保存的工作流与验证室'})}
    {!editing&&quick('tools','box','工具台',()=>openTool(),{title:'语音、本地模型、工作区与协作工具'})}
    {quick('fleet','ship','舰队',()=>p.navigate('ops'))}
    {quick('board','grid','看板',()=>p.navigate('kanban'))}
    <div className="spacer"/>
    {quick('classic','rain','驾驶舱',p.legacy,{title:'切回天青驾驶舱 · 保留草稿'})}
    {quick('config','gear','设置',()=>p.navigate('ops',true))}
    {quick('help','help','帮助',()=>show('help'))}
   </>}>
   {editing?<Planner {...{plan,setPlan,goBack,disabled,showDesk}} transfer={p.transfer}/>:<section id="compose">
    {receipt&&<div className="ds-recovery" {...tid('review-recovery')} role="alert">
     <Icon n="shield"/><div><strong>上次舰队任务中断，请核对进度</strong>
      <p>工作室没有自动重新派发。请先查看舰队进度，避免重复提交。</p></div>
     <div className="spacer"/><button onClick={()=>p.navigate('ops')}>查看舰队<Icon n="arrow"/></button>
     <button {...tid('ack-recovery')} onClick={acknowledge}>已核对</button>
    </div>}
    <div className="hero"><div><h1>今天想完成什么？</h1><p>先看看分工，再决定是否交给舰队。</p></div><Landscape/></div>
    <section className="paper">
     <textarea id="goal" ref={field} className="p6-composer-textarea" aria-label="任务目标" rows={3} spellCheck={false}
      placeholder="写下任务目标或粘贴一段素材…" value={draft} onChange={e=>change(e.target.value)}
      onKeyDown={e=>{
       if(composing(e))return
       if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();openPlan()}
       else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&insert?.next===draft){e.preventDefault();undoSeed()}
      }}/>
     <div className="tools">
      <button id="channel" {...tid('pt-channel-selector')} aria-expanded={p.expanded} aria-haspopup="dialog" title={p.source}
       disabled={disabled} onClick={e=>p.toggleChannel(e.currentTarget)}><Icon n="chip"/><span>{channel.local?channel.source:channel.siteName||'选择通道'}</span><Icon n="down"/></button>
      <button id="context" {...tid('studio-settings')} disabled={disabled} onClick={()=>show('settings')}><Icon n="tune"/><span>{effort[p.effort]||'默认'} · {budgets[p.budget]||p.budget+'K'}</span></button>
      <div className="spacer"/>
      {p.streaming?<button className="ps-danger" onClick={p.abort}><Icon n="stop"/>中止</button>:
       <button id="direct" {...tid('pt-composer-send')} disabled={!goal||disabled} onClick={p.send} title="直接使用当前通道发送，可能产生费用">直接派发</button>}
      <button id="plan" className="primary" {...tid('pt-home-plan')} disabled={!goal||disabled} onClick={openPlan}>先规划<Icon n="arrow"/></button>
     </div>
    </section>
    <div className="meta"><span>{goal?'本地推荐 · '+kinds[recommend(goal)]+'　'+Array.from(draft).length+' 字':'本地规划不调用模型'}</span>
     {insert&&<button className="ps-revert" onClick={undoSeed}><Icon n="undo"/>{insert.source?'已插入'+insert.source+' · 撤销':'撤销插入'}</button>}
     <span><kbd>Ctrl</kbd> + <kbd>Enter</kbd> 规划</span></div>
    {p.error&&<div role="alert" className="ps-error">{p.error}</div>}
    <div id="ideas">{topicButtons}</div><div id="sample">{sample}</div>
    </section>}
   {sheet&&<Sheet key={sheet} name={sheet} title={titles[sheet]} close={close}>
    {sheet==='tools'?<Tools initial={tool} select={selectTool} cache={cache} repo={repo} draft={draft} changeSkin={toggleTheme} night={night} close={close} getReply={p.getReply} insert={toolInsert} canInsert={!disabled&&!editing}/>:sheet==='desk'?<DeskView openTool={openTool} {...{repo,draft,plan,editing,disabled,restore,notes,setNotes}} initial={tab} insert={add}/>:sheet==='settings'?settings:sheet==='templates'?<div className="ps-picks">{topicButtons}<p>{sample||'插入到光标所在位置，按 Ctrl + Z 可以撤销。'}</p></div>:
    sheet==='new'?<><p>将清空当前草稿和临时分工，已经保存的会话会保留。</p><div className="ps-confirm"><button onClick={close}>继续编辑</button><button className="primary" onClick={newTask}>确认新建</button></div></>:
    sheet==='help'?<><p>Enter 换行，Ctrl + Enter 先规划，Ctrl + K 搜索操作。用 Tab 切换控件，Esc 返回上一层。</p><p>直接派发会使用当前通道。舰队需要已初始化的 Git 仓库，启动及工作树创建分别审批。</p><p>资料库保存记忆和工作流。打开工具台处理语音、本地推理、协作和快照，验证室可单独执行回归检查。<br/>版本 8.6.0-local.2 · 本机验收版<br/>数据保存在程序旁的 Preview-Data 文件夹。</p></>:
    <div className="ps-command"><input type="search" autoComplete="off" placeholder="搜索操作…" aria-label="搜索操作" {...tid('command-search')} value={query} onChange={e=>{setQuery(e.target.value);setIndex(0)}}
     onKeyDown={e=>{if(composing(e))return
      if(e.key==='Enter'){e.preventDefault();run(commands[index])}
      if((e.key==='ArrowDown'||e.key==='ArrowUp')&&commands.length){e.preventDefault();const next=(index+commands.length+(e.key==='ArrowDown'?1:-1))%commands.length;setIndex(next);e.currentTarget.parentNode.querySelectorAll('button')[next]?.scrollIntoView({block:'nearest'})}
     }}/>
     {commands.map((c,i)=><button key={c.label} className="ps-option" data-active={index===i} onClick={()=>run(c)}><Icon n={c.n}/>{c.label}</button>)}
     {!commands.length&&<p>没有匹配的操作</p>}</div>}
   </Sheet>}
  </Frame>
 }
 function Flow({rows,batches,error,selected,select}){
  const ref=useRef()
  const [paths,setPaths]=useState([])
  const layout=JSON.stringify([batches,rows.map(r=>[r.id,r.dependsOn,r.enabled]),!!error])
  useLayoutEffect(()=>{
   const flow=ref.current
   const draw=()=>{
    if(error){setPaths([]);return}
    const rect=flow.getBoundingClientRect()
    const nodes=new Map(Array.from(flow.querySelectorAll('[data-node]'),el=>[el.dataset.node,el.getBoundingClientRect()]))
    const lines=[]
    rows.filter(r=>r.enabled).forEach(r=>r.dependsOn.forEach(id=>{
     const a=nodes.get(id),b=nodes.get(r.id)
     if(!a||!b)return
     const x=a.left+a.width/2-rect.left,y=a.bottom-rect.top,u=b.left+b.width/2-rect.left,v=b.top-rect.top,m=(y+v)/2
     // Route a long edge along the side of intermediate rows.
     const cross=batches.findIndex(group=>group.includes(r.id))-batches.findIndex(group=>group.includes(id))>1
     const d=cross?'M'+x+','+y+' q0 11 11 11 H'+(rect.width-2)+' V'+(v-12)+' H'+(u+10)+' Q'+u+' '+(v-12)+' '+u+' '+v:
        'M'+x+','+y+' C'+x+' '+m+' '+u+' '+m+' '+u+' '+v
     lines.push({d,from:id,to:r.id})
    }))
    setPaths(lines)
   }
   draw()
   const obs=new ResizeObserver(draw)
   obs.observe(flow)
   flow.querySelectorAll('.node').forEach(n=>obs.observe(n))
   return ()=>obs.disconnect()
  },[layout])
  const inactive=rows.filter(r=>!r.enabled).map(r=>r.id)
  const groups=error?[rows.map(r=>r.id)]:inactive.length?[...batches,inactive]:batches
  return <div id="flow" ref={ref}>
   <svg id="map" aria-hidden="true">{paths.map(({from,to,d})=><path key={from+'-'+to} d={d} opacity={selected===from||selected===to?1:0.55}/>)}</svg>
   <div id="batches" className={error?'invalid':''}>{groups.map((ids,i)=><div className="batch" key={ids.join('-')} data-batch={i+1}>
    <span>{error?'待调整':ids===inactive?'已停用':<>第 {i+1} 批{ids.length>1&&<em>可并行</em>}</>}</span>
    <div>{ids.map(id=>{
     const r=rows.find(t=>t.id===id)
     return <button key={id} className="node" data-node={id} {...tid('pt-plan-node-'+id)} title={r.title}
      aria-pressed={selected===id} onClick={()=>select(id)}><strong>{r.title.trim()||'未命名'}</strong><small>{r.enabled?engines[r.engine]:'已停用 · 点击恢复设置'}</small></button>
    })}</div>
   </div>)}</div>
  </div>
 }
 function Engine({row,update,locked=false}){
  return <label>执行端<select {...tid('pt-plan-engine')} disabled={locked} value={row.engine} onChange={e=>update(e.target.value)}>
   {Object.entries(engines).map(([key,value])=><option value={key} key={key}>{value}</option>)}</select></label>
 }
 function Planner({plan,setPlan,goBack,disabled,transfer,showDesk}){
  const {rows,kind,goal,selected,stack}=plan
  const {error,count,batches}=analyze(rows,goal)
  const row=rows.find(r=>r.id===selected)
  const edit=patch=>{const now=Date.now();setPlan(s=>workflow.edit(s,selected,patch,now))}
  const ref=useRef()
  useLayoutEffect(()=>{ref.current.focus({preventScroll:true})},[])
  const downstream=rows.filter(r=>r.enabled&&r.dependsOn.includes(selected)).map(r=>r.title.trim()).join('、')
  return <section ref={ref} id="planning" tabIndex={-1} aria-label="任务分工" {...tid('pt-plan-dialog')}>
   <div className="heading titlebar"><h2>安排分工</h2><button id="summary" title={goal} onClick={goBack}>{goal}</button><div className="spacer"/>
    <div id="kinds" role="group" aria-label="方案模板">{Object.entries(kinds).map(([key,name])=>
     <button key={key} {...tid('pt-plan-kind-'+key)} aria-pressed={key===kind} onClick={()=>setPlan(s=>workflow.changeKind(s,key))}>{name}</button>)}</div>
   </div>
   <div className="work">
    <section className="graph"><div className="heading"><strong>依赖关系</strong><div className="spacer"/>
     <button className="ds-open" {...tid('open-flows')} onClick={()=>showDesk('flows')}><Icon n="split"/>工作流</button>
     <button id="undo" {...tid('pt-plan-undo')} disabled={!stack.length} onClick={()=>setPlan(workflow.undo)}><Icon n="undo"/>撤销</button>
    </div>
     <Flow {...{rows,batches,error,selected}} select={id=>setPlan(s=>({...s,selected:id,last:null}))}/>
    </section>
    <section className="fields"><div className="heading"><strong>分工细节</strong><label><input type="checkbox" {...tid('pt-plan-enabled')} checked={row.enabled} onChange={e=>edit({enabled:e.target.checked})}/>启用此项</label></div>
     <div className="pair"><label>任务名称<input type="text" value={row.title} {...tid('pt-plan-title')} onChange={e=>edit({title:e.target.value})}/></label>
      <Engine row={row} update={engine=>edit({engine})}/></div>
     <label>任务说明<textarea rows={4} {...tid('pt-plan-prompt')} value={row.prompt} onChange={e=>edit({prompt:e.target.value})}/></label>
     <span>等待以下任务完成</span><div id="needs">{rows.filter(r=>r!==row).map(r=>
      <label key={r.id} title={r.title}><input {...tid('pt-plan-dep-'+r.id)} type="checkbox" checked={row.dependsOn.includes(r.id)}
       onChange={e=>edit({dependsOn:e.target.checked?[...row.dependsOn,r.id]:row.dependsOn.filter(id=>id!==r.id)})}/><span>{r.title||'未命名'}{!r.enabled?'（已停用）':''}</span></label>)}</div>
     <p id="impact">{!row.enabled?'此项不会提交给舰队。':downstream?'完成后可继续「'+downstream+'」。':'完成后没有任务等待此项。'}</p>
    </section>
   </div>
   <div className="actions"><button onClick={goBack} {...tid('pt-plan-back')}>返回草稿</button>
    <span role="status" className={error?'invalid':''}>{error||count+' 项任务 · 最早分 '+batches.length+' 批启动 · 尚未派发'}</span>
    <button className="primary" {...tid('pt-plan-transfer')} disabled={disabled||!!error} onClick={()=>transfer(toFleet(rows,goal))}>复核计划<Icon n="arrow"/></button>
   </div>
  </section>
 }
function Review(p){
  const {rows,busy,blockReason,errText,goal}=p
  const {batches}=analyze(rows.map(r=>({...r,enabled:true,id:r.uid})))
  const layout=batches.length?batches:[rows.map(r=>r.uid)]
  const all=(engine,label,agent)=>agent?.installed&&agent.enabled!==false&&
   <button disabled={busy} onClick={()=>rows.forEach(r=>p.changeEngine(r,engine))}>全用 {label}</button>
  const revise=()=>p.back(1)
  const keys=e=>{
   if(e.key==='Escape'&&!busy&&!composing(e)&&!document.querySelector('.p6-approval-drawer')){
    e.stopPropagation();e.preventDefault();revise()
   }else p.reviewKeys(e)
  }
  return <Frame night={p.night} step={busy?3:2} back={busy?null:p.back}
   tools={<><div className="spacer"/><button className="ps-icon" title="切换主题" aria-label="切换主题" onClick={p.theme}><Icon n={p.night?'sun':'moon'}/></button></>}
   side={<button disabled={busy} onClick={revise}><Icon n="split"/>分工</button>}>
   <section id="review" className="ps-review" {...tid('p6-fleet-launch-modal')} ref={p.modalRef} onKeyDown={keys} tabIndex={-1} aria-label="复核计划">
    <div className="heading titlebar"><h2>复核计划</h2><div className="status"><Icon n="shield"/>{busy?'等待审批':'尚未启动'}</div></div>
    <div className="work">
     <section className="sheet"><h3 id="objective">{goal}</h3>
      <div className="recap">{rows.length} 项任务 · {layout.length} 批 · 最多 3 项并行　展开可调整执行端与模型</div>
      <div id="receipt">{layout.map((group,i)=><section key={i}><div>第 {i+1} 批{group.length>1&&<small>可并行</small>}</div>
       <div>{group.map(id=>{
        const r=rows.find(row=>row.uid===id),options=p.choices(r)
        const current=options.find(o=>o.id===r.channelId)
        return <details key={r.uid}>
         <summary><strong>{r.title}</strong><span title={current?.label}>{engines[r.engine]}</span></summary>
         <p>{r.prompt}</p>
         {r.dependsOn.length>0&&<p>前置任务　{r.dependsOn.map(d=>rows.find(item=>item.uid===d)?.title).join('、')}</p>}
         <div className="pair">
          <Engine row={r} locked={busy} update={engine=>p.changeEngine(r,engine)}/>
          <label>通道与模型<select disabled={busy||!options.length} value={r.channelId} onChange={e=>p.choose(r,options.find(o=>o.id===e.target.value))}>
           {!current&&<option value={r.channelId} disabled>{options.length?'重新选择':'无可用通道'}</option>}
           {options.map(o=><option value={o.id} key={o.id}>{o.label}</option>)}
          </select></label>
         </div>
        </details>
       })}</div></section>)}</div>
     </section>
     <section className="scope">
      <div className="heading"><strong>执行范围</strong><button onClick={p.pickRepo} disabled={busy}><Icon n="folder"/>选择 Git 仓库</button></div>
      <input type="text" disabled={busy} aria-label="本地仓库路径" placeholder="选择 Git 仓库或粘贴本地路径…" value={p.repoRoot} onChange={e=>p.setRepoRoot(e.target.value)}/>
      <p>每项任务创建独立分支和工作树，完成后等待你检查，不自动合并。</p>
      <div className="ps-cli">{all('codex_cli','Codex',p.codex)}{all('claude_cli','Claude',p.claude)}</div>
      <label className="switch"><input id="share" type="checkbox" disabled={busy} checked={p.shareResults} onChange={e=>p.setShareResults(e.target.checked)}/>向后续任务交接成果</label>
      <p>{p.shareResults?'将前置任务的摘要与文件名发给下游执行端，可能涉及外部服务。':'只按依赖安排顺序，不传递摘要或文件名。'}</p>
      <div className="ps-terms"><Icon n="shield"/><p>启动和创建工作树都需要审批。执行端使用各自的配置和权限，运行可能产生费用。</p></div>
     </section>
    </div>
    <div className="actions"><button {...tid('studio-revise')} onClick={revise} disabled={busy}>返回分工</button>
     <span role="status" className={errText||blockReason?'invalid':''}>{busy?'请在审批面板中确认范围。':errText||blockReason||'已准备好，提交后请检查审批范围。'}</span>
     <button className="primary" disabled={busy||!!blockReason} {...tid('p6-confirm-launch-fleet')} onClick={p.submit}>{busy?'等待审批':'提交审批'}<Icon n="arrow"/></button>
    </div>
   </section>
  </Frame>
 }
 return {Studio,StudioReview:Review}
}
