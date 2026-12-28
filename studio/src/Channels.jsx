'use strict'
const {indexChannels,filterChannels,chunk}=require('./channel-model.cjs')
const {preselect}=require('./composer-model.cjs')
const {useShortcuts,createStar}=require('./Shortcuts.jsx')
let setupReturn=null
const {balance}=require('./handoff-model.cjs')
const pageSize=36
const tabs=[['all','全部'],['cloud','中转模型'],['local','本机智能体']]
const stamp=channel=>channel.local?'local:'+channel.agentId:'cloud:'+channel.model
const ime=e=>e.nativeEvent?.isComposing||e.keyCode===229
function localName(item){return item?.name||item?.source||'本机智能体'}
exports.createSurfaces=function createSurfaces(React,Icon){
 const {useState,useRef,useMemo,useLayoutEffect}=React
 const {Segmented}=require('./Desktop.jsx').kit(React)
 const Star=createStar(React)
 function Sheet({p,close,id,label,children,kind='picker',className=''}){
  const box=useRef(null)
  useLayoutEffect(()=>{
   const el=box.current,restore=p.anchor||document.activeElement
   el.showModal()
   el.querySelector('input[type=search]')?.focus({preventScroll:true})
   return ()=>{
    el.close()
    if(restore?.isConnected)restore.focus({preventScroll:true})
   }
  },[])
  return <dialog ref={box} id={id} aria-label={label} className={'br cx-dialog cx-'+kind+' '+className+(p.bridgeNight?' night':' day')}
   data-testid={kind==='picker'?'pt-channel-popover':'surface-history'} data-state="open"
   onMouseDown={e=>{
    if(e.target!==box.current)return
    const r=box.current.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()
   }}
   onKeyDown={e=>{
    if(e.key==='Escape'&&!ime(e)&&!e.defaultPrevented){e.stopPropagation();e.preventDefault();close()}
   }}
   onCancel={e=>{e.preventDefault();close()}}>
    {children}
  </dialog>
 }
 function Search({value,set,input,placeholder,keys,test}){
  return <div className="cx-search">
   <Icon n="search"/>
   <input type="search" data-testid={test} value={value} ref={input} onChange={e=>set(e.target.value)}
    onKeyDown={keys} aria-label={placeholder} placeholder={placeholder} autoComplete="off" spellCheck={false}/>
   {value&&<button aria-label="清空搜索" data-testid={test+'-clear'} onClick={()=>{set('');input.current?.focus()}}><Icon n="close"/></button>}
  </div>
 }
 function Page({size,total,page,turn}){
  const pages=Math.ceil(total/size)
  if(pages<=1)return null
  return <div className="cx-pages">
   <button disabled={!page} onClick={()=>turn(page-1)}>上一页</button>
   <span>{page+1} / {pages}</span>
   <button disabled={page>=pages-1} onClick={()=>turn(page+1)}>下一页</button>
  </div>
 }
 const BrandMark=require('./BrandMark.jsx')(React)
 function Category({entry,starred,selected,onSelect,index}){
  const local=entry.kind==='local',item=entry.rows[0].item
  const note=local?(item.installed?item.enabled===false?'已停用':entry.count?'本机直连':'已安装 · 仅管理':'未安装'):entry.rows.length+' 条通道'
  return <button type="button" role="option" className="cx-model" data-testid="channel-result" data-index={index} aria-selected={selected}
    id={'cx-item-'+index} onClick={onSelect} tabIndex={selected?0:-1}>
   <BrandMark name={entry.label} id={local?item.id:undefined} model={!local?item.model:undefined} state={entry.rows[0].state} size={24}/>
   <span className="cx-name"><b title={entry.label}>{entry.label}</b><small>{starred?'★　':''}{note}{!local&&entry.count>0?' · '+entry.count+' 可用':''}</small></span>
   <Icon n="small"/>
  </button>
 }
 function Routes({p,entry,relay,codex,onRelay,model,setModel,query,star,sort,toggleSort,onKey,resume}){
  const ordered=useMemo(()=>{
   const rows=entry?.rows||[]
   if(!sort)return rows
   const factor=r=>r.factor==='—'?Infinity:Number.parseFloat(r.factor)
   return rows.slice().sort((a,b)=>factor(a)-factor(b))
  },[entry,sort])
  const [num,setNum]=useState(0),scroll=useRef()
  const page=Math.min(num,Math.max(0,Math.ceil((entry?.rows.length||0)/pageSize)-1))
  useLayoutEffect(()=>{
   const i=resume?ordered.findIndex(r=>r.item.id===resume.id||(r.item.siteId===resume.site&&r.item.groupId===resume.group)):-1
   setNum(i<0?0:Math.floor(i/pageSize))
  },[entry?.id,query,sort,resume])
  useLayoutEffect(()=>{if(scroll.current)scroll.current.scrollTop=0},[entry?.id,query,page,sort])
  useLayoutEffect(()=>{
   if(!resume)return
   const b=scroll.current?.querySelector('[data-return="yes"] button:not(:disabled)')
   if(b){b.scrollIntoView({block:'nearest'});b.focus({preventScroll:true})}
  },[resume,page])
  if(!entry)return <div className="cx-placeholder"><Icon n="search"/><h3>没有匹配结果</h3><p>换个模型名、站点或分组试试。</p></div>
  if(entry.kind==='local'){
   const item=entry.rows[0].item, route=item.enabled===false?null:p.localRoute(item,model)
   const active=!!route&&p.selected.id===route.id
   return <div className="cx-local">
    <div className="cx-section"><span>本机智能体</span><i/>{item.installed?item.enabled===false?'已停用':'已安装':'未安装'}{item.version?' · '+item.version:''}</div>
    <div className="cx-line"><h3>{localName(item)}</h3>{star}</div>
    <div className="cx-description">{item.description||'点击管理智能体，查看本机安装状态和配置方式。'}</div>
    {route?.workerKind==='codex'&&item.installed&&<label>本机模型<input data-testid="channel-local-model" value={model} placeholder="gpt-6.3-astra" onChange={e=>setModel(e.target.value)}/></label>}
    <p>{item.installed&&item.enabled===false?'此智能体已停用，可在智能体目录中重新启用。':route&&!route.callable?route.hint:route?'本机启动 CLI，使用自身登录，可能联网及计费。若无法确认通道，将停止发送。':'此智能体仅支持安装与管理，尚未接入直接对话。'}</p>
    <div className="cx-actions">
      {route&&item.installed&&<button data-testid="channel-use-local" className="cx-main" disabled={!route.callable} onClick={()=>p.onChoose(route)}>{active?'继续使用':'切换到此智能体'}<Icon n="check"/></button>}
      <button data-testid="channel-local-manage" onClick={p.onManageAgents}>管理智能体<Icon n="small"/></button>
    </div>
   </div>
  }
  const byCodex=relay==='codex'&&codex?.installed
  return <>
   <div className="cx-options">
    <div className="cx-section"><span>中转模型</span><i/>{entry.rows.length} 条通道<i/>{entry.count?entry.count+' 条可用':entry.rows.every(r=>r.state==='key')?'配置密钥后可用':'暂无可用通道'}</div>
    <div className="cx-line"><h3 title={entry.label}>{entry.label}</h3>{star}
    {codex?.installed&&<label className="cx-exec">执行端
      <select data-testid="channel-executor" value={byCodex?'codex':'api'} onChange={e=>onRelay(e.target.value)}>
       <option value="api">内置智能体</option><option value="codex">Codex · 中转 API</option>
      </select>
    </label>}</div>
   </div>
   <div className="cx-route-grid cx-colhead"><span>站点和分组</span><button type="button" className="pz-factor" title={sort?'恢复就绪优先':'按倍率从小到大排序'} data-testid="channel-factor" aria-pressed={sort} onClick={toggleSort}>倍率 {sort?'↑':'↕'}</button><span>状态</span><span>操作</span></div>
   <section ref={scroll} className="cx-routes" aria-label="可选分组">
    {chunk(ordered,page,pageSize).map(r=>{
     const channel=byCodex?p.codexRoute(r.item,codex):r.item
     const missing=r.state==='key',blocked=r.state==='blocked'
     const chosen=p.selected.id===channel.id&&(!p.selected.previewOnly||missing)
     return <div className="cx-route-grid cx-route" key={channel.id} data-return={resume&&(resume.id===r.item.id||(resume.site===r.item.siteId&&resume.group===r.item.groupId))?'yes':undefined} data-current={chosen} data-testid="channel-route">
      <div className="cx-name">
       <strong title={channel.siteName+' · '+r.group}>{channel.siteName} <span>{r.group}</span></strong>
       <small title={[channel.protocol,channel.hint].filter(Boolean).join(' · ')}>{[channel.protocol?.replace(' · 待确认',''),balance(p.data.sites?.find(s=>s.id===channel.siteId))].filter(Boolean).join(' · ')||'协议待确认'}</small>
      </div>
      <span className="cx-factor" title={r.factor==='—'?'未返回倍率':r.factor}>{r.factor}</span>
      <span className="cx-status" data-state={r.state}>{missing?'待配密钥':blocked?'不可用':chosen?'当前':'就绪'}</span>
      {missing?<div className="cx-unconfigured">
       <button data-testid="channel-preview" title="仅在输入区预选模型和参数，配好密钥后需再次选择" disabled={chosen} onClick={()=>p.onChoose(preselect(channel))}>{chosen?'已选':'预选'}</button>
       <button className="cx-key" data-testid="channel-add-key" onClick={()=>onKey(r.item)}>配密钥</button>
      </div>:
       <button data-testid="channel-pick" className={!blocked&&!chosen?'cx-main':''} disabled={blocked||chosen} onClick={()=>p.onChoose(channel)}>{blocked?'暂停':chosen?'已选':'切换'}</button>}
     </div>
    })}
   </section>
   <Page size={pageSize} total={entry.rows.length} page={page} turn={setNum}/>
  </>
 }
 function Channels(p){
  const {selected,data}=p, current=stamp(selected)
  const [query,setQuery]=useState(''),[tab,setTab]=useState('all'),[ready,setReady]=useState(false)
  const [selectedId,setId]=useState(current)
  const [stars,toggle]=useShortcuts(React)
  const [onlyStar,setOnlyStar]=useState(false),[sort,sorted]=useState(false),[resume,returnTo]=useState(null)
  const [back,setBack]=useState(()=>setupReturn?.expires>Date.now()?setupReturn:null)
  const forget=()=>{setBack(null);setupReturn=null}
  const setup=item=>{
   setupReturn={query,tab,ready,onlyStar,sort,relay,selectedId:entry.id,id:item.id,site:item.siteId,group:item.groupId,expires:Date.now()+300000}
   p.onAddKey(item.siteId,item.groupId)
  }
  const restore=()=>{
   setQuery(back.query);setTab(back.tab);setReady(back.ready);setOnlyStar(back.onlyStar)
   sorted(back.sort);setRelay(back.relay);setId(back.selectedId);returnTo(back);forget()
  }
  const [relay,setRelay]=useState(!selected.local&&selected.workerKind==='codex'?'codex':'api')
  const [model,setModel]=useState(selected.model==='antigravity-local'?'gpt-6.3-astra':selected.model||'')
  const input=useRef(),list=useRef(),details=useRef()
  const codex=p.findAgent(data.agents.filter(a=>a.enabled!==false),'codex')
  const index=useMemo(()=>indexChannels(p.channels,data.agents,a=>p.localRoute(a,'')),[p.channels,data.agents])
  const rows=useMemo(()=>filterChannels(onlyStar?index.filter(x=>stars.has(x.id)):index,{query,tab,ready,current}),[index,query,tab,ready,current,onlyStar,stars])
  const active=Math.max(0,rows.findIndex(r=>r.id===selectedId)),page=Math.floor(active/pageSize)
  const entry=rows[active]
  const change=t=>{setId('');setQuery(t);returnTo(null);forget()}
  const reset=()=>{returnTo(null);forget();setOnlyStar(false);setId(current);setQuery('');setReady(false);setTab('all');input.current?.focus()}
  const seek=next=>{
   const target=rows[Math.max(0,Math.min(rows.length-1,next))]
   if(target)setId(target.id)
  }
  const keyboard=e=>{
   if(ime(e)||!rows.length)return
   if(['Home','End','PageUp','PageDown'].includes(e.key)&&list.current?.contains(e.target)){
    e.preventDefault();seek(e.key==='Home'?0:e.key==='End'?rows.length-1:active+(e.key==='PageUp'?-pageSize:pageSize))
   }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault()
    seek(active+(e.key==='ArrowUp'?-1:1))
   }else if(e.key==='Enter'&&!e.repeat){
    e.preventDefault()
    details.current?.querySelector('button:not(:disabled),input:not(:disabled),select')?.focus()
   }
  }
  useLayoutEffect(()=>{
   const target=list.current?.querySelector('[aria-selected=true]')
   target?.scrollIntoView({block:'nearest'})
   if(list.current?.contains(document.activeElement))target?.focus({preventScroll:true})
  },[active,tab,query,page,ready,onlyStar])
  const title=selected.local?selected.source:[selected.siteName,selected.groupName].filter(Boolean).join(' · ')
  return <Sheet p={p} close={p.onClose} id="p6-channel-popover" label="选择执行通道">
   <div className="cx-head"><h2>选择执行通道</h2><div className="cx-space"/>
    <button data-testid="channel-accounts" onClick={p.onTreasury}><Icon n="coins"/>司库</button>
    <button data-testid="channel-agents" onClick={p.onManageAgents}><Icon n="group"/>智能体</button>
    <button data-testid="channel-close" className="cx-cross" aria-label="关闭" onClick={p.onClose}><Icon n="close"/></button>
   </div>
   <div className="cx-controls">
    <Search value={query} set={change} input={input} keys={keyboard} placeholder="搜索模型、站点、分组或智能体" test="channel-search"/>
    <Segmented name="通道类型" className="cx-kind" options={tabs} value={tab} format={id=>'channel-tab-'+id}
     change={id=>{setTab(id);setId('');returnTo(null)}}/>
    <label className="cx-only"><input type="checkbox" checked={ready} data-testid="channel-ready" onChange={e=>{setReady(e.target.checked);setId('')}}/>仅可用</label>
   </div>
   <div className="cx-body">
    <div className="cx-index">
     <div className="cx-counter">结果 <span aria-live="polite">{rows.length}</span><div className="cx-space"/>
      <button data-testid="channel-favorites" aria-pressed={onlyStar} onClick={()=>{setOnlyStar(!onlyStar);setId('');returnTo(null)}}>★ 常用</button>
     </div>
     <div ref={list} role="listbox" aria-label="模型和智能体" aria-activedescendant={entry?'cx-item-'+active:undefined} className="cx-list" onKeyDown={keyboard}>
      {chunk(rows,page,pageSize).map((row,i)=><Category key={row.id} entry={row} starred={stars.has(row.id)} index={page*pageSize+i}
       selected={row===entry} onSelect={()=>setId(row.id)}/>)}
     </div>
     {!rows.length&&<button data-testid="channel-reset" onClick={reset}>重置搜索和筛选</button>}
     <Page size={pageSize} page={page} total={rows.length} turn={n=>seek(n*pageSize)}/>
    </div>
    <div className="cx-details" ref={details}>
     {!entry&&!data.sites.length&&tab==='cloud'?<div className="cx-placeholder"><Icon n="cloud"/><h3>还没有中转站</h3>
       <p>添加站点和密钥后，在这里选择模型与分组。</p>
       <button className="cx-main" onClick={p.onAddSite}>添加中转站</button></div>:
      <Routes p={p} entry={entry} sort={sort} toggleSort={()=>{sorted(!sort);returnTo(null)}} onKey={setup} resume={resume?.selectedId===entry?.id?resume:null}
       star={entry&&<Star active={stars.has(entry.id)} test="channel-star" label={entry.label} onClick={()=>toggle(entry.id)}/>} relay={relay} onRelay={setRelay} codex={codex} model={model} setModel={setModel} query={query}/>}
    </div>
   </div>
   <div className="cx-foot"><span>当前通道</span><strong title={p.source(selected)}>{title}　{selected.model}</strong>
    <div className="cx-space"/>{back?<button className="pz-back" data-testid="channel-resume" onClick={restore}>返回上次配置的分组 <Icon n="arrow"/></button>:<span className="cx-hint">↑ ↓ 浏览　Enter 详情　Esc 关闭</span>}
    <button data-testid="channel-add-site" onClick={p.onAddSite}><Icon n="plus"/>中转站</button>
   </div>
  </Sheet>
 }
 function History(p){
  const [query,setQuery]=useState(''),[confirm,setConfirm]=useState(null),[busy,saving]=useState(false)
  const [num,setNum]=useState(0),input=useRef(),list=useRef()
  const matches=useMemo(()=>{
   const terms=query.toLowerCase().trim().split(/\s+/)
   return p.conversations.filter(c=>{
    const text=[c.title,c.model,c.siteName,c.workspacePath].filter(Boolean).join(' ').toLowerCase()
    return terms.every(t=>text.includes(t))
   })
  },[query,p.conversations])
  const page=Math.min(num,Math.max(0,Math.ceil(matches.length/pageSize)-1))
  useLayoutEffect(()=>{if(list.current)list.current.scrollTop=0},[page,query])
  const cancel=()=>{if(!busy){setConfirm(null);input.current?.focus()}}
  const close=()=>{if(confirm)cancel();else p.onClose()}
  return <Sheet p={p} kind="history" className="p6-history-drawer" close={close} label="会话记录">
   <div className="cx-head"><h2>会话记录</h2><small>{matches.length}</small><div className="cx-space"/>
    <button disabled={busy||!!confirm} onClick={p.onNew}><Icon n="plus"/>新会话</button>
    <button aria-label="关闭" className="cx-cross" onClick={p.onClose} disabled={busy}><Icon n="close"/></button>
   </div>
   <div className="cx-controls"><Search value={query} set={s=>{setQuery(s);setNum(0);setConfirm(null)}} input={input} test="history-search" placeholder="搜索标题、模型或工作区"/></div>
   <div className="cx-log" ref={list}>
    {!matches.length&&<div className="cx-placeholder"><Icon n="history"/><h3>{query?'没有匹配的会话':'暂无会话'}</h3></div>}
    {chunk(matches,page,pageSize).map(c=>{
     const active=c.id===p.activeConvId,name=c.title==='新灵枢任务'?'新会话':c.title||'未命名会话'
     const meta=[c.model,p.effort(c.reasoningEffort||'xhigh'),p.budget(c.contextBudgetK||1000)].filter(Boolean).join(' · ')
     const time=p.time(c)
     return <div key={c.id} className="cx-record" data-active={active}>
      <button className="cx-name" disabled={busy} data-testid="history-open" onClick={()=>p.onSelect(c.id)}>
       <b title={name}>{name}</b><small title={meta}>{meta}</small>
      </button>
      {active?<span>当前</span>:time>0?<time>{new Date(time).toLocaleDateString('zh-CN',{month:'short',day:'numeric'})}</time>:null}
      <button className="cx-delete" data-testid="history-delete" disabled={busy} aria-label={'删除会话 '+name} onClick={()=>setConfirm(c)}><Icon n="trash"/></button>
     </div>
    })}
   </div>
   <Page page={page} size={pageSize} total={matches.length} turn={setNum}/>
   {confirm&&<section className="cx-confirm" role="alert" data-testid="history-confirm">
    <strong>确定删除「{confirm.title||'未命名会话'}」？</strong>
    <p>删除后将无法从会话记录恢复。</p>
    <div className="cx-actions">
     <button disabled={busy} onClick={cancel} autoFocus>取消</button>
     <button disabled={busy} className="cx-remove" onClick={async()=>{
      if(busy)return
      saving(true)
      try{await p.onDelete(confirm.id)}finally{saving(false);setConfirm(null);input.current?.focus()}
     }}>{busy?'正在删除':'确认删除'}</button>
    </div>
   </section>}
  </Sheet>
 }
 return {Channels,History}
}
