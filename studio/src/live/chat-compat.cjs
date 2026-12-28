'use strict'
const {randomUUID}=require('node:crypto')
const {parseOutput}=require('./transcript.cjs')
// Only one plain-text Chat response may be adapted. Keep multi-choice,
// tools, structured replies, audio and provider extensions on their wire format.
function eligible(path,data){
 return path==='/v1/chat/completions'&&(!('stream' in data)||data.stream===false)&&
  Array.isArray(data.messages)&&(!('n' in data)||data.n===1)&&
  !['logprobs','tools','tool_choice','functions','function_call','response_format','modalities','audio','stream_options','prediction'].some(k=>k in data)
}
function completion(model,onEvent){
 let content='',id='',created=0,reason='',usage
 const parser=parseOutput(true,part=>{
  if(content.length+part.length>4*1024*1024)throw Error('文本过长')
  content+=part
 },chunk=>{
  onEvent?.(chunk)
  if(typeof chunk.id==='string')id=chunk.id
  if(Number.isSafeInteger(chunk.created))created=chunk.created
  if(chunk.usage)usage=chunk.usage
  const c=chunk.choices?.[0]
  if(c?.delta?.tool_calls||c?.delta?.function_call||c?.delta?.refusal||chunk.choices?.length>1)throw Error('仅支持单份纯文本')
  if(c?.finish_reason)reason=c.finish_reason
 })
 return {feed:parser.feed,finish(){
  const state=parser.end()
  if(!content||!['done','limit'].includes(state))throw Error('上游未返回完整文本')
  return {id:id||'chatcmpl-'+randomUUID(),created:created||Math.floor(Date.now()/1000),object:'chat.completion',model,
   choices:[{index:0,message:{role:'assistant',content},finish_reason:reason||(state==='limit'?'length':'stop')}],...(usage?{usage}:{})}
 }}
}
module.exports={eligible,completion}
