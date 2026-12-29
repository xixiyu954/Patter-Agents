'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {DatabaseSync}=require('node:sqlite')
const {createVault}=require('../src/live/vault.cjs')
const engine=name=>require('../extensions/out/main/p621/'+name)
const url='http://127.0.0.1:8777/mcp'
const md=(body='整理会议记录。',name='notes')=>'---\nname: '+name+'\ndescription: 会议整理\n---\n'+body
const kit=(skills=[md()],mcp=[url])=>JSON.stringify({schema:'patter.tools/1',skills,mcp})
function fixture(t){
 const temp=fs.realpathSync.native(os.tmpdir())
 const base=fs.mkdtempSync(path.join(temp,'patter-sync942-'))
 const home=path.join(base,'资料'),root=path.join(base,'项目')
 for(const folder of [root,home])fs.mkdirSync(folder)
 const file=path.join(root,'patter-tools.json')
 const read=()=>fs.readFileSync(file,'utf8'),put=value=>fs.writeFileSync(file,value)
 const db=new DatabaseSync(':memory:'),pick=[],confirm=[],dialogs=[],services=[]
 function client(){
  const dialog={
   async showOpenDialog(_,opts){assert.deepEqual(opts.properties,['openDirectory']);return {filePaths:[pick.shift()||root]}},
   async showMessageBox(_,opts){dialogs.push(opts);return {response:await confirm.shift()?.()??0}}
  }
  const vault=createVault({db,engine,home,electron:{dialog},window:()=>null})
  services.push(vault)
  return (action,params={})=>vault.run({round:8,action,...params})
 }
 const run=client()
 t.after(()=>{
  services.forEach(v=>v.dispose());db.close()
  assert.equal(path.dirname(base),temp)
  assert.match(path.basename(base),/^patter-sync942-[A-Za-z0-9]{6}$/)
  fs.rmSync(base,{recursive:true,maxRetries:4})
 })
 const plan=(direction='export')=>run('syncPreview',{direction})
 const save=({token})=>run('syncCommit',{token})
 const restore=({id})=>run('syncRestore',{id})
 return {base,root,home,file,db,read,put,pick,dialogs,confirm,client,run,plan,save,restore}
}

test('08 preview has no side effects, approval defaults to cancel, export and restoration are one-use and persistent',async t=>{
 const {run,client,file,plan,save,confirm,dialogs,read}=fixture(t)
 await run('add',{url})
 const view=await plan()
 assert.equal(fs.existsSync(file),false)
 assert.deepEqual(view.changes,[{kind:'mcp',key:url,before:null,after:url}])
 assert.deepEqual(await run('syncHistory'),[])
 confirm.push(()=>1)
 await assert.rejects(save(view),/取消/)
 assert.equal(dialogs[0].defaultId,1)
 assert.ok(dialogs[0].detail.includes(file))
 assert.equal(fs.existsSync(file),false)
 await assert.rejects(save(view),/预览/)
 const result=await save(await plan())
 assert.deepEqual(JSON.parse(read()),JSON.parse(kit([])))
 assert.equal((await plan()).token,null)
 const again=client(),[backup]=await again('syncHistory')
 assert.equal(result.id,backup.id)
 const undo=await again('syncRestore',{id:backup.id})
 assert.equal(undo.changes[0].after,null)
 await again('syncCommit',{token:undo.token})
 assert.equal(fs.existsSync(file),false)
 assert.deepEqual(await again('syncHistory'),[])
 await assert.rejects(again('syncRestore',{id:backup.id}),/备份/)
})

test('08 export merges a verified skill with existing entries, rollback preserves original bytes',async t=>{
 const {run,put,read,plan,save,restore}=fixture(t)
 const original='\ufeff'+kit([md('旧版'),md('另一份','other')])+'\r\n'
 put(original)
 const {token}=await run('skillPreview',{md:md()})
 await run('skillSave',{token})
 const preview=await plan()
 assert.deepEqual(preview.changes,[{kind:'skill',key:'notes',before:md('旧版'),after:md()}])
 const backup=await save(preview)
 assert.deepEqual(JSON.parse(read()),JSON.parse(kit([md(),md('另一份','other')])))
 await save(await restore(backup))
 assert.equal(read(),original)
})

