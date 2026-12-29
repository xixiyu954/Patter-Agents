'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {projectTree}=require('../src/features/workbench/topology.cjs')
const {observeFleet}=require('../src/fleet-state.cjs')
const {createController,derive}=require('../src/features/workbench/view-model.cjs')
const nodes=['Antigravity','Codex','Claude Code','Codex'].map((Agent,i)=>({Agent,Id:'N-00'+(i+1),ParentId:['','N-001','N-001','N-003'][i],Status:i===3?'blocked':'passed',Title:'导出'+i}))
const fixture={key:'p',root:'D:\\p',phase:'working',active:nodes[3],owner:'Codex',nodes,revision:'v1',canFinish:true,pendingByNode:{'N-001':3,'N-003':2},pendingCount:5}
test('node history is scoped to its revision and never pollutes the latest events, even when navigating mid-read',async()=>{
 let release
 const vm=createController({call:async action=>action==='status'?{...fixture,events:[]}:
  new Promise(resolve=>{release=resolve})})
 const e={NodeId:'N-002',Id:'d'.repeat(32),Kind:'check_passed',From:'Codex',Payload:'旧的抽查证据',At:'2026-06-01'}
 await vm.run('status')
 vm.select(e.NodeId)
 const read=vm.loadTrace(e.NodeId,'check',0)
 vm.move('memory')
 release({rows:[e],total:1,offset:0})
 await read
 assert.equal(vm.read().page,'memory')
 assert.ok(!vm.read().tracePage)
 vm.move('flow')
 const older=vm.loadTrace(e.NodeId,'check',0)
 release({rows:[e],total:1,offset:0})
 await older
 assert.deepEqual(vm.read().data.events,[])
 assert.equal(vm.read().tracePage.rows[0].Id,e.Id)
 assert.equal(vm.prepare('N-001','Claude Code','help',e.Id),false)
 assert.equal(vm.prepare(e.NodeId,'Claude Code','help',e.Id),true)
 assert.match(vm.read().draft.message,/旧的抽查证据/)
 vm.clearPage()
 vm.move('flow')
 assert.equal(vm.recall(e.NodeId,e.Id),false)
 const oldMail={...e,Id:'e'.repeat(32),Kind:'message',Payload:'超过 180 条的历史传话'}
 vm.move('messages')
 const fromMail=vm.locateMail(oldMail)
 release({rows:[oldMail],total:1,offset:0})
 await fromMail
 assert.equal(vm.read().page,'flow')
 assert.ok(vm.read().mailSource.events.has(oldMail.Id))
 assert.equal(vm.read().tracePage.rows[0].Id,oldMail.Id)
})
test('only chosen ancestry is kept in path mode, counts stay anchored to their source and a folded row signals the hidden current position',()=>{
 const shape=projectTree(fixture,{pathOnly:true,focus:'N-002'})
 assert.deepEqual(shape.rows.map(r=>r.node.Id),['N-001','N-002'])
 assert.equal(shape.rows[0].pending,3)
 assert.deepEqual(projectTree(fixture,{pathOnly:true,term:'codex'}).rows.map(r=>r.node.Id),['N-001','N-003','N-004'])
 const folded=projectTree(fixture,{folded:new Set(['N-001'])}).rows[0]
 assert.equal(folded.hidesActive,true)
 assert.equal(folded.hiddenPending,2)
 assert.equal(folded.size,3)
 assert.equal(projectTree(fixture,{term:'Claude Code'}).rows.at(-1).node.Id,'N-003')
})
test('inspecting a selected node survives an external change of writer, never carries a selection to another project, and never follows missing rows',async()=>{
 let snap=fixture
 const vm=createController({call:async()=>snap})
 await vm.run('status')
 vm.select('N-002')
 snap={...fixture,revision:'v2',active:nodes[2],owner:nodes[2].Agent}
 await vm.observe()
 assert.equal(vm.read().selected,'N-002')
 assert.equal(vm.read().data.active.Id,'N-003')
 snap={...fixture,revision:'v3'}
 await vm.run('status')
 assert.equal(vm.read().selected,'N-002')
 snap={...fixture,revision:'v4',nodes:nodes.filter(n=>n.Id!=='N-002')}
 await vm.observe()
 assert.equal(vm.read().selected,'')
 vm.select('N-001')
 snap={...fixture,key:'other'}
 await vm.observe()
 assert.equal(vm.read().selected,'')
})
test('an unavailable monitor shows cached data as stale, heals on unchanged push and ignores a late failure after a newer push',async()=>{
 const page={addEventListener(){},removeEventListener(){}}
 let fail,send,items=[],states=[]
 const a=observeFleet({onState(f){send=f},fleetList(){return new Promise((_,reject)=>{fail=reject})}},page,s=>items=s,()=>{},v=>states.push(v))
 try{
  const first=a.refresh();fail(Error('offline'));await first
  assert.equal(states.at(-1),true)
  const fleet={sessions:[{fleetId:'1'}]}
  send({fleet});assert.equal(states.at(-1),false)
  const second=a.refresh();fail(Error());await second
  assert.equal(states.at(-1),true);assert.deepEqual(items,fleet.sessions)
  send({fleet});assert.equal(states.at(-1),false)
  const third=a.refresh();send({fleet});fail(Error());await third
  assert.equal(states.at(-1),false)
 }finally{a.close()}
})
test('a message is evidence, not a conclusion. It cannot overwrite a draft and only the reference goes to the memory host',async()=>{
 let calls=[]
 const vm=createController({call:async(action,data,params)=>{calls.push({action,params});return fixture}})
 await vm.run('status')
 const msg={Id:'a'.repeat(32),InBranch:true,To:'Codex',From:'Antigravity',Payload:'请复核',NodeId:'N-001'}
 assert.equal(vm.citeMail({...msg,InBranch:false}),false)
 assert.equal(vm.citeMail({...msg,To:'Claude Code'}),false)
 assert.equal(vm.citeMail(msg),true)
 assert.equal(vm.read().draft.memory,undefined)
 assert.equal(vm.read().page,'memory')
 assert.equal(derive(vm.read()).dirty,true)
 vm.edit('memory','已验证的独立结论')
 assert.equal(vm.citeMail(msg),false)
 vm.clearPage();assert.equal(vm.read().draft.citation,undefined)
 vm.undoClear()
 assert.equal(vm.read().draft.citation.Id,msg.Id)
 assert.equal(vm.correcting({kind:'MEMORY_POOL.md',length:1}),false)
 await vm.run('memory',{body:'不匹配的内容'})
 assert.equal(calls.length,1)
 await vm.run('memory',{body:'已验证的独立结论'})
 assert.deepEqual(calls.at(-1),{action:'memory',params:{body:'已验证的独立结论',refId:msg.Id}})
 assert.deepEqual(vm.read().draft,{})
 vm.citeMail(msg);vm.edit('memory','仍在编辑');vm.detachCitation()
 assert.deepEqual(vm.read().draft,{memory:'仍在编辑'})
})

