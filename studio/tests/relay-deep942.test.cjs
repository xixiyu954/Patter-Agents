'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const rev=require('../src/features/workbench/review942.cjs')
const {createWorkbench}=require('../src/live/workbench.cjs')
const {bundle}=require('../tools/relay-pack.cjs')
const sha='a'.repeat(40),project={root:'D:\\Work\\Atlas',branch:'main',key:'A',revision:'r1',phase:'working',history:[{sha}],nodes:[{Id:'N-001',Title:'标题',Agent:'Codex'}],active:{Id:'N-001',Status:'blocked',Agent:'Codex',Blocker:'等待样本'},events:[]}
test('time feed keeps source and freezes linked even if clock missing, no invented approval',()=>{
 const data={...project,events:[{Id:'q',NodeId:'N-001',Kind:'handoff',From:'Codex',Payload:'stage · '+sha,At:'2026-04-05T01:02:00Z'},
  {Id:'r',NodeId:'N-001',Kind:'confirmed',Payload:'0123'.repeat(16),At:'2026-04-05T02:02:00Z'},{Id:'s',Kind:'blocked',NodeId:'N-001',Payload:'多语言卡点',At:'?'}],
  history:[...project.history,{sha:'b'.repeat(40)}]}
 const all=rev.journal(data)
 assert.equal(all[0].group,'approval')
 assert.equal(all.filter(e=>e.sha).length,2)
 assert.equal(all.find(e=>e.id==='s').at,null)
 assert.equal(all.find(e=>e.id==='q').sha,sha)
 assert.equal(rev.journal(data,'卡点').length,1)
 assert.equal(rev.journal(data,'','snapshot').length,2)
 assert.equal(rev.journal(data,'','handoff').length,1)
 assert.doesNotMatch(all[0].text,/01230123/)
 assert.equal(rev.journal({...data,history:[]}).find(e=>e.id==='q').sha,null)
})
test('inline comments: bind project, branch, SHA, content on both sides and line, recover without blindly reattaching',()=>{
 const store=new Map(),disk={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)}
 const a=rev.notebook(disk,project,'src/a.ts'),b=rev.notebook(disk,{...project,root:'D:\\Another\\Atlas'},'src/a.ts')
 const line={sign:'+',line:2,text:'private sample not stored'}
 const version=sha+':source:one'
 const first=a.append(version,line,'复核这一行')
 assert.equal(a.list().length,1);assert.equal(b.list().length,0)
 assert.equal(rev.notebook(disk,{...project,branch:'other'},'src/a.ts').list().length,0)
 assert.equal(rev.notebook(disk,project,'src/b.ts').list().length,0)
 assert(![...store.values()].join('').includes(line.text))
 assert.equal(rev.anchor(first,version,[line]).kind,'exact')
 const moved={...line,line:5}
 assert.equal(rev.anchor(first,version+'X',[moved]).kind,'moved')
 assert.equal(rev.anchor(first,sha+':pair:one',[moved]).kind,'stale')
 assert.equal(rev.anchor(first,version+'X',[line,moved]).kind,'stale')
 assert.equal(rev.anchor(first,version+'X',[{...line,sign:'-'}]).kind,'stale')
 assert.equal(rev.anchor(first,'b'.repeat(40)+':new',[line]).kind,'stale')
 a.remove(first);assert.equal(a.list().length,0);a.restore(first);assert.equal(a.list().length,1)
 assert.throws(()=>a.append(version,line,' '))
 assert.throws(()=>a.append(version,line,'a'.repeat(1001)))
})
test('summary uses evidence from the current assignment only and quotes no unreviewed instruction',()=>{
 const d={...project,handoff:'## 已完成\n输入确认\n## 改动文件\na.md\n## 未解决\n缺样本\n## 下一步\n- [x] 做完\n- [ ] 验证',
 active:{...project.active,Title:'验证分页',Evidence:['测试记录']},lastCheck:{Kind:'check_passed',NodeId:'old',Payload:'不应引入'}}
 const t=rev.digest(d)
 assert.match(t,/测试记录/);assert.match(t,/验证/);assert.doesNotMatch(t,/不应引入|做完/)
 assert.match(t,/等待样本/);assert.match(t,/a\.md/)
 assert.match(rev.digest(d,{picks:[{text:'核对中文',length:4}]}),/核对中文/)
 const reviewed=rev.digest({...d,phase:'review',snapshot:sha,frozenHandoff:d.handoff,active:{...d.active,Status:'queued',NextSteps:['人工复查']}},
  {steps:'草稿指令',picks:[{text:'临时重点'}]})
 assert.match(reviewed,/人工复查/);assert.doesNotMatch(reviewed,/草稿指令|临时重点/)
})
test('real project: reuse a scoped reader, purge on timeout, guard changed file previews and project authority',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'deep-')),pins=bundle(root)
 let folder=path.join(root,'uno')
 fs.mkdirSync(folder)
 const dialog={showOpenDialog:async()=>({filePaths:[folder]}),showMessageBox:async()=>({response:0})}
 const options={};let starts=0
 options.onReaderStart=()=>starts++
 const call=createWorkbench({app:{getPath:()=>root},dialog},()=>({}),pins,root,options)
 try{
  const selected=await call({action:'demo'}),sha=selected.history[0].sha
  const act=(action,params={})=>call({action,key:selected.key,revision:selected.revision,...params})
  const snap=await act('snapshot',{sha})
  assert.equal(snap.archive.sha,sha)
  assert.equal(starts,1)
  const log=await act('journal',{offset:2})
  assert.deepEqual(log.rows,selected.events.slice(2))
  assert.equal(log.total,selected.eventCount)
  await assert.rejects(act('journal',{offset:-1}))
  const src=path.join(selected.root,'README.md')
  fs.writeFileSync(src,'# New\n')
  const list=await act('source',{sha,file:''})
  assert(list.files.includes('README.md'))
  const preview=await act('source',{sha,file:'README.md'})
  assert.match(preview.before,/Atlas/);assert.equal(preview.after,'# New\n')
  assert.equal(starts,1)
  for(const file of ['..\\x','.env','a/../x','.git/config','C:/Windows/file','nothing.txt','.workbench/LOCK.json'])await assert.rejects(act('source',{sha,file}))
  fs.writeFileSync(src,'token = not-an-actual-secret')
  await assert.rejects(act('source',{sha,file:'README.md'}))
  fs.writeFileSync(src,'# Another\n')
  assert.notEqual((await act('source',{sha,file:'README.md'})).version,preview.version)
  assert.equal((await act('snapshot',{sha})).archive.sha,sha)
  await assert.rejects(act('snapshot',{sha:'1'.repeat(40)}))
  call.disposeReader()
  options.timeoutMs=1
  await assert.rejects(act('snapshot',{sha}),/超时/)
  delete options.timeoutMs
  assert.equal((await act('snapshot',{sha})).revision,selected.revision)
  assert.equal(starts,3)
  const {createJobs}=require('../src/live/job-host.cjs')
  const jobs=createJobs({reader:call.readerService})
  const current=(await jobs.run({round:30,action:'state'})).reader
  assert(current.pid>0&&current.state==='idle')
  assert(!JSON.stringify(current).includes(selected.root))
  await assert.rejects(jobs.run({round:30,action:'releaseReader',jobId:'other'}))
  await jobs.run({round:30,action:'releaseReader',jobId:current.id})
  assert.equal((await jobs.run({round:30,action:'state'})).reader,null)
  await act('snapshot',{sha})
  assert.equal(starts,4)
  await assert.rejects(jobs.run({round:30,action:'releaseReader',jobId:current.id}))
  const frozen=await act('freeze')
  const pair=(file,baseline=sha)=>call({action:'source',sha:frozen.snapshot,file,baseline,key:frozen.key,revision:frozen.revision})
  assert.deepEqual((await pair('')).files,['README.md'])
  const diff=await pair('README.md')
  assert.match(diff.before,/Atlas/)
  assert.equal(diff.after,'# Another\n')
  fs.writeFileSync(src,'# Later')
  assert.deepEqual(await pair('README.md'),diff)
  await assert.rejects(pair('README.md',selected.history[1].sha))
  await assert.rejects(pair('.workbench/HANDOFF.md'))
  const first=await call({action:'choose'})
  assert(first.visit)
  folder=path.join(root,'dos');fs.mkdirSync(folder)
  const second=await call({action:'choose'})
  const inspect=refId=>call({action:'attention',refId,key:second.key,revision:second.revision})
  const check=await inspect(first.visit)
  assert.equal(check.root,first.root);assert.equal(check.label,'')
  assert(!Object.hasOwn(check,'messages'))
  await assert.rejects(inspect('f'.repeat(32)))
  await assert.rejects(act('snapshot',{sha}))
  assert.equal((await call({action:'status'})).root,second.root)
 }finally{
  call.disposeReader?.()
  if(fs.realpathSync(root)===path.resolve(root)&&path.basename(root).startsWith('deep-'))fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100})
 }
})