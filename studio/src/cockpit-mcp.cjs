'use strict'
const path=require('node:path')
const {spawn}=require('node:child_process')
const target='C:\\Program Files\\Cockpit Tools\\cockpit-cli-bundled.exe'
let active=null
// Diagnostic only. No program, arguments, tool or payload are accepted from the renderer.
function probe(){
 if(!active)active=discover().finally(()=>{active=null})
 return active
}
function discover(){
 return new Promise((resolve,reject)=>{
  const child=spawn(target,['mcp'],{cwd:path.dirname(target),shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']})
  let text='',received=0,complete=false,stage=1,version='',pages=0
  const names=new Set()
  const timer=setTimeout(()=>finish(null,'本机工具列表读取超时'),10000)
  function finish(data,message){
   if(complete)return
   complete=true;clearTimeout(timer)
   child.stdin.destroy()
   if(child.exitCode===null)child.kill()
   if(data)resolve(data)
   else reject(Error(message||'无法连接官方命令行服务，请检查安装版本'))
  }
  const send=(method,params,id)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,id})+'\n')
  function reply(line){
   if(!line.trim()||complete)return
   let value
   try{value=JSON.parse(line)}catch{return finish()}
   if(!value||value.jsonrpc!=='2.0')return finish()
   if(!Object.hasOwn(value,'id'))return
   if(value.id!==stage||value.error||!value.result)return finish()
   const data=value.result
   if(stage===1){
    if(!/^\d{4}-\d\d-\d\d$/.test(data.protocolVersion)||!data.capabilities?.tools)return finish()
    version=data.protocolVersion
    send('notifications/initialized',{})
    send('tools/list',{},++stage)
    return
   }
   if(!Array.isArray(data.tools))return finish()
   for(const tool of data.tools)if(typeof tool?.name==='string'&&/^[a-z0-9._-]{1,96}$/i.test(tool.name))names.add(tool.name)
   if(data.nextCursor){
    if(++pages>12||typeof data.nextCursor!=='string'||data.nextCursor.length>512)return finish()
    send('tools/list',{cursor:data.nextCursor},++stage)
   }else finish({version,tools:[...names].sort().slice(0,400)})
  }
  child.once('error',()=>finish())
  child.once('close',()=>finish())
  child.stdin.on('error',()=>finish())
  child.stdout.setEncoding('utf8')
  child.stdout.on('data',chunk=>{
   if((received+=chunk.length)>1048576)return finish()
   text+=chunk
   const lines=text.split('\n');text=lines.pop()
   for(const line of lines)reply(line)
  })
  send('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'patter-studio',version:'9.4.2'}},1)
 })
}
module.exports={probe}
