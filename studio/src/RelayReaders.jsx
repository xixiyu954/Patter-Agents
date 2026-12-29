'use strict'
const {handoffSections,replaceSection,filterRows}=require('./features/workbench/reader.cjs')
const documents=['交接单','决策','记忆']

module.exports=function relayReaders(React,{Btn,Section,Icon,Mark,tid,Checklist}){
 const {useState,useRef}=React
 const {ReviewPane}=require('./RelayReview.jsx')(React,{Btn,tid})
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
   {!error&&<Checklist m={m}/>}
   {data.needsIntake&&<small className="rw-reason">尚未抽查接手现场。保存改动后原快照将不再匹配。建议先完成抽查，确需中途换人时可继续保存并重新交接。</small>}
   {error&&<p className="rw-validation" role="status">{error}</p>}
   <div className="rw-actions"><Btn id="save" primary disabled={!changed||!!error} onClick={()=>run('handoff',{body:value,expected:draft.original})}>保存交接单</Btn>
    <small>{changed?'修改尚未保存':data.handoffReady?'已更新，可以交接':'请写下本轮变化'}</small></div>
   {data.guide&&<pre>{data.guide}</pre>}
  </Section>
 }
 function Archive({m}){
  const {data,run}=m
  const [query,search]=useState(''),[index,setIndex]=useState(0),[diff,setDiff]=useState(false)
  const archive=data.archive,stored=archive?.docs[index]??'',live=[data.handoff,data.decisions,data.memory][index]??''
  const clipped=index>0&&live.length>=12000
  const rows=filterRows(data.history,query)
  const pane=archive&&<Section title="快照对照" tag={archive.sha.slice(0,10)}>
   <ReviewPane key={data.key+archive.sha} m={m} sha={archive.sha} {...{index,stored,live,diff,clipped}}>
    <div className="pp-segment" aria-label="快照文件" role="group">
     {documents.map((title,i)=><button {...tid('doc-'+i)} key={title} type="button" aria-pressed={index===i} onClick={()=>setIndex(i)}>{title}</button>)}
    </div>
    <div className="rw-actions"><Btn id="compare" icon="branch" aria-pressed={diff} onClick={()=>setDiff(!diff)}>{diff?'回看原文':'与当前版本比较'}</Btn>
     <Btn id="copy-archive" disabled={!stored} icon="copy" onClick={()=>m.copy(stored,'快照原文已复制。')}>复制原文</Btn></div>
   </ReviewPane>
  </Section>
  return <div className="rw-pair rw-history">
   <Section title="本地快照" tag={data.history.length+' / 40'}>
    {data.history.length>0&&<Search id="find-archive" label="查找快照编号或智能体" value={query} set={search}/>}
    {!rows.length&&<p>{query?'没有匹配的快照。':'首次冻结后，可以回看当时的交接单、决策和记忆。'}</p>}
    <div className="rw-archive-list">{rows.map(h=>{
     const i=data.history.indexOf(h)
     return <button key={h.sha} type="button" aria-pressed={archive?.sha===h.sha} {...tid('archive-'+i)} className="rw-archive-choice"
      onClick={()=>{run('snapshot',{sha:h.sha})}}>
      <Mark agent={h.name} size={22}/><span><b>{h.name}</b><small>{h.sha.slice(0,10)}</small></span><Icon n="small"/>
     </button>
    })}</div>
   </Section>
   {pane||<div className="rw-blank"><Icon n="history"/><b>选择快照查看历史内容</b><p>对照工作文档或项目文件，按变更行留下本机批注。</p></div>}
  </div>
 }
 return {Archive,HandoffEditor,Search}
}
