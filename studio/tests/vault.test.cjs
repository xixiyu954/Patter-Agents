'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const http=require('node:http')
const {DatabaseSync}=require('node:sqlite')
const engine=name=>require('../extensions/out/main/p621/'+name)

function fixture(t) {
 const dir=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'patter-vault-'))
 const root=path.join(dir,'项目'),home=path.join(dir,'资料')
 for (const p of [root,home]) fs.mkdirSync(p)
 const pick=[],confirm=[]
 const dialog={
  async showOpenDialog(){return {canceled:!pick.length,filePaths:[pick.shift()]}},
  async showSaveDialog(){return {canceled:!pick.length,filePath:pick.shift()}},
  async showMessageBox(){return {response:confirm.shift()?.()??0}}
 }
 const file=rel=>path.join(root,rel)
 const put=(rel,text)=>fs.writeFileSync(file(rel),text)
 const read=rel=>fs.readFileSync(file(rel),'utf8')
 const f={root,home,dir,pick,confirm,file,put,read}
 function close(){f.vault?.dispose?.();f.db?.close()}
 t.after(()=>{
  close()
  const link=file('link')
  if(fs.lstatSync(link,{throwIfNoEntry:false})?.isSymbolicLink())fs.unlinkSync(link)
  fs.rmSync(dir,{recursive:true,maxRetries:4})
 })
 function restart(){
  close()
  const db=f.db=new DatabaseSync(path.join(home,'live.db'))
  const audit=f.audit=require('../src/live/vault-audit.cjs').createAudit({db,engine})
  f.vault=require('../src/live/vault.cjs').createVault({db,engine,home,audit:audit.append,electron:{dialog},window:()=>null})
 }
 f.restart=restart
 f.run=(round,action,params={})=>f.vault.run({round,action,repo:dir,...params})
 f.choose=round=>{pick.push(root);return f.run(round,'choose')}
 restart()
 return f
}

test('20 audit persists verified metadata, exports only to chosen new file and detects edits',async t=>{
 const f=fixture(t)
 f.audit.append(8,'call','ok')
 f.audit.append(4,'previewWrite','error')
 f.audit.append(4,f.root,'error')
 f.restart()
 const items=f.audit.recent()
 assert.equal(items.length,3)
 assert.equal(items[1].status,'error')
 assert.equal(items[2].action,'call')
 assert.ok(Number.isFinite(Date.parse(items[1].at)))
 assert.ok(!JSON.stringify(items).includes('项目'))
 const out=path.join(f.dir,'audit.jsonl')
 f.pick.push(out)
 assert.equal((await f.run(20,'exportAudit')).count,3)
 const raw=fs.readFileSync(out,'utf8')
 assert.ok(!raw.includes('项目'))
 const rows=raw.trim().split('\n').map(JSON.parse)
 assert.equal(engine('complianceExport840').createComplianceAuditLog().verifyChain(rows).ok,true)
 assert.equal(rows[0].payload.round,8)
 f.pick.push(out)
 await assert.rejects(f.run(20,'exportAudit'),/已存在/)
 assert.equal(fs.readFileSync(out,'utf8'),raw)
 f.db.exec("UPDATE p840_compliance_audit_chain SET event_type='changed' WHERE seq=1")
 assert.equal((await f.run(20,'audit')).ok,false)
 await assert.rejects(f.run(20,'exportAudit'),/审计/)
})

