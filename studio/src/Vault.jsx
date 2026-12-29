'use strict'
const tid=id=>({'data-testid':'vault-'+id})
const stamp=t=>new Date(t).toLocaleString('zh-CN',{hour12:false})
const size=n=>n==null?'—':n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB'
const label={add:'补回',modify:'替换',remove:'移除'}
const flex={flex:'1 1 160px'}

module.exports=React=>{
 const {useState:state,useEffect,useRef}=React
 function Review({children}){
  const ref=useRef(null)
  useEffect(()=>{ref.current?.scrollIntoView({block:'nearest'})},[])
  return <div ref={ref} className="lv-card lv-stack">{children}</div>
 }
 function Tabs({items,current,select}){
  return <div className="lv-row">{items.map(([key,title])=><button key={key} {...tid(key)} aria-pressed={key===current} onClick={()=>select(key)}>{title}</button>)}</div>
 }
 function Mount({data,run,reset,round}){
  const docs=round===4
  return <div className="lv-card lv-stack">
   <div className="lv-row">
    <div className="lv-fill">
     <h3>{data.root?'已选工作区':docs?'选择要整理的文稿目录':'选择要备份的项目目录'}</h3>
     {data.root&&<code>{data.root}</code>}
    </div>
    <button className={data.root?'':'lv-primary'} {...tid('choose')} onClick={()=>run('choose',{},reset,true)}>{data.root?'更换目录':'选择文件夹'}</button>
    {data.root&&<><button onClick={()=>run('state',{},reset,true)}>刷新</button>
     <button onClick={()=>run('release',{},reset,true)}>解除选择</button></>}
   </div>
   {docs?<p>可读取 UTF-8 文稿、字幕、表格和日志，每份最多 512 KB。内置任务在独立线程处理文本。复核后才会写入，保留最近一次修改供撤销。</p>:
   <details><summary>快照范围与限制</summary><p>备份常见文稿、源码、配置、图片、音频和办公文件。跳过隐藏项、敏感文件名和 node_modules，遇到链接会停止。每次最多 1000 份、32 MB，单份最多 8 MB。每个目录最多 50 份快照，共享 512 MB 存储空间。</p>
   <p>快照保存在独立资料库中。请在选择前移走含机密内容的文件。恢复会按清单逐份替换文件，建议先暂停编辑。</p></details>}
  </div>
 }
 function Documents({data,run,insert,...rest}){
  const [rel,choose]=state(''),[text,edit]=state(''),[task,select]=state('unique'),[hash,digest]=state(null)
  const [review,plan]=state(null),[result,worked]=state(null),[newFile,create]=state(false)
  const reset=()=>{choose('');edit('');digest(null);plan(null);worked(null);create(false)}
  const read=rel=>{
   reset()
   if(!rel)return
   run('read',{rel},v=>{choose(rel);edit(v.text);digest(v.hash)})
  }
  const done=()=>{reset();rest.notice('文件已更新，可撤销最近一次写入')}
  return <>
   <Mount {...{data,run,reset,round:4}}/>
   {data.root&&<>
    <div className="lv-row">
     <span className="lv-badge">{data.files.length} 份可用文稿</span>
     <small style={flex}>已跳过 {data.skipped} 项</small>
     {data.undo&&<button {...tid('undo')} onClick={()=>run('previewUndo',{id:data.undo.id},plan)}>撤销「{data.undo.rel}」</button>}
    </div>
    <div className="lv-row">
     <label>从目录读取
      <select {...tid('doc')} value={newFile?'':rel} onChange={e=>read(e.target.value)}>
       <option value="">{data.files.length?'请选择文件':'目录内暂无可读文稿'}</option>
       {data.files.map(f=><option key={f}>{f}</option>)}
      </select>
     </label>
     <button onClick={()=>{reset();create(true)}} {...tid('new')}>新建文稿</button>
    </div>
    {newFile&&<label>文件名<input {...tid('filename')} placeholder="会议记录.md" value={rel} onChange={e=>{choose(e.target.value);plan(null)}}/></label>}
    {!newFile&&rel&&<div className="lv-card lv-row">
     <label>处理磁盘原文
      <select value={task} onChange={e=>select(e.target.value)}>
       <option value="unique">去除重复行</option><option value="trim">清理行尾空白</option><option value="sort">逐行排序</option><option value="count">统计行数与字符</option>
      </select>
     </label>
     <button {...tid('work')} onClick={()=>run('work',{rel,task,expected:hash},r=>{worked(r);if(task!=='count')edit(r.text);plan(null)})}>运行任务</button>
     {result&&<div {...tid('worked')} style={{width:'100%'}}><small>已处理 {result.lines} 行 · {result.ms} 毫秒 · 原文件未修改</small>{task==='count'&&<pre>{result.text}</pre>}</div>}
    </div>}
    {(!!rel||newFile)&&<>
     <label>待写入内容<textarea {...tid('text')} rows={6} value={text} placeholder="在此输入或修改文稿" onChange={e=>{edit(e.target.value);plan(null)}}/></label>
     <div className="lv-row">
      <button className="lv-primary" {...tid('preview')} disabled={!rel} onClick={()=>run('previewWrite',{rel,text,expected:hash},plan)}>预览写入</button>
      <button disabled={!text.trim()} onClick={()=>insert(text)}>插入草稿</button>
     </div>
    </>}
    {review&&<Review>
     <div className="lv-row"><h3 style={flex}>{review.after===null?'移除':review.before===null?'新建':'替换'} · {review.rel}</h3><small>{size(review.bytes)}</small></div>
     <div className="lv-grid"><div>原文<pre>{review.before??'暂无文件'}</pre></div><div>写入后<pre>{review.after??'文件将移除'}</pre></div></div>
     <div className="lv-row">
      <button className="lv-primary" {...tid('commit')} onClick={()=>run('commit',{token:review.token},done,true,()=>plan(null))}>复核并写入</button>
      <button onClick={()=>plan(null)}>取消</button>
     </div>
    </Review>}
   </>}
  </>
 }
 function Snapshots({data,run,notice}){
  const [name,rename]=state(''),[review,plan]=state(null),[success,restored]=state(null)
  const reset=()=>{plan(null);restored(null)}
  const diff=id=>run('diff',{id},r=>{plan(r);restored(null)})
  return <>
   <Mount {...{data,run,reset,round:18}}/>
   {data.root&&<>
    {data.recover&&<div className="lv-card lv-row"><div role="alert" className="lv-fill">上次恢复未完成，请先核对备份。</div><button onClick={()=>diff(data.recover)}>查看恢复前差异</button></div>}
    <div className="lv-row">
     <label>快照名称<input {...tid('label')} maxLength={64} value={name} onChange={e=>rename(e.target.value)} placeholder="例如，交付前初稿"/></label>
     <button className="lv-primary" disabled={!name.trim()} {...tid('capture')} onClick={()=>run('capture',{label:name},s=>{rename('');reset();notice('已备份 '+s.count+' 份文件，跳过 '+s.skipped+' 项')},true)}>保存快照</button>
    </div>
    {success&&<div className="lv-card lv-row" {...tid('restored')}><span className="lv-fill">已恢复 {success.count} 份文件，并保存恢复前的备份。</span><button onClick={()=>diff(success.backup.id)}>预览撤销</button></div>}
    {review&&<Review>
     <h3>恢复「{review.label}」会改变 {review.changes.length} 份文件</h3>
     <p>本次扫描跳过 {review.skipped} 项。以下变更基于当前磁盘内容。</p>
     {!!review.changes.length&&<>
      <div className="lv-list" style={{maxHeight:240,overflow:'auto'}}>
       {review.changes.map(x=><div key={x.rel} className="lv-row"><strong className={x.kind==='remove'?'lv-warn':'lv-pass'}>{label[x.kind]}</strong><code style={flex}>{x.rel}</code><small>{size(x.before)} → {size(x.after)}</small></div>)}
      </div>
      <p>复核后将先保存当前文件，再按清单恢复。标为移除的文件也会从磁盘删除。</p>
     </>}
     <div className="lv-row">
      {!!review.changes.length&&<button className="lv-primary" {...tid('restore')} onClick={()=>run('restore',{token:review.token},v=>{plan(null);restored(v)},true,()=>plan(null))}>复核并恢复</button>}
      <button onClick={()=>plan(null)}>关闭差异</button>
     </div>
    </Review>}
    <div className="lv-row"><h3>本机快照</h3><span className="lv-badge">{data.snapshots.length} / 50</span></div>
    {!data.snapshots.length&&<p>输入名称保存第一个快照。下次选择相同项目目录即可继续查看。</p>}
    {data.snapshots.map(s=><div key={s.id} className="lv-card lv-row">
     <div className="lv-fill"><strong>{s.label}</strong><p>{stamp(s.at)} · {s.count} 份 · {size(s.bytes)}</p></div>
     <button {...tid('diff')} onClick={()=>diff(s.id)}>预览差异</button>
     <button className="lv-danger" disabled={data.recover===s.id} onClick={()=>run('forget',{id:s.id},reset,true)}>移除</button>
    </div>)}
   </>}
  </>
 }

 function Mcp({data,run,notice,insert,call}){
  const [url,address]=state(''),[id,choose]=state(''),[name,select]=state(''),[args,input]=state('{}')
  const [jobs,update]=state([]),[timeout,seconds]=state(10)
  const pending=useRef(new Map()),sequence=useRef(0)
  const server=data.servers.find(s=>s.id===id)||data.servers[0]
  const tool=server?.tools.find(t=>t.name===name)||server?.tools[0]
  const reset=id=>{choose(id);select('');input('{}')}
  const running=jobs.filter(j=>j.pending).length
  const duplicate=()=>[...pending.current.values()].some(j=>j.id===server?.id&&j.name===tool?.name&&j.args===args)
  useEffect(()=>{
   const requests=pending.current
   return ()=>{
    for(const {operationId,id} of requests.values())void call('cancel',{operationId,id}).catch(()=>{})
    requests.clear()
   }
  },[call])
  const patch=(token,changes)=>update(list=>list.map(j=>j.token===token?{...j,...changes}:j))
  async function execute(){
   if(duplicate()||pending.current.size>=8)return
   const token=crypto.randomUUID(),packet={operationId:token,id:server.id,name:tool.name,args,timeout}
   pending.current.set(token,packet)
   const job={token,no:++sequence.current,url:server.url,name:tool.name,pending:true}
   update(list=>[job,...list.filter((j,i)=>j.pending||i<11)])
   notice('')
   try{
    const answer=await call('call',packet)
    if(pending.current.has(token))patch(token,{pending:false,answer})
   }catch(e){if(pending.current.has(token))patch(token,{pending:false,error:e.message})}
   finally{pending.current.delete(token)}
  }
  async function cancel(token){
   const op=pending.current.get(token)
   if(!op)return
   patch(token,{stopping:true})
   try{await call('cancel',{operationId:token,id:op.id})}
   catch(e){if(pending.current.has(token)){notice(e.message);patch(token,{stopping:false})}}
  }
  return <>
   <div className="lv-card lv-stack">
    <div className="lv-row">
     <label>本机 MCP 服务地址<input {...tid('url')} value={url} onChange={e=>address(e.target.value)} placeholder="http://127.0.0.1:8080/mcp"/></label>
     <button {...tid('add')} disabled={!url.trim()||!!running} className="lv-primary" onClick={()=>run('add',{url:url.trim()},s=>{reset(s.id);address('');notice('已添加，启用后才会连接')},true)}>添加服务</button>
    </div>
    <p>仅连接信任的本机 HTTP 服务，端口范围 1024 到 65535。每次操作独立建会话，不携带身份凭据。</p>
   </div>
   {server&&<>
    <div className="lv-row">
     <label style={{flex:'3 1 240px'}}>服务<select value={server.id} onChange={e=>reset(e.target.value)}>{data.servers.map(s=><option key={s.id} value={s.id}>{s.url}</option>)}</select></label>
     <label>超时<select value={timeout} onChange={e=>seconds(+e.target.value)}>{[3,5,10,20,30].map(n=><option key={n} value={n}>{n} 秒</option>)}</select></label>
    </div>
    <div className="lv-row">
     <span className="lv-badge">{server.enabled?server.tools.length+' 个工具':'未启用'}</span>
     <button {...tid('discover')} disabled={!!running} className="lv-primary" onClick={()=>run('discover',{id:server.id,timeout},s=>{reset(s.id);notice('已读取并固定 '+s.tools.length+' 个工具')},true)}>{server.enabled?'重新获取清单':'启用并发现工具'}</button>
     {server.enabled&&<button disabled={!!running} onClick={()=>run('disable',{id:server.id},()=>reset(server.id),true)}>停用</button>}
     <button disabled={!!running} className="lv-danger" onClick={()=>run('remove',{id:server.id},()=>reset(''),true)}>移除地址</button>
    </div>
    {tool&&<>
     <div className="lv-card lv-stack">
      <label>工具<select value={tool.name} onChange={e=>{select(e.target.value);input('{}')}}>{server.tools.map(t=><option key={t.name}>{t.name}</option>)}</select></label>
      <p>{tool.description||'服务未提供说明'}</p>
      <details><summary>查看参数格式与清单指纹</summary><pre>{JSON.stringify(tool.inputSchema,null,2)}</pre><code>{server.pin}</code></details>
      <label>发送参数 · JSON 对象<textarea rows={3} {...tid('args')} value={args} onChange={e=>input(e.target.value)} maxLength={4096} spellCheck="false"/></label>
      <div className="lv-row"><button {...tid('call')} disabled={running>=8||duplicate()} className="lv-primary" onClick={execute}>复核并调用</button>
       <small style={flex}>每次发送前重新检查清单。服务可自行访问网络与文件。</small></div>
     </div>
    </>}
   </>}
   {jobs.length>0&&<section aria-label="本次工具调用" className="lv-stack">
    <div className="lv-row"><h3 style={flex} role="status">{running?'正在处理 '+running+' / 8':'本次调用'}</h3>
     {jobs.length>running&&<button onClick={()=>update(list=>list.filter(j=>j.pending))}>清除结果</button>}</div>
    {!!running&&<small>离开此页会停止连接。工具可能已经执行，请先核实结果。</small>}
    {jobs.map(({token,no,url,name,pending,stopping,error,answer})=><article key={token} className="lv-card lv-stack" {...tid('job')}>
     <div className="lv-row"><div style={flex}><strong>#{no}　{name}</strong><p>{url}</p></div>
      {pending&&<button {...tid('cancel')} disabled={stopping} onClick={()=>cancel(token)}>{stopping?'正在停止…':'停止连接'}</button>}</div>
     {error&&<p role="alert">{error}</p>}
     {answer&&<><details open><summary>{answer.ok?'服务返回':'工具报告错误'}{answer.truncated?' · 已截短':''}</summary><pre {...tid('output')}>{answer.text}</pre></details>
      <div className="lv-row"><button onClick={()=>insert(answer.text)}>插入草稿</button><small>请先检查工具返回的内容。</small></div></>}
    </article>)}
   </section>}
  </>
 }
 function Skills({data,run,notice,insert}){
  const [md,edit]=state(''),[current,select]=state(null),[review,plan]=state(null)
  const [rows,scores]=state([['',''],['',''],['','']])
  const reset=()=>{edit('');select(null);plan(null);scores([['',''],['',''],['','']])}
  const grades=rows.map(([a,b])=>({baseline:+a,candidate:+b}))
  const ready=rows.flat().every(x=>x!==''&&Number(x)>=0&&Number(x)<=5)
  return <>
   <div className="lv-card lv-row">
    <div className="lv-fill"><h3>本机技能</h3><p>选择带有 name 和 description 文件头的 SKILL.md，最多 64 KB。可手动插入正文，不自动执行。</p></div>
    <button className="lv-primary" {...tid('import')} onClick={()=>run('skillPreview',ready?{scores:grades}:{},v=>{reset();plan(v)})}>导入技能</button>
   </div>
   {data.skills.map(s=><div key={s.name} className="lv-row lv-rule">
    <div className="lv-fill"><strong>{s.name}</strong><p>{s.description}</p></div>
    <button {...tid('skillRead')} onClick={()=>run('skillRead',{name:s.name},v=>{reset();select(v);edit(v.md)})}>查看与修订</button>
    <button className="lv-danger" onClick={()=>run('skillDelete',{name:s.name},reset,true)}>移除</button>
   </div>)}
   {current&&<div className="lv-card lv-stack">
    <div className="lv-row"><h3 style={flex}>{current.name}</h3><button onClick={()=>insert(current.body)}>插入现有正文</button></div>
    <label>修订文稿<textarea value={md} onChange={e=>{edit(e.target.value);plan(null)}} rows={6}/></label>
    <p>升级需保留保护行。请根据三次独立测试为两版评分，每次 0 到 5 分，新版平均分须更高。</p>
    {rows.map((row,i)=><div className="lv-row" key={i}><span>第 {i+1} 次</span>{row.map((value,j)=>
     <label key={j}>{j?'新版':'原版'}<input type="number" min={0} max={5} step={0.1} value={value} onChange={e=>{const next=rows.map(r=>[...r]);next[i][j]=e.target.value;scores(next);plan(null)}}/></label>)}</div>)}
    <div className="lv-row"><button disabled={!ready||current.md===md} onClick={()=>run('skillPreview',{md,scores:grades},plan)}>校验修订</button><button onClick={reset}>收起</button></div>
   </div>}
   {review&&<Review>
    <h3>{review.name} · {review.previous?'复核升级':'确认导入'}</h3>
    {review.previous&&<details><summary>查看旧版 · 平均分提升 {review.gain}</summary><pre>{review.previous}</pre></details>}
    <pre>{review.md}</pre>
    <div className="lv-row">
     <button className="lv-primary" {...tid('skillSave')} onClick={()=>run('skillSave',{token:review.token},()=>{reset();notice('技能已保存')},true,()=>plan(null))}>保存到本机</button>
     <button onClick={()=>plan(null)}>取消</button>
    </div>
   </Review>}
  </>
 }
 const SyncKit=require('./SyncKit.jsx')(React)
 function Tools(props){
  const [tab,show]=state('mcp')
  return <><Tabs items={[['mcp','MCP 服务'],['skills','技能库'],['sync','技能与 MCP 同步']]} current={tab} select={show}/>
   {tab==='sync'?<SyncKit {...props}/>:tab==='mcp'?<Mcp key={props.repo||''} {...props}/>:<Skills {...props}/>}
  </>
 }

 function Plugin({plugin,run,insert}){
  const [input,set]=state(''),[output,render]=state('')
  const {id,manifest:m,enabled}=plugin
  return <div className="lv-card lv-stack">
   <div className="lv-row"><h3 className="lv-fill">{enabled?m.name+' · '+m.version:id}</h3><span className="lv-badge">{enabled?'已验签 · 草稿':'已停用'}</span></div>
   {enabled?<><label>模板输入<textarea rows={2} {...tid('input')} maxLength={8000} value={input} onChange={e=>{set(e.target.value);render('')}}/></label>
    {output&&<pre {...tid('template')}>{output}</pre>}</>:<p>签名校验失败或发布者已撤销，请核对公钥。</p>}
   <div className="lv-row">
    {enabled&&<button className="lv-primary" {...tid('render')} onClick={()=>run('render',{id,input},r=>render(r.text))}>生成文本</button>}
    {enabled&&output&&<button onClick={()=>insert(output)}>插入草稿</button>}
    {enabled&&plugin.canRollback&&<button onClick={()=>run('rollback',{id},null,true)}>恢复上一版</button>}
    <button className="lv-danger" onClick={()=>run('uninstall',{id},null,true)}>卸载</button>
   </div>
  </div>
 }
 function Plugins({data,run,notice,insert}){
  const [key,change]=state(null),[pack,review]=state(null)
  return <>
   <div className="lv-card lv-stack">
    <div className="lv-row">
     <div className="lv-fill"><h3>可信发布者</h3><p>从独立渠道取得 Ed25519 公钥，核对指纹后添加。</p></div>
     <button {...tid('key')} onClick={()=>run('trustPreview',{},change)}>选择公钥</button>
    </div>
    {key&&<div className="lv-list"><strong>请核对公钥 SHA-256 指纹</strong><code>{key.fingerprint}</code><div className="lv-row">
     <button className="lv-primary" {...tid('trust')} onClick={()=>run('trust',{token:key.token},()=>change(null),true,()=>change(null))}>确认信任</button>
     <button onClick={()=>change(null)}>取消</button></div></div>}
    {data.publishers.map(fp=><div key={fp} className="lv-row lv-rule"><code style={flex}>{fp}</code><button className="lv-danger" onClick={()=>run('revoke',{fingerprint:fp},()=>review(null),true)}>撤销信任</button></div>)}
   </div>
   <div className="lv-card lv-stack">
    <div className="lv-row"><div className="lv-fill"><h3>签名模板插件</h3><p>仅接受草稿模板，不运行第三方代码。</p></div>
     <button className="lv-primary" {...tid('inspect')} disabled={!data.publishers.length} onClick={()=>{review(null);run('inspect',{},review)}}>选择并验签</button>
    </div>
    <details><summary>查看安装包格式</summary><p>使用 UTF-8 JSON 文件，最多 64 KB。发布者将 manifest 的顶层字段按键名升序排列，使用 JSON.stringify 生成签名内容。signatureB64 为 Ed25519 签名的 Base64 编码。</p>
     <pre>{JSON.stringify({manifest:{pluginId:'studio.notes',name:'笔记',version:'1.0.0',permissions:['draft'],template:'整理 {{input}}'},signatureB64:'…'},null,2)}</pre></details>
    {pack&&<>
     <strong>{pack.manifest.name} · {pack.manifest.version} · {pack.manifest.pluginId}</strong>
     <small>草稿权限 · 发布者指纹</small><code>{pack.fingerprint}</code>
     <pre>{pack.manifest.template}</pre>
     <div className="lv-row"><button className="lv-primary" {...tid('install')} onClick={()=>run('install',{token:pack.token},()=>{review(null);notice('插件已安装')},true,()=>review(null))}>{pack.update?'确认更新':'安装模板'}</button>
      <button onClick={()=>review(null)}>取消</button></div>
    </>}
   </div>
   {data.plugins.map(p=><Plugin key={p.id+p.digest} plugin={p} {...{run,insert}}/>)}
  </>
 }
 function Audit({run}){
  const [log,update]=state(null),[file,saved]=state(null),[filter,select]=state(''),[day,date]=state('')
  const load=()=>run('audit',{},update)
  useEffect(()=>{load()},[])
  const items=log?.items.filter(r=>(!filter||r.round===Number(filter))&&(!day||new Date(r.at).toLocaleDateString('sv-SE')===day))||[]
  return <>
   <div className="lv-card lv-stack">
    <div className="lv-row">
     <div className="lv-fill"><h3>{!log?'正在核验操作记录':log.ok?'哈希链校验通过 · '+log.count+' 条':'校验失败，暂停导出'}</h3><p>仅含工具编号、操作、时间和结果。导出完整记录到新文件。</p></div>
     <button onClick={load}>重新核验</button>
     <button className="lv-primary" {...tid('export')} disabled={!log?.ok||!log.count} onClick={()=>run('exportAudit',{},saved)}>导出 JSONL</button>
    </div>
    {log?.ok&&<details><summary>查看链末指纹</summary><code>{log.headHash}</code></details>}
    {file&&<div {...tid('exported')}>已导出 {file.count} 条 · {file.file}<p>SHA-256</p><code>{file.sha256}</code></div>}
   </div>
   {log?.ok&&<>
    <div className="lv-row">
     <label>最近 200 条 · 按工具筛选<select value={filter} onChange={e=>select(e.target.value)}><option value="">全部工具</option>
      {[...new Set(log.items.map(x=>x.round))].sort((a,b)=>a-b).map(n=><option key={n} value={n}>工具 {n}</option>)}
     </select></label>
     <label>日期<input type="date" value={day} onChange={e=>date(e.target.value)}/></label>
    </div>
    {!items.length&&<p>暂无符合条件的记录</p>}
    {items.map((r,i)=><div className="lv-row lv-rule" key={i}><span className="lv-badge">{String(r.round).padStart(2,'0')}</span>
     <code style={flex}>{r.action}</code><small>{stamp(r.at)}</small><span className={r.status==='ok'?'lv-pass':'lv-warn'}>{r.status==='ok'?'成功':'未完成'}</span>
    </div>)}
   </>}
  </>
 }
 function Supply(props){
  const [tab,show]=state('plugins')
  return <><Tabs current={tab} items={[['plugins','插件管理'],['audit','审计记录']]} select={show}/>{tab==='plugins'?<Plugins {...props}/>:<Audit {...props}/>}</>
 }
 return function Vault(props){
  const {round,call,notice}=props
  const [data,show]=state(null),[busy,working]=state(false),[error,report]=state('')
  const guard=useRef(false),pending=useRef(null)
  const [stopping,stop]=state(false)
  async function cancel(){
   const op=pending.current
   if(!op||stopping)return
   stop(true)
   try{await call('cancel',op)}
   catch(e){if(pending.current===op){notice(e.message);stop(false)}}
  }
  async function run(action,params={},done,refresh=false,fail){
   if(guard.current)return
   guard.current=true;working(true);report('');notice('')
   try{
    if(round===8&&['call','discover'].includes(action)){
     pending.current={id:params.id,operationId:crypto.randomUUID()}
     params={...params,...pending.current}
    }
    const result=await call(action,params)
    pending.current=null
    if(refresh)show(['state','choose','release'].includes(action)?result:await call('state'))
    done?.(result)
   }catch(e){report(e.message);notice(e.message);fail?.()}
   finally{pending.current=null;guard.current=false;working(false);stop(false)}
  }
  useEffect(()=>{run('state',{},show)},[])
  useEffect(()=>()=>{if(pending.current)void call('cancel',pending.current).catch(()=>{})},[call])
  const Panel={4:Documents,8:Tools,18:Snapshots,20:Supply}[round]
  return <>
   {busy&&pending.current&&<div className="lv-row">
    <small role="status" style={flex}>{stopping?'正在停止本次连接…':'正在等待本机服务。停止连接后，请核对工具是否已经执行。'}</small>
    <button {...tid('cancel')} disabled={stopping} onClick={cancel}>停止连接</button>
   </div>}
   <fieldset className="lv-stack" disabled={busy} aria-busy={busy} style={{border:0,padding:0,margin:0,minWidth:0}}>
   {!!data&&<Panel {...props} {...{data,run}}/>}
   {busy&&!pending.current&&<p role="status">正在处理…</p>}
   {!busy&&!data&&error&&<button onClick={()=>run('state',{},show)}>重新加载</button>}
  </fieldset></>
 }
}
