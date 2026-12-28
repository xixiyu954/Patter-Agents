'use strict'
const {test}=require('node:test'), assert=require('node:assert/strict')
const {indexChannels,filterChannels,chunk,summary}=require('../src/channel-model.cjs')
const channels=[
 {siteId:'one',id:'a',model:'opal-5',siteName:'North',groupName:'北区 10x',multiplier:10,callable:false},
 {siteId:'one',id:'b',model:'opal-5',siteName:'North',groupName:'专线',multiplier:0,callable:true,keyId:'k1'},
 {siteId:'two',id:'c',model:'opal-5',siteName:'South',groupName:'北区',multiplier:2,callable:false,keyId:'k2'},
 {siteId:'two',id:'d',model:'[Demo].+',siteName:'South',groupName:'西区',callable:true,keyId:'k3'}]
const agents=[{id:'cli',name:'CLI Uno',installed:true},{id:'no',name:'CLI Dos',installed:false}]
const idx=indexChannels(channels,agents,a=>a.id==='cli'?{callable:true}:null)
const find=(query='',tab='all',ready=false)=>filterChannels(idx,{query,tab,ready})
test('Same model is one result with distinct routes. Disabled is different from unconfigured',()=>{
 const list=find('opal')
 assert.equal(list.length,1)
 assert.deepEqual(list[0].rows.map(r=>r.item.id).sort(),['a','b','c'])
 assert.deepEqual(list[0].rows.map(r=>r.state).sort(),['blocked','key','ready'])
 assert.equal(list[0].rows[0].item.id,'b')
 assert.equal(summary(channels[1]).factor,'0×')
 assert.equal(summary(channels[0]).group,'北区')
 assert.equal(summary(channels[3]).factor,'—')
})
test('Terms match each individual route. Filtering never combines fields from different sites',()=>{
 assert.deepEqual(find('north 专线 0x').flatMap(r=>r.rows.map(c=>c.item.id)),['b'])
 assert.equal(find('south 专线').length,0)
 assert.equal(find('待配 10×')[0].rows.length,1)
 assert.equal(find('[demo].+').length,1)
 assert.equal(find('k1').length,0)
 assert.equal(find('','local',true).length,1)
 assert.equal(find('','cloud',true).length,2)
 assert.equal(find('','all',true).flatMap(e=>e.rows).length,3)
})
test('Disabled CLIs remain manageable without appearing in the ready filter',()=>{
 const rows=indexChannels([],[{id:'cli',installed:true,enabled:false}],()=>({callable:true}))
 assert.equal(filterChannels(rows,{tab:'local',ready:true}).length,0)
 assert.equal(filterChannels(rows,{query:'已停用'})[0].rows[0].state,'manage')
})
test('Paging bounds long catalog DOM, no lost routes or changed caller data',()=>{
 const long=Array.from({length:2001},(_,i)=>({...channels[0],id:String(i),model:'m'+i}))
 const results=filterChannels(indexChannels(long,[],()=>null),{tab:'cloud'})
 assert.equal(results.length,2001)
 assert.equal(chunk(results,0,40).length,40)
 assert.equal(chunk(results,50,40).length,1)
 assert.equal(long[0].model,'m0')
 assert.equal('state' in channels[0],false)
})
