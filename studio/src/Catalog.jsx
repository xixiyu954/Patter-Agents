'use strict'
const {indexCatalog,filterCatalog,catalogPage,status}=require('./catalog-model.cjs')
const {useShortcuts,createStar}=require('./Shortcuts.jsx')
const refId=(sub,id)=>(sub==='agents'?'local:':'skill:')+id
const filters={agents:['all','enabled','disabled','missing'],skills:['all','enabled','disabled','blocked'],hub:['all','installed','missing']}
const ids=x=>({'data-testid':'catalog-'+x})
const ime=e=>e.nativeEvent?.isComposing||e.keyCode===229
exports.createCatalog=function(React,Icon){
 const {useState,useEffect,useMemo,useRef,useLayoutEffect}=React
 const Star=createStar(React)
 const BrandMark=require('./BrandMark.jsx')(React)
 function Logo({row,detail=false}){
  return <BrandMark id={row.id} name={row.label} size={detail?34:25} detail={detail} state={row.state}/>
 }
 function Status({state}){return <span className="bc-status" data-status={state}>{status[state]}</span>}
 function Details({row,p,stars,toggle}){
  const agent=p.sub==='agents',skill=p.sub==='skills'
  if(!row&&agent&&!p.agents.length&&p.agentScan)return <aside className="bc-details bc-no"><Icon n="chip"/><strong>本机智能体</strong><span>{p.agentScan==='pending'?'扫描期间可先使用已装技能。':'请检查安装路径，或重新扫描。'}</span></aside>
  if(!row)return <aside className="bc-details bc-no"><Icon n="search"/><strong>没有匹配项</strong><span>试试其他名称，或重置筛选条件。</span></aside>
  const {label,description,state,item,provider,info,tags,version}=row
  const fields=agent?[['提供方',provider],['版本',version],['运行方式',info],['网关',item.gatewayConnected?'已连接':'未连接']]:
    skill?[['来源',provider],['版本',version],['名称',item.name],['标签',tags.join(' · ')]]:
    [['仓库',provider],['分类',info],['技能路径',item.skillPath],['标签',tags.join(' · ')]]
  const action=agent?item.installed?(item.enabled?'停用智能体':'启用智能体'):'在终端安装':skill?state==='blocked'?'已阻止':item.enabled?'停用技能':'启用技能':item.installed?'重新安装':'安装技能'
  const act=()=>agent?p.configureAgent(item):skill?p.configureSkill({...item,id:row.id}):p.installHubItem(item)
  const canChat=agent&&item.installed&&item.enabled&&/codex|antigravity/i.test(item.id+' '+item.name)
  return <aside className="bc-details" {...ids('details')} aria-label="所选项目">
   <div className="bc-profile">{agent&&<Logo row={row} detail/>}<div><h2>{label}</h2><Status state={state}/></div>{(agent||skill)&&row.id&&<Star active={stars.has(refId(p.sub,row.id))} test="catalog-star" label={label} onClick={()=>toggle(refId(p.sub,row.id))}/>}</div>
   <p className="bc-copy">{description||'暂未提供说明。'}</p>
   <dl>{fields.filter(x=>x[1]).map(([field,value])=><div key={field}><dt>{field}</dt><dd>{value}</dd></div>)}</dl>
   {agent&&!item.installed&&<p className="bc-hint">{row.manifest?.installCommand?'将打开本机终端，请核对安装来源后操作。':row.manifest?.installDisplayText||'请从官方渠道安装，完成后重新扫描。'}</p>}
   {agent&&item.installed&&!canChat&&<p className="bc-hint">{!item.enabled?'启用后可按本机配置使用。':'该智能体支持本机管理，暂不支持从这里直接对话。'}</p>}
   {!agent&&!skill&&<p className="bc-hint">请先核对仓库和技能来源。安装会写入本机技能目录。</p>}
   {agent&&<details className="dt-credit"><summary>关于品牌标识</summary><p>图标仅用于识别兼容工具，名称与标识归相应权利人所有。OpenAI 标志归 OpenAI 所有，Google、Gemini 和 Antigravity 是 Google LLC 的商标。显示标识不代表获得背书或已连接服务。</p></details>}
   <div className="bc-actions">
    {canChat&&p.onSelectAgent&&<button className="bc-primary" disabled={p.busy} {...ids('choose')} onClick={()=>p.onSelectAgent(item)}><Icon n="inbox"/>用于对话</button>}
    <button className={state==='enabled'?'':'bc-primary'} {...ids('action')} disabled={p.busy||!row.id||state==='blocked'} onClick={act}>{action}</button>
   </div>
  </aside>
 }
 return function Catalog(p){
  const {sub,busy}=p,agent=sub==='agents',hub=sub==='hub'
  const [filter,setFilter]=useState('all'),[selected,select]=useState(''),[link,setLink]=useState(false)
  const [local,setLocal]=useState('')
  const field=useRef(),list=useRef(),url=useRef(),mounted=useRef(false)
  const [stars,toggle]=useShortcuts(React), tabs=useRef({})
  const saved=row=>stars.has(refId(sub,row.id))
  const query=hub?p.query:local
  const scanning=agent&&p.agentScan==='pending'&&!p.agents.length
  const unavailable=agent&&p.agentScan==='failed'&&!p.agents.length
  const data=agent?p.agents:hub?p.hubItems:p.skills
  const index=useMemo(()=>indexCatalog(sub,data),[sub,data])
  const matches=useMemo(()=>filterCatalog(index,hub?'':local),[index,hub,local])
  const rows=filter==='all'?matches:matches.filter(row=>filter==='star'?saved(row):row.state===filter)
  const view=catalogPage(rows,selected)
  const change=value=>{if(hub)p.setQuery(value);else setLocal(value);select('')}
  const clear=()=>{change('');field.current?.focus()}
  const go=tab=>{
   if(tab===sub)return
   tabs.current[sub]={query,filter,selected:view.current?.key}
   const next=tabs.current[tab]||{}
   p.setSub(tab);setLocal(next.query||'');p.setQuery(tab==='hub'?next.query||'':'')
   select(next.selected||'');setFilter(next.filter||'all');setLink(false)
  }
  const step=i=>{if(rows[i])select(rows[i].key)}
  function keys(e){
   if(ime(e))return
   if(e.target===list.current&&['Home','End','PageDown','PageUp'].includes(e.key)){
    e.preventDefault()
    step(e.key==='Home'?0:e.key==='End'?rows.length-1:Math.max(0,Math.min(rows.length-1,view.index+(e.key==='PageDown'?view.size:-view.size))))
   }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault();step(view.index+(e.key==='ArrowDown'?1:-1))
   }else if(e.key==='Enter'){
    e.preventDefault()
    if(hub&&e.target===field.current){if(!busy){select('');setFilter('all');p.loadHub(query)}}else list.current?.focus()
   }else if(e.key==='Escape'&&e.target===field.current){e.preventDefault();e.stopPropagation();clear()}
  }
  useEffect(()=>{
   const key=e=>{if(!e.defaultPrevented&&!e.isComposing&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'&&!document.querySelector('dialog[open],.p6-approval-drawer')){e.preventDefault();field.current?.select()}}
   window.addEventListener('keydown',key)
   return ()=>window.removeEventListener('keydown',key)
  },[])
  useLayoutEffect(()=>{
   const el=list.current
   if(!el)return
   // The initial first row is already at the top. Do not force layout on mount.
   const first=!mounted.current
   mounted.current=true
   if(view.index<=0){if(!first)el.scrollTop=0;return}
   el.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
  },[view.index,sub,filter])
  useLayoutEffect(()=>{if(link)url.current?.focus()},[link])
  useEffect(()=>{if(p.catalogSource?.source==='import'&&!p.importUrl)setLink(false)},[p.catalogSource,p.importUrl])
  const groups=[['agents','本机智能体',scanning||unavailable?null:p.agents.length],['skills','已装技能',p.skills.length],['hub','GitHub 技能市场',p.hubLoaded?p.hubItems.length:null]]
  const source=({github:'GitHub 搜索结果',cache:'本机缓存',import:'仓库目录',index:'本机索引'})[p.catalogSource?.source]
  return <section className="bc-root" data-testid="surface-catalog">
   <div className="bc-top">
    <h1 className="dt-a11y">智能体与技能</h1>
    <div className="bc-nav" role="group" aria-label="资源类型">
     {groups.map(([id,name,n])=><button key={id} {...ids('tab-'+id)} onClick={()=>go(id)} disabled={busy} aria-pressed={sub===id}>{name}{n!=null&&<span>{n}</span>}</button>)}
    </div>
    <div className="br-space"/>
    {!hub&&<button {...ids('scan')} disabled={busy||scanning} onClick={agent?p.rescanAgents:p.scanSkills}><Icon n="reset"/>重新扫描</button>}
    {!agent&&<button {...ids('import')} disabled={busy} onClick={hub?()=>setLink(!link):p.importFolder}><Icon n={hub?'plus':'folder'}/>{hub?'导入仓库':'导入文件夹'}</button>}
   </div>
   {hub&&link&&<div className="bc-import">
    <label>仓库地址<input {...ids('link')} value={p.importUrl} ref={url} placeholder="owner/repo 或 GitHub 仓库链接" onChange={e=>p.setImportUrl(e.target.value)} onKeyDown={e=>{if(!ime(e)&&e.key==='Escape')setLink(false)}}/></label>
    <button disabled={busy} onClick={()=>setLink(false)}>取消</button><button {...ids('submit')} className="bc-primary" disabled={!p.importUrl.trim()||busy} onClick={p.importFromUrl}>读取目录</button>
   </div>}
   <div className="bc-body">
    <section className="bc-table">
     <div className="bc-toolbar">
      <div className="bc-find"><Icon n="search"/><input type="search" {...ids('search')} ref={field} value={query} onKeyDown={keys} onChange={e=>change(e.target.value)}
       aria-label="搜索目录" placeholder={hub?'搜索 GitHub 技能，按 Enter 提交':agent?'搜索名称、厂商或描述':'搜索名称、来源或标签'}/>
       {query?<button aria-label="清空" {...ids('clear')} onClick={clear}><Icon n="close"/></button>:<kbd>Ctrl F</kbd>}</div>
      {hub?<button disabled={busy} {...ids('lookup')} onClick={()=>{select('');p.loadHub(query)}}>搜索</button>:<span className="bc-tally">{scanning?'正在扫描':unavailable?'读取失败':agent?'已安装 '+p.installedCount+' 项':'已启用 '+index.filter(r=>r.state==='enabled').length+' 项'}</span>}
     </div>
     <div className="bc-filters">{(hub?filters[sub]:[...filters[sub],'star']).map(key=><button key={key} {...ids('filter-'+key)} aria-pressed={key===filter} onClick={()=>{setFilter(key);select('')}}>{key==='all'?'全部':key==='star'?'★ 常用':status[key]}<small>{key==='all'?matches.length:matches.filter(row=>key==='star'?saved(row):row.state===key).length}</small></button>)}</div>
     <div className="bc-columns"><span>名称</span><span>{hub?'仓库':agent?'提供方':'来源'}</span><span>状态</span></div>
     <div className="bc-list" {...ids('list')} ref={list} tabIndex={0} role="listbox" aria-label="目录" onKeyDown={keys} aria-activedescendant={view.current?'bc-row-'+view.index:undefined}>
      {view.items.map((row,i)=><div role="option" id={'bc-row-'+(view.start+i)} className="bc-row" aria-selected={view.current===row}
       key={row.key} onClick={()=>select(row.key)}>
       <span className="bc-label">{agent&&<Logo row={row}/>}<b title={row.label}>{row.label}</b>{!hub&&saved(row)&&<span className="pz-saved" aria-label="常用">★</span>}</span>
       <span className="bc-provider" title={row.provider}>{row.provider||'—'}</span>
       <Status state={row.state}/>
      </div>)}
      {(scanning||unavailable)&&<div className="bc-no" role="status">{scanning?'正在检测本机安装的智能体…':'未能读取智能体目录，请重新扫描。'}</div>}
      {!rows.length&&!scanning&&!unavailable&&<div className="bc-no"><p>{busy?'正在读取…':'没有匹配的项目'}</p><button onClick={()=>{clear();setFilter('all');if(hub)p.loadHub()}}>重置筛选</button></div>}
     </div>
     <footer className="bc-footer"><span>{busy?'处理中…':hub?source||'技能市场':'共 '+rows.length+' 项'}</span><div className="br-space"/>
      {rows.length>view.size?<><button {...ids('prev')} disabled={!view.start} onClick={()=>step(view.start-view.size)}>上一页</button><span>{1+view.start/view.size} / {Math.ceil(rows.length/view.size)}</span>
       <button {...ids('next')} disabled={view.start+view.size>=rows.length} onClick={()=>step(view.start+view.size)}>下一页</button></>:<span>↑ ↓ 切换详情</span>}
     </footer>
    </section>
    <Details stars={stars} toggle={toggle} key={view.current?.key||'empty'} row={view.current} p={p}/>
   </div>
  </section>
 }
}
