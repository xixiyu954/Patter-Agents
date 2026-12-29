'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {projectTree,groupRows,workerState,transferBrief,dependencies,snapshotsFor}=require('../src/features/workbench/topology.cjs')
const nodes=[['a','', 'passed'],['b','a','done'],['c','a','passed'],['d','c','blocked']].map(([Id,ParentId,Status])=>({Id,ParentId,Status,Title:Id,Agent:'Codex',Progress:40}))
const data={nodes,active:nodes[3],phase:'working',branch:'feature',root:'D:\\A\\Atlas',events:[]}
test('active path does not imply a dependency on a completed sibling',()=>{
 const shape=projectTree(data)
 assert.deepEqual(shape.path.map(n=>n.Id),['a','c','d'])
 assert.deepEqual(shape.rows.map(n=>n.depth),[0,1,1,2])
 assert.deepEqual(shape.rows.map(n=>n.onPath),[true,false,true,true])
 assert.equal(shape.rows.at(-1).label,'阻塞')
 assert.equal(shape.rows[0].size,3)
 assert.deepEqual(projectTree(data,{folded:new Set(['c'])}).rows.map(r=>r.node.Id),['a','b','c'])
 assert.deepEqual(projectTree(data,{term:'阻塞',folded:new Set(['a'])}).rows.map(r=>r.node.Id),['a','c','d'])
 assert.equal(projectTree(data,{term:'nothing'}).rows.length,0)
})
test('partial history, a cycle and out-of-order nodes cannot fabricate the active chain',()=>{
 const shape=projectTree({...data,nodes:[nodes[3],nodes[2],{Id:'x',ParentId:'y'},{Id:'y',ParentId:'x'}]})
 assert.deepEqual(shape.path.map(n=>n.Id),['c','d'])
 assert.equal(shape.rows[0].missing,true)
 assert.equal(new Set(shape.rows.map(row=>row.node.Id)).size,4)
 assert.equal(shape.rows.length,4)
})
test('only the exact Windows project path shares a fleet group',()=>{
 const row=(repoRoot,goal)=>({session:{repoRoot,goal},workers:[]})
 const rows=[row('D:/A/Atlas/','same'),row('D:/B/Atlas','other'),row('d:\\a\\atlas','second'),row('','unknown')]
 const g=groupRows(rows,data)
 assert.equal(g.length,3)
 assert.deepEqual(g[0].rows.map(r=>r.session.goal),['same','second'])
 assert.deepEqual(g.map(r=>r.relay),[true,false,false])
 assert.equal(groupRows(rows,null).some(g=>g.relay),false)
})
test('review, manual handoff, failure, disconnection and unknown remain distinct',()=>{
 const hand={...data,phase:'review',nodes:[{...nodes[3],Status:'queued'}]}
 assert.equal(projectTree(hand).rows[0].label,'待审核')
 assert.equal(projectTree({...hand,phase:'ready'}).rows[0].label,'待接手')
 assert.deepEqual(['failed','disconnected','running','other'].map(status=>workerState({status}).label),['失败','断联','执行中','待确认'])
})
test('blockedBy is evidence, an incomplete dependency alone is not a failure',()=>{
 const w={taskId:'verify',title:'回归',dependsOn:['build','other'],blockedBy:['build'],status:'pending'}
 const session={workers:[{taskId:'build',title:'打包',status:'failed'},w]}
 assert.deepEqual(dependencies(session,w).map(d=>[d.title,d.blocked]),[['打包',true],['other',false]])
 assert.equal(workerState(w).label,'等待前置')
 assert.equal(workerState({...w,status:'failed'}).label,'失败')
})
test('fleet to local note uses only an exact project and the displayed fields, never hidden prompts or paths',()=>{
 const w={title:'检查字段',taskId:'qa',branchName:'task/qa',status:'failed',prompt:'hidden prompt',logs:[{text:'private text'}],summary:'internal',changedFiles:['private.ts'],worktreePath:'D:\\other'}
 const session={repoRoot:'d:/A/atlas',workers:[w]}
 const d={...data,owner:'Codex'}
 const text=transferBrief(d,session,w)
 assert.match(text,/检查字段.*失败.*task\/qa.*1 个文件/s)
 assert.doesNotMatch(text,/internal|private|hidden|other/)
 assert.equal(transferBrief(data,{...session,repoRoot:'D:\\B\\Atlas'},w),null)
 assert.equal(transferBrief(d,session,{...w,title:'a'.repeat(4200)}),null)
 assert.equal(transferBrief({...d,phase:'review'},session,w),null)
 assert.equal(transferBrief(d,session,{...w,title:'api_key=xxxxxxxxxxxxxxxxxxxx'}),null)
})
test('frozen snapshots are attributed to the author and distinguished from the recipient',()=>{
 const sha='c'.repeat(40)
 const d={...data,events:[{Kind:'handoff',NodeId:'c',From:'Codex',To:'Codex',Payload:'switch · '+sha}],history:[{sha}]}
 assert.equal(snapshotsFor(d,'a')[0].relation,'交出时')
 assert.equal(snapshotsFor(d,'c')[0].relation,'接手前')
 assert.equal(snapshotsFor(d,'b').length,0)
 assert.equal(snapshotsFor({...d,history:[]},'c').length,0)
})

