'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const message=require('../src/bridge-request-error.cjs')

test('发送失败保留上游错误码、换行、单位和请求编号，只去掉 Electron 调用包装',()=>{
 const cause='HTTP 429 · 额度不足\nretry in 1500ms · request_id=abc-123'
 assert.equal(message(Error("Error invoking remote method 'patter:chat:send': Error: "+cause)),cause)
 assert.equal(message({message:'Error invoking remote method "patter:chat:updateConversation": '+cause}),cause)
 assert.equal(message("Error: Error invoking remote method 'patter:chat:send': Error: Error invoking remote method 'inner': Error: "+cause),cause)
})

test('不吞掉服务端错误类型、中文消息或正文中出现的 Error 字样',()=>{
 for(const detail of ['TypeError: response body missing','当前通道不可用，请切换密钥。',"诊断 Error invoking remote method 'foo': Error: parse"]){
  assert.equal(message(detail),detail)
  assert.equal(message(new Error("Error invoking remote method 'patter:chat:send': "+detail)),detail)
 }
})

test('空原因和串化失败对象用可操作的提示代替，不展示对象属性',()=>{
 for(const err of [null,undefined,' ',{private:'secret'},'Error invoking remote method "patter:chat:send": Error: ',Error("Error invoking remote method 'patter:chat:send': Error: [object Object]")]){
  assert.match(message(err),/未收到.*详情.*重试/)
  assert.doesNotMatch(message(err),/remote method|Object|secret|undefined/)
 }
})
