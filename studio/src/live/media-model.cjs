'use strict'
const http=require('node:http')

// Resolve localhost ourselves. Never consult DNS, proxy configuration or redirects.
function address({protocol,endpoint}){
 const match=typeof endpoint==='string'&&/^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})(\/v1)?\/?$/i.exec(endpoint.trim())
 if(!match||+match[2]>65535||!['openai','ollama'].includes(protocol)||(match[3]&&protocol!=='openai'))
  throw Error('只接受本机环回地址和有效端口，请检查协议和地址')
 const host=match[1]==='[::1]'?'::1':'127.0.0.1'
 return {protocol,host,port:Number(match[2]),endpoint:'http://'+(host==='::1'?'[::1]':host)+':'+match[2]}
}
function request(node,path,body,signal){
 return new Promise((resolve,reject)=>{
  const data=body?Buffer.from(JSON.stringify(body)):null
  const req=http.request({
   host:node.host,port:node.port,path,agent:false,signal,method:data?'POST':'GET',
   headers:data?{'Content-Type':'application/json','Content-Length':data.length}:{}
  })
  const timer=setTimeout(()=>fail('本机服务响应超时，请检查模型是否已加载后重试'),body?120000:5000)
  function fail(reason){
   clearTimeout(timer)
   reject(Error(reason))
   req.destroy()
  }
  const onError=()=>fail(signal.aborted?'已取消本机请求':'无法连接本机服务，请启动模型服务并核对端口')
  req.on('error',onError)
  req.on('response',res=>{
   res.on('error',onError)
   if(res.statusCode>=300&&res.statusCode<400)return fail('本机服务请求重定向，已拒绝跳转')
   if(res.statusCode!==200)return fail('本机服务返回 '+res.statusCode+'，请核对协议与模型状态')
   const chunks=[]
   let size=0
   res.on('data',chunk=>{
    size+=chunk.length
    if(size>1024*1024)return fail('本机服务响应过大，请减少输出长度')
    chunks.push(chunk)
   })
   res.on('end',()=>{
    clearTimeout(timer)
    try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}
    catch{fail('响应格式错误，请核对本机服务协议')}
   })
  })
  req.end(data)
 })
}
function validModel(model){
 return typeof model==='string'&&model.length>0&&model.length<=256&&model.trim()===model&&
  !/[\x00-\x1f\x7f]|(?:^|[:/_.-])cloud(?:$|[:/_.-])|:\/\//i.test(model)
}
function createModels({db,electron,engine}){
 db.exec('CREATE TABLE IF NOT EXISTS studio_media_model (id INTEGER PRIMARY KEY CHECK(id=1),protocol TEXT NOT NULL,endpoint TEXT NOT NULL,model TEXT NOT NULL)')
 let node=null,models=[],choice='',pending=null
 const defaults={protocol:'ollama',endpoint:'http://127.0.0.1:11434',model:''}
 function saved(){
  const row=db.prepare('SELECT protocol,endpoint,model FROM studio_media_model WHERE id=1').get()
  try{if(row&&validModel(row.model)&&address(row).endpoint===row.endpoint)return {...row}}catch{}
  return defaults
 }
 function state(){
  const pref=saved()
  const active=node?{protocol:node.protocol,endpoint:node.endpoint,model:choice}:pref
  const onBattery=electron?.powerMonitor?.isOnBatteryPower?.()===true
  const power=engine('hybridPowerRouter810').createPowerThermalGuard({onBattery}).evaluate()
  return {...active,models:[...models],chosen:!!choice,onBattery:power.onBattery}
 }
 function clear(){node=null;models=[];choice=''}
 function dispose(){pending?.abort();clear()}
 async function run(p){
  if(p.action==='state')return state()
  if(p.action==='cancel'){pending?.abort();return {cancelled:true}}
  if(pending)throw Error('本机请求进行中，请稍候或取消')
  if(p.action==='forget'){
   clear()
   db.prepare('DELETE FROM studio_media_model WHERE id=1').run()
   return state()
  }
  if(p.action==='probe')clear()
  const next=address(p)
  const ollama=next.protocol==='ollama'
  if(p.action!=='probe'){
   if(node?.endpoint!==next.endpoint||node.protocol!==next.protocol||!models.includes(p.model))
    throw Error('请先探测本机服务并选择现有模型')
   if(p.action==='choose'){
    db.prepare('INSERT OR REPLACE INTO studio_media_model VALUES (1,?,?,?)').run(node.protocol,node.endpoint,p.model)
    choice=p.model
    return state()
   }
   if(p.action!=='infer'||!choice||p.model!==choice)throw Error('请先确认选择的本机模型')
   if(typeof p.prompt!=='string'||!p.prompt.trim()||p.prompt.length>8000)throw Error('请输入不超过 8000 字的提示词')
  }
  const started=Date.now(),controller=new AbortController()
  pending=controller
  try{
   if(p.action==='probe'){
    const result=await request(next,ollama?'/api/tags':'/v1/models',null,controller.signal)
    const rows=ollama?result?.models:result?.data
    if(!Array.isArray(rows))throw Error('未读到模型列表，请核对服务协议')
    const ids=rows.filter(x=>x&&!x.remote_host&&!x.remote_model&&!x.cloud)
     .map(x=>ollama?x.name||x.model:x.id).filter(validModel)
    if(!ids.length)throw Error('没有可用本机模型，请先在本机服务中加载离线模型后重新探测')
    models=[...new Set(ids)].slice(0,256)
    node=next
    const pref=saved()
    if(pref.endpoint===node.endpoint&&pref.protocol===node.protocol&&models.includes(pref.model))choice=pref.model
    return {...state(),ms:Date.now()-started}
   }
   const data={model:choice,messages:[{role:'user',content:p.prompt}],stream:false}
   if(ollama)data.options={num_predict:512,temperature:0}
   else Object.assign(data,{max_tokens:512,temperature:0})
   const result=await request(node,ollama?'/api/chat':'/v1/chat/completions',data,controller.signal)
   const text=ollama?result?.message?.content:result?.choices?.[0]?.message?.content
   if(result?.error||typeof text!=='string'||!text.trim())throw Error('未收到有效输出，请检查模型是否支持对话后重试')
   const tokens=ollama?result.eval_count:result.usage?.completion_tokens
   return {text:text.trim(),model:choice,ms:Date.now()-started,tokens:Number.isSafeInteger(tokens)?tokens:null}
  }finally{pending=null}
 }
 return {run,dispose}
}
module.exports={createModels}