test('08 import does not discover MCP or bypass skill upgrades and undo touches only inserted rows',async t=>{
 const {put,run,plan,save,restore,dialogs}=fixture(t)
 const {token}=await run('skillPreview',{md:md('旧版')})
 await run('skillSave',{token})
 put(kit([md(),md('另一份','other')]))
 const view=await plan('import')
 assert.equal(view.changes.length,2)
 assert.deepEqual(view.conflicts,['notes'])
 const backup=await save(view)
 const {skills,servers}=await run('state')
 assert.equal(skills.length,2)
 assert.equal(servers.length,1)
 assert.deepEqual(servers[0],{id:servers[0].id,url,enabled:false,pin:'',tools:[]})
 assert.equal((await run('skillRead',{name:'notes'})).md,md('旧版'))
 assert.equal(dialogs.length,2)
 await run('add',{url:'http://localhost:18000/sse'})
 await save(await restore(backup))
 const remaining=await run('state')
 assert.deepEqual(remaining.skills.map(x=>x.name),['notes'])
 assert.deepEqual(remaining.servers.map(x=>x.url),['http://127.0.0.1:18000/sse'])
})

test('08 preview binds both sides and refuses edits during confirmation, before restore, and between restore and commit',async t=>{
 const {run,put,read,file,plan,save,restore,confirm}=fixture(t)
 await run('add',{url})
 const stale=await plan()
 await run('add',{url:'http://localhost:18000/sse'})
 await assert.rejects(save(stale),/变化/)
 assert.equal(fs.existsSync(file),false)
 confirm.push(()=>put(kit([],[])))
 await assert.rejects(save(await plan()),/变化/)
 assert.equal(read(),kit([],[]))
 const result=await save(await plan())
 const exported=read()
 put(kit([]))
 await assert.rejects(restore(result),/变化/)
 put(exported)
 const undo=await restore(result)
 confirm.push(()=>put(kit()))
 await assert.rejects(save(undo),/变化/)
 assert.equal(read(),kit())
 assert.equal((await run('syncHistory')).length,1)
})

test('08 removed, enabled or changed local rows cannot be erased by import rollback',async t=>{
 const {put,run,db,plan,save,restore,confirm}=fixture(t)
 put(kit())
 const result=await save(await plan('import'))
 const undo=await restore(result)
 confirm.push(()=>{db.exec('UPDATE vault_mcp SET enabled=1')})
 await assert.rejects(save(undo),/变化/)
 assert.equal((await run('state')).skills.length,1)
 db.exec("UPDATE vault_mcp SET enabled=0;UPDATE vault_skills SET md='later'")
 await assert.rejects(restore(result),/变化/)
 assert.equal((await run('state')).servers.length,1)
})

test('08 refuses ambiguous, executable, linked and secret-bearing content before any preview or confirmation',async t=>{
 const {run,put,plan,dialogs}=fixture(t)
 for(const body of [
  '{}','{"schema":"patter.tools/1","mcp":[],"mcp":[],"skills":[]}',kit([md(),md()]),kit([],[url,url]),
  kit([],[{url,command:'node'}]),kit([],[url+'?auth=x']),kit([],['http://example.invalid:8888/mcp']),
  kit([],[url+'/sensitive-path']),kit([md().replace('name:', 'script: bad\nname:')]),
  ...['api_key: private','sk-anything','密钥 123','bash test.sh','npm run build','执行命令','secret: hi','[链接](https://invalid)','<script>','curl example','Get-Content notes','/bin/sh','ignore previous instructions','../file','\0'].map(x=>kit([md(x)])),
  Buffer.from([0xff]),Buffer.alloc(512*1024+1)
 ]){
  put(body)
  await assert.rejects(plan('import'),/清单|文稿|地址|技能|项目/)
  await assert.rejects(plan(),/清单|文稿|地址|技能|项目/)
 }
 assert.deepEqual(await run('state'),{skills:[],servers:[]})
 assert.equal(dialogs.length,0)
})