test('04 native scope, isolated task, review token, approval, stale content and undo operate on disk',async t=>{
 const f=fixture(t),run=(a,p)=>f.run(4,a,p)
 f.put('笔记.txt','春\n秋\n春\n')
 const rel='笔记.txt'
 await assert.rejects(run('read',{rel,repo:f.root}),/选择/)
 assert.deepEqual((await f.choose(4)).files,[rel])
 const a=await run('read',{rel})
 assert.equal(a.text,'春\n秋\n春\n')
 const result=await run('work',{rel,task:'unique'})
 assert.equal(result.text,'春\n秋\n')
 assert.equal(f.read(rel),a.text)
 await assert.rejects(run('work',{rel,task:'unknown'}))
 const preview=()=>run('previewWrite',{rel,text:result.text,expected:a.hash})
 let review=await preview()
 f.confirm.push(()=>1)
 await assert.rejects(run('commit',{token:review.token}),/取消/)
 assert.equal(f.read(rel),a.text)
 await assert.rejects(run('commit',{token:review.token}),/预览/)
 review=await preview()
 f.confirm.push(()=>{f.put(rel,'编辑中');return 0})
 await assert.rejects(run('commit',{token:review.token}),/变化/)
 assert.equal(f.read(rel),'编辑中')
 await assert.rejects(preview(),/变化/)
 f.put(rel,a.text)
 review=await preview()
 const changed=await run('commit',{token:review.token,text:'另一段'})
 assert.equal(f.read(rel),result.text)
 const undo=await run('previewUndo',{id:changed.undoId})
 await run('commit',{token:undo.token})
 assert.equal(f.read(rel),a.text)
 const fresh=await run('previewWrite',{rel:'新稿.md',text:'初稿',expected:null})
 const created=await run('commit',{token:fresh.token})
 assert.equal(f.read('新稿.md'),'初稿')
 await run('commit',{token:(await run('previewUndo',{id:created.undoId})).token})
 assert.ok(!fs.existsSync(f.file('新稿.md')))
 await run('release')
 await assert.rejects(run('read',{rel}),/选择/)
})

test('04 and 18 reject hidden, sensitive, linked, escaped and redirected files',async t=>{
 const f=fixture(t)
 f.put('ok.txt','ready')
 f.put('.env','x')
 f.put('credentials.json','{}')
 fs.writeFileSync(path.join(f.dir,'outside.txt'),'outside')
 fs.mkdirSync(path.join(f.dir,'more'))
 fs.symlinkSync(path.join(f.dir,'more'),f.file('link'),'junction')
 fs.linkSync(path.join(f.dir,'outside.txt'),f.file('outside.txt'))
 const chosen=await f.choose(4)
 assert.deepEqual(chosen.files,['ok.txt'])
 for(const rel of ['../outside.txt','link/child.txt','.env','credentials.json','outside.txt','x:y.txt',f.file('ok.txt'),'latest.yml','job.ps1','con.txt','name.txt.']){
  await assert.rejects(f.run(4,'previewWrite',{rel,text:'rejected',expected:null}))
 }
 for(const rel of ['../outside.txt','link/child.txt','.env','credentials.json','outside.txt']){
  await assert.rejects(f.run(4,'read',{rel}))
 }
 assert.equal(fs.readFileSync(path.join(f.dir,'outside.txt'),'utf8'),'outside')
 await f.choose(18)
 await assert.rejects(f.run(18,'capture',{label:'linked'}),/链接/)
})

test('18 snapshots survive restart, preview all changes, reject stale reviews, restore and undo via backup',async t=>{
 const f=fixture(t),run=(a,p)=>f.run(18,a,p)
 f.put('.env','unchanged')
 f.put('one.txt','original')
 fs.mkdirSync(f.file('nested'))
 f.put('nested/two.md','two')
 await f.choose(18)
 const s=await run('capture',{label:'初始'})
 assert.equal(s.count,2)
 f.put('one.txt','changed')
 fs.unlinkSync(f.file('nested/two.md'));fs.rmdirSync(f.file('nested'))
 f.put('new.txt','new')
 f.restart()
 await f.choose(18)
 assert.equal((await run('state')).snapshots[0].label,'初始')
 const diff=()=>run('diff',{id:s.id})
 const first=await diff()
 assert.deepEqual(first.changes.map(x=>[x.rel,x.kind]).sort(),[['nested/two.md','add'],['new.txt','remove'],['one.txt','modify']])
 f.confirm.push(()=>{f.put('one.txt','edited again');return 0})
 await assert.rejects(run('restore',{token:first.token}),/变化/)
 assert.equal(f.read('one.txt'),'edited again')
 const {backup}=await run('restore',{token:(await diff()).token})
 assert.equal(f.read('one.txt'),'original')
 assert.equal(f.read('nested/two.md'),'two')
 assert.equal(f.read('.env'),'unchanged')
 assert.equal(fs.existsSync(f.file('new.txt')),false)
 assert.equal((await diff()).changes.length,0)
 f.restart();await f.choose(18)
 const back=await run('diff',{id:backup.id})
 await run('restore',{token:back.token})
 assert.equal(f.read('one.txt'),'edited again')
 assert.equal(f.read('new.txt'),'new')
 assert.equal(fs.existsSync(f.file('nested/two.md')),false)
 await run('forget',{id:s.id})
 await assert.rejects(diff())
})

