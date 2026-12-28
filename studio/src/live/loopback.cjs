'use strict'
// Deliberately separate from the legacy MCP and webhook server. A session
// pins each client to the explicitly approved route(s) on loopback.
const http=require('node:http')
const path=require('node:path')
const {randomBytes,timingSafeEqual,createHmac}=require('node:crypto')
const {once}=require('node:events')
const security=require(path.join(__dirname,path.basename(path.dirname(__dirname))==='src'?'../../runtime/out':'../../..','stage12/main/services/gatewaySecurityAndMetering.js'))
function reply(res,status,message){
 if(res.destroyed||res.writableEnded)return
 if(res.headersSent){res.destroy();return}
 res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
 res.end(JSON.stringify(typeof message==='string'?{error:{message}}:message))
}
const chat=require('./chat-compat.cjs')
const {failedResponse}=require('./transcript.cjs')
const jsonType=/^application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/i
const stale='通道已变更，请停止网关并重新绑定'
const localNames=new Set(['localhost','127.0.0.1','[::1]'])
function endpoint(site,requestPath,port){
 const anthropic=requestPath==='/v1/messages'
 const base=String((anthropic?site.anthropicBase:site.openaiBase)||'').trim().replace(/\/+$/,'')
 if(!base)return null
 try{
  const url=new URL(base)
  const local=localNames.has(url.hostname)
  if(url.username||url.password||url.search||url.hash||
     !(url.protocol==='https:'||local&&url.protocol==='http:')||
     local&&url.port===String(port))return null
  // Preserve custom OpenAI prefixes. Anthropic accepts both /v1 and root bases.
  const prefix=base.replace(anthropic?/\/messages$/i:/\/(?:responses|chat\/completions)$/i,'')
  return new URL(prefix+(anthropic&&!prefix.endsWith('/v1')?requestPath:requestPath.slice(3)))
 }catch{return null}
}
function retryDelay(raw){
 if(!raw)return null
 const seconds=/^\d+$/.test(raw)?Number(raw):Math.ceil((Date.parse(raw)-Date.now())/1000)
 return Number.isSafeInteger(seconds)&&seconds>=0&&seconds<=86400?seconds:null
}
function rejected(res,response){
 const httpCode=response.ok||response.status<400?502:response.status
 if(httpCode===429){
  const wait=retryDelay(response.headers.get('retry-after'))
  if(wait!==null)res.setHeader('Retry-After',String(wait))
  return reply(res,429,wait===null?'上游暂时限流，请稍后重试':'上游暂时限流，请在 '+wait+' 秒后重试')
 }
 if(httpCode===402)return reply(res,402,'上游额度不足，请核对站点余额')
 if(httpCode===401||httpCode===403)return reply(res,httpCode,'上游未授权，请核对通道与模型权限')
 return reply(res,httpCode,'上游未接受请求，请核对模型、额度或站点状态')
}
function checkResponse(data,token,pass){
 // Never turn an in-band provider error into a successful response.
 if(!data||typeof data!=='object'||failedResponse(data))throw Error('上游未完成')
 const encoded=JSON.stringify(data)
 if(encoded.includes(token)||encoded.includes(pass))throw Error('上游响应需核对')
}
function createLoopback({owner,network,electron,db,options=()=>({})}){
 let server,config,key='',port=0,total=0,busy=false,binding
 const seal=randomBytes(32)
 const active=new Set()
 const clients=require('./gateway-clients.cjs').createClients({db:db||owner.getRawDb(),electron,route})
 const running=()=>!!server?.listening
 const status=()=>running()?{running:true,url:'http://127.0.0.1:'+port+'/v1',...config,...clients.status(),total,active:active.size,needsRebind:!binding}:{running:false}
 function rotate(renew=true){
  clients.forget(key)
  if(!renew)clients.stop()
  key=renew?randomBytes(32).toString('base64url'):''
 }
 function route(c){
  const site=owner.listSites().find(s=>s.id===c.siteId)
  const credential=owner.listApiKeys().find(k=>k.id===c.keyId&&k.enabled&&k.siteId===site?.id)
  if(!site||!credential||typeof c.model!=='string'||!c.model.trim()||c.model.length>140||/[\u0000-\u001f]|(?:\bsk-|bearer\s+|:\/\/)/i.test(c.model))throw Error('请先配置可用的中转通道')
  if(owner.vault?.isEncryptionAvailable?.()===false)throw Error('系统安全存储不可用，请先恢复凭据保护')
  if(owner.vault&&owner.getRawDb().prepare("SELECT key_enc LIKE 'plain-b64:%' AS unsafe FROM api_keys WHERE id=?").get(c.keyId)?.unsafe)throw Error('请先使用系统安全存储重新保存此密钥')
  let token
  try{token=owner.getApiKeyPlain(credential.id)?.plainKey}catch{throw Error('无法读取站点密钥，请核对系统安全存储')}
  if(typeof token!=='string'||!token.trim()||/[\r\n]/.test(token))throw Error('站点密钥不可用')
  if(credential.groupId&&owner.listGroups){
   const group=owner.listGroups().find(g=>g.id===credential.groupId&&g.siteId===site.id)
   if(!group||group.models?.length&&!group.models.includes(c.model))throw Error('请核对凭据所属分组及模型')
  }
  if(!endpoint(site,'/v1/chat/completions',port)&&!endpoint(site,'/v1/messages',port))throw Error('请核对站点地址')
  // Do not bind to balance, probe timestamps or display labels. Only the
  // process-local seal is retained, never the selected plaintext credential.
  const digest=createHmac('sha256',seal).update(JSON.stringify([
   c.model,site.id,site.createdAt,site.baseUrl,site.openaiBase,site.anthropicBase,
   credential.id,credential.createdAt,credential.groupId,token
  ])).digest()
  return {site,token,digest}
 }
 function boundRoute(){
  if(binding)try{
   const selected=route(config)
   if(timingSafeEqual(selected.digest,binding))return selected
  }catch{}
  binding=null
  rotate(false)
  throw Error(stale)
 }
 async function stop(){
  const old=server
  if(!old)return status()
  rotate(false)
  for(const ctrl of active)ctrl.abort()
  const ended=new Promise(resolve=>old.close(resolve))
  old.closeAllConnections()
  await ended
  server=null;config=null;binding=null;port=0
  return status()
 }
 async function serve(req,res){
  if(req.headers.host!=='127.0.0.1:'+port||req.headers.origin!==undefined)return reply(res,403,'仅允许本机客户端')
  const h=req.headers
  const bearer=/^Bearer\s+(\S+)$/i.exec(h.authorization||'')?.[1]
  const auth=h.authorization===undefined?(h['x-api-key']||''):h['x-api-key']===undefined?(bearer||''):''
  const client=clients.match(auth)
  if(!key||!client&&(Buffer.byteLength(auth)!==key.length||!timingSafeEqual(Buffer.from(auth),Buffer.from(key))))return reply(res,401,'本机令牌无效')
  if(req.url==='/v1/models'&&req.method==='GET'){
   try{boundRoute();if(client)clients.bound(client)}catch{return reply(res,409,stale)}
   return reply(res,200,{object:'list',data:[{id:client?.primary.target.model||config.model,object:'model',owned_by:'patter'}]})
  }
  if(req.method!=='POST'||!['/v1/chat/completions','/v1/responses','/v1/messages'].includes(req.url))return reply(res,404,'仅支持模型接口')
  if(!jsonType.test(h['content-type']||'')||(h['content-encoding']&&h['content-encoding'].toLowerCase()!=='identity'))return reply(res,415,'请使用 UTF-8 编码的 application/json')
  const session=config,pass=auth
  let data
  // Parse once. Check the very object that will be serialized upstream.
  try{
   const body=await security.readBoundedBody(req,16*1024*1024)
   data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body))
  }
  catch(e){return reply(res,e instanceof security.PayloadTooLargeError?413:400,'请求体超限或格式错误')}
  if(!key||(client?client.token:key)!==pass||config!==session)return reply(res,401,'本机令牌已更新')
  let selected
  try{const main=boundRoute();selected=client?clients.bound(client):main}catch{return reply(res,409,stale)}
  const pinned=selected.target||config
  if(!data||typeof data!=='object'||Array.isArray(data)||data.model!==pinned.model)return reply(res,400,'模型与已绑定的通道不一致')
  if('stream' in data&&typeof data.stream!=='boolean')return reply(res,400,'stream 需要布尔值')
  const {site,token}=selected
  const anthropic=req.url==='/v1/messages'
  const url=endpoint(site,req.url,port)
  if(!url)return reply(res,409,'请核对站点地址')
  const adapt=options().streamChat&&chat.eligible(req.url,data)
  if(adapt)data={...data,stream:true}
  const headers={'Content-Type':'application/json',Accept:data.stream?'text/event-stream, application/json':'application/json'}
  if(anthropic){
   headers['x-api-key']=token
   headers['anthropic-version']='2023-06-01'
  }else headers.Authorization='Bearer '+token
  const ctrl=new AbortController(),start=Date.now()
  const closed=()=>{if(!res.writableEnded)ctrl.abort()}
  if(res.destroyed)return
  const ticket=clients.admit(client,pinned,req.url,res,active.size>=4)
  if(ticket.reason)return reply(res,429,({daily:'本机客户端今日次数已用完',tokens:'本机客户端今日 Token 已用完',rpm:'本机客户端请求过快',concurrency:'本机并发请求已满，请稍后重试'})[ticket.reason])
  let rejectedCode=0
  res.on('close',closed)
  active.add(ctrl);total++
  let pulse,ok=false,reader,success=false
  const meter=new security.SseUsageMeter(),decoder=new TextDecoder()
  try{
   const upstream=await network.fetch(url.href,{method:'POST',headers,body:JSON.stringify(data),signal:ctrl.signal,redirect:'error',patterGateway:true})
   if(!upstream.ok||!upstream.body){
    rejectedCode=upstream.status
    if(rejectedCode===429)ticket.limited(retryDelay(upstream.headers.get('retry-after')))
    await upstream.body?.cancel().catch(()=>{})
    return rejected(res,upstream)
   }
   const sse=/^text\/event-stream(?:\s*;|\s*$)/i.test(upstream.headers.get('content-type')||'')
   // Meter the same fully decoded events that we deliver. One usage object
   // can span many data lines and transport chunks, including in joined chat.
   const measure=event=>meter.absorbJson(event)
   const collect=adapt&&sse?chat.completion(pinned.model,measure):null
   function inspect(event){
    checkResponse(event,token,pass)
    measure(event)
   }
   if(sse&&!collect)res.writeHead(upstream.status,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'})
   if(sse&&!collect)res.flushHeaders()
   reader=upstream.body.getReader()
   let pending='',json='',size=0
   async function flushEvents(final){
    // A JSON event can span multiple data: lines or TCP reads. Validate a
    // complete event before forwarding its original framing (including CRLF).
    const blocks=pending.split(/(\r?\n\r?\n)/)
    pending=final?'':blocks.pop()
    let out=''
    for(let i=0;i<blocks.length;i+=2){
     const event=blocks[i]
     if(event.includes(token)||event.includes(pass)||/^event:\s*(?:error|response\.failed)\s*$/im.test(event))throw Error('上游未完成')
     const lines=event.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart())
     const payload=lines.join('\n').trim()
     if(payload&&payload!=='[DONE]'){
      let parsed
      try{parsed=JSON.parse(payload)}catch{
       // Some compatible servers omit blank lines between full JSON frames.
       if(lines.length<2)throw Error('上游数据不完整')
       for(const line of lines)if(line.trim()&&line.trim()!=='[DONE]')inspect(JSON.parse(line))
      }
      if(parsed!==undefined)inspect(parsed)
     }
     out+=event+(blocks[i+1]||'')
    }
    if(out&&!res.write(out))await once(res,'drain',{signal:ctrl.signal})
   }
   // SSE comments may only be inserted between complete events.
   if(sse&&!collect)pulse=setInterval(()=>{if(!pending&&!res.destroyed&&!res.writableNeedDrain)res.write(': patter keepalive\n\n')},15000)
   for(;;){
    const {done,value}=await reader.read()
    if(done)break
    if(ctrl.signal.aborted||res.destroyed)throw Error('closed')
    if(collect){collect.feed(value);continue}
    const chunk=decoder.decode(value,{stream:true})
    if(sse){
     pending+=chunk
     if(pending.length>16*1024*1024)throw Error('单条流事件过长')
     if(chunk.includes('\n'))await flushEvents(false)
    }else{
     size+=value.byteLength
     if(size>32*1024*1024)throw Error('请使用流式响应')
     json+=chunk
    }
   }
   if(!sse){
    json+=decoder.decode()
    const body=JSON.parse(json)
    inspect(body)
    res.writeHead(upstream.status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, no-transform'})
    res.end(json)
   }else if(collect){
    const body=collect.finish()
    checkResponse(body,token,pass)
    reply(res,200,body)
   }else{
    pending+=decoder.decode()
    if(pending)await flushEvents(true)
    res.end()
   }
   ok=!ctrl.signal.aborted;success=true
  }catch{
   if(!ctrl.signal.aborted)reply(res,502,'上游连接中断，请在中转台检查输出记录')
  }finally{
   clearInterval(pulse)
   if(!success)reader?.cancel().catch(()=>{})
   res.off('close',closed);active.delete(ctrl)
   try{
    const usage=meter.finish()
    ticket.finish(rejectedCode||(ok?res.statusCode:ctrl.signal.aborted?499:502),rejectedCode?'upstream':ok?'ok':ctrl.signal.aborted?'cancelled':'failed',(usage.promptTokens||0)+(usage.completionTokens||0))
    owner.recordUsage({source:'gateway',siteId:site.id,siteName:site.name,model:pinned.model,promptTokens:usage.promptTokens,completionTokens:usage.completionTokens,costCny:0,officialUsd:0,latencyMs:Date.now()-start,ok})
   }catch{}
  }
 }
 async function run(p){
  if(busy)throw Error('网关正在变更，请稍后重试')
  busy=true
  try{
   if(p.action==='stop')return await stop()
   if(p.action==='start'){
    if(server)throw Error('切换前请先关闭当前网关')
    const c={model:p.model,keyId:p.keyId,siteId:p.siteId}
    const fingerprint=route(c).digest
    const srv=http.createServer((req,res)=>{serve(req,res).catch(()=>reply(res,500,'网关处理失败'))})
    srv.requestTimeout=90000
    srv.headersTimeout=30000
    srv.listen(p.port||0,'127.0.0.1')
    try{await once(srv,'listening')}catch{throw Error('端口不可用，请选择自动端口或更换端口重试')}
    binding=fingerprint;config=c;server=srv;port=srv.address().port;total=0;rotate()
   }else{
    if(!server?.listening)throw Error('请先启动本机网关')
    boundRoute()
    if(p.action==='rotate')rotate()
    if(p.action==='copy'){
     clients.copy(key)
    }
    if(p.action.startsWith('client'))clients.run(p,config)
   }
   return status()
  }finally{busy=false}
 }
 return {status,running,stop,run}
}
module.exports={createLoopback}
