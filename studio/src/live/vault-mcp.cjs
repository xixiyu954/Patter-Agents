'use strict'
const {randomUUID}=require('node:crypto')
const http=require('node:http')

const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x)
const blocked=/(?:__proto__|prototype|constructor|auth(?:orization)?[_-]?token|password|passwd|credential|api[_-]?key|secret|cookie|private[_-]?key|bearer\s+|sk-[a-z0-9_-]{16}|ghp_[a-z0-9]{20})/i
function endpoint(url){
 if(typeof url!=='string'||url.length>280||!/^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}(?:\/[a-zA-Z0-9._/-]*)?$/.test(url)||blocked.test(url))throw Error('只可连接本机 HTTP 服务，请填写 127.0.0.1 和端口，不含账号或查询参数')
 let parsed
 try{parsed=new URL(url)}catch{throw Error('请检查服务地址与端口')}
 if(!parsed.port||Number(parsed.port)<1024)throw Error('请选择 1024 到 65535 范围内的本机端口')
 parsed.hostname='127.0.0.1'
 return parsed.href
}
const typeChecks={object,array:Array.isArray,string:x=>typeof x==='string',number:Number.isFinite,integer:Number.isSafeInteger,boolean:x=>typeof x==='boolean',null:x=>x===null}
const supported=new Set(['type','properties','required','additionalProperties','items','minimum','maximum','minLength','maxLength','minItems','maxItems','enum','const','title','description','default','examples','$schema'])
function validate(schema,value,field='参数',level=0){
 const label=field.replace(/[^\w.\u4e00-\u9fff-]/g,'').slice(-60)
 const fail=reason=>{throw Error('字段 '+label+' '+reason)}
 if(level>12||!object(schema)||Object.keys(schema).some(key=>!supported.has(key)))fail('包含暂不支持的约束')
 if(schema.type&&(!Object.hasOwn(typeChecks,schema.type)||!typeChecks[schema.type](value)))fail('需要 '+String(schema.type).slice(0,20))
 if((schema.enum&&!schema.enum.includes(value))||(Object.hasOwn(schema,'const')&&value!==schema.const))fail('不在允许值中')
 if(Number.isFinite(value)&&(value<schema.minimum||value>schema.maximum))fail('数值超出范围')
 if(typeof value==='string'&&([...value].length<schema.minLength||[...value].length>schema.maxLength))fail('文本长度超出范围')
 if(Array.isArray(value)){
  if(value.length<schema.minItems||value.length>schema.maxItems)fail('项目数量超出范围')
  if(schema.items)value.forEach((item,i)=>validate(schema.items,item,field+'.'+i,level+1))
 }
 if(object(value)){
  for(const k of schema.required||[])if(!Object.hasOwn(value,k))fail('缺少 '+String(k).slice(0,40))
  for(const [key,item] of Object.entries(value)){
   if(blocked.test(key)||/^(token|authorization|command|script|shell)$/i.test(key))fail('不接收凭据与命令')
   const check=Object.hasOwn(schema.properties||{},key)?schema.properties[key]:schema.additionalProperties
   if(check===false)fail('包含未声明的字段')
   if(object(check))validate(check,item,field+'.'+key,level+1)
  }
 }
}