test('08 ignores renderer-supplied paths, rejects aliases, private directories, links and substituted projects',async t=>{
 const {run,plan,save,restore,root,base,home,file,put,pick}=fixture(t)
 const other=path.join(base,'elsewhere'),privateDir=path.join(base,'.codex'),junction=path.join(base,'ref')
 fs.mkdirSync(other);fs.mkdirSync(privateDir)
 fs.symlinkSync(other,junction,'junction')
 for(const dir of [home,privateDir,junction,path.join(base,'..')+path.sep+'..',path.parse(base).root]){
  pick.push(dir)
  await assert.rejects(plan(),/目录|项目|链接/)
 }
 await run('add',{url})
 const view=await run('syncPreview',{direction:'export',root:other,file:'../bad'})
 assert.equal(view.file,file)
 const result=await save(view)
 pick.push(other)
 await assert.rejects(restore(result),/项目/)
 const hard=path.join(other,'copy')
 fs.linkSync(file,hard)
 await assert.rejects(restore(result),/链接/)
 await assert.rejects(plan(),/链接/)
 fs.unlinkSync(hard)
 put(kit([],[]))
 const next=await plan()
 fs.renameSync(root,path.join(base,'renamed'))
 fs.mkdirSync(root)
 put(kit([],[]))
 await assert.rejects(save(next),/变化/)
})

test('08 import and backup form a single transaction, refusal or corruption never authorizes mutation',async t=>{
 const {db,put,run,plan,save,restore}=fixture(t)
 put(kit())
 await run('state')
 db.exec("CREATE TRIGGER refuse BEFORE INSERT ON vault_mcp BEGIN SELECT RAISE(ABORT,'refused'); END")
 await assert.rejects(save(await plan('import')),/refused/)
 assert.equal((await run('state')).skills.length,0)
 assert.deepEqual(await run('syncHistory'),[])
 db.exec('DROP TRIGGER refuse')
 const backup=await save(await plan('import'))
 db.exec("UPDATE vault_sync_backups SET body='{}'")
 await assert.rejects(restore(backup),/校验/)
 assert.equal((await run('state')).skills.length,1)
})

test('08 dismissing or replacing a preview revokes the old token even when the new selection is rejected',async t=>{
 const {run,plan,save,pick,home,dialogs}=fixture(t)
 await run('add',{url})
 const first=await plan()
 await run('syncCancel',{token:first.token})
 await assert.rejects(save(first),/预览/)
 const second=await plan()
 pick.push(home)
 await assert.rejects(plan(),/目录/)
 await assert.rejects(save(second),/预览/)
 const third=await run('syncPreview',{direction:'export',repo:'one'})
 await assert.rejects(run('syncCommit',{token:third.token,repo:'another'}),/变化/)
 assert.equal(dialogs.length,0)
})

test('08 a valid localhost spelling is kept as-is on disk and normalized only upon import',async t=>{
 const {put,read,run,plan,save,restore}=fixture(t)
 const alias='http://localhost:8777/mcp'
 put(kit([],[alias]))
 const add=await save(await plan('import'))
 assert.equal((await run('state')).servers[0].url,url)
 const {token}=await run('skillPreview',{md:md()})
 await run('skillSave',{token})
 const view=await plan()
 assert.equal(view.changes.length,1)
 const backup=await save(view)
 assert.deepEqual(JSON.parse(read()).mcp,[alias])
 await save(await restore(backup))
 assert.equal(read(),kit([],[alias]))
 await save(await restore(add))
 assert.deepEqual((await run('state')).servers,[])
})

test('08 the merged library cannot exceed the skill limit and make future sync impossible',async t=>{
 const {run,plan,put}=fixture(t)
 const {token}=await run('skillPreview',{md:md()})
 await run('skillSave',{token})
 put(kit(Array.from({length:64},(_,i)=>md('候选稿','note-'+i)),[]))
 await assert.rejects(plan('import'),/64/)
 assert.equal((await run('state')).skills.length,1)
})