test('a live map keeps both forks, real dependency edges and isolated project boundaries',()=>{
 const {layout}=require('../src/features/workbench/route-map.cjs')
 const session={fleetId:'W',repoRoot:'D:/p',workers:[{workerId:'1',taskId:'A',status:'failed'},{workerId:'2',taskId:'B',blockedBy:['A'],dependsOn:['A','missing'],status:'pending'}]}
 const graph=layout(fixture,[session,{...session,fleetId:'other',repoRoot:'D:/q'}])
 assert.equal(graph.nodes.length,6)
 assert.equal(graph.edges.length,4)
 assert.equal(graph.edges.filter(x=>x.blocked).length,1)
 assert.equal(graph.nodes.find(x=>x.worker?.taskId==='B').missing[0],'missing')
 assert.equal(graph.nodes.filter(x=>x.active).length,1)
 assert.equal(graph.nodes.find(x=>x.node?.Id==='N-001').pending,3)
 for(const e of graph.edges){
  assert.ok(e.to.x>e.from.x)
  assert.equal(!!e.to.worker,!!e.from.worker)
 }
 for(const n of graph.nodes)for(const a of graph.nodes){
  if(n!==a)assert.ok(Math.abs(n.x-a.x)>=graph.w||Math.abs(n.y-a.y)>=graph.h)
 }
 const broken=layout(fixture,[{...session,workers:[{...session.workers[0],dependsOn:['B']},session.workers[1]]}])
 assert.ok(broken.nodes.filter(n=>n.cycle).length===2)
 assert.ok(!broken.edges.some(e=>e.to.worker))
})
test('the graph keeps a 120-step path distinct and labels the missing parent',()=>{
 const {layout}=require('../src/features/workbench/route-map.cjs')
 const chain=Array.from({length:120},(_,i)=>({Id:'N-'+(i+10),ParentId:'N-'+(i+9),Status:'passed'}))
 const g=layout({...fixture,nodes:chain,active:chain.at(-1)},[])
 assert.equal(g.nodes.length,120)
 assert.equal(g.edges.length,119)
 assert.equal(g.nodes[0].missing[0],'N-9')
 assert.equal(g.nodes.at(-1).active,true)
 assert.ok(g.nodes.at(-1).x+g.w<=g.width)
})
test('save reserves the form immediately during a shared-record poll; no second send or discarded edits',async()=>{
 for(const changed of [false,true]){
  const sent=[]
  let unblock,first=true
  const vm=createController({call:async (action,data,params)=>{
   if(first){first=false;return fixture}
   if(action==='status')return new Promise(resolve=>{unblock=resolve})
   sent.push(params);return fixture
  }})
  await vm.run('status')
  vm.move('messages')
  vm.edit('message','first')
  const poll=vm.observe()
  await Promise.resolve()
  const save=vm.run('message',{body:'first',agent:'Claude Code'})
  assert.equal(vm.read().busy,true)
  vm.edit('message','second')
  vm.move('flow')
  const duplicate=vm.run('message',{body:'second',agent:'Claude Code'})
  assert.equal(vm.read().page,'messages')
  assert.equal(vm.read().draft.message,'first')
  unblock(changed?{...fixture,revision:'other'}:fixture)
  await Promise.all([poll,save,duplicate])
  assert.equal(vm.read().busy,false)
  assert.deepEqual(sent,changed?[]:[{body:'first',agent:'Claude Code'}])
  assert.equal(vm.read().draft.message,changed?'first':undefined)
  if(changed){assert.ok(vm.read().stale);assert.match(vm.read().error,/重试/)}
 }
})
