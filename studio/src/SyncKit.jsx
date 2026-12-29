'use strict'
const tid=id=>({'data-testid':'sync-'+id})
const when=at=>new Date(at).toLocaleString('zh-CN',{hour12:false})
const target=direction=>direction==='export'?'项目清单':'淅语本机库'

module.exports=React=>{
 const {useEffect,useRef,useState}=React

 function Change({item}){
  const {before,after,key,kind}=item
  const action=before===null?'新增':after===null?'移除':'替换'
  const label=<><b className={before===null?'lv-pass':''}>{action}</b>　{kind==='skill'?'技能':'MCP'} · {key}</>
  if(kind==='mcp')return <div className="sync942-line">{label}</div>
  return <details className="sync942-line">
   <summary>{label}</summary>
   <div className={before&&after?'lv-grid':''}>
    {before&&<div>原文<pre tabIndex={0}>{before}</pre></div>}
    {after&&<div>写入后<pre tabIndex={0}>{after}</pre></div>}
   </div>
  </details>
 }
 function Diff({view,commit,cancel}){
  const heading=useRef(null)
  useEffect(()=>{heading.current?.focus({preventScroll:true});heading.current?.scrollIntoView({block:'nearest'})},[view])
  const {file,restore,removeFile,direction,changes,unchanged,skipped,conflicts,token}=view
  return <section className="sync942-diff lv-stack" aria-label="同步差异" {...tid('diff')}>
   <header>
    <h3 tabIndex={-1} ref={heading}>{restore?'恢复':'同步到'}{target(direction)} · {changes.length} 项变更</h3>
    <code>{file}</code>
   </header>
   {removeFile&&<p>该清单由本次同步创建。恢复时将移除此文件。</p>}
   {restore&&direction==='import'&&<p>仅移除上次新增且未被修改的条目，项目清单保持原样。</p>}
   {!!changes.length&&<div className="sync942-changes" tabIndex={0} aria-label="逐项差异">
    {changes.map(x=><Change key={x.kind+'-'+x.key} item={x}/>)}
   </div>}
   {!!unchanged&&<p>已一致的 {unchanged} 项保持原样。</p>}
   {!!skipped&&<p role="status">跳过 {skipped} 项不符合纯文字或本机地址要求的内容。</p>}
   {!!conflicts.length&&<p role="status">保留 {conflicts.length} 项同名技能的本机版本。请在「技能库」中复核修订并完成三组评测。<br/>{conflicts.join('、')}</p>}
   {!token&&!unchanged&&!skipped&&!conflicts.length&&<p>来源中还没有可同步的技能或地址。</p>}
   <div className="lv-row">
    {token&&<button className="lv-primary" {...tid('commit')} onClick={commit}>{restore?'复核并恢复':'备份并同步'}</button>}
    <button {...tid('cancel')} onClick={cancel}>{token?'取消':'关闭差异'}</button>
    {token&&<small className="lv-fill">还需系统确认。预览 5 分钟内有效，内容变化会停止写入。</small>}
   </div>
  </section>
 }

 return function SyncKit({data,run,notice,call}){
  const [view,setView]=useState(null),[history,showHistory]=useState(null)
  const [revision,reload]=useState(0),[offset,page]=useState(0)
  const opener=useRef(null)
  useEffect(()=>{
   let active=true
   call('syncHistory',{offset}).then(rows=>{
    if(!active)return
    if(!rows.length&&offset){page(offset-20);notice('已到最早的备份');return}
    showHistory(rows)
   },()=>{if(active)showHistory(false)})
   return ()=>{active=false}
  },[call,revision,offset])
  const inspect=(event,mode,id)=>{
   opener.current=event.currentTarget
   setView(null)
   if(id)run('syncRestore',{id},setView)
   else run('syncPreview',{direction:mode},setView)
  }
  const close=()=>{
   if(view.token)void call('syncCancel',{token:view.token}).catch(()=>{})
   setView(null);opener.current?.focus()
  }
  const commit=()=>run('syncCommit',{token:view.token},result=>{
   notice((view.restore?'已恢复 ':'已备份并同步 ')+result.count+' 项至'+target(view.direction))
   setView(null)
   page(0);reload(x=>x+1)
  },true,()=>{setView(null);reload(x=>x+1)})
  return <div className="sync942 lv-stack">
   <div>
    <h3>项目与本机库</h3>
    <p>本机有 {data.skills.length} 项技能、{data.servers.length} 个 MCP 地址。选择项目后先看差异，只合并有变化的条目。</p>
   </div>
   <div className="lv-grid sync942-actions">
    <div>
     <button {...tid('export')} onClick={e=>inspect(e,'export')}>本机库 <span aria-hidden="true">→</span> 项目</button>
     <p>生成或更新 patter-tools.json，替换项目内的同名技能。</p>
    </div>
    <div>
     <button {...tid('import')} onClick={e=>inspect(e,'import')}>项目 <span aria-hidden="true">→</span> 本机库</button>
     <p>只添加新条目，保留本机修订。新服务默认停用。</p>
    </div>
   </div>
   {view&&<Diff view={view} commit={commit} cancel={close}/>}
   <details className="sync942-policy">
    <summary>只同步纯文字技能和本机地址</summary>
    <p>仅操作所选项目的 patter-tools.json 和淅语本机库。不启用服务，不执行技能，不修改其他客户端设置。项目清单是明文，请确认项目的共享范围。</p>
    <p>最多 64 项技能、16 个地址，合计 512 KB。技能仅含 name、description 和纯文字正文。地址限本机 HTTP 的根路径、/mcp 或 /sse。请勿放入凭据、链接或脚本。</p>
   </details>
   <section className="lv-stack lv-rule" aria-label="同步备份">
    <div className="lv-row">
     <h3 className="lv-fill">本机备份</h3>
     <button {...tid('refresh')} onClick={()=>{page(0);reload(n=>n+1)}}>刷新</button>
    </div>
    {history===null?<p role="status">正在读取备份…</p>:history===false?<p role="alert">未能读取备份，请检查本机资料。</p>:
     !history.length?<p>首次同步后可在这里预览恢复。恢复前会核对内容，保留后续编辑。</p>:
     <>
      <p>恢复项目清单时，请重新选择原项目目录。</p>
      {history.map(({id,file,direction,count,at,damaged})=>damaged?<p role="alert" key={id}>此份备份校验失败，已停用恢复。</p>:<div key={id} className="lv-row sync942-backup">
       <div className="lv-fill"><strong>{target(direction)} · {count} 项</strong>　<small>{when(at)}</small><br/><code>{file}</code></div>
       <button {...tid('restore')} onClick={e=>inspect(e,'restore',id)} aria-label={'预览恢复'+target(direction)+' '+when(at)}>预览恢复</button>
      </div>)}
      {(offset>0||history.length===20)&&<div className="lv-row">
       <button disabled={!offset} onClick={()=>page(offset-20)}>较新备份</button>
       <small aria-live="polite">第 {offset/20+1} 页</small>
       <button disabled={history.length<20} onClick={()=>page(offset+20)}>较早备份</button>
      </div>}
     </>}
   </section>
  </div>
 }
}
