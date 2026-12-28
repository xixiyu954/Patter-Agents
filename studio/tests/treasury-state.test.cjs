'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const esbuild=require('esbuild')
const state=()=>require('../src/treasury-state.cjs')
const sites=[
 {id:'A',name:'河岸 API',baseUrl:'https://relay.invalid',panelKind:'sub2api',balanceUsd:0},
 {id:'B',name:'池畔',baseUrl:'http://localhost:1234',balanceUsd:null},
 {id:'C',name:'水榭',baseUrl:'https://bay.invalid',balanceUsd:25}
]
const keys=[{siteId:'A',id:'k',label:'日常',enabled:true,apiKey:'private-marker',keyTail:'1234'}]
const groups=[{id:'1',siteId:'B',groupName:'Fast',multiplier:2},{id:'2',siteId:'A',groupName:'fast',multiplier:2},
 {id:'3',siteId:'A',groupName:' FAST ',multiplier:3},{id:'4',siteId:'A',groupName:'静夜 4x',multiplier:4}]
const lots=[{id:'l',siteId:'C',paidCny:3,receivedUsd:25}]
const analytics={pools:[
 {siteId:'A',siteName:'河岸 API',health:'low_balance',enabledKeyCount:1,balanceUsd:0,balanceRatio:0},
 {siteId:'B',siteName:'池畔',health:'unconfigured',enabledKeyCount:0,balanceUsd:null,balanceRatio:null},
 {siteId:'C',siteName:'水榭',health:'cooldown',hasLoginSession:true,enabledKeyCount:0,balanceRatio:.5,balanceUsd:25}
]}

test('余额未知与真实零值分别展示，低水位无最低装饰填充',()=>{
 const {water}=state()
 for(const value of [NaN,Infinity,null,undefined,'',-1,1.2])assert.equal(water(value),null)
 assert.equal(water(0),0)
 assert.equal(water(.0001),.01)
 assert.equal(water(.5),50)
 assert.equal(water(1),100)
})
test('站点账单、分组与密钥按 id 匹配，统计暂缺时能继续管理站点',()=>{
 const {siteRows}=state()
 const rows=siteRows({sites,keys,lots,groups,analytics})
 assert.deepEqual(rows.map(r=>[r.pool.siteId,r.keys.length,r.lots.length,r.groups.length]),[['A',1,0,3],['B',0,0,1],['C',0,1,0]])
 const fallback=siteRows({sites,keys})
 assert.deepEqual(fallback.map(r=>[r.pool.siteName,r.pool.balanceUsd,r.pool.enabledKeyCount]),[['河岸 API',0,1],['池畔',null,0],['水榭',25,0]])
 assert.deepEqual(siteRows({sites:[],analytics:{pools:[]}}),[])
})
test('站点搜索支持中英文、全角和组合筛选，不按密钥内容匹配',()=>{
 const {siteRows,filterSites}=state()
 const rows=siteRows({sites,keys,lots,groups,analytics})
 const ids=(term,filter)=>filterSites(rows,term,filter).map(r=>r.pool.siteId)
 assert.deepEqual(ids('    '),['A','B','C'])
 assert.deepEqual(ids('　ＡＰＩ 日常 '),['A'])
 assert.deepEqual(ids('LOCALHOST'),['B'])
 assert.deepEqual(ids('private-marker'),[])
 assert.deepEqual(ids('.*'),[])
 assert.deepEqual(ids('','missing'),['B','C'])
 assert.deepEqual(ids('池畔','missing'),['B'])
 assert.deepEqual(ids('','low'),['A'])
 assert.deepEqual(ids('','cooldown'),['C'])
})
test('选择密钥分组时按站点去重，保留倍率与最后匹配到的组 id',()=>{
 const {keyGroups}=state()
 assert.deepEqual(keyGroups(groups,'A'),[{id:'3',label:'FAST · 3x'},{id:'4',label:'静夜 4x'}])
 assert.deepEqual(keyGroups(groups,'none'),[])
 assert.deepEqual(keyGroups(groups,'A','2')[0],{id:'2',label:'fast · 2x'})
})
test('金额校验拦截空值、负数和非有限值，免费领取可以入账，余额可清零',()=>{
 const {amount,lotIssue}=state()
 for(const value of ['','   ','-1','abc','1e309','0xFF','Infinity','1.2.3'])assert.equal(amount(value),null)
 assert.equal(amount('  0  '),0)
 assert.equal(amount('.125'),.125)
 assert.equal(lotIssue('0','2.99'),'')
 for(const [c,u] of [['1','0'],['','1'],['0','-2'],['2',''],['2a','2']])assert.ok(lotIssue(c,u))
})
test('只向真实宿主注入唯一的司库入口，保持旧布局、JSX 和共享样式可编译',()=>{
 let source=fs.readFileSync('runtime/out/renderer-v55/assets/extension-v55.js','utf8')
 require('../src/treasury-hooks.cjs')((needle,replacement)=>{
  assert.equal(source.split(needle).length,2,needle)
  source=source.replace(needle,()=>replacement)
 })
 assert.deepEqual(esbuild.transformSync(source,{target:'chrome130'}).warnings,[])
 const bundle=esbuild.buildSync({entryPoints:['src/Treasury.jsx'],bundle:true,write:false,format:'cjs',target:'chrome130'})
 assert.deepEqual(bundle.warnings,[])
 assert.deepEqual(esbuild.transformSync(fs.readFileSync('src/treasury.css','utf8'),{loader:'css',target:'chrome130'}).warnings,[])
})