test('18 failed disk writes restore earlier files and preserve a reviewable recovery snapshot',async t=>{
 const f=fixture(t),run=(a,p)=>f.run(18,a,p)
 f.put('a.md','old A');f.put('b.md','old B')
 await f.choose(18)
 const {id}=await run('capture',{label:'before'})
 f.put('a.md','new A');f.put('b.md','new B')
 const {token}=await run('diff',{id})
 const original=fs.renameSync
 let failed=false
 t.mock.method(fs,'renameSync',(from,to)=>{
  if(!failed&&to===f.file('b.md')){failed=true;throw Error('disk error')}
  return original(from,to)
 })
 await assert.rejects(run('restore',{token}),/备份|恢复/)
 assert.equal(f.read('a.md'),'new A')
 assert.equal(f.read('b.md'),'new B')
 assert.equal((await run('state')).snapshots.length,2)
})

async function server(t){
 const state={calls:0,hits:0,schema:{type:'object',required:['amount'],properties:{amount:{type:'integer',minimum:1}},additionalProperties:false},description:'double this number'}
 const app=http.createServer(async(req,res)=>{
  state.hits++
  if(state.hang)return
  if(state.redirect){res.writeHead(307,{location:'/other'});return res.end()}
  const parts=[]
  for await(const part of req)parts.push(part)
  const {id,method,params}=JSON.parse(Buffer.concat(parts).toString())
  let result
  if(method==='initialize'){
   res.setHeader('Mcp-Session-Id','session-1')
   result={protocolVersion:'2025-03-26',serverInfo:{name:'local',version:'1'},capabilities:{tools:{}}}
  }else{
   if(req.headers['mcp-session-id']!=='session-1'||req.headers['mcp-protocol-version']!=='2025-03-26'){res.writeHead(400);return res.end()}
   if(method==='notifications/initialized'){res.writeHead(202);return res.end()}
   if(method==='tools/list')result={tools:[{name:'double',description:state.description,inputSchema:state.schema}]}
   if(method==='tools/call'){
    state.calls++
    result={content:[{type:'text',text:'结果 '+params.arguments.amount*2}]}
   }
  }
  const json=JSON.stringify({jsonrpc:'2.0',id,result})
  if(method==='tools/call'){
   res.writeHead(200,{'Content-Type':'text/event-stream'})
   res.write(': ping\r\n\r\nevent: message\r\ndata: '+json+'\r\n\r\n')
   return
  }
  res.writeHead(200,{'Content-Type':'application/json'})
  res.end(json)
 })
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(()=>{app.closeAllConnections();app.close()})
 state.url='http://127.0.0.1:'+app.address().port+'/mcp'
 return state
}
test('08 MCP requires enabling, a matching schema, per-call confirmation and stable live manifest, with SSE and session support',async t=>{
 const f=fixture(t),s=await server(t),run=(a,p)=>f.run(8,a,p)
 for(const url of ['https://example.test/','http://0.0.0.0:8080/mcp','http://user:pass@127.0.0.1:8080/mcp',s.url+'?token=a']){
  await assert.rejects(run('add',{url}))
 }
 const {id}=await run('add',{url:s.url})
 const args={id,name:'double',args:'{"amount":4}'}
 await assert.rejects(run('call',args))
 assert.equal(s.hits,0)
 assert.equal((await run('discover',{id})).tools[0].name,'double')
 await assert.rejects(run('call',{...args,args:'{"amount":"4"}'}),/amount/)
 await assert.rejects(run('call',{...args,args:'{"amount":0}'}),/amount/)
 f.confirm.push(()=>1)
 await assert.rejects(run('call',args),/取消/)
 assert.equal(s.calls,0)
 assert.equal((await run('call',args)).text,'结果 8')
 s.description='new'
 await assert.rejects(run('call',args),/变化/)
 assert.equal(s.calls,1)
 await run('disable',{id})
 f.restart()
 const hits=s.hits
 assert.equal((await run('state')).servers[0].enabled,false)
 await assert.rejects(run('call',args))
 assert.equal(s.hits,hits)
 s.redirect=true
 await assert.rejects(run('discover',{id}),/重定向/)
 assert.equal(s.hits,hits+1)
 s.redirect=false;s.hang=true
 await assert.rejects(run('discover',{id,timeout:1}),/超时/)
 await run('remove',{id})
 assert.equal((await run('state')).servers.length,0)
})