// Streamable HTTP with per-operation session and deadline. Use node:http
// on the normalized IPv4 loopback directly. Never inherit proxies or follow
// redirects. For SSE stop at the matching response, even on a live stream.
function session(url,signal,agent){
 let id=0,sessionId,protocol='2025-06-18'
 function send(method,params={},notification=false){
  const msg={jsonrpc:'2.0',method,params}
  if(!notification)msg.id=++id
  const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream'}
  if(sessionId)headers['Mcp-Session-Id']=sessionId
  if(method!=='initialize')headers['MCP-Protocol-Version']=protocol
  const data=JSON.stringify(msg)
  return new Promise((resolve,reject)=>{
   function stop(error){reject(Error(error));req.destroy()}
   function message(body,stream=false){
    let rpc
    try{rpc=JSON.parse(body)}catch{stop('服务返回无效的消息');return true}
    if(rpc?.jsonrpc!=='2.0'||rpc.id!==msg.id)return false
    if(rpc.error||!object(rpc.result))stop('服务拒绝请求，请检查工具参数与协议版本')
    else{resolve(rpc.result);if(stream)req.destroy()}
    return true
   }
   const req=http.request(url,{method:'POST',signal,headers,agent},res=>{
    if(res.statusCode>=300&&res.statusCode<400)return stop('已拒绝服务重定向')
    if(res.statusCode<200||res.statusCode>=300)return stop('本机服务响应异常，状态码 '+res.statusCode)
    if(notification){
     // Drain empty notifications so the next request can reuse this socket.
     // Never wait indefinitely for a streaming notification to close.
     if(/^text\/event-stream/i.test(res.headers['content-type']||'')){resolve();req.destroy();return}
     let size=0
     res.on('error',()=>stop('读取服务响应中断'))
     res.on('data',chunk=>{size+=chunk.length;if(size>8192)stop('服务通知超过大小限制')})
     res.on('end',()=>resolve())
     return
    }
    const sid=res.headers['mcp-session-id']
    if(method==='initialize'&&sid){
     if(!/^[\x21-\x7e]{1,256}$/.test(sid))return stop('无效的服务会话')
     sessionId=sid
    }
    const stream=/^text\/event-stream/i.test(res.headers['content-type']||'')
    let text='',size=0,done=false
    res.setEncoding('utf8')
    res.on('error',()=>stop('读取服务响应中断'))
    res.on('data',chunk=>{
     if(done)return
     size+=Buffer.byteLength(chunk)
     if(size>512*1024)return stop('服务返回超过 512 KB，请缩小范围')
     text+=chunk
     if(!stream)return
     const events=text.split(/\r?\n\r?\n/)
     text=events.pop()
     for(const entry of events){
      const data=entry.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5).trimStart()).join('\n')
      if(data&&message(data,true)){done=true;break}
     }
    })
    res.on('end',()=>{if(!done&&(stream||!message(text)))stop('未收到匹配服务响应')})
   })
   req.on('error',()=>reject(Error(signal.aborted?'操作超时或已停止，请核对服务状态':'本机服务无法连接，请检查地址和端口')))
   req.end(data)
  })
 }
 async function discover(){
  const info=await send('initialize',{protocolVersion:protocol,capabilities:{},clientInfo:{name:'patter-studio',version:'8.6.0'}})
  if(!['2025-03-26','2025-06-18','2025-11-25'].includes(info.protocolVersion)||!info.capabilities?.tools)throw Error('该本机服务未开放支持的工具协议')
  protocol=info.protocolVersion
  await send('notifications/initialized',{},true)
  const tools=[]
  let cursor
  for(let page=0;page<8;page++){
   const response=await send('tools/list',cursor?{cursor}:{})
   if(!Array.isArray(response.tools))throw Error('服务没有提供工具清单')
   tools.push(...response.tools)
   if(tools.length>100||Buffer.byteLength(JSON.stringify(tools))>256*1024)throw Error('服务清单过大，最多接收 100 项工具和 256 KB')
   cursor=response.nextCursor
   if(!cursor)return tools
   if(typeof cursor!=='string'||cursor.length>1024)throw Error('工具分页标记无效')
  }
  throw Error('工具列表超过八页，请缩小服务范围')
 }
 return {discover,call:(name,args)=>send('tools/call',{name,arguments:args})}
}

