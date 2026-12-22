'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {createVault}=require('../src/live/vault.cjs')
const engine=name=>require('../extensions/out/main/p621/'+name)

function fixture(t,round){
 const dir=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'patter-vault-qa-'))
 const root=path.join(dir,'项目'),home=path.join(dir,'资料')
 for(const folder of [root,home])fs.mkdirSync(folder)
 const file=rel=>path.join(root,rel)
 const put=(rel,text)=>fs.writeFileSync(file(rel),text)
 const read=rel=>fs.readFileSync(file(rel),'utf8')
 const db=new DatabaseSync(path.join(home,'live.db'))
 const pick=[],confirm=[]
 function client(){
  const dialog={
   async showOpenDialog(){return {filePaths:[pick.shift()||root]}},
   async showMessageBox(){await confirm.shift()?.();return {response:0}}
  }
  const vault=createVault({db,engine,home,electron:{dialog},window:()=>null})
  return {vault,run:(action,p={})=>vault.run({round,action,...p})}
 }
 const first=client(),second=client()
 t.after(()=>{
  first.vault.dispose();second.vault.dispose();db.close()
  assert.equal(path.dirname(dir),fs.realpathSync.native(os.tmpdir()))
  assert.match(path.basename(dir),/^patter-vault-qa-[a-zA-Z0-9]{6}$/)
  fs.rmSync(dir,{recursive:true,maxRetries:4})
 })
 return {db,put,file,read,pick,confirm,run:first.run,other:second.run}
}

test('18 a conflict during rollback preserves the later edit and still restores unrelated deleted files',async t=>{
 const {run,file,put,read}=fixture(t,18)
 put('b.md','old B');put('c.md','old C')
 await run('choose')
 const {id}=await run('capture',{label:'起点'})
 put('a.md','local only');put('b.md','new B');put('c.md','new C')
 const {token}=await run('diff',{id})
 const rename=fs.renameSync
 t.mock.method(fs,'renameSync',(from,to)=>{
  if(to===file('c.md')){
   put('b.md','external edit')
   throw Error('disk error')
  }
  return rename(from,to)
 })
 await assert.rejects(run('restore',{token}),/未完成/)
 assert.equal(read('b.md'),'external edit')
 assert.equal(read('c.md'),'new C')
 assert.equal(read('a.md'),'local only')
 const {recover}=await run('state')
 assert.ok(recover)
 await assert.rejects(run('forget',{id:recover}),/保留/)
 assert.deepEqual((await run('diff',{id:recover})).changes.map(x=>x.rel),['b.md'])
})

test('04 a SQLite commit error after replacing a document preserves its bytes and the previous undo',async t=>{
 const {run,put,read,db}=fixture(t,4),rel='稿件.md'
 put(rel,'original')
 await run('choose')
 async function edit(text){
  const {hash}=await run('read',{rel})
  const {token}=await run('previewWrite',{rel,expected:hash,text})
  return run('commit',{token})
 }
 const {undoId}=await edit('first edit')
 // A deferred constraint lets the write run but fails at the outermost RELEASE.
 db.exec(`PRAGMA foreign_keys=ON;
  CREATE TABLE absent(id INTEGER PRIMARY KEY);
  CREATE TABLE deferred_check(id INTEGER REFERENCES absent(id) DEFERRABLE INITIALLY DEFERRED);
  CREATE TRIGGER fail_commit AFTER INSERT ON vault_undo BEGIN INSERT INTO deferred_check VALUES(1); END;`)
 await assert.rejects(edit('failed edit'),/constraint/i)
 assert.equal(read(rel),'first edit')
 assert.equal((await run('state')).undo.id,undoId)
 assert.equal((await run('previewUndo',{id:undoId})).after,'original')
})

test('08 a skill saved by another window during confirmation is never overwritten or removed',async t=>{
 const {run,other,confirm}=fixture(t,8)
 const name='notes',header='---\nname: notes\ndescription: 整理文稿\n---\n'
 const first=await run('skillPreview',{md:header+'first'})
 const newer=await other('skillPreview',{md:header+'second'})
 confirm.push(()=>other('skillSave',{token:newer.token}))
 await assert.rejects(run('skillSave',{token:first.token}),/变化/)
 assert.equal((await run('skillRead',{name})).body,'second')
 const scores=Array(3).fill({baseline:3,candidate:4})
 const revised=await other('skillPreview',{md:header+'updated second',scores})
 confirm.push(()=>other('skillSave',{token:revised.token}))
 await assert.rejects(run('skillDelete',{name}),/变化/)
 assert.equal((await run('skillRead',{name})).body,'updated second')
})

test('20 revocation during rollback prevents the version swap and blocks a pending update',async t=>{
 const {run,other,pick,confirm,put,file}=fixture(t,20)
 const api=engine('pluginSupplyChain840'),publisher=api.generatePublisherKeyPair()
 put('publisher.pub',publisher.publicKeyPem)
 async function trust(){
  pick.push(file('publisher.pub'))
  const {token,fingerprint}=await run('trustPreview')
  await run('trust',{token})
  return fingerprint
 }
 const id='local.notes',fingerprint=await trust()
 async function inspect(version){
  const manifest={pluginId:id,name:'笔记',version,permissions:['draft'],template:version+' {{input}}'}
  const {signatureB64}=api.signPluginManifest(manifest,publisher.privateKeyPem)
  put('template.json',JSON.stringify({manifest,signatureB64}))
  pick.push(file('template.json'))
  return run('inspect')
 }
 for(const version of ['1.0.0','2.0.0'])await run('install',{token:(await inspect(version)).token})
 const pending=await inspect('3.0.0')
 confirm.push(()=>other('revoke',{fingerprint}))
 await assert.rejects(run('rollback',{id}),/信任|发布者/)
 assert.equal((await run('state')).plugins[0].enabled,false)
 await assert.rejects(run('install',{token:pending.token}),/信任|发布者/)
 await trust()
 assert.equal((await run('render',{id,input:'memo'})).text,'2.0.0 memo')
})