test('08 skill import, preview, protected lines and hand-reviewed revision survive restart',async t=>{
 const f=fixture(t),run=(a,p)=>f.run(8,a,p)
 const base='---\nname: notes\ndescription: 收集内容\n---\nWarning: 先确认\n提炼小节。'
 f.put('SKILL.md',base);f.pick.push(f.file('SKILL.md'))
 const first=await run('skillPreview')
 assert.equal(first.name,'notes')
 assert.deepEqual((await run('state')).skills,[])
 await run('skillSave',{token:first.token})
 const better=base+'\n再整理结论。',scores=[{baseline:3,candidate:5},{baseline:4,candidate:5},{baseline:3,candidate:4}]
 await assert.rejects(run('skillPreview',{md:better.replace('Warning: 先确认',''),scores}),/保护/)
 await assert.rejects(run('skillPreview',{md:better,scores:[]}))
 const second=await run('skillPreview',{md:better,scores})
 await run('skillSave',{token:second.token})
 f.restart()
 assert.equal((await run('skillRead',{name:'notes'})).md,better)
 await run('skillDelete',{name:'notes'})
 assert.equal((await run('state')).skills.length,0)
})

test('20 trusted signer is chosen independently, only signed templates install and rejected updates keep the previous version',async t=>{
 const f=fixture(t),run=(a,p)=>f.run(20,a,p)
 const api=engine('pluginSupplyChain840')
 const publisher=api.generatePublisherKeyPair()
 const make=(version,template='答复 {{input}}',extra={})=>{
  const manifest={pluginId:'local.note',name:'编辑器',version,permissions:['draft'],template,...extra}
  return {manifest,signatureB64:api.signPluginManifest(manifest,publisher.privateKeyPem).signatureB64}
 }
 const inspect=pack=>{
  f.put('plugin.json',JSON.stringify(pack));f.pick.push(f.file('plugin.json'))
  return run('inspect')
 }
 const first=make('1.0.0')
 await assert.rejects(inspect({...first,publicKeyPem:publisher.publicKeyPem}))
 f.put('publisher.pub',publisher.publicKeyPem);f.pick.push(f.file('publisher.pub'))
 const key=await run('trustPreview')
 await run('trust',{token:key.token})
 const one=await inspect(first)
 assert.equal(one.fingerprint,key.fingerprint)
 const id=one.manifest.pluginId
 await run('install',{token:one.token})
 const render=async()=> (await run('render',{id,input:'今天'})).text
 assert.equal(await render(),'答复 今天')
 for(const invalid of [{},{...first,signatureB64:'bad'},{...first,manifest:{...first.manifest,template:'BAD'}},make('2.0.0','test',{script:'start'}),make('2.0.0','test',{permissions:['shell']})])await assert.rejects(inspect(invalid))
 assert.equal(await render(),'答复 今天')
 await run('install',{token:(await inspect(make('2.0.0','译写 {{input}}'))).token})
 f.restart()
 assert.equal(await render(),'译写 今天')
 await run('rollback',{id})
 assert.equal(await render(),'答复 今天')
 await run('revoke',{fingerprint:key.fingerprint})
 await assert.rejects(run('render',{id,input:'今天'}))
 await run('uninstall',{id})
 assert.equal((await run('state')).plugins.length,0)
})
