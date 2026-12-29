'use strict'
const {digest,notebook,anchor,fingerprint}=require('./features/workbench/review942.cjs')
const {compareDocs}=require('./features/workbench/reader.cjs')
module.exports=function review(React,{tid,Btn}){
 const {useState,useMemo,useRef}=React
 function Brief({m}){
  const {data,draft,agent}=m
  const text=digest(data,{...draft,agent})
  const item=data.history?.find(h=>h.sha===data.snapshot)
  return <details className="rw-handoff-digest" {...tid('brief')}>
   <summary>{m.working?'交接预览':'接力摘要'} · 文件与验收依据</summary>
   <pre className="rw-digest-body">{text}</pre>
   <div className="rw-actions">
    <Btn id="copy-brief" disabled={!!data.reviewChanged} onClick={()=>m.copy(text,'摘要已复制。请核对接手人和文件，手动传递。')}>复制摘要</Btn>
    {item&&<Btn id="brief-open" onClick={()=>{m.move('history');m.run('snapshot',{sha:item.sha})}}>对照{m.working?'上次':'冻结'}快照</Btn>}
   </div>
   <small>仅供人工核对。重点、传话与完整证据请查阅接力包原文。批注不会代替审核。</small>
  </details>
 }
 function FilePicker({m,sha,selected,change}){
  const [listing,setListing]=useState(null),[query,search]=useState('')
  const names=listing?.files.filter(f=>f.toLowerCase().includes(query.toLowerCase()))||[]
  const [choice,choose]=useState('')
  const file=names.includes(choice)?choice:names[0]||''
  const earlier=m.data.history[m.data.history.findIndex(r=>r.sha===sha)+1]?.sha
  const [baseline,setBase]=useState('')
  async function load(base){
   const r=await m.inspect('source',{sha,file:'',...(base?{baseline:base}:{})})
   if(!r)return
   if(base!==baseline){search('');choose('');change(null)}
   setBase(base);setListing(r)
  }
  return <div className="rw-file-choices">
   <div className="rw-actions">
    <Btn id="source-list" icon="folder" aria-pressed={!!listing&&!baseline} onClick={()=>load('')}>{listing&&!baseline?'刷新项目文件':'对照当前文件'}</Btn>
    {earlier&&<Btn id="source-history" aria-pressed={!!baseline} onClick={()=>load(earlier)}>与上一快照对比</Btn>}
    {selected&&!listing&&<Btn id="direct-refresh" onClick={async()=>{const r=await m.inspect('source',{sha,file:selected.file});if(r)change(r)}}>重新对照</Btn>}
    {selected&&<Btn id="back-doc" onClick={()=>change(null)}>返回工作文档</Btn>}
    {listing&&<small>{names.length} / {listing.total} 份候选文本{listing.total>listing.files.length?' · 仅列前 2000 份':''}</small>}
   </div>
   {listing&&<>
    {baseline&&<small {...tid('base-pair')}>上次冻结 {baseline.slice(0,10)} → 本次冻结 {sha.slice(0,10)}　{listing.total?'列出变更的项目文本':'没有可对比的项目文本变更'}</small>}
    {listing.total>0&&<div className="rw-file-select">
     <input type="search" {...tid('source-search')} value={query} onChange={e=>search(e.target.value)} aria-label="查找文件路径" placeholder="查找项目文件"/>
     <select {...tid('source-file')} aria-label="待对照文件" value={file} onChange={e=>choose(e.target.value)}>
      {!file&&<option value="">没有匹配文件</option>}{names.map(f=><option key={f} value={f}>{f}</option>)}
     </select>
     <Btn id="source-open" disabled={!file} onClick={async()=>{const r=await m.inspect('source',{sha,file,...(baseline?{baseline}:{})});if(r)change(r)}}>{selected?.file===file?'重新对照':'查看差异'}</Btn>
    </div>}
    <small>只读 · UTF-8 文本，单份最多 192 KiB。{baseline?'只读取两次冻结内容。':'仅列当前可冻结文件。'}</small>
   </>}
  </div>
 }
 function Comparison({m,sha,index,stored,live,source,change}){
  const file=source?.file||['.workbench/HANDOFF.md','.workbench/DECISIONS.md','.workbench/MEMORY_POOL.md'][index]
  const before=source?source.before:stored,after=source?source.after:live
  const version=source?.version||sha+':'+fingerprint(before)+':'+fingerprint(after)
  const changes=useMemo(()=>compareDocs(before,after),[before,after])
  const [issue,report]=useState(''),[tick,redraw]=useState(0),[undo,setUndo]=useState(null)
  const draftKey=JSON.stringify([m.data.root,m.data.branch,sha,file,source?.baseline||''])
  const draft=m.noteDrafts.get(draftKey)
  const [text,setText]=useState(draft?.text||''),[selected,pick]=useState(draft?.selected?.version===version?draft.selected:null),[offset,page]=useState(0)
  function write(value){
   setText(value)
   m.noteDrafts.delete(draftKey)
   if(value)m.noteDrafts.set(draftKey,{text:value,selected})
   if(m.noteDrafts.size>32)m.noteDrafts.delete(m.noteDrafts.keys().next().value)
  }
  React.useEffect(()=>{
   if(selected&&selected.version!==version){pick(null);report('版本有变化，批注草稿已保留。请重新选择行。')}
  },[selected,version])
  const panel=useRef(null),editor=useRef(null)
  const book=useMemo(()=>{
   try{const store=notebook(window.localStorage,m.data,file);return {store,items:store.list()}}
   catch{return {items:[],error:'无法读取本机批注，请检查存储权限或备份。'}}
  },[m.data.root,m.data.branch,file,tick])
  const places=useMemo(()=>book.items.map(n=>anchor(n,version,changes)),[book,version,changes])
  const marks=new Set(places.filter(loc=>loc.kind==='exact').map(loc=>loc.index))
  const count=80,start=Math.min(offset,Math.max(0,Math.floor((changes.length-1)/count)*count))
  function jump(i){
   page(Math.floor(i/count)*count)
   requestAnimationFrame(()=>panel.current?.querySelector('[data-line-index="'+i+'"]')?.focus())
  }
  function editRow(i){
   if(selected&&selected.index!==i&&text.trim()){report('请先保存或取消当前批注。');return}
   report('');pick({index:i,version})
   if(text)m.noteDrafts.set(draftKey,{text,selected:{index:i,version}})
   requestAnimationFrame(()=>editor.current?.focus())
  }
  function commit(fn){
   try{fn();redraw(tick+1);report('')}
   catch(err){report(err?.name==='QuotaExceededError'?'本机存储空间不足，未保存。':err.message||'未能保存批注。')}
  }
  async function save(){
   if(selected?.version!==version||!changes[selected.index])return report('文件版本已更新。请保留文字并重新选择变更行。')
   const current=await m.inspect(source?'source':'snapshot',source?{sha,file,...(source.baseline?{baseline:source.baseline}:{})}:{sha})
   if(!current)return report('无法核对文件，批注未保存。请刷新并重试。')
   if(source&&current.version!==version){
    change(current);pick(null)
    return report('文件刚刚更新，已刷新差异。草稿已保留，请重新选择变更行。')
   }
   commit(()=>{
    const note=book.store.append(version,changes[selected.index],text)
    setUndo({created:true,note});write('');pick(null)
   })
  }
  const added=changes.reduce((n,r)=>n+(r.sign==='+'),0)
  return <div className="rw-diff-review" ref={panel}>
   <div className="rw-line"><b>{file}{source?.added?' · 新文件':source?.deleted?' · 已删除':''}</b><small>{source?.baseline?'上次':'快照'} −{changes.length-added}　{source?.baseline?'本次':'当前'} +{added}</small></div>
   {before.length+after.length>45000&&<small>较大段落按整段增删展示，请连同上下文核对。</small>}
   {!changes.length?<p className="rw-success" {...tid('unchanged')}>文本内容一致（忽略换行格式及末尾换行）</p>:<>
    <small>点击变更行添加本机批注 · ● 已批注</small>
    <div className="rw-diff-rows" {...tid('compare-result')}>
     {changes.slice(start,start+count).map((r,i)=><button key={start+i} type="button" {...tid('line-'+(start+i))}
      data-line-index={start+i} data-sign={r.sign} aria-pressed={selected?.index===start+i} disabled={!book.store}
      onClick={()=>editRow(start+i)}><span>{marks.has(start+i)?'● ':''}{r.sign+' '+r.line+'  '}</span><code>{r.text||' '}</code></button>)}
    </div>
    {changes.length>count&&<div className="rw-actions"><Btn id="prev-changes" disabled={!start} onClick={()=>page(start-count)}>上一页</Btn>
     <small>{start+1}–{Math.min(start+count,changes.length)} / {changes.length}</small><Btn id="more" disabled={start+count>=changes.length} onClick={()=>page(start+count)}>下一页</Btn></div>}
   </>}
   {(selected||text)&&<div className="rw-note-editor">
    <label>{selected?'批注 '+changes[selected.index]?.sign+' '+changes[selected.index]?.line:'待定位批注'}
     <textarea rows={2} maxLength={1000} {...tid('line-note')} ref={editor} value={text} placeholder="记录复核意见，仅保存在此设备" onChange={e=>write(e.target.value)}
      onKeyDown={e=>{if(e.ctrlKey&&e.key==='Enter'&&!e.nativeEvent.isComposing&&selected&&text.trim()){e.stopPropagation();e.preventDefault();save()}}}/></label>
    <div className="rw-actions"><Btn id="line-save" primary disabled={!selected||!text.trim()} onClick={save}>保存批注</Btn>
     <Btn id="line-cancel" onClick={()=>{pick(null);write('');report('')}}>取消</Btn></div>
   </div>}
   {(issue||book.error)&&<p role="alert" className="rw-reason">{issue||book.error}</p>}
   {(book.items.length>0||undo)&&<div className="rw-line"><b aria-live="polite">本机批注 · {book.items.length}</b>
    {undo&&<Btn id="line-undo" onClick={()=>commit(()=>{if(undo.created)book.store.remove(undo.note);else book.store.restore(undo.note);setUndo(null)})}>
     {undo.created?'撤销新增':'撤销删除'}</Btn>}</div>}
   {book.items.map((n,i)=>{
    const loc=places[i]
    return <article className="rw-diff-note" key={n.id} {...tid('note-'+i)} data-location={loc.kind}>
     <div className="rw-line"><small>{n.version.slice(0,10)} · {n.sign}{n.line}　{new Date(n.at).toLocaleString('zh-CN')}</small>
      <div className="rw-actions">{loc.kind==='stale'?<small>原版本已失效 · 需人工核对</small>:
       <Btn id={'note-jump-'+i} onClick={()=>jump(loc.index)}>{loc.kind==='exact'?'定位原行':'版本已变 · 核对候选行 '+changes[loc.index].line}</Btn>}
       <Btn id={'note-remove-'+i} onClick={()=>commit(()=>{book.store.remove(n);setUndo({note:n})})}>删除</Btn></div></div>
     <p>{n.body}</p>
    </article>
   })}
  </div>
 }
 function ReviewPane({m,sha,index,stored,live,diff,clipped,children}){
  const [source,change]=useState(m.focusFile?.sha===sha?m.focusFile:null)
  return <>
   <FilePicker m={m} sha={sha} selected={source} change={change}/>
   {!source&&children}
   {source||diff&&!clipped?<Comparison key={source?source.file+'@'+(source.baseline||''):index} {...{m,sha,index,stored,live,source,change}}/>:
    diff?<p>当前记录仅显示末尾，为避免误判，请先核对完整文件。</p>:<pre className="rw-archive">{stored||'此文档为空'}</pre>}
  </>
 }
 return {ReviewPane,Brief}
}