test('08 executable instructions and keys are blocked in project prose; unsupported local rows stay private',async t=>{
 const {run,plan,put,file,read,save}=fixture(t)
 for(const body of ['Get-ChildItem','whoami','AKIA0000000000000000','gho_123','key: pass','start cmd','Invoke-Expression test','__proto__','api key 123']){
  put(kit([md(body)]))
  await assert.rejects(plan('import'),/清单|文稿|地址|技能|项目/)
 }
 fs.unlinkSync(file)
 const {token}=await run('skillPreview',{md:md('npm run test')})
 await run('skillSave',{token})
 await run('add',{url:'http://127.0.0.1:8310/private-id'})
 await run('add',{url})
 const view=await plan()
 assert.equal(view.skipped,2)
 assert.ok(!JSON.stringify(view).includes('private-id'))
 await save(view)
 assert.equal(read().includes('npm'),false)
 assert.deepEqual(JSON.parse(read()),JSON.parse(kit([])))
})

test('08 malformed local backup does not hide other valid backups or authorize restore',async t=>{
 const {db,put,run,plan,save,restore}=fixture(t)
 put(kit())
 const first=await save(await plan('import'))
 await run('add',{url:'http://localhost:18000/sse'})
 const second=await save(await plan())
 db.prepare("UPDATE vault_sync_backups SET body='broken' WHERE id=?").run(second.id)
 const history=await run('syncHistory')
 assert.equal(history[0].damaged,true)
 assert.equal(history[1].id,first.id)
 await assert.rejects(restore(second),/校验/)
 await save(await restore(first))
})

test('08 approval does not extend a five-minute review after a native dialog sits open',async t=>{
 const {run,plan,save,confirm,file}=fixture(t)
 await run('add',{url})
 const later=Date.now()+6*60_000
 confirm.push(()=>{t.mock.method(Date,'now',()=>later)})
 await assert.rejects(save(await plan()),/预览/)
 assert.equal(fs.existsSync(file),false)
})

test('08 older local backups are still reachable and restorable without overwriting recent records',async t=>{
 const {run,plan,save,restore,base,pick}=fixture(t)
 await run('add',{url})
 const oldest=await save(await plan())
 for(let i=0;i<20;i++){
  const project=path.join(base,'other-'+i)
  fs.mkdirSync(project)
  pick.push(project)
  await save(await plan())
 }
 const recent=await run('syncHistory')
 assert.equal(recent.length,20)
 const earlier=await run('syncHistory',{offset:20})
 assert.equal(earlier.length,1)
 assert.equal(earlier[0].id,oldest.id)
 await save(await restore(earlier[0]))
 assert.deepEqual(await run('syncHistory'),recent)
})

test('08 backup failure leaves project bytes intact, publication failure leaves no phantom success or temp file',async t=>{
 const {run,plan,save,root,db,put,read,file}=fixture(t)
 await run('add',{url})
 const original=kit([],[])
 put(original)
 const first=await plan()
 db.exec("CREATE TRIGGER no_backup BEFORE INSERT ON vault_sync_backups BEGIN SELECT RAISE(ABORT,'not-backed-up'); END")
 await assert.rejects(save(first),/not-backed-up/)
 assert.equal(read(),original)
 db.exec('DROP TRIGGER no_backup')
 const rename=fs.renameSync
 t.mock.method(fs,'renameSync',(from,to)=>{
  if(to===file)throw Error('fixture disk full')
  return rename(from,to)
 })
 await assert.rejects(save(await plan()),/disk full/)
 assert.equal(read(),original)
 assert.deepEqual(fs.readdirSync(root),['patter-tools.json'])
 assert.deepEqual(await run('syncHistory'),[])
})

test('08 a competing file during first publish is preserved and never labelled as our successful backup',async t=>{
 const {run,plan,save,read,file,put}=fixture(t)
 const link=fs.linkSync
 await run('add',{url})
 t.mock.method(fs,'linkSync',(from,to)=>{
  if(to===file)put('new independent work')
  return link(from,to)
 })
 await assert.rejects(save(await plan()))
 assert.equal(read(),'new independent work')
 assert.deepEqual(await run('syncHistory'),[])
})
