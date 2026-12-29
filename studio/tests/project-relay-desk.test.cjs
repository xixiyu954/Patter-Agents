'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {triage,thread,compose,items,mark,openSteps}=require('../src/features/workbench/desk.cjs')
const {createController}=require('../src/features/workbench/view-model.cjs')
const {tracks,brush}=require('../src/features/workbench/timeline.cjs')
const n={Id:'N-003',Agent:'Claude Code',Status:'blocked',Blocker:'等样本',Title:'导出'}
const data={active:n,owner:n.Agent,key:'A',root:'D:\\Atlas',branch:'main',revision:'r1',phase:'working',nodes:[{...n,Id:'N-001',Status:'passed'},n],events:[
 {NodeId:n.Id,Kind:'message',Payload:'只看总数',From:n.Agent,To:'Codex',Id:'1'},
 {NodeId:n.Id,Kind:'check_failed',Payload:'页数不符',Id:'2'},
 {NodeId:'N-001',Kind:'blocked',Payload:'历史卡点',Id:'3'}
]}
test('an old blocker never outranks current review or creates a new blocker',()=>{
 assert.deepEqual(triage(data).map(x=>x.Id),[n.Id])
 const q={...n,Status:'queued'}
 assert.deepEqual(triage({...data,phase:'review',active:q,nodes:[...data.nodes.slice(0,1),q]}),[q])
 assert.equal(triage({...data,phase:'ready',active:{...n,Status:'done'}}).length,0)
 assert.equal(triage({...data,canFinish:true,active:{...n,Status:'working'}}).length,0)
})
test('one event is scoped to its node, excludes unrelated text, drafts never send',async()=>{
 assert.deepEqual(thread(data,n,'check').map(x=>x.Id),['2'])
 assert.deepEqual(thread(data,n,'message').map(x=>x.Id),['1'])
 assert.equal(compose(data,n,'verify','3'),null)
 const text=compose(data,n,'verify','1')
 assert.match(text,/复核.*N-003/s)
 assert.match(text,/只看总数/)
 assert.doesNotMatch(text,/历史卡点|页数不符|等样本|D:/)
 const calls=[]
 const vm=createController({call:async a=>{calls.push(a);return data}})
 await vm.run('status')
 assert.equal(vm.prepare(n.Id,'Codex','verify','1'),true)
 assert.equal(vm.read().draft.message,text)
 assert.equal(vm.read().page,'messages')
 assert.equal(vm.prepare(n.Id,'Antigravity','help','2'),false)
 assert.equal(vm.read().draft.recipient,'Codex')
 assert.deepEqual(calls,['status'])
 vm.clear()
 vm.workspace('D:/Else')
 assert.equal(vm.prepare(n.Id,'Codex','verify','1'),false)
})
test('the handoff checklist preserves formatting, skips completed work and does not modify other sections',()=>{
 const before='## 已完成\r\nok\r\n## 改动文件\r\napp.js\r\n## 未解决\r\n无\r\n## 下一步\r\n- 核对分页\r\n\r\n  - [x] 基线\r\n2. 查日志\r\n'
 const tasks=items(before)
 assert.deepEqual(tasks.map(r=>r.done),[false,true,false])
 const after=mark(before,tasks[0].line,true)
 assert.equal(after,before.replace('- 核对分页','- [x] 核对分页'))
 assert.equal(openSteps(after),'2. 查日志')
 assert.equal(mark('无结构',0,true),null)
 assert.equal(openSteps(mark(after,tasks[2].line,true)),'')
 assert.equal(openSteps(before),'核对分页\n2. 查日志')
})
test('time axis ignores unknown dates and missing nodes, clusters overlaps and scales a reverse drag',()=>{
 const base=Date.parse('2026-12-28T18:00:00+08:00')
 const events=[0,1,2,500,1000].map((ms,i)=>({Id:String(i),NodeId:n.Id,At:new Date(base+ms).toISOString()}))
 events.push({Id:'no-date',NodeId:n.Id},{Id:'foreign',NodeId:'N-999',At:new Date().toISOString()})
 const axis=tracks(data.nodes,events,null,320)
 assert.deepEqual(axis.range,[base,base+1000])
 assert.equal(axis.rows.length,1)
 assert.equal(axis.rows[0].groups.length,3)
 assert.equal(axis.rows[0].groups[0].events.length,3)
 assert.equal(axis.count,5)
 assert.deepEqual(brush(axis.range,.8,.2),[base+200,base+800])
 assert.equal(tracks(data.nodes,events,brush(axis.range,.8,.2),320).count,1)
 assert.equal(tracks(data.nodes,events,[base+10,base+70],320).count,0)
 assert.equal(brush([base,base],0,1),null)
 assert.equal(tracks(data.nodes,events.slice(0,1),null,0).rows[0].groups[0].percent,50)
 assert.equal(tracks([],events,null,320).count,0)
})
test('ordered tasks preserve their numerals and multiline markdown remains unmodified',()=>{
 const doc='## 已完成\nOK\n## 改动文件\n无\n## 未解决\n无\n## 下一步\n1. [x] 完成\n2) [ ] 待测试'
 assert.equal(openSteps(doc),'2) 待测试')
 assert.equal(mark(doc,1,true),doc.replace('[ ]','[x]'))
 const fenced=doc+'\n~~~js\n- sample\n~~~'
 assert.deepEqual(items(fenced),[])
 assert.equal(openSteps(fenced),fenced.split('## 下一步\n')[1])
})
test('a passed check can be staged as attributed memory, never saved automatically or over an existing draft',async()=>{
 const e={Id:'proof',At:'2026-12-27T09:10:12+08:00',Kind:'check_passed',Payload:'字段已核对',NodeId:'N-001',From:'Codex'}
 const calls=[]
 const vm=createController({call:async action=>{calls.push(action);return {...data,events:[...data.events,e]}}})
 await vm.run('status')
 assert.equal(vm.recall(n.Id,e.Id),false)
 assert.equal(vm.recall(n.Id,'2'),false)
 assert.equal(vm.recall('N-001',e.Id),true)
 const memory=vm.read().draft.memory
 assert.match(memory,/N-001.*Codex.*2026-12-27.*字段已核对/s)
 assert.equal(vm.read().page,'memory')
 vm.edit('memory','用户修改')
 assert.equal(vm.recall('N-001',e.Id),false)
 assert.equal(vm.read().draft.memory,'用户修改')
 assert.deepEqual(calls,['status'])
})
