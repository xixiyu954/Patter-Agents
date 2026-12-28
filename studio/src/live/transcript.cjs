'use strict'
// Observe a copy of provider data. No request, authorization header, tool arguments
// or reasoning field may enter history. The wire response is never reconstructed.
function splitText(text,size=32000){
 const parts=[]
 for(let i=0;i<text.length;){
  let end=Math.min(text.length,i+size)
  if(end<text.length){
   const line=text.lastIndexOf('\n',end-1)
   if(line>i+size/2)end=line+1
   if(/[\ud800-\udbff]/.test(text[end-1])||text[end-1]==='\r'&&text[end]==='\n')end--
  }
  parts.push(text.slice(i,end));i=end
 }
 return parts
}
function failedResponse(data,event){
 const type=data.type||event
 return !!(data.error||data.response?.error||type==='error'||type==='response.failed'||
  data.status==='failed'||data.response?.status==='failed')
}
function parseOutput(sse,onText,onEvent){
 const decoder=new TextDecoder()
 let rest='',lines=[],name='',seen=false,terminal='',length=0,skip=false,partial=false,ended=false
 const text=value=>{
  if(typeof value==='string'&&value){seen=true;onText(value)}
  else if(Array.isArray(value))for(const part of value){
   if(['text','output_text'].includes(part?.type))text(part.text)
  }
 }
 const stop=status=>{
  if(!['cut','limit','error'].includes(terminal))terminal=status
 }
 function parse(payload,event){
  if(!payload)return
  if(payload.trim()==='[DONE]'){stop('done');return}
  let d
  try{d=JSON.parse(payload)}catch{partial=true;return}
  if(!d||typeof d!=='object'){partial=true;return}
  onEvent?.(d)
  const type=d.type||event
  if(failedResponse(d,event)){stop('error');return}
  const finish=d.choices?.[0]?.finish_reason??d.delta?.stop_reason??d.stop_reason
  if(type==='response.incomplete'||d.status==='incomplete'||d.response?.status==='incomplete'||['length','max_tokens','max_output_tokens','model_context_window_exceeded'].includes(finish))stop('limit')
  else if(['content_filter','refusal','pause_turn'].includes(finish))stop('cut')
  else if(finish||type==='message_stop'||type==='response.completed'||d.status==='completed')stop('done')
  const choice=d.choices?.find(x=>!x.index)
  if(choice)text(choice.delta?.content??choice.message?.content??choice.text)
  if(type==='response.output_text.delta')text(d.delta)
  if(type==='content_block_delta'&&d.delta?.type==='text_delta')text(d.delta.text)
  if(type==='content_block_start'&&d.content_block?.type==='text')text(d.content_block.text)
  if(!seen){
   const obj=d.response||d
   if(typeof obj.output_text==='string')text(obj.output_text)
   else if(Array.isArray(obj.output)){for(const o of obj.output)if(o?.type==='message')text(o.content)}
   else if(Array.isArray(obj.content))text(obj.content)
  }
  if(!sse&&(seen||choice?.message?.tool_calls))stop('done')
 }
 function flush(){
  if(lines.length&&!skip)parse(lines.join('\n'),name)
  lines=[];name='';length=0;skip=false
 }
 function line(s){
  if(!s.trim()){flush();return}
  if(s.startsWith('event:'))name=s.slice(6).trim()
  if(!s.startsWith('data:'))return
  if(lines.length&&/[\]}]$/.test(lines.at(-1).trimEnd())){
   const prev=lines.join('\n')
   if(prev==='[DONE]')flush()
   else {try{JSON.parse(prev);flush()}catch{}}
  }
  length+=s.length
  if(length>8*1024*1024){skip=true;partial=true}
  if(!skip)lines.push(s.slice(5).trimStart())
 }
 function feed(bytes){
  if(ended)return
  rest+=decoder.decode(bytes,{stream:true})
  if(sse&&rest.includes('\n')){
   const rows=rest.split(/\r?\n/)
   rest=rows.pop()
   for(const s of rows)line(s)
  }
  if(rest.length>8*1024*1024){rest='';skip=true;partial=true}
 }
 function end(){
  if(!ended){
   ended=true
   rest+=decoder.decode()
   if(sse){if(rest)line(rest);flush()}
   else if(rest&&!skip)parse(rest)
  }
  return partial?'cut':terminal||'cut'
 }
 return {feed,end,get terminal(){return terminal}}
}
module.exports={parseOutput,splitText,failedResponse}
