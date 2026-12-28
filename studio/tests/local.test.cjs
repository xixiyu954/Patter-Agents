'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const Module=require('node:module')
const root='../extensions/out/main/p621/'
const {createBudgetGovernor,createSemanticCache}=require(root+'semanticCacheBudget730')
const {sliceAudioFrames,createVoiceSessionController}=require(root+'voiceSession740')
test('01 · 默认路由只能从当前项目读取，缺型号时不借用上个项目',async()=>{
 const file=path.resolve('runtime/out/main/services/agents/agentReadiness.js')
 const mod=new Module(file)
 const src=require('../src/readiness-patch.cjs').patchReadiness(fs.readFileSync(file,'utf8'),(s,a,b)=>{assert.equal(s.split(a).length,2);return s.replace(a,()=>b)})
 mod.filename=file; mod.paths=Module._nodeModulePaths(path.dirname(file)); mod._compile(src,file)
 const db=new DatabaseSync(':memory:')
 db.exec("CREATE TABLE route_assignments(project_id, model_id, decided_at); INSERT INTO route_assignments VALUES ('p1','local',2),('p2','different',3)")
 const calls=[]
 const svc=mod.exports.createAgentReadiness({db:{getRawDb:()=>db,listSites:()=>[],listApiKeys:()=>[]},planAssembly(s){calls.push(s);return {chosen:null}}})
 for(const sel of [{projectId:'p1'},{projectId:'p3'},{projectId:''},{projectId:'p1',modelId:'chosen'}])await svc.check('native',sel)
 assert.deepEqual(calls.map(x=>x.modelId),['local','chosen'])
 db.close()
})
test('06 · 加载失败可恢复，请求未登记的模块会报告错误',()=>{
 const {createLazyModuleLoader}=require(root+'perfHealth700')
 let called=0
 const loader=createLazyModuleLoader({data:()=>{if(!called++)throw Error('not ready');return 42}})
 assert.throws(()=>loader.get('data'));assert.equal(loader.isLoaded('data'),false)
 assert.equal(loader.get('data'),42);assert.throws(()=>loader.get('toString'))
})
test('09 · 空词、过期和不同项目拒绝复用，外部编辑不污染缓存',()=>{
 const cache=createSemanticCache({ttlMs:50})
 cache.set('?!','wrong',{},0);assert.equal(cache.lookup('!!!',1).hit,false)
 const sample={cost:1},meta={scope:'alpha'}
 cache.set('计划',sample,meta,0);sample.cost=8;meta.scope='beta'
 assert.equal(cache.lookup('计划',3,'beta').hit,false)
 const hit=cache.lookup('计划',3,'alpha')
 assert.equal(hit.response.cost,1)
 hit.response.cost=4;assert.equal(cache.lookup('计划',3,'alpha').response.cost,1)
 assert.equal(cache.lookup('计划',50,'alpha').hit,false)
})
test('09 · 不接受无效账目，重复记账不会累加',()=>{
 const g=createBudgetGovernor({dailyLimitUsd:2})
 assert.throws(()=>g.recordSpend(-1));assert.throws(()=>g.recordSpend(NaN));assert.throws(()=>g.canAfford(Infinity))
 g.recordSpend(1.2,'request1');g.recordSpend(1.2,'request1')
 assert.equal(g.status().spentUsd,1.2)
 assert.throws(()=>g.recordSpend(1.3,'request1'));assert.equal(g.canAfford(0.81).allowed,false)
})
test('10 · 音频参数受限，迟到和结束后的片段丢弃，不读取设备',()=>{
 assert.throws(()=>sliceAudioFrames(Buffer.alloc(0),0))
 assert.throws(()=>sliceAudioFrames(Buffer.alloc(4),5000))
 const v=createVoiceSessionController(), frame=itemId=>v.acceptAudioDelta({itemId,chunk:Buffer.alloc(32)})
 assert.equal(frame('a').accepted,false)
 v.startAssistantItem('a');assert.equal(frame('a').accepted,true)
 v.startAssistantItem('b');assert.equal(frame('a').accepted,false)
 v.requestEndSession({hasSpokenFarewell:true,now:0});v.finalizeEndIfExpired(8000)
 assert.equal(frame('b').accepted,false)
})