test('workbench attention uses only the last matching window and never opens or polls a client',()=>{
 const {forSlot,attention}=require('../src/features/workbench/fleet-route.cjs')
 const slot={},state={data,workspace:'d:\\a\\atlas',checkedAt:1000}
 const vm={read:()=>state}
 assert.equal(attention(slot,data.root),null)
 forSlot(slot).cache.current.vm=vm
 assert.equal(attention({},data.root),null)
 assert.equal(attention(slot,'D:/elsewhere'),null)
 assert.equal(attention(slot,'D:/a/atlas/').label,'接力阻塞')
 for(const k of ['busy','error','stale','watchError','confirm']){
  state[k]=true;assert.equal(attention(slot,data.root),null);state[k]=false
 }
 state.data={...data,phase:'review'}
 assert.equal(attention(slot,data.root).label,'待审核')
 state.data={...data,active:{...data.active,Status:'queued'}}
 assert.equal(attention(slot,data.root).label,'待接手')
 state.data={...data,active:{...data.active,Status:'working'}}
 assert.equal(attention(slot,data.root),null)
 state.workspace=''
 assert.equal(attention(slot,data.root),null)
})

test('briefs keep names, handoff destinations, blockers and actual work separate',()=>{
 const parent={...nodes[0],Agent:'Antigravity',Summary:'导出字段',Title:'批量导出'}
 const done={...nodes[1],Progress:100,NextSteps:['核对字段'],Evidence:['已比对']}
 const now={...nodes[3],ParentId:'a',Blocker:'需要样本',NextSteps:[],Progress:0}
 const d={...data,nodes:[parent,done,now],active:now,handoffReady:true,
  handoff:'## 已完成\n校验\n## 改动文件\nREADME\n## 未解决\n阻塞\n## 下一步\n- [x] 已完成步骤\n- [ ] 补充十万行样本'}
 const [a,b,c]=projectTree(d).rows
 assert.equal(a.notes[0].text,'Codex · b')
 const old={...done,Id:'old',Agent:'Claude Code',Status:'cancelled'}
 assert.equal(projectTree({...d,nodes:[parent,old,done,now]}).rows[0].notes[0].text,'Codex · b')
 assert.equal(projectTree({...d,nodes:[parent,old]}).rows[0].notes[0].text,'未知')
 assert.equal(projectTree({...d,nodes:[parent,done,{...done,Id:'other'}]}).rows[0].notes[0].text,'未知')
 assert.equal(b.notes[0].text,'已比对')
 assert.equal(c.progress,0)
 assert.deepEqual(c.notes.map(n=>n.text),['需要样本','补充十万行样本'])
 const finished={...d,handoff:d.handoff.replace('[ ]','[x]')}
 assert.equal(projectTree(finished).rows[2].notes[1].text,'清单已全部勾选')
 assert.deepEqual([...projectTree(d,{term:'十万行'}).matches],['d'])
 assert.deepEqual([...projectTree(d,{term:'已完成步骤'}).matches],[])
 assert.equal(projectTree({...d,handoffReady:false}).rows[2].notes[1].text,'未知')
})
test('no imaginary progress and no borrowing the previous assignment on approval',()=>{
 for(const Progress of [undefined,null,'42',Infinity,-1,101]){
  const n={...nodes[0],Progress,Status:'queued',NextSteps:['先核实原文']}
  const row=projectTree({...data,active:n,nodes:[n],phase:'review',handoffReady:true}).rows[0]
  assert.equal(row.progress,null)
  assert.equal(row.label,'待审核')
  assert.equal(row.notes[0].text,'先核实原文')
 }
})
