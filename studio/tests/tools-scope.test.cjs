'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createToolCall}=require('../src/features/tools/api.cjs')
test('the tool and workspace belong to the host, never to user parameters',async()=>{
 const sent=[],bridge={studioDesk:async p=>{sent.push(p);return {ok:true,data:1}}}
 const call=createToolCall(24,'D:/A',bridge)
 assert.equal(await call('find',{query:'文本',action:'infer',round:27,domain:'review',repo:'B'}),1)
 assert.deepEqual(sent,[{query:'文本',action:'find',repo:'D:/A',round:24,domain:'live'}])
 for(const id of [0,27,28,17.5,'17',null])await assert.rejects(createToolCall(id,'A',bridge)('state'))
 await assert.rejects(call('state',{scope:'global'}))
 assert.equal(sent.length,1)
})
test('each tool in the live catalog is reachable, without silently replaying a failed write',async()=>{
 const responses=[]
 const bridge={studioDesk:async p=>{responses.push(p.round);return {ok:false,error:'人工核对'}}}
 for(const id of [4,7,8,9,10,11,12,14,15,16,17,18,19,20,21,22,23,24,25,26]){
  await assert.rejects(createToolCall(id,'',bridge)('state'),/人工核对/)
 }
 assert.equal(responses.length,20)
})
