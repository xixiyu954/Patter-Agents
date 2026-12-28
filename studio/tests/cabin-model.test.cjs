'use strict'
const {test}=require('node:test'),assert=require('node:assert/strict')
const {routeRows,chart,continuation,sections,jobStatus,batchPlan}=require('../src/cabin-model.cjs')
const channels=[
 {id:'route-a',siteId:'a',siteName:'华北',model:'opus',groupName:'专线',keyId:'01',multiplier:3,callable:true},
 {id:'route-b',siteId:'b',siteName:'华南',model:'opus',groupName:'默认',keyId:'02',multiplier:1,callable:true},
 {id:'route-c',siteId:'b',siteName:'华南',model:'其他',groupName:'备用',callable:true}
]
const sites=[{id:'a',balanceUsd:0},{id:'b',balanceUsd:null}]
const prefs={threshold:3,aliases:{a:'日常'},pins:['route-b'],watch:['a']}
test('Route filter keeps unknown balances distinct from zero, stable pins and scope labels',()=>{
 const rows=routeRows(channels,sites,prefs)
 assert.equal(rows[0].id,'route-b')
 assert.equal(rows[0].balance,null)
 assert.equal(rows[0].low,false)
 assert.equal(routeRows(channels,sites,prefs,'日常 专线')[0].balance,0)
 assert.equal(routeRows(channels,sites,prefs,'','low').length,1)
 assert.equal(routeRows(channels,sites,prefs,'','ready').length,2)
 assert.equal(routeRows(channels,sites,prefs,'','missing').length,1)
 assert.equal(routeRows(channels,sites,prefs,'','star').length,1)
})
test('Rolling usage chart follows local calendar days, without inventing activity',()=>{
 const data=chart([{day:'2026-03-01',tokens:321,calls:2,failures:1}],new Date(2026,2,3,2))
 assert.equal(data.length,7)
 assert.equal(data[4].tokens,321)
 assert.equal(data[6].calls,0)
 assert.equal(data[0].day,'2026-02-25')
})
test('A long partial reply produces bounded continuity context and a reviewable dependency plan only',()=>{
 const record={id:'x',model:'demo',state:'cut',text:'skip'.repeat(6000)+'\n最后一行'}
 const prompt=continuation(record,1200)
 assert.ok(prompt.length<1650&&prompt.includes('最后一行'))
 assert.match(prompt,/仅作/)
 assert.throws(()=>continuation({...record,text:''}))
 const plan=batchPlan('制作一个三模块的插件',3)
 assert.equal(plan.rows.length,3)
 assert.deepEqual(plan.rows[2].dependsOn,[plan.rows[1].id])
 assert.equal(require('../src/plan').analyze(plan.rows,plan.goal).error,'')
 assert.match(jobStatus({state:'cut',chars:140,overflow:1}),/上限/)
 assert.equal(sections('9'.repeat(100000)).join(''),'9'.repeat(100000))
})