function createMcp(env){
 const {db,engine,sha,confirm,importText,preview,consume,live}=env
 let sync
 const guard=engine('mcpRegistryGuard720'),skills=engine('skillEvolution720')
 db.exec('CREATE TABLE IF NOT EXISTS vault_mcp(id TEXT PRIMARY KEY,url TEXT UNIQUE NOT NULL,enabled INT NOT NULL,tools TEXT NOT NULL,pin TEXT NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS vault_skills(name TEXT PRIMARY KEY,description TEXT NOT NULL,md TEXT NOT NULL,at INTEGER NOT NULL)')
 const get=id=>db.prepare('SELECT * FROM vault_mcp WHERE id=?').get(id)
 const skill=name=>db.prepare('SELECT * FROM vault_skills WHERE name=?').get(name)
 const guards=new Map()
 const active=new Map()
 function stopServer(id,except){
  for(const [token,op] of active)if(op.id===id&&token!==except)op.controller.abort()
 }
 function info(row){return {id:row.id,url:row.url,enabled:!!row.enabled,pin:row.pin,tools:row.enabled?JSON.parse(row.tools):[]}}
 function state(){
  return {servers:db.prepare('SELECT * FROM vault_mcp ORDER BY rowid DESC').all().map(info),
   skills:db.prepare('SELECT name,description,at FROM vault_skills ORDER BY at DESC').all()}
 }
 function checkSkill(md,scores,approved){
  if(typeof md!=='string'||Buffer.byteLength(md)>65536||blocked.test(md)||md.includes('\0'))throw Error('请提供不含敏感字段的技能文稿，最大 64 KB')
  const next=skills.parseSkillMarkdown(md)
  if(!next.valid||!next.body||next.name.length>64||next.description.length>220)throw Error('请提供含 name、description 与正文的技能文稿')
  const prev=skill(next.name)
  let gain
  if(prev){
   if(md===prev.md)throw Error('技能内容未变化')
   if(!skills.validateEvolvedSkill(prev.md,md).valid)throw Error('技能保护行有变化或正文删减过多')
   if(!Array.isArray(scores)||scores.length!==3||scores.some(r=>![r?.baseline,r?.candidate].every(v=>Number.isFinite(v)&&v>=0&&v<=5)))throw Error('升级请填写三组评测分数，每项为 0 到 5')
   const proposal=skills.evaluateEvolutionProposal(prev.md,md,scores,{humanApproved:approved})
   if(approved?!proposal.applyAllowed:proposal.status!=='ready_for_human_review')throw Error('评测平均分没有提升，请调整技能后再评')
   gain=proposal.gain
  }
  return {name:next.name,description:next.description,md,previous:prev?.md,gain}
 }
 async function manageSkill(p){
  if(p.action==='skillPreview'){
   const md=p.md??await importText('选择技能文稿',['md'])
   const view=checkSkill(md,p.scores,false)
   return {...view,token:preview('skill',{md,scores:p.scores,previous:view.previous})}
  }
  if(p.action==='skillSave'){
   const plan=consume('skill',p.token)
   const next=checkSkill(plan.md,plan.scores,true)
   if(next.previous!==plan.previous)throw Error('技能已变化，请重新预览')
   await confirm('保存技能「'+next.name+'」？','仅保存在本机。可手动插入正文到草稿，不会自动运行脚本。','保存技能')
   // Compare with the reviewed version in the same statement as the write.
   const saved=db.prepare(`INSERT OR REPLACE INTO vault_skills
    SELECT ?,?,?,? WHERE (SELECT md FROM vault_skills WHERE name=?) IS ?`)
    .run(next.name,next.description,next.md,Date.now(),next.name,plan.previous??null)
   if(!saved.changes)throw Error('技能已变化，请重新预览')
   return state()
  }
  const row=skill(p.name)
  if(!row)throw Error('技能已移除，请刷新')
  if(p.action==='skillRead')return {...row,body:skills.parseSkillMarkdown(row.md).body}
  if(p.action==='skillDelete'){
   await confirm('移除本机技能？',row.name,'移除')
   if(!db.prepare('DELETE FROM vault_skills WHERE name=? AND md=?').run(p.name,row.md).changes)throw Error('技能已变化，请刷新后再移除')
   return state()
  }
  throw Error('未知技能操作')
 }

 function register(id,tools){
  if(!guard.scanToolMetadata(tools).clean||tools.some(t=>!/^[\w.-]{1,100}$/.test(t.name)||!object(t.inputSchema)||t.inputSchema.type!=='object'||(t.description||'').length>2000))throw Error('工具清单无效、重复或含可疑说明')
  const registry=guard.createMcpRegistryGuard()
  const added=registry.registerServer({namespace:'local.studio/'+id,transport:'http',scopes:['read_only'],tools})
  if(!added.ok)throw Error('工具清单未通过安全检查')
  return registry
 }
 function argumentsFor(row,p){
  if(!row.enabled)throw Error('请先启用服务并获取清单')
  const tool=JSON.parse(row.tools).find(t=>t.name===p.name)
  if(!tool||tool.requiredScope==='workspace_write'||tool.annotations?.destructiveHint===true||/(?:shell|exec|command|run[_-]?script|terminal|powershell|credential)/i.test(tool.name))throw Error('该工具不可用，拒绝执行命令与破坏性操作')
  if(typeof p.args!=='string'||p.args.length>4096||blocked.test(p.args))throw Error('请使用不含敏感内容的参数，最多 4096 字')
  let args
  try{args=JSON.parse(p.args)}catch{throw Error('请检查参数的 JSON 格式')}
  if(!object(args)||blocked.test(JSON.stringify(args)))throw Error('请输入不含凭据的 JSON 对象')
  validate(tool.inputSchema,args)
  return args
 }
 async function connect(row,p){
  const url=endpoint(row.url),calling=p.action==='call'
  const args=calling?argumentsFor(row,p):null
  const timeout=Number.isInteger(p.timeout)&&p.timeout>=1&&p.timeout<=30?p.timeout:10
  const token=p.operationId??randomUUID()
  if(typeof token!=='string'||!/^[a-zA-Z0-9_-]{12,80}$/.test(token)||active.has(token))throw Error('请求编号无效或正在处理')
  if(active.size>=8)throw Error('已有八个本机工具请求，请稍后重试')
  if([...active.values()].some(op=>op.id===row.id&&(!calling||op.discover)))throw Error('请等待该服务的现有调用或清单更新结束')
  // A bounded, operation-exclusive connection can serve initialize, notify,
  // paginated list and call. No shared cookies, credentials, session IDs,
  // keepalive sockets, or retry after ambiguous writes across operations.
  const controller=new AbortController()
  const agent=new http.Agent({keepAlive:true,maxSockets:1,maxFreeSockets:1})
  active.set(token,{id:row.id,repo:p.repo,controller,discover:!calling})
  let timer
  function current(){
   live()
   if(controller.signal.aborted)throw Error('操作已停止')
   const now=get(row.id)
   if(!now||now.url!==row.url||now.enabled!==row.enabled||now.pin!==row.pin||now.tools!==row.tools)throw Error('服务配置已变化，请重新核对')
  }
  try{
   if(calling)await confirm('向本机工具「'+p.name+'」发送参数？',url+'\n工具由本机服务运行，可能访问文件或网络。只向信任的服务发送以下内容。\n'+JSON.stringify(args),'确认调用')
   else await confirm('启用本机服务并读取工具清单？',url+'\n将握手并固定本次清单。连接使用本机 HTTP，无身份凭据。','连接并发现')
   current()
   timer=setTimeout(()=>controller.abort(),timeout*1000)
   const link=session(url,controller.signal,agent)
   const tools=await link.discover()
   current()
   const json=JSON.stringify(tools),pin=sha(json)
   if(!calling){
    const registered=register(row.id,tools)
    if(row.pin&&row.pin!==pin)await confirm('服务清单有变化，重新固定？',url+'\n'+tools.map(t=>t.name).join('、').slice(0,500)+'\n新指纹\n'+pin,'接受新清单')
    current()
    db.prepare('UPDATE vault_mcp SET enabled=1,tools=?,pin=? WHERE id=?').run(json,pin,row.id)
    guards.set(row.id,registered)
    return info(get(row.id))
   }
   if(row.pin!==pin)throw Error('工具清单已变化，本次未调用，请重新获取清单')
   if(!guards.has(row.id))guards.set(row.id,register(row.id,JSON.parse(row.tools)))
   const result=guards.get(row.id).authorizeCall({namespace:'local.studio/'+row.id,toolName:p.name,liveTools:tools})
   if(!result.allowed)throw Error('未通过权限、清单或调用频率检查')
   const output=await link.call(p.name,args)
   current()
   const parts=Array.isArray(output.content)?output.content.filter(c=>c?.type==='text'&&typeof c.text==='string').map(c=>c.text):[]
   if(output.structuredContent)parts.push(JSON.stringify(output.structuredContent,null,2))
   const answer=engine('memoryService640').redactSecrets(parts.join('\n'))
   return {ok:!output.isError,truncated:answer.length>32000,text:answer.slice(0,32000)||(output.isError?'工具返回错误':'调用完成，没有文本结果')}
  }catch(error){
   if(controller.signal.aborted)throw Error('操作超时或已停止，请核实服务结果后再试')
   throw error
  }finally{clearTimeout(timer);agent.destroy();active.delete(token)}
 }
 async function run(p){
  if(p.action==='state')return state()
  if(p.action==='cancel'){
   const op=active.get(p.operationId)
   if(!op||op.id!==p.id||op.repo!==p.repo)return {stopped:false}
   op.controller.abort()
   return {stopped:true}
  }
  if(p.action.startsWith('sync'))return (sync||=require('./sync-kit.cjs').createSyncKit({...env,endpoint,parse:skills.parseSkillMarkdown,checkSkill}))(p)
  if(p.action.startsWith('skill'))return manageSkill(p)
  if(p.action==='add'){
   const url=endpoint(p.url),id=randomUUID()
   if(db.prepare('SELECT count(*) n FROM vault_mcp').get().n>=16)throw Error('最多保存 16 个服务，请先移除不用的地址')
   if(!db.prepare("INSERT OR IGNORE INTO vault_mcp VALUES(?,?,0,'[]','')").run(id,url).changes)throw Error('此地址已添加，请从列表选择')
   return info(get(id))
  }
  const row=get(p.id)
  if(!row)throw Error('请选择已添加的本机服务')
  if(p.action==='remove'||p.action==='disable'){
   stopServer(row.id)
   if(p.action==='remove')db.prepare('DELETE FROM vault_mcp WHERE id=?').run(row.id)
   else db.prepare('UPDATE vault_mcp SET enabled=0 WHERE id=?').run(row.id)
   guards.delete(row.id)
   return state()
  }
  if(p.action==='call'||p.action==='discover')return connect(row,p)
  throw Error('未知服务操作')
 }
 return {run,dispose(){for(const op of active.values())op.controller.abort()}}
}
module.exports={createMcp}
