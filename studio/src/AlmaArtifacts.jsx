'use strict'
const {collectArtifacts,initialArtifact,searchArtifacts,markdownBlocks,staticTree}=require('./artifacts-model.cjs')
const {compareVersions,referenceVersion,changedPart}=require('./artifact-diff.cjs')
const tid=key=>({'data-testid':'artifacts-'+key})
const active=new Set(['html','md','svg'])
const xml='http://www.w3.org/2000/svg'

// Build only reviewed node types. Never let the browser parse the model's
// source, set an event attribute or request an external resource.
function draw(node) {
 if(typeof node==='string')return document.createTextNode(node)
 const el=node.svg?document.createElementNS(xml,node.tag):document.createElement(node.tag)
 for(const [k,v] of node.attrs)el.setAttribute(k,v)
 for(const [k,v] of node.style)el.style.setProperty(k,v)
 for(const child of node.children)el.append(draw(child))
 return el
}
function markdown(block) {
 const el=document.createElement(block.tag)
 if(block.text)el.textContent=block.text
 for(const item of block.items||[]){
  const li=document.createElement('li')
  li.textContent=item
  el.append(li)
 }
 block.rows?.forEach((cells,i)=>{
  const tr=document.createElement('tr')
  for(const value of cells){
   const td=document.createElement(i?'td':'th')
   td.textContent=value
   tr.append(td)
  }
  el.append(tr)
 })
 return el
}
function mount(host,tree,md) {
 const root=host.shadowRoot||host.attachShadow({mode:'open'})
 const style=document.createElement('style')
 style.textContent=[
  ':host{display:block;line-height:1.65;font-size:15px;overflow-wrap:anywhere;white-space:normal;text-align:start;user-select:text;cursor:text}',
  '*{box-sizing:border-box} ::selection{background:#b8ddff;color:#15334b}',
  'h1,h2,h3,h4,h5,h6{line-height:1.35;margin:1.3em 0 .65em;font-weight:630;letter-spacing:-.02em} h1{font-size:1.64em}h2{font-size:1.35em}h3{font-size:1.17em}',
  'p,ul,ol,blockquote,pre{margin:0 0 .9em}p{white-space:pre-line}ul,ol{padding-inline-start:1.45em}li{margin:.24em 0}',
  'pre,blockquote{padding:10px 14px;background:var(--pa-soft)}pre{border-radius:8px;white-space:pre-wrap;font:14px/1.6 Consolas,monospace}',
  'blockquote{border-inline-start:3px solid var(--pa-accent);color:var(--pa-muted)} hr{border:0;border-top:1px solid var(--pa-line);margin:1.5em 0}',
  'table{border-collapse:collapse;width:100%;margin:0 0 16px;table-layout:fixed}th,td{padding:6px 10px;border:1px solid var(--pa-line);text-align:left}th{background:var(--pa-soft)}',
  'svg{max-inline-size:100%;max-block-size:72vh}svg[viewBox]{height:auto} :host>svg{display:block;margin-inline:auto} :host>*:first-child{margin-top:0}'
 ].join('\n')
 root.replaceChildren(style,...tree.map(md?markdown:draw))
}
function saveFile(item){
 const url=URL.createObjectURL(new Blob([item.text],{type:'text/plain;charset=utf-8'}))
 try{
  const link=document.createElement('a')
  link.download=item.name
  link.href=url
  link.click()
 }finally{setTimeout(()=>URL.revokeObjectURL(url),30000)}
}
module.exports=function createArtifacts(React,Icon){
 const {useState,useRef,useLayoutEffect,useMemo}=React
 function Rendered({tree,md}){
  const ref=useRef(null)
  useLayoutEffect(()=>{mount(ref.current,tree,md)},[tree,md])
  return <div className="pa-rendered" ref={ref}/>
 }
 function Document({item,source}){
  const tree=useMemo(()=>{
   if(!active.has(item.lang))return null
   return item.lang==='md'?markdownBlocks(item.text):staticTree(item.text)
  },[item])
  const rendered=!source&&tree
  return <div className="pa-reader" {...tid('content')} data-mode={rendered?'preview':'source'} tabIndex={0} role="region" aria-label="当前版本内容">
   {rendered?<Rendered tree={tree} md={item.lang==='md'}/>:<>
    {!source&&active.has(item.lang)&&<p className="pa-hint">内容太大或缺少可安全预览的元素，已显示源码。</p>}
    <pre className="pa-source">{item.text}</pre>
   </>}
  </div>
 }
 function DifferenceLine({row,current}){
  if(row.kind==='gap')return <div className="pa-skipped">已折叠 {row.count} 行相同内容</div>
  const parts=row.pair==null?null:changedPart(row.text,row.pair)
  const sign=row.kind==='remove'?'−':row.kind==='add'?'+':''
  return <div className="pa-diff-line" data-change={row.kind} data-current={current?'yes':undefined}>
   <span className="pa-old" title={row.old?'基准版第 '+row.old+' 行':undefined}>{row.old}</span>
   <span className="pa-now" title={row.now?'当前版第 '+row.now+' 行':undefined}>{row.now}</span>
   <span className="pa-sign">{sign}</span>
   <code>{parts?<>{parts[0]}<mark>{parts[1]}</mark>{parts[2]}</>:row.text}</code>
  </div>
 }
 function Changes({item,base}){
  const result=useMemo(()=>compareVersions(base.text,item.text),[base.text,item.text])
  const {limited,coarse,blocks=[],rows=[],stats}=result
  const reader=useRef(null),[index,select]=useState(0),[page,turn]=useState(0)
  const count=blocks.length,limit=140,pages=Math.ceil(rows.length/limit)
  const first=page*limit
  const jump=step=>{
   if(!count)return
   const next=(index+step+count)%count
   select(next);turn(Math.floor(blocks[next]/limit))
  }
  const changePage=to=>{
   turn(to)
   // A single revision can span several pages. Keep the navigator in
   // sync with the first change on that page or its continued block.
   const at=blocks.findIndex(i=>i>=to*limit)
   select(at<0?count-1:blocks[at]<(to+1)*limit?at:Math.max(0,at-1))
  }
  useLayoutEffect(()=>{
   const box=reader.current,anchor=box.querySelector('[data-current=yes]')
   box.scrollTop=anchor?Math.max(0,anchor.offsetTop-76):0
  },[index,page])
  return <>
   <div className="pa-diff-nav">
    <div className="pa-totals" {...tid('summary')} role="status">
     {limited?'超出对比范围':!count?'内容相同':<>
      {stats.modified>0&&<span>修改 {stats.modified}</span>}
      {stats.added>0&&<span className="pa-plus">新增 {stats.added}</span>}
      {stats.removed>0&&<span className="pa-minus">删除 {stats.removed}</span>}
     </>}
    </div>
    {count>0&&<div className="pa-step">
     <span {...tid('position')} role="status" aria-label="当前改动">{index+1} / {count}</span>
     <button type="button" disabled={count===1&&!page} {...tid('prev')} aria-label="上一处改动" title="上一处改动 · Shift F7" aria-keyshortcuts="Shift+F7" onClick={()=>jump(-1)}><Icon n="down"/></button>
     <button type="button" disabled={count===1&&!page} {...tid('next')} aria-label="下一处改动" title="下一处改动 · F7" aria-keyshortcuts="F7" onClick={()=>jump(1)}><Icon n="down"/></button>
    </div>}
   </div>
   {coarse&&<div className="pa-diff-hint">大段内容无法逐行对齐，部分改动按整段估算。</div>}
   <div className="pa-reader pa-changes" ref={reader} {...tid('content')} data-mode="diff" tabIndex={0} role="region" aria-label={'基准版 '+base.version+' 与当前版 '+item.version+' 的行差异'}>
    {limited?<div className="pa-empty"><strong>内容过长，无法逐行对比</strong><p>每版最多 524,288 个字符和 24,000 行，仍可查看或保存完整源码。</p></div>:
     !count?<div className="pa-empty"><Icon n="check"/><strong>这两个版本没有行差异</strong><p>可更换基准版本继续对比。</p></div>:
     rows.slice(first,first+limit).map((row,i)=><DifferenceLine key={first+i} row={row} current={first+i===blocks[index]}/>)}
   </div>
   {pages>1&&<div className="pa-pages">
    <button type="button" disabled={!page} {...tid('previous-page')} onClick={()=>changePage(page-1)}>上一页</button>
    <span role="status">{page+1} / {pages} 页</span>
    <button type="button" disabled={page+1===pages} {...tid('next-page')} onClick={()=>changePage(page+1)}>下一页</button>
   </div>}
  </>
 }
 return function Artifacts({messages,initialId,close,insert}){
  const dialog=useRef(null),search=useRef(null)
  const groups=useMemo(()=>collectArtifacts(messages),[messages])
  const [chosen,choose]=useState(()=>initialArtifact(groups,initialId))
  const [query,filter]=useState('')
  const [mode,display]=useState('preview'),[reference,refer]=useState(null)
  const [note,notify]=useState(null)
  const visible=useMemo(()=>searchArtifacts(groups,query),[groups,query])
  const group=visible.find(g=>g.versions.some(v=>v.id===chosen))||visible[0]
  const item=group?.versions.find(v=>v.id===chosen)||group?.match
  const canView=active.has(item?.lang)
  const versionCount=group?.versions.length||0
  const comparing=mode==='diff'&&versionCount>1
  const source=mode==='source'||!canView
  const base=comparing?referenceVersion(group.versions,item,reference):null
  const act=id=>{choose(id);notify(null);refer(null);if(mode==='diff')display('preview')}
  function setVersion(e){
   const next=group.versions[Number(e.target.value)-1]
   if(comparing)refer(next===base?item.id:base.id)
   choose(next.id);notify(null)
  }
  useLayoutEffect(()=>{
   const el=dialog.current,before=document.activeElement
   el.showModal()
   search.current?.focus({preventScroll:true})
   return ()=>{
    el.close()
    if(before?.isConnected)before.focus({preventScroll:true})
   }
  },[])
  useLayoutEffect(()=>{
   dialog.current?.querySelector('.pa-item[aria-current=true]')?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[item?.id])
  async function action(task){
   if(!item)return
   const say=text=>notify({id:item.id,text})
   try{
    if(task==='copy'){
     await navigator.clipboard.writeText(item.text)
     say('已复制源码')
    }else if(task==='save'){
     saveFile(item)
     say('已请求保存 '+item.name)
    }else{
     // Pocket.commit closes the sheet and restores the draft caret.
     // Calling close() here would reopen the previous tool.
     if(await insert(item.text)===false)say('未插入，请检查当前草稿')
    }
   }catch{say(task==='copy'?'复制失败，请手动选择源码':task==='save'?'保存失败，请复制源码':'插入失败，草稿已保留')}
  }
  function keys(e){
   e.stopPropagation()
   if(e.nativeEvent?.isComposing||e.keyCode===229)return
   if(e.key==='Escape'){e.preventDefault();close()}
   else if(comparing&&e.key==='F7'&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
    e.preventDefault()
    dialog.current?.querySelector(e.shiftKey?'[aria-keyshortcuts="Shift+F7"]':'[aria-keyshortcuts="F7"]')?.click()
   }
   else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();search.current?.select()}
   else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    const el=e.target
    if(!el.closest('.pa-index'))return
    const rows=[...dialog.current.querySelectorAll('.pa-item')]
    const at=rows.indexOf(el)
    if(at<0&&e.key==='ArrowUp')return
    e.preventDefault()
    const target=at+(e.key==='ArrowDown'?1:-1)
    if(target<0){search.current?.focus();return}
    rows[target]?.focus()
    if(visible[target])act(visible[target].match.id)
   }
  }
  return <dialog className="pa-result" ref={dialog} {...tid('dialog')} aria-label="会话成果"
   onKeyDown={keys} onCancel={e=>{e.preventDefault();close()}}
   onClick={e=>{if(e.target!==e.currentTarget)return
    const b=e.currentTarget.getBoundingClientRect()
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)close()
   }}>
   <div className="pa-bar">
    <div className="pa-name"><Icon n="notes"/>会话成果</div>
    <div className="pa-help">仅限本次会话</div>
    <button type="button" className="pa-close" aria-label="关闭成果预览" title="关闭 · Esc" onClick={close} {...tid('close')}><Icon n="close"/></button>
   </div>
   <div className="pa-layout">
    <div className="pa-index">
     <label className="pa-find"><Icon n="search"/>
      <input type="search" ref={search} aria-label="搜索成果" placeholder="搜索标题或内容" maxLength={128} {...tid('search')} value={query} onChange={e=>{filter(e.target.value);act(null)}}/>
     </label>
     <div className="pa-list" role="navigation" aria-label="本次会话中的成果">
      {visible.map(g=><button type="button" key={g.key} className="pa-item" {...tid('item')} aria-current={group===g?'true':undefined}
       title={g.match.title} onClick={()=>act(g.match.id)}>
       <span className="pa-caption">{g.match.title}</span>
       <span className="pa-meta">{g.match.label} · {g.versions.length>1?g.versions.length+' 个版本':g.match.lines+' 行'}</span>
      </button>)}
     </div>
    </div>
    {item?<div className="pa-detail">
     <div className="pa-view">
      <div className="pa-title" title={item.title}>{item.title}</div>
      {versionCount>1&&<select value={item.version} {...tid('version')} aria-label="查看版本" onChange={setVersion}>
       {group.versions.map(v=><option key={v.id} value={v.version}>版本 {v.version}{v.version===versionCount?' · 最新':''}</option>)}
      </select>}
      {(canView||versionCount>1)&&<div className="pa-segment" role="group" aria-label="展示方式">
       {canView&&<button type="button" {...tid('preview')} aria-pressed={!comparing&&!source} onClick={()=>display('preview')}>预览</button>}
       <button type="button" {...tid('source')} aria-pressed={!comparing&&source} onClick={()=>display('source')}>源码</button>
       {versionCount>1&&<button type="button" {...tid('compare')} aria-pressed={comparing} onClick={()=>{display('diff');notify(null)}}>对比</button>}
      </div>}
     </div>
     {base?<div className="pa-comparison">
      <label className="pa-base">基准
       <select {...tid('base')} value={base.version} aria-label="对比基准版本" onChange={e=>refer(group.versions[Number(e.target.value)-1].id)}>
        {group.versions.map(v=><option key={v.id} value={v.version} disabled={v===item}>版本 {v.version}</option>)}
       </select>
       <span>→ 当前 {item.version}</span>
      </label>
      <Changes key={JSON.stringify([base.id,item.id])} item={item} base={base}/>
     </div>:<Document key={JSON.stringify([item.id,source])} item={item} source={source}/>}
     <div className="pa-actions">
      <div className="pa-info" role="status" title={note?.id===item.id?note.text:item.name}>
       {note?.id===item.id?note.text:comparing?'操作使用版本 '+item.version+' 的完整源码':!source&&['html','svg'].includes(item.lang)?'静态预览 · 已隔离脚本和外部资源':(item.sender==='user'?'我':'智能体')+' · '+item.label+' · '+item.lines+' 行'}
      </div>
      <button type="button" {...tid('copy')} onClick={()=>action('copy')}>复制源码</button>
      <button type="button" {...tid('save')} onClick={()=>action('save')} title={'保存为 '+item.name}>保存文件</button>
      {insert&&<button type="button" className="pa-insert" {...tid('insert')} onClick={()=>action('insert')}><Icon n="plus"/>插入草稿</button>}
     </div>
    </div>:<div className="pa-empty" {...tid('empty')} role="status">
     <Icon n={groups.length?'search':'notes'}/>
     <strong>{groups.length?'没有找到相关成果':'暂时没有成果'}</strong>
     <p>{groups.length?'试试其他标题、格式或内容。':'会话中的代码块和完整回复会保存在这里供你预览。'}</p>
     {groups.length>0&&<button type="button" onClick={()=>{filter('');search.current?.focus()}}>清除搜索</button>}
    </div>}
   </div>
  </dialog>
 }
}
