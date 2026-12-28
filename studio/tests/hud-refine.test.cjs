'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createController,derive}=require('../src/features/workbench/view-model.cjs')
const {handoffSections,replaceSection,filterRows,compareDocs}=require('../src/features/workbench/reader.cjs')
const hud=require('../src/agent-hud-model.cjs')
const form='# 标题\r\n\r\n## 已完成\r\n已写单测\r\n\r\n## 改动文件\r\nA.ts\r\n## 未解决\r\n无\r\n## 下一步\r\n提交\r\n'
const seed={key:'A',revision:'r1',root:'D:\\A',phase:'working',active:{Id:'N-001',Progress:25,Status:'working',Summary:'之前',Agent:'Codex'},owner:'Codex',handoff:form}
function fresh(){
 let value=seed
 const vm=createController({async call(){return value},async copy(){}})
 return {vm,set(v){value=v}}
}
test('structured handoff preserves headings, prefix, line endings and unrelated fields',()=>{
 assert.deepEqual(handoffSections(form).map(x=>x.value),['已写单测','A.ts','无','提交'])
 assert.equal(replaceSection(form,0,'复查\n已写单测'),form.replace('已写单测','复查\r\n已写单测'))
 assert.equal(replaceSection(form,3,''),form.replace('提交',''))
 assert.equal(handoffSections(form+'## 已完成\n新增'),null)
 assert.equal(handoffSections(form.replace('## 未解决','## 自定义标题')),null)
 assert.equal(handoffSections('旧版交接单'),null)
 assert.equal(replaceSection('旧版',0,'内容'),null)
 assert.equal(replaceSection(form,2,'### 测试\n细节').includes('### 测试\r\n细节'),true)
})
test('exact progress reverts leave no phantom input; page restore keeps other drafts and is scoped to revision',async()=>{
 const {vm,set}=fresh()
 await vm.run('status')
 vm.edit('percent','12');vm.edit('percent','25')
 vm.edit('note','之前')
 assert.equal(derive(vm.read()).dirty,false)
 vm.move('memory');vm.edit('memory','不要覆盖')
 vm.move('messages');vm.edit('recipient','Claude Code');vm.edit('message','原话')
 vm.clearPage()
 assert.equal(vm.read().draft.memory,'不要覆盖')
 vm.undoClear()
 assert.equal(vm.read().draft.message,'原话')
 assert.equal(vm.read().draft.recipient,'Claude Code')
 vm.clearPage();vm.edit('message','新内容');vm.undoClear()
 assert.equal(vm.read().draft.message,'新内容')
 vm.clearPage();set({...seed,revision:'r2'});await vm.run('status');vm.undoClear()
 assert.equal(vm.read().draft.message,undefined)
 assert.equal(vm.read().stale,true)
})
test('read-only search matches participants, task ids and notes without changing underlying order',()=>{
 const items=[{Id:'N-001',Title:'导出',Agent:'Codex'},{Id:'N-002',Title:'审核',Blocker:'缺少样本'}]
 assert.deepEqual(filterRows(items,' CODEX 导出 '),items.slice(0,1))
 assert.deepEqual(filterRows(items,'n-002 样本'),items.slice(1))
 assert.deepEqual(filterRows([{From:'Codex',To:'A',Payload:'字段'}],'codex 字段').length,1)
 assert.equal(items.length,2)
})
test('snapshot comparison counts repeated lines and handles line endings and large replacements',()=>{
 assert.equal(compareDocs('a\r\nb\r\n','a\nb\n').length,0)
 assert.deepEqual(compareDocs('a\nb\nb\nc','a\nb\nc'),[{sign:'-',line:3,text:'b'}])
 assert.deepEqual(compareDocs('a\nb\nc','a\nx\nc'),[{sign:'-',line:2,text:'b'},{sign:'+',line:2,text:'x'}])
 assert.equal(compareDocs('a\n'.repeat(4000),'b\n'.repeat(4000)).length,8000)
})
test('active session retains terminal state, filters search and scope combine, never deliver to ended rows',()=>{
 const p={repo:'D:/A',session:'a',conversations:[{id:'a',title:'当前',workspacePath:'D:/A',status:'failed'},{id:'b',workspacePath:'D:/B',title:'项目',status:'running'},{id:'c',workspacePath:'D:/A',title:'项目',status:'ended'}]}
 const rows=hud.sessions(p)
 assert.equal(rows[0].state,'error')
 assert.deepEqual(hud.searchSessions(rows,'项目','local',p.repo).map(x=>x.id),['c'])
 assert.deepEqual(hud.searchSessions(rows,'项目','active',p.repo).map(x=>x.id),['b'])
 assert.equal(rows.find(r=>r.id==='c').canReceive,false)
})

test('notes match words on the same line and preserve raw text',()=>{
 const {findNotes}=require('../src/features/workbench/reader.cjs')
 assert.deepEqual(findNotes('## 决策\r\n  \r\nD-24 允许 TypeScript','D-24 script'),[{line:2,body:'D-24 允许 TypeScript',level:0}])
 assert.equal(findNotes('## 规则\nD-24','规则 D-24').length,0)
})
test('opening a pinned project requires an explicit confirmation and cancel preserves the current draft',async()=>{
 const saved=[],picked=[]
 const vm=createController({storeFavorites:f=>saved.push(f),call:async(a,p,params)=>{
  if(a==='choose'){picked.push(params);return {canceled:true}}
  return seed
 }})
 await vm.run('status')
 vm.favorite()
 vm.favorite()
 assert.deepEqual(saved.at(-1),['D:\\A'])
 vm.edit('handoff','新进度')
 await vm.run('choose',{initial:'C:\\Alpha'})
 await vm.run('choose',{initial:'C:\\Beta'})
 assert.equal(picked.length,0)
 await vm.confirmPicker()
 assert.deepEqual(picked,[{initial:'C:\\Beta'}])
 assert.equal(vm.read().draft.handoff,'新进度')
 vm.favorite('d:/A')
 assert.deepEqual(saved.at(-1),[])
})

test('overview counters select the requested status rather than unrelated sessions',()=>{
 const rows=['waiting','running','completed','error','blocked'].map(state=>({state}))
 for(const filter of ['running','error'])assert.deepEqual(hud.searchSessions(rows,'',filter),[{state:filter}])
 assert.equal(hud.searchSessions(rows,'','active').length,4)
})
