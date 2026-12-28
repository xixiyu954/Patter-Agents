'use strict'
const assert=require('node:assert/strict'),{test}=require('node:test')
const {keepRows,actionable,ranked,remember,scanText,locate,historyRows,currentIncident,routeMemory}=require('../src/workspace-model.cjs')
const all=[
 {id:'hub',label:'协作中心 · Agent Hub',terms:'会话 项目'},
 {id:'recovery',label:'输出记录',terms:'续写 恢复 中转台'},
 {id:'relay',label:'中转台',terms:'模型 API 网关'},
 {id:'catalog',label:'智能体与技能',terms:'agents 智能体管理'},
 {id:'tool4',label:'工作区工具',fallback:q=>'文档 清理'.includes(q)}
]
test('Commands prefer exact names to aliases and support mixed width and unordered queries',()=>{
 const ids=q=>ranked(all,q,['recovery']).map(x=>x.id)
 assert.equal(ids('中转台')[0],'relay')
 assert.equal(ids(' ＨＵＢ  协作 ')[0],'hub')
 assert.deepEqual(ids('恢复 中转'),['recovery'])
 assert.deepEqual(ids('文档'),['tool4'])
 assert.deepEqual(ids('没匹配项'),[])
 assert.equal(ids('')[0],'recovery')
 assert.deepEqual(remember(['x','hub','catalog','tool4','relay'],'hub',3),['hub','x','catalog'])
 assert.equal(all[0].id,'hub')
})
test('Transcript search counts literal matches across page boundaries, keeps indexes bounded and avoids regex injection',()=>{
 const content='Start '+('行'.repeat(9991))+'🔎FoO.*? End\n'+'x'.repeat(31000)+'foo.*?'
 const found=scanText(content,'foo.*?')
 assert.equal(found.count,2)
 assert.equal(found.hits[0],content.indexOf('FoO'))
 assert.deepEqual(locate([content.slice(0,10000),content.slice(10000)],found.hits[0]),{index:0,offset:found.hits[0]})
 assert.equal(locate([content.slice(0,10000),content.slice(10000)],10000).index,1)
 assert.equal(scanText('🙂🙂','🙂').count,2)
 assert.equal(scanText('ab','').count,0)
 const heavy=scanText('字'.repeat(450000),'字')
 assert.ok(heavy.hits.length<=5000)
 assert.ok(heavy.capped)
})
test('Filtering distinguishes empty, inactive, interrupted and active requests, without inactive flags resurfacing',()=>{
 const records=[{id:'1',state:'done',model:'opus',source:'gateway'},{id:'2',state:'cut',chars:43,model:'gpt',source:'studio',updated:20},{id:'3',state:'error',model:'opus',source:'gateway',updated:10},{id:'4',state:'stream',model:'x',source:'studio'}]
 assert.deepEqual(historyRows(records,'ＧＰＴ','cut').map(x=>x.id),['2'])
 assert.deepEqual(historyRows(records,'外部','cut').map(x=>x.id),['3'])
 assert.deepEqual(historyRows(records,'','active').map(x=>x.id),['4'])
 assert.equal(currentIncident(records,null).id,'2')
 assert.equal(currentIncident(records,{id:'2',updated:20}),null)
 assert.equal(currentIncident([{id:'5',state:'idle',updated:30,chars:5,retain:1},...records],{id:'2',updated:20}).id,'5')
 assert.equal(currentIncident([{id:'a',state:'error',chars:0}]),null)
 assert.equal(currentIncident([]),null)
})
test('Unchanged records keep identity while updated or reordered rows stay current',()=>{
 const rows=[{id:'a',chars:12},{id:'b',chars:13}]
 assert.equal(keepRows(rows,structuredClone(rows)),rows)
 const next=keepRows(rows,[{id:'a',chars:25},{id:'b',chars:13}])
 assert.equal(next[1],rows[1])
 assert.notEqual(next[0],rows[0])
 const reordered=keepRows(next,[{...next[1]},{...next[0]}])
 assert.equal(reordered[0],rows[1])
 assert.equal(reordered[1],next[0])
 assert.equal(keepRows(reordered,[]).length,0)
})
test('An interrupted record is actionable only while recoverable text exists',()=>{
 const base={state:'cut',chars:124,id:'x',retain:1,overflow:0}
 for(const change of [{retain:0},{overflow:1},{chars:0},{state:'stream'}])
  assert.equal(actionable({...base,...change}),false)
 assert.equal(historyRows([base],'','attention',new Set(['x'])).length,0)
 assert.equal(historyRows([base],'','draft',new Set(['x']))[0],base)
})
test('A new empty profile can open the agent catalog before a project or session is assigned',()=>{
 const slot={current:{}}
 const first=routeMemory(slot)
 assert.deepEqual(first.stack,[])
 assert.deepEqual(first.view,{})
 assert.equal(routeMemory(slot),first)
})
test('Workspace memory excludes model output, credentials and draft data, and separates workspaces',()=>{
 const slot={}
 const a=routeMemory(slot,'a','1')
 a.term='xxx'
 const b=routeMemory(slot,'b','1')
 assert.notEqual(a,b)
 assert.equal(b.term,undefined)
 b.recordId='42'
 assert.equal(routeMemory(slot,'b','1').recordId,'42')
 assert.equal(routeMemory(slot,'b','2').recordId,undefined)
})
