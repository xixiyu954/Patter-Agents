'use strict'
const {pathKey,nameOf,agents}=require('./features/workbench/view-model.cjs')
const {findNotes}=require('./features/workbench/reader.cjs')
module.exports=function createTools(React,{Btn,Mark,Search,tid}){
 function Favorites({m}){
  const {favorites,run,data,favorite}=m
  const pinned=favorites.some(root=>pathKey(root)===pathKey(data?.root))
  return <div className="rw-utility">
   <div className="rw-line"><strong>常用项目 · {favorites.length}/6</strong>
    {data&&!data.demo&&!pinned&&!m.mismatch&&!m.stale&&<Btn id="pin" icon="folder" disabled={favorites.length>=6} onClick={()=>favorite()}>固定当前项目</Btn>}</div>
   {favorites.map((root,i)=>{
    const current=pathKey(data?.root)===pathKey(root)
    const info=m.visits?.[pathKey(root)]
    return <div className="rw-line rw-pin-item" key={root}>
     <div className="rw-path"><b>{nameOf({root})}</b><small className="rw-path" title={root}>{root}</small>
      {info&&!(current&&(m.stale||m.watchError))?<><span>{[info.branch,info.id,info.title,info.agent].filter(Boolean).join(' · ')}</span>
       <small {...tid('pin-status-'+i)}>{[info.label,info.pending?info.pending+' 条传话待处理':''].filter(Boolean).join(' · ')||'未发现待办'}　·　上次核对 {new Date(info.checkedAt).toLocaleString('zh-CN')}</small></>:<small>待核对 · 选择目录后读取</small>}</div>
     <div className="rw-actions">{current?<small>当前项目</small>:<Btn id={'open-pin-'+i} disabled={!!data?.docked} onClick={()=>run('choose',{initial:root})}>选择</Btn>}
      {info&&!current&&<Btn id={'refresh-pin-'+i} onClick={()=>m.refreshPin(root)}>重新核对</Btn>}
      <Btn id={'unpin-'+i} aria-label={'取消固定 '+nameOf({root})} onClick={()=>favorite(root)}>取消固定</Btn></div>
    </div>
   })}
   <small>{!favorites.length&&data?.demo?'选择自己的项目后，可在这里固定常用文件夹。':'仅在本机保存路径。打开时请在系统窗口中确认文件夹。'}</small>
  </div>
 }
 function Windows({m}){
  const {data,run,active}=m
  const [client,change]=React.useState(data.windowsFor||active?.Agent||agents[0])
  const [query,search]=React.useState('')
  const results=data.windowsFor===client?data.windows:null
  const matches=results?.filter(w=>w.caption.toLowerCase().includes(query.trim().toLowerCase()))
  return <div className="rw-utility">
   <div className="rw-line"><div className="rw-actions"><Mark agent={client}/>
    <select {...tid('window-client')} aria-label="客户端" value={client} onChange={e=>{change(e.target.value);search('')}}>
     {agents.map(a=><option key={a}>{a}</option>)}
    </select></div>
    <Btn id="windows" icon="search" onClick={()=>{search('');run('windows',{agent:client})}}>查找已打开的窗口</Btn>
   </div>
   <small role="status">{!results?'先查找窗口，核对标题后再切换或并排。'+(client==='Claude Code'?' 请先打开 Claude 桌面端的 Code 页面。':''):results.length?'找到 '+results.length+' 个窗口，请核对项目标题。':'未发现匹配的窗口，请先打开客户端。'}</small>
   {results?.length>1&&<Search id="window-find" label="按窗口标题查找" value={query} set={search}/>}
   {results?.length>0&&!matches.length&&<small>无匹配标题，请更换搜索词。</small>}
   {matches?.map((w,i)=><div key={w.id} className="rw-line">
    <span className="rw-path" title={w.caption}>{w.caption||client}</span><div className="rw-actions">
     <Btn id={'focus-'+i} onClick={()=>run('focus',{windowId:w.id})}>切换</Btn>
     <Btn id={'dock-'+i} onClick={()=>run('dock',{windowId:w.id})}>并排</Btn></div>
   </div>)}
  </div>
 }
 function Notes({text,query}){
  const lines=React.useMemo(()=>findNotes(text,query),[text,query])
  return <div className="rw-document" tabIndex={0}>
   {!lines.length&&<small>{query.trim()?'没有匹配记录':'暂无记录'}</small>}
   {lines.map(({level,body,line})=>level?<strong key={line}>{body}</strong>:<p key={line}>{body}</p>)}
  </div>
 }
 return {Favorites,Windows,Notes}
}
