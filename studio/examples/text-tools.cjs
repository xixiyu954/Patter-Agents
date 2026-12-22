'use strict'
// Session-free MCP endpoint for the two text transformations used by Studio.
// No inbound files, persistent storage, prompts or outbound requests.
const http=require('node:http')
const inputSchema={type:'object',properties:{text:{type:'string',minLength:1,maxLength:8000}},required:['text'],additionalProperties:false}
const tools=[
 {name:'text_counts',description:'统计去除空白后的字符数、汉字数和非空行数',inputSchema},
 {name:'unique_lines',description:'去除空行及首尾空白，按原顺序保留每行首次出现的内容',inputSchema}
]
function transform(name,text){
 const lines=text.split(/\r\n?|\n/).map(line=>line.trim()).filter(Boolean)
 if(name==='unique_lines')return [...new Set(lines)].join('\n')
 return ['非空行 '+lines.length,'字符 '+Array.from(text.replace(/\s/gu,'')).length,'汉字 '+(text.match(/\p{Script=Han}/gu)||[]).length].join(' · ')
}
function createServer(){
 return http.createServer({maxHeaderSize:8192,requestTimeout:10000},async(req,res)=>{
  const done=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(data===undefined?'':JSON.stringify(data))}
  const host='127.0.0.1:'+req.socket.localPort
  if(req.headers.host!==host||req.headers.origin||req.socket.remoteAddress!=='127.0.0.1')return done(403)
  if(req.method!=='POST'||req.url!=='/mcp')return done(405)
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return done(415)
  try{
   const parts=[]
   let n=0
   for await (const part of req){n+=part.length;if(n>65536)return done(413);parts.push(part)}
   const {id,jsonrpc,method,params}=JSON.parse(Buffer.concat(parts).toString('utf8'))
   if(jsonrpc!=='2.0')return done(400)
   if(method==='notifications/initialized')return done(202)
   if(typeof id!=='string'&&!Number.isSafeInteger(id))return done(400)
   const reply=result=>done(200,{jsonrpc,id,result})
   const fail=(code,message)=>done(200,{jsonrpc,id,error:{code,message}})
   if(method==='initialize')return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'patter-text',version:'1.0.0'}})
   if(method==='ping')return reply({})
   if(method==='tools/list')return reply({tools})
   if(method!=='tools/call')return fail(-32601,'未知方法')
   const text=params?.arguments?.text
   if(!tools.some(t=>t.name===params?.name)||typeof text!=='string'||!text.trim()||text.length>8000||Object.keys(params.arguments).length!==1)return fail(-32602,'请只传入 1 至 8000 个字符的非空文本')
   return reply({content:[{type:'text',text:transform(params.name,text)}]})
  }catch{if(!res.headersSent)done(400)}
 })
}
module.exports={createServer}
if(require.main===module){
 const server=createServer()
 server.on('error',e=>{console.error('Cannot start the loopback server.',e.code);process.exitCode=1})
 server.listen(18939,'127.0.0.1',()=>console.log('Patter text tools: http://127.0.0.1:18939/mcp   Ctrl+C to exit.'))
}
