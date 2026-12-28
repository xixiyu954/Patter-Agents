'use strict'
const {groups,entries,findSettings,saveSetting,saveProfile,focusSetting}=require('./preferences-model.cjs')
const material=require('./material.cjs')
const rain=require('./rain.cjs')
const names=Object.fromEntries(entries.map(item=>[item.id,item.title]))
const agentSlot=id=>id!=='p621.datadir.settings'&&id!=='p621.integration.settings'
const dataSlot=id=>id==='p621.datadir.settings'
const isComposing=e=>e.isComposing||e.nativeEvent?.isComposing||e.keyCode===229
const profileNames={system:'系统代理',direct:'直连',http:'HTTP 代理',https:'HTTPS 代理',socks5:'SOCKS5 代理'}

exports.createPreferences=function(React,Icon){
 const {Button}=require("./Desktop.jsx").kit(React)
 const {useState,useRef,useEffect,useLayoutEffect}=React

 function Row({label,detail,children,testId}){
  return <div className="bp-row" data-testid={testId}><div className="bp-label"><strong>{label}</strong>{detail&&<p>{detail}</p>}</div>
   <div className="bp-actions">{children}</div></div>
 }
 function Switch({id,label,checked,disabled,toggle}){
  return <input type="checkbox" role="switch" className="bp-switch" aria-label={label} data-testid={id}
   checked={checked} disabled={disabled} onChange={toggle}/>
 }
 // Static two-ink landscape swatches, independent of the working theme.
 function Swatch({night,selected,choose}){
  return <button className={'bp-swatch '+(night?'bp-ink':'bp-paper')} data-testid={night?'pref-night':'pref-day'}
    aria-pressed={selected} onClick={()=>{if(!selected)choose()}}>
   <svg viewBox="0 0 116 45" aria-hidden="true" fill="none" className="dt-theme">
    <rect width="116" height="45" fill="var(--sample-paper)"/><path fill="var(--sample-panel)" d="M0 0h35v45H0z"/>
    <rect x="5" y="8" width="7" height="7" rx="2" fill="var(--sample-brand)"/>
    <path d="M16 11h12m-22 11h22m-22 6h16m-16 6h20" stroke="currentColor" opacity=".52" strokeWidth="2.6"/>
    <path d="M44 11h30" stroke="currentColor" strokeWidth="4"/><path d="M44 20h55m-55 6h45m-45 6h50" stroke="currentColor" opacity=".36" strokeWidth="2.5"/>
   </svg><span>{night?'深色':'浅色'}{selected&&<Icon n="check"/>}</span>
  </button>
 }

 function Archive({api}){
  const [items,setItems]=useState(null)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const lock=useRef(false)
  const read=async()=>{
   const result=await api.list()
   if(!result?.ok||!Array.isArray(result.items))throw Error()
   return result.items
  }
  useEffect(()=>{
   let live=true
   read().then(rows=>{if(live)setItems(rows)},()=>{if(live)setNotice('无法读取归档，请重试')})
   return ()=>{live=false}
  },[])
  async function restore(item){
   if(lock.current)return
   lock.current=true
   setBusy(true)
   try{
    const result=await api.restore(item.id)
    if(!result?.ok||!result.restored)throw Error()
    setItems(current=>current.filter(x=>x.id!==item.id))
    setNotice('任务已恢复')
   }catch{setNotice('恢复失败，请刷新列表后重试')}
   finally{lock.current=false;setBusy(false)}
  }
  return <section className="bp-archive" data-testid="pt-archive-list" tabIndex={-1} aria-label="已归档任务">
   <div className="bp-line"><h2>已归档任务</h2>
    <button disabled={busy||(!items&&!notice)} onClick={async()=>{
     setBusy(true)
     try{setItems(await read());setNotice('')}catch{setNotice('无法读取归档，请重试')}
     finally{setBusy(false)}
    }}>刷新</button></div>
   {notice&&<p role="status">{notice}</p>}
   {!items&&!notice&&<p>正在读取归档…</p>}
   {items?.length===0&&<p>暂无归档任务。归档后可以在这里恢复。</p>}
   {items?.map(item=><div className="bp-line" key={item.id} data-testid={'pt-archive-item-'+item.id}>
    <span>{item.title||item.id}<small>{item.archivedAt}</small></span>
    <button disabled={busy} data-testid={'pt-archive-restore-'+item.id} onClick={()=>restore(item)}>恢复</button>
   </div>)}
  </section>
 }

 function Station({p}){
  const {wsStatus,stopped,stopping,busy,workflows,ecoStatus}=p
  return <>
   <h2>工作站安全</h2>
   <Row label={stopped?'已触发全局急停':'全局急停'} detail={stopped?'自动工作流与界面操作已暂停。':wsStatus?
    <>暂停自动工作流和界面操作。<kbd>{wsStatus.killSwitchAccelerator||'Ctrl+Alt+Shift+F8'}</kbd></>:'尚未读取到工作站状态。'}>
    <button className="bp-danger" data-testid="pref-stop" disabled={stopping} onClick={p.emergencyStop}>{stopping?'急停处理中…':'触发全局急停'}</button>
    {stopped&&<button disabled={busy||stopping} onClick={p.resetEmergencyStop}>解除急停</button>}
   </Row>
   <Row label="舰队与审批" detail="每位执行者使用独立的 Git 工作树。写入受审批配置和仓库范围限制，支持交叉审阅和额度预警。">
    <button data-testid="pref-fleet" onClick={p.bridgeFleet}>进入舰队<Icon n="arrow"/></button>
   </Row>
   <div className="bp-line"><h2>工作流调度</h2><button data-testid="pref-flows" disabled={busy} onClick={p.loadOps}>刷新</button></div>
   {!workflows.length&&<p>暂未读取到工作流。配置定时或 DAG 工作流后，点击刷新。</p>}
   {workflows.map(row=><Row key={row.id} label={String(row.name||row.id)}>
    <button onClick={()=>p.triggerWorkflow(row)} disabled={busy||stopped||stopping||!wsStatus}>{p.busyAction==='workflow:'+row.id?'触发中…':'立即触发'}</button>
   </Row>)}
   {ecoStatus&&<p>设计预设 {ecoStatus.design?.activePresetId||'suzhou'}　·　舰队会话 {ecoStatus.fleet?.sessions?.length??0}　·　工程门禁 {ecoStatus.harness?.phase||'未启动'}</p>}
  </>
 }

 return function Preferences(p){
  const {Slot,bridge}=p
  const [frost,setFrost]=useState(material.enabled)
  const [raining,setRaining]=useState(rain.enabled)
  const [group,setGroup]=useState(p.bridgeGroup||'general')
  const [visited,setVisited]=useState(()=>({[group]:true}))
  const [query,setQuery]=useState('')
  const [cursor,setCursor]=useState(0)
  const [target,setTarget]=useState(null)
  const [prefs,setPrefs]=useState(null)
  const [loading,setLoading]=useState(0)
  const [saving,setSaving]=useState('')
  const [notice,setNotice]=useState(null)
  const [mode,setMode]=useState('')
  const root=useRef(),search=useRef(),pane=useRef(),results=useRef(),writeLock=useRef(false)
  const filtering=!!query.trim()
  const matches=filtering?findSettings(query):[]
  const profile=p.netSettings?.activeProfile?.kind

  useEffect(()=>{
   let active=true
   ;(async()=>{
    try{
     const res=await bridge.uiSettings.get()
     if(!res?.ok||!res.settings)throw Error()
     if(active)setPrefs(res.settings)
    }catch{if(active)setPrefs(false)}
   })()
   return ()=>{active=false}
  },[loading])
  useEffect(()=>{
   function keys(e){
    if(e.defaultPrevented||isComposing(e)||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='f')return
    if(!root.current?.getClientRects().length||document.querySelector('dialog[open],.p6-approval-drawer'))return
    e.preventDefault()
    search.current.focus()
    search.current.select()
   }
   window.addEventListener('keydown',keys)
   return ()=>window.removeEventListener('keydown',keys)
  },[])

  function navigate(next,item=null){
   setGroup(next)
   if(next==='data'||next==='about')setVisited(seen=>({...seen,[next]:true}))
   setQuery('');setCursor(0);setTarget(item);setNotice(null)
   pane.current.scrollTop=0
  }
  useEffect(()=>{if(p.bridgeGroup&&pane.current)navigate(p.bridgeGroup)},[p.bridgeGroup])
  function clear(){
   setQuery('');setCursor(0)
   search.current.focus()
  }
  // Focus only. Enter in the search field must never click, submit or change a setting.
  useEffect(()=>{
   if(!target||filtering)return
   const node=pane.current.querySelector(target.target)
   if(!node)return
   const details=node.closest('details')
   if(details)details.open=true
   return focusSetting(node)
  },[target,filtering])
  useLayoutEffect(()=>{
   if(filtering)results.current?.children[cursor]?.scrollIntoView({block:'nearest'})
  },[cursor,query])
  function searchKeys(e){
   if(isComposing(e))return
   if(e.key==='Escape'&&query){e.preventDefault();e.stopPropagation();clear();return}
   if(!matches.length)return
   if(e.key==='Enter'){
    e.preventDefault();e.stopPropagation()
    if(!e.repeat)navigate(matches[cursor].group,matches[cursor])
   }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    e.preventDefault()
    setCursor((cursor+(e.key==='ArrowUp'?-1:1)+matches.length)%matches.length)
   }
  }
  async function change(key,value){
   if(writeLock.current||!prefs)return
   writeLock.current=true;setSaving(key);setNotice(null)
   try{
    const text=await saveSetting(bridge.uiSettings,{setItem:(k,v)=>window.localStorage.setItem(k,v)},key,value)
    setPrefs(prev=>({...prev,[key]:value}))
    setNotice({text})
   }catch{setNotice({error:true,text:'保存失败，已保留原设置。请重试。'})}
   finally{setSaving('');writeLock.current=false}
  }
  function appearance(callback){
   const ok=callback()
   setNotice(ok===false?{error:true,text:'无法保存外观，下次启动时请重新设置。'}:{text:'已保存'})
  }
  function toggle(id,key,detail){
   const on=prefs?.[key]!=='off'
   return <Row label={names[id]} detail={detail}>
    <Switch id={'pt-switch-'+key} label={names[id]} checked={on} disabled={!prefs||!!saving}
     toggle={()=>change(key,on?'off':'on')}/>
   </Row>
  }
  function apply(){
   if(!profile||!mode||mode===profile||p.busy)return
   p.runAction('network',async()=>{
    try{
     await saveProfile(bridge.network,mode)
     await p.loadOps()
     setMode('');setNotice({text:'网络代理已保存'})
    }catch{setNotice({error:true,text:'未能确认网络设置，请刷新后重试。'})}
   })
  }
  const searchStatus=filtering?matches.length+' 项结果':''
  return <section className="bp-root" ref={root} data-testid="bridge-settings" aria-label="设置"
   onKeyDownCapture={e=>{
    if(e.repeat&&e.key==='Enter'&&e.target.dataset.bpJump&&!isComposing(e))e.preventDefault()
   }}>
   <div className="bp-top">
    <h1>{filtering?'搜索结果':groups.find(item=>item.id===group)?.label||'设置'}</h1>
    <div className="bp-notice" role={notice?.error?'alert':'status'} data-error={!!notice?.error}>
     {saving||p.busyAction==='network'?'正在保存…':notice?.text}
    </div>
    <div className="bp-search">
     <Icon n="search"/>
     <input ref={search} data-testid="pref-search" aria-label="搜索设置" role="combobox" aria-expanded={filtering}
      aria-controls={filtering?'bp-results':undefined} aria-activedescendant={matches[cursor]?'bp-match-'+matches[cursor].id:undefined}
      aria-keyshortcuts="Control+f" autoComplete="off" placeholder="搜索设置" value={query} onKeyDown={searchKeys}
      onChange={e=>{setQuery(e.target.value);setCursor(0);setTarget(null)}}/>
     {query?<button onClick={clear} data-testid="pref-clear" aria-label="清空搜索框"><Icon n="close"/></button>:<kbd>Ctrl F</kbd>}
    </div>
   </div>
   <div className="bp-layout" data-testid="pt-settings-page">
    <nav className="bp-nav" aria-label="设置分组">
     {groups.map(({id,label,icon})=><Button kind="navigation" key={id} data-testid={'pref-nav-'+id}
      aria-current={group===id&&!filtering?'page':undefined} onClick={()=>navigate(id)}>
      <Icon n={icon}/>{label}
     </Button>)}
    </nav>
    <div className="bp-body">
     {filtering&&<div className="bp-pane bp-results" onKeyDown={e=>{if(e.key==='Escape'&&!isComposing(e)){e.preventDefault();clear()}}}>
      <div className="bp-line"><h2>搜索结果</h2><span role="status">{searchStatus}</span></div>
      <div id="bp-results" role="listbox" aria-label="匹配设置" ref={results}>
       {matches.map((item,i)=><button key={item.id} role="option" aria-selected={cursor===i} id={'bp-match-'+item.id}
        data-testid={'pref-result-'+item.id} onClick={()=>navigate(item.group,item)}>
        <strong>{item.title}</strong><span>{item.section}</span><Icon n="arrow"/>
       </button>)}
      </div>
      {matches.length===0&&<div className="bp-empty" data-testid="pref-empty">
       <Icon n="search"/><strong>没有匹配的设置</strong><p>试试搜索“主题”“代理”或“数据目录”。</p>
       <button onClick={clear} className="bp-primary">清除搜索</button>
      </div>}
     </div>}
     <div className="bp-pane" ref={pane} hidden={filtering} data-group={group}>
      {prefs===false&&<div className="bp-line bp-error" role="alert">部分设置读取失败
       <button onClick={()=>{setPrefs(null);setLoading(n=>n+1)}}>重新读取</button></div>}
      {group==='general'&&<>
       <h2>外观</h2>
       <Row label={names.theme} detail="设置整个工作台的明暗模式。">
        <div className="bp-themes" role="group" aria-label="工作台主题" data-testid="pref-theme">
         {[false,true].map(night=><Swatch key={String(night)} night={night} selected={night===p.bridgeNight}
          choose={()=>appearance(p.bridgeTheme)}/>)}
        </div>
       </Row>
       <Row label={names.glass} detail="让导航、切换栏和浮层透出背景。编辑区和列表保持实底。">
        <Switch label={names.glass} id="pref-glass" checked={frost} toggle={()=>{
          if(material.save(!frost))setFrost(!frost)
          else setNotice({error:true,text:'无法保存玻璃效果设置。'})
        }}/>
       </Row>
       <Row label={names.rain} detail="海浪拍击左侧玻璃后形成水珠，水珠会合并、折射并沿玻璃自然滑落。">
        <Switch label={names.rain} id="pref-rain" checked={raining} disabled={!frost} toggle={()=>{
         if(rain.save(!raining))setRaining(!raining)
         else setNotice({error:true,text:'雨滴设置未保存。'})
        }}/>
       </Row>
       <Row label={names.motion} detail="暂停海浪背景、侧栏水珠和输入框边缘动效。也会遵循系统设置。">
        <Switch label={names.motion} id="pref-motion" checked={p.bridgeReduced} toggle={()=>appearance(p.bridgeMotion)}/>
       </Row>
       <h2>消息提醒</h2>
       {toggle('assembly','ui_assembly_toast','自动选定渠道后，显示渠道名称和价格。')}
       {toggle('watchdog','ui_watchdog_toast','智能体冻结、恢复或隔离时提示。')}
       {toggle('quota','ui_quota_warning','可用额度降至 20% 或更低时提醒。')}
       <details className="bp-details"><summary data-testid="pref-keys">键盘快捷键</summary>
        <Row label="搜索设置"><kbd>Ctrl + F</kbd></Row>
        <Row label="选择结果"><kbd>↑</kbd><kbd>↓</kbd></Row>
        <Row label="定位到控件"><kbd>Enter</kbd></Row>
        <Row label="清除搜索"><kbd>Esc</kbd></Row>
       </details>
      </>}
      {group==='agents'&&<Slot slot="settings.section" route="settings" testId="pt-settings-slot" include={agentSlot}/>}
      {group==='network'&&<>
       <h2>网络连接</h2>
       <Row label={names.proxy} detail={profile?'当前使用'+(profileNames[profile]||'自定义代理')+'。保存后应用到工作台网络请求。':'暂未读取到代理设置，请刷新。'}>
        <select aria-label="网络代理" data-testid="pref-proxy" value={mode||profile||''} disabled={!profile||p.busy}
         onChange={e=>{setMode(e.target.value);setNotice(null)}}>
         {!['system','direct'].includes(profile)&&<option value={profile||''}>{profileNames[profile]||'未读取'}</option>}
         <option value="system">系统代理</option><option value="direct">直连</option>
        </select>
        <button className="bp-primary" data-testid="pref-save" disabled={!profile||!mode||mode===profile||p.busy} onClick={apply}>保存</button>
        {!profile&&<button onClick={p.loadOps}>刷新</button>}
       </Row>
       <h2>数据权限</h2>
       <Row label={names.boundary} detail="此处保存外部智能体的访问偏好。部分执行路径尚未强制校验，无法保证跨任务隔离。请只向受信任的智能体提供任务资料。">
        <select aria-label={names.boundary} data-testid="pt-external-agent-boundary" disabled={!prefs||!!saving}
         value={prefs?.ui_external_agent_boundary||'task-only'} onChange={e=>change('ui_external_agent_boundary',e.target.value)}>
         <option value="task-only">仅指定任务</option><option value="open">开放（不推荐）</option>
        </select>
       </Row>
      </>}
      {group==='station'&&<Station p={p}/>}
      {group==='archive'&&<>
       <h2>任务归档</h2>
       {toggle('auto','ui_auto_archive','完成满 7 天的未置顶任务自动归档，保留原始数据。')}
       <Archive api={bridge?.archive}/>
      </>}
      {visited.data&&<div hidden={group!=='data'}>
       <Slot slot="settings.section" route="settings" testId="pref-data-slot" include={dataSlot}/>
       <Row label={names.folder} detail="在系统文件管理器中查看本机资料。">
        <button onClick={p.openDataFolder} data-testid="pref-folder" disabled={p.busy}>打开本地数据目录</button>
       </Row>
      </div>}
      {visited.about&&<div hidden={group!=='about'}>
       <h2>淅语 · Patter <span className="bp-version">v{p.appVersion}</span></h2>
       <Slot slot="about.section" route="about" testId="pt-about-slot"/>
      </div>}
     </div>
    </div>
   </div>
  </section>
 }
}
