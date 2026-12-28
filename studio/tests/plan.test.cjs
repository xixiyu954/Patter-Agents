const {test}=require('node:test')
const assert=require('node:assert/strict')
const {templates, recommend, analyze, toFleet}=require('../src/plan')
test('recommendation stays local, with domain-specific alternatives',()=>{
 assert.equal(recommend('整理竞品调研报告'),'research')
 assert.equal(recommend('修复应用无法启动的故障'),'fix')
 assert.equal(recommend('新增一个会话搜索功能'),'dev')
})
test('a parallel fork joins after both independent tasks',()=>{
 const rows=templates('dev')
 assert.deepEqual(analyze(rows).batches,[['design'],['build','tests'],['review']])
 assert.deepEqual(analyze(templates('research')).batches,[['evidence','counter'],['editor']])
 assert.deepEqual(analyze(templates('fix')).batches,[['repro','trace'],['fix']])
 rows[2].dependsOn.push('build')
 assert.deepEqual(analyze(rows).batches,[['design'],['build'],['tests'],['review']])
 assert.deepEqual(templates('dev')[2].dependsOn,['design'])
})
test('a disabled prerequisite is never bypassed silently',()=>{
 const rows=templates('dev')
 rows[0].enabled=false
 assert.match(analyze(rows).error,/停用/)
 assert.throws(()=>toFleet(rows,'做一份工作计划'))
 rows[0].enabled=true
 rows[3].enabled=false
 assert.equal(toFleet(rows,'真实目标').length,3)
 assert.match(analyze(rows.map(r=>({...r,enabled:false}))).error,/至少/)
})
test('rejects cycles, duplicates, missing ids and malformed rows',()=>{
 for (const change of [{dependsOn:['review']},{dependsOn:['design']},{dependsOn:['missing']},{dependsOn:['tests','tests']},{title:' '},{prompt:''},{id:'build'},{engine:'other'}]){
  const rows=templates('dev')
  Object.assign(rows[0],change)
  assert.ok(analyze(rows).error,JSON.stringify(change))
 }
 const rows=templates('dev')
 rows[0].dependsOn=['review']
 assert.match(analyze(rows).error,/循环/)
})
test('keeps edited assignment, title and dependencies independent from later edits',()=>{
 const rows=templates('research')
 Object.assign(rows[2],{engine:'codex_cli',title:'校核',prompt:'逐项检查'})
 const sent=toFleet(rows,'任务')
 rows[2].dependsOn.pop()
 assert.deepEqual(sent[2],{id:'editor',title:'校核',engine:'codex_cli',prompt:'逐项检查',dependsOn:['evidence','counter']})
 assert.throws(()=>toFleet(rows,'   '))
 assert.throws(()=>toFleet(rows,'字'.repeat(20000)))
})
test('the actual beta.2 validator accepts every handoff',()=>{
 const {validateLaunch}=require('../runtime/out/stage12/main/ecosystem/agentFleetOrchestrator.js')
 for(const kind of ['dev','fix','research']){
  const tasks=toFleet(templates(kind),'计划')
  const launch=validateLaunch({repoRoot:process.cwd(),goal:'计划',dispatchMode:'split',tasks})
  assert.equal(launch.tasks.length,tasks.length)
  assert.deepEqual(launch.tasks.at(-1).dependsOn,tasks.at(-1).dependsOn)
  assert.equal(launch.shareResults,false)
 }
})
// Exercise the original scheduler against controlled worker outcomes.
// Worktrees and model calls are intentionally replaced at the boundary.
for(const failure of [false,true])test('beta.2 scheduler '+(failure?'blocks downstream when a prerequisite fails':'joins both branches before review'),async()=>{
 const {AgentFleetOrchestrator}=require('../runtime/out/stage12/main/ecosystem/agentFleetOrchestrator.js')
 const calls=[]
 const runner=new AgentFleetOrchestrator({
  worktreeBridge:{
   createWorkerWorktree:async(root,id)=>require('node:path').join(root,id),
   getWorktreeDiff:async()=>({changedFiles:[],diffText:''})
  },
  executorBridge:{executeWorkerTask:async({taskId})=>{
    calls.push(taskId)
    if(taskId==='build')await new Promise(r=>setTimeout(r,35))
    calls.push(taskId+'-done')
    return {ok:!(failure&&taskId==='build'),summary:taskId}
  }}
 })
 const tasks=toFleet(templates('dev'),'交接检验')
 const result=await runner.launchFleet({goal:'交接检验',repoRoot:process.cwd(),dispatchMode:'split',tasks})
 assert.ok(calls.indexOf('design-done')<calls.indexOf('build'))
 assert.ok(calls.indexOf('tests')<calls.indexOf('build-done'))
 const last=result.workers.find(w=>w.taskId==='review')
 if(failure){
  assert.deepEqual(last.blockedBy,['build'])
  assert.equal(calls.includes('review'),false)
 }else{
  assert.ok(calls.indexOf('review')>calls.indexOf('build-done'))
  assert.ok(calls.indexOf('review')>calls.indexOf('tests-done'))
  assert.ok(result.workers.every(w=>w.status==='awaiting_review'))
 }
})
test('review uses renamed IDs without losing dependency edges and rejects empty edits',()=>{
 const {validatePlan}=require('../src/plan')
 const rows=templates('dev').map(r=>({...r,uid:r.id}))
 rows[0].id='requirements'
 assert.equal(validatePlan(rows,'真实目标'),'')
 rows[1].id='requirements'
 assert.match(validatePlan(rows,'真实目标'),/重复/)
 rows[1].id='build'
 rows[2].prompt=' '
 assert.match(validatePlan(rows,'真实目标'),/说明/)
 rows[2].prompt='ok'
 rows[3].title='a'.repeat(257)
 assert.match(validatePlan(rows,'真实目标'),/名称/)
})
test('shared-result quota is validated before launching a partial fleet',()=>{
 const {withFleetHandoff}=require('../runtime/out/stage12/main/ecosystem/agentFleetOrchestrator.js')
 const {validatePlan}=require('../src/plan')
 const rows=templates('dev').map(r=>({...r,engine:'codex_cli',uid:r.id}))
 const goal='字'.repeat(19800)
 assert.equal(validatePlan(rows,goal,false),'')
 const child=rows[1]
 const text=goal+'\n\n[本 Worker 专属分工：'+child.title+']\n'+child.prompt
 assert.throws(()=>withFleetHandoff(text,[{taskId:'design',changedFiles:[],summary:'x'}]),/交接摘要/)
 assert.match(validatePlan(rows,goal,true),/摘要/)
 assert.equal(validatePlan(rows.slice(0,1),goal,true),'')
})
for (const [id,engine] of [['ext:codex','codex_cli'],['ext:claude-code','claude_cli']]) {
 test('fleet readiness recognizes '+id+' and respects install, enable and sign-in state',async()=>{
   const fs=require('node:fs'),Module=require('node:module'),path=require('node:path')
   const file=path.resolve(__dirname,'../runtime/out/main/services/agents/agentReadiness.js')
   const once=(text,needle,replacement)=>{const at=text.indexOf(needle);assert.ok(at>=0&&text.lastIndexOf(needle)===at);return text.slice(0,at)+replacement+text.slice(at+needle.length)}
   const patched=require('../src/readiness-patch.cjs').patchReadiness(fs.readFileSync(file,'utf8'),once)
   const mod=new Module(file);mod.filename=file;mod.paths=Module._nodeModulePaths(path.dirname(file));mod._compile(patched,file)
   const {createAgentReadiness}=mod.exports
   let current={manifest:{id},installed:true,enabled:true}
   const svc=createAgentReadiness({listExternalAgents:async()=>[current]})
   assert.equal((await svc.check(engine)).schedulable,true)
   assert.equal((await svc.check(id)).agentId,engine)
   assert.equal((await svc.check('ext:other')).schedulable,false)
   assert.equal((await svc.check('ext:native')).schedulable,false)
   for (const patch of [{installed:false},{enabled:false},{authenticated:false},{authRequired:true},{status:'error'}]) {
     current={manifest:{id},installed:true,enabled:true,...patch}
     assert.equal((await svc.check(engine)).schedulable,false,JSON.stringify(patch))
   }
 })
}

test('errors locate the cause without flagging unrelated or merely blocked tasks',()=>{
 const tasks=templates('dev')
 tasks[1].dependsOn=['tests']
 tasks[2].dependsOn=['build']
 assert.deepEqual(analyze(tasks).affected,['build','tests'])
 tasks[1].dependsOn=['design']
 tasks[0].enabled=false
 assert.deepEqual(analyze(tasks).affected,['build','design'])
 tasks[0].enabled=true
 tasks[2].title=' '
 assert.deepEqual(analyze(tasks).affected,['tests'])
 assert.equal(analyze(tasks).field,'title')
 tasks[2].title='测试'
 tasks[1].prompt=''
 assert.equal(analyze(tasks).field,'prompt')
 tasks[1].prompt='执行'
 assert.equal(analyze(tasks).error,'')
})
