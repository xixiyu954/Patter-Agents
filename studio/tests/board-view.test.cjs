'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const esbuild=require('esbuild')
const model=()=>require('../src/board-model.cjs')
const read=path=>fs.readFileSync(path,'utf8')
const tasks=[
 {id:'a',status:'todo',title:'并发审查',description:'支付 API [v2]',lastError:'暂不可用'},
 {id:'b',status:'done',title:'完成支付',modelId:'test-model'},
 {id:'c',status:'review',title:'整理日志',description:'核对输出'},
 {id:'d',status:'in_progress',title:'复测并发'},
 {id:'e',status:'todo',title:'整理测试数据'}
]
const route=t=>({caption:'执行来源',route:{model:t.modelId,agent:t.id==='c'?'Codex':'',station:t.id==='c'?'测试站点':''}})
test('看板按原始顺序分栏，组合搜索支持全角、中文和标点，避免匹配非展示字段',()=>{
 const {prepareCards,filterCards}=model()
 const source=structuredClone(tasks)
 const rows=prepareCards(source,t=>({...route(t),node:{props:{value:'private'}}}))
 const ids=(term,filter)=>filterCards(rows,term,filter).map(c=>[c.id,...c.cards.map(r=>r.task.id)])
 assert.deepEqual(ids(''),[['todo','a','e'],['in_progress','d'],['review','c'],['done','b']])
 assert.deepEqual(ids('  并发 ＡＰＩ   [V2]  ','todo'),[['todo','a']])
 assert.deepEqual(ids('codeX 站点','review'),[['review','c']])
 assert.deepEqual(ids('model','done'),[['done','b']])
 assert.deepEqual(ids('支付','open'),[['todo','a'],['in_progress'],['review']])
 for(const q of ['.*','private','暂不可用'])assert.deepEqual(ids(q,'todo'),[['todo']])
 assert.deepEqual(source,tasks)
})
test('看板的状态操作遵循原始门禁，创建选项符合主进程校验',()=>{
 const {actions,budgets,efforts}=model()
 assert.deepEqual(actions.todo,['dispatch','done'])
 assert.deepEqual(actions.in_progress,['review','done'])
 assert.deepEqual(actions.review,['done'])
 assert.deepEqual(actions.done,['todo'])
 const main=read('runtime/out/main/index.js')
 const contract=main.slice(main.indexOf('handleIpc(IPC_CHANNELS.TASKS_CREATE'),main.indexOf('handleIpc(IPC_CHANNELS.TASKS_UPDATE'))
 assert.deepEqual(budgets,[1000,200,128,32])
 for(const k of budgets)assert.ok(contract.includes('literal('+(k===1000?'1e3':k)+')'))
 for(const k of efforts)assert.ok(contract.includes(JSON.stringify(k)))
})
test('看板接入点唯一，直接进入工作台，组件与样式可独立编译',()=>{
 let source=read('runtime/out/renderer-v55/assets/extension-v55.js')
 require('../src/board-hooks.cjs')((needle,replacement)=>{
   assert.equal(source.split(needle).length,2,needle)
   source=source.replace(needle,()=>replacement)
 })
 assert.match(source,/PatterHome\.createBoard\(host.React,\s*PatterHome\.BridgeIcon\(host.React\)\)/)
 assert.match(source,/return jsx\(Board,\s*\{\s*tasks: props.tasks/)
 assert.doesNotMatch(source,/props\.bridgeMode/)
 esbuild.transformSync(source,{target:'chrome130'})
 const jsx=esbuild.buildSync({entryPoints:['src/Board.jsx'],bundle:true,write:false,format:'cjs',target:'chrome130'}).outputFiles[0].text
 assert.match(jsx,/surface-board/)
 assert.match(jsx,/pt-nav-back-lingshu/)
 assert.doesNotMatch(jsx,/window\.patter|innerHTML|\.tasks\.(create|dispatch|delete|update)\(/)
 const css=read('src/board.css')
 assert.doesNotMatch(css,/infinite|backdrop-filter/i)
 assert.deepEqual(esbuild.transformSync(css,{loader:'css',target:'chrome130'}).warnings,[])
})
