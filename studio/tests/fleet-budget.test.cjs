'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {estimate,validate}=require('../src/fleet-budget.cjs')

function group(){
 return {hours:2,items:[
  {id:'a',minutes:30,deps:[]},
  {id:'b',minutes:60,deps:['a']}
 ]}
}
function amounts(g){
 const {limit,planned,remaining,critical,peak}=estimate(g)
 return {limit,planned,remaining,critical,peak}
}
test('固定智能体工时上限下，同一组任务并发缩短预计时长，预算用量不变',()=>{
 const g=group()
 assert.deepEqual(amounts(g),{limit:120,planned:90,remaining:30,critical:90,peak:1})
 g.items[1].deps=[]
 assert.deepEqual(amounts(g),{limit:120,planned:90,remaining:30,critical:60,peak:2})
 assert.doesNotThrow(()=>validate(g))
})
test('按批放行计入最慢成员，跨批依赖不受输入排列影响，估算不更改原计划',()=>{
 const g={hours:3,items:[
  {id:'d',minutes:20,deps:['b','c']},
  {id:'b',minutes:35,deps:['a']},
  {id:'a',minutes:15,deps:[]},
  {id:'c',minutes:45,deps:['a']},
  {id:'e',minutes:60,deps:[]}
 ]}
 const initial=structuredClone(g)
 const expected={limit:180,planned:175,remaining:5,critical:125,peak:2}
 assert.deepEqual(amounts(g),expected)
 assert.deepEqual(g,initial)
 assert.deepEqual(amounts({...g,items:[...g.items].reverse()}),expected)
})
test('重置前已占用的预算跨重试累计，达到上限可复核，超额禁止',()=>{
 const g=group()
 g.items[0].spent=30
 assert.deepEqual(amounts(g),{limit:120,planned:120,remaining:0,critical:90,peak:1})
 assert.doesNotThrow(()=>validate(g))
 g.items[1].spent=1
 assert.throws(()=>validate(g))
})
test('兼容未记录预算的旧组队，每项 30 分钟，组预算随任务数适配',()=>{
 for(const count of [1,3,12]){
  const g={items:Array.from({length:count},(_,i)=>({id:'t'+i,deps:[]}))}
  assert.deepEqual(amounts(g),{limit:count*30,planned:count*30,remaining:0,critical:30,peak:count})
  assert.doesNotThrow(()=>validate(g))
 }
})
test('按分钟核对预算，支持 0.25 和 960 小时边界，提早拒绝错误工时',()=>{
 const request=(hours,minutes)=>({hours,items:[{id:'a',deps:[],minutes}]})
 assert.doesNotThrow(()=>validate(request(0.25,15)))
 assert.throws(()=>validate(request(0.25,16)))
 assert.doesNotThrow(()=>validate(request(960,15)))
 assert.equal(estimate(request(960,15)).limit,57600)
 for(const h of [0.2,0,-1,961,NaN,Infinity,'x']){
  assert.throws(()=>validate(request(h,1)),String(h))
 }
 for(const m of [0,-2,1.5,NaN,Infinity,'x']){
  assert.throws(()=>validate(request(2,m)),String(m))
 }
})
test('没有分工、缺失依赖和循环依赖都不能送审',()=>{
 const g=group()
 assert.throws(()=>validate({...g,items:[]}))
 for(const deps of [['missing'],['a'],['b']]){
  g.items[0].deps=deps
  assert.throws(()=>validate(g))
 }
})
test('送审最终检查重新读取全组工时，超额时不会留下预订，重复点击只预订一次',async t=>{
 const s=require('../src/squad-model.cjs')
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
 const store=new Map()
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)
 }})
 t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage})
 const tasks=['a','b'].map(id=>({id,title:'任务'+id,updatedAt:'v1',status:'todo',description:'测试'}))
 const bridge={tasks:{list:async()=>tasks},ecosystem:{fleetList:async()=>({sessions:[]})}}
 const group=s.draft(tasks)
 group.goal='整理并交付清单';group.hours=1
 for(const r of group.items)r.minutes=30
 group.items[1].deps=['a']
 const rows=s.batch(s.save(group),tasks,[])
 const payload={goal:group.goal,dispatchMode:'split',repoRoot:'D:/fixture',tasks:rows.map(r=>({...r,prompt:group.goal+'\n\n[本 Worker 专属分工：'+r.title+']\n'+r.prompt}))}
 const [[key,before]]=[...store]
 // Change the stored allowance without bumping the version, as with a damaged old record.
 const over=JSON.parse(before)
 over[0].items[1].minutes++
 store.set(key,JSON.stringify(over))
 await assert.rejects(s.beforeLaunch(rows,payload,bridge))
 assert.equal(s.load()[0].items.some(i=>i.pending),false)
 store.set(key,before)
 const clicks=await Promise.allSettled([s.beforeLaunch(rows,payload,bridge),s.beforeLaunch(rows,payload,bridge)])
 assert.equal(clicks.filter(r=>r.status==='fulfilled').length,1)
 assert.equal(s.load()[0].items.filter(i=>i.pending).length,1)
})
test('超过 12 项、成员编号冲突、负的已耗用时间和不足整分钟的预算均不可通过',()=>{
 const g=group()
 for(const spent of [-1,0.5,Infinity,'30']){
  g.items[0].spent=spent
  assert.throws(()=>validate(g))
 }
 assert.throws(()=>validate({...group(),hours:2.001}))
 assert.throws(()=>validate({hours:15,items:Array.from({length:13},(_,i)=>({id:'t'+i,deps:[]}))}))
 assert.throws(()=>validate({hours:2,items:[{id:'a',deps:[]},{id:'a',deps:[]}]}))
})
