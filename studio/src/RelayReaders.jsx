'use strict'
const {handoffSections,replaceSection,filterRows,compareDocs}=require('./features/workbench/reader.cjs')
const documents=['交接单','决策','记忆']
const stamp=t=>new Date(t).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})

module.exports=function relayReaders(React,{Btn,Section,Icon,Mark,tid}){
 const {useState,useRef,useMemo}=React
 function Search({id,label,value,set}){
  return <div className="rw-search"><Icon n="search"/>
   <input type="search" maxLength={128} {...tid(id)} aria-label={label} placeholder={label} value={value}
    onChange={e=>set(e.target.value)} onKeyDown={e=>{
     if(e.key==='Escape'&&value&&!e.nativeEvent.isComposing){e.stopPropagation();e.preventDefault();set('')}
    }}/>
  </div>
 }
 function HandoffEditor({m}){
  const {draft,edit,data,run}=m
  const value=draft.handoff??data.handoff
  const parts=handoffSections(value)
  const [source,showSource]=useState(!parts)
  // Keep trailing line breaks during IME input, independent of Markdown spacing.
  const typing=useRef()
  const raw=source||!parts,changed=draft.handoff!==undefined
  const editing=typing.current?.value===value?typing.current:null
  const invalid=!parts||parts.some(p=>!p.value.trim())
  const error=invalid?'请依次填好已完成、改动文件、未解决和下一步。':value.length>800?'请精简 '+(value.length-800)+' 个字符。':''
  const placeholders=['明确完成了哪些工作','填写文件路径，没有可写「无」','保留卡点或未核实的事项','建议下一位先做什么']
  function change(i,text){
   const next=replaceSection(value,i,text)
   if(next!==null){typing.current={i,value:next,text};edit('handoff',next)}
  }
  return <Section title="本轮交接单" tag={value.length+' / 800'}>
   <div className="rw-line"><div className="pp-segment rw-mode" aria-label="编辑方式" role="group">
    <button type="button" {...tid('mode-form')} aria-pressed={!raw} disabled={!parts} onClick={()=>showSource(false)}>分栏填写</button>
    <button type="button" {...tid('mode-raw')} aria-pressed={raw} onClick={()=>{typing.current=null;showSource(true)}}>原文</button>
   </div><Btn id="stop" icon="copy" onClick={()=>run('stop')}>收尾指令</Btn></div>
   {raw?<label>Markdown 原文<textarea {...tid('input-handoff')} rows={11} value={value}
    onChange={e=>edit('handoff',e.target.value)}/></label>:parts.map((p,i)=>
     <label key={i}>{p.label}<textarea {...tid('part-'+i)} rows={2} value={editing?.i===i?editing.text:p.value}
      placeholder={placeholders[i]} onChange={e=>change(i,e.target.value)}/></label>)}
   {error&&<p className="rw-validation" role="status">{error}</p>}
   <div className="rw-actions"><Btn id="save" primary disabled={!changed||!!error} onClick={()=>run('handoff',{body:value,expected:draft.original})}>保存交接单</Btn>
    <small>{changed?'修改尚未保存':data.handoffReady?'已更新，可以交接':'请写下本轮变化'}</small></div>
   {data.guide&&<pre>{data.guide}</pre>}
  </Section>
 }
 function Inbox({m}){
  const [query,search]=useState(''),[to,select]=useState('')
  const {data}=m
  const rows=filterRows(data.messages,query).filter(msg=>!to||msg.To===to)
  return <Section title="传话记录" tag={rows.length+' / '+data.messages.length+' 条'}>
   {data.messages.length>0&&<div className="rw-filters"><Search id="find-message" label="查找传话或节点" value={query} set={search}/>
    <select {...tid('inbox-for')} aria-label="按收件人筛选" value={to} onChange={e=>select(e.target.value)}>
     <option value="">全部收件人</option>{Array.from(new Set(data.messages.map(row=>row.To))).map(a=><option key={a}>{a}</option>)}
    </select></div>}
   {!rows.length&&<div className="rw-blank">{data.messages.length?<><span>没有匹配的传话</span>
    <Btn id="reset-inbox" onClick={()=>{search('');select('')}}>清除筛选</Btn></>:'还没有传话'}</div>}
   {rows.map(msg=>{
    const i=data.messages.indexOf(msg)
    return <div key={i} className="rw-record">
     <div className="rw-line"><span className="rw-writer"><Mark agent={msg.From} size={18}/><b>{msg.From}</b><Icon n="arrow"/><Mark agent={msg.To} size={18}/>{msg.To}</span></div>
     <p>{msg.Payload}</p><div className="rw-line"><small>{msg.NodeId} · {stamp(msg.At)}</small>
      <Btn id={'copy-'+i} icon="copy" onClick={()=>m.copy(msg.Payload,'传话已复制，尚未发送。')}>复制原文</Btn></div>
    </div>
   })}
   {data.messages.length>=40&&<small>仅检索最近 40 条本地传话。</small>}
  </Section>
 }
 function Archive({m}){
  const {data,run}=m
  const [query,search]=useState(''),[index,setIndex]=useState(0),[diff,setDiff]=useState(false),[limit,setLimit]=useState(80)
  const archive=data.archive,stored=archive?.docs[index]??'',live=[data.handoff,data.decisions,data.memory][index]??''
  const clipped=index>0&&live.length>=12000
  const rows=filterRows(data.history,query)
  const changes=useMemo(()=>diff&&!clipped?compareDocs(stored,live):[],[stored,live,diff,clipped])
  const pane=archive&&<Section title="只读预览" tag={archive.sha.slice(0,10)}>
   <div className="pp-segment" aria-label="快照文件" role="group">
    {documents.map((title,i)=><button {...tid('doc-'+i)} key={title} type="button" aria-pressed={index===i} onClick={()=>{setIndex(i);setLimit(80)}}>{title}</button>)}
   </div>
   <div className="rw-actions"><Btn id="compare" icon="branch" aria-pressed={diff} onClick={()=>{setDiff(!diff);setLimit(80)}}>{diff?'回看原文':'与当前版本比较'}</Btn>
    <Btn id="copy-archive" disabled={!stored} icon="copy" onClick={()=>m.copy(stored,'快照原文已复制。')}>复制原文</Btn></div>
   {!diff?<pre className="rw-archive">{stored||'此文档为空'}</pre>:clipped?<p>当前记录仅显示末尾，为避免误判，请先核对完整文件。</p>:
    !changes.length?<p className="rw-success" {...tid('unchanged')}>与当前版本一致</p>:<>
     <small>− 快照行　＋ 当前行　·　共 {changes.length} 行变化</small>
     <pre className="rw-archive" {...tid('compare-result')}>{changes.slice(0,limit).map((row,i)=><span key={i} className={row.sign==='+'?'rw-add':'rw-del'}>{row.sign+' '+row.line+'  '+row.text+'\n'}</span>)}</pre>
     {changes.length>limit&&<Btn id="more" onClick={()=>setLimit(limit+200)}>继续查看 · 剩余 {changes.length-limit} 行</Btn>}
    </>}
  </Section>
  return <div className="rw-pair rw-history">
   <Section title="本地快照" tag={data.history.length+' / 40'}>
    {data.history.length>0&&<Search id="find-archive" label="查找快照编号或智能体" value={query} set={search}/>}
    {!rows.length&&<p>{query?'没有匹配的快照。':'首次冻结后，可以回看当时的交接单、决策和记忆。'}</p>}
    <div className="rw-archive-list">{rows.map(h=>{
     const i=data.history.indexOf(h)
     return <button key={h.sha} type="button" aria-pressed={archive?.sha===h.sha} {...tid('archive-'+i)} className="rw-archive-choice"
      onClick={()=>{setLimit(80);run('snapshot',{sha:h.sha})}}>
      <Mark agent={h.name} size={22}/><span><b>{h.name}</b><small>{h.sha.slice(0,10)}</small></span><Icon n="small"/>
     </button>
    })}</div>
   </Section>
   {pane||<div className="rw-blank"><Icon n="history"/><b>选择快照查看历史内容</b><p>可以对照当前项目的三个文档，不会改写文件。</p></div>}
  </div>
 }
 return {Archive,Inbox,HandoffEditor,Search}
}
