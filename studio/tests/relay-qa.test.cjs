'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {createRelay}=require('../src/live/relay.cjs')
const {createLibrary}=require('../src/library.cjs')

function device(dir,name,folder){
  const home=path.join(dir,name)
  fs.mkdirSync(home)
  const db=new DatabaseSync(path.join(home,'studio.db'))
  require('../runtime/out/main/db/p621Schema').applyP621Schemas(db)
  const ext=path.join(__dirname,'../extensions/out/main/db/p621Schema')
  for(const file of fs.readdirSync(ext).filter(f=>/^\d.*\.js$/.test(f)).sort()){
    for(const sql of require(path.join(ext,file)).sql)db.exec(sql)
  }
  const ctx={db,home,window:()=>null,engine:n=>require('../extensions/out/main/p621/'+n),
    electron:{dialog:{showOpenDialog:async()=>({filePaths:[folder]})}}}
  let relay=createRelay(ctx)
  const run=(round,action,params)=>relay.run({round,action,...params})
  const connect=()=>run(11,'connect',{passphrase:'同一份签批只能入库一次'})
  const close=()=>{relay.dispose();if(db.isOpen)db.close()}
  return {run,connect,close,restart(){close();db.open();relay=createRelay(ctx);return connect()},
    notes:()=>createLibrary(db).run({scope:'global',action:'list'})}
}

test('11/15 · 时钟回拨超过五分钟并重启后可重连，不能重复批准、提前或重复入库',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'relay-qa-'))
  const folder=path.join(dir,'shared')
  fs.mkdirSync(folder)
  const a=device(dir,'a',folder),b=device(dir,'b',folder)
  t.after(()=>{
    a.close();b.close()
    if(path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('relay-qa-'))
      fs.rmSync(dir,{recursive:true,force:true})
  })
  const start=Date.now()
  let now=start
  t.mock.method(Date,'now',()=>now)
  const from=await a.connect(),to=await b.connect()
  await a.run(11,'sync')
  const [card]=(await a.run(19,'create',{owner:'复核',title:'签批',text:'一份验收记录'})).cards
  now+=10*60000
  const [{id}]=(await a.run(15,'request',{id:card.id,version:card.version,to:to.device})).requests
  await b.run(15,'sync')
  const approve=()=>b.run(15,'decide',{id,decision:'approve'})
  const publish=()=>a.run(15,'publish',{id})
  await approve()
  assert.equal((await a.run(15,'sync')).requests[0].status,'approved')
  await b.run(15,'send',{text:'尚未收取的留言'})

  now=start
  assert.equal((await b.restart()).device,to.device)
  await assert.rejects(approve(),/不可审批/)
  const state=await a.restart()
  assert.equal(state.device,from.device)
  assert.equal(state.invalid,1,'仍须延后接收时间过早的外部新文件')
  assert.equal((await a.run(15,'list')).messages.length,0)
  await assert.rejects(publish(),/审批无效/)
  assert.equal(a.notes().total,0)

  now+=10*60000
  await assert.rejects(approve(),/不可审批/)
  const synced=await a.run(15,'sync')
  assert.equal(synced.invalid,0)
  assert.equal(synced.messages[0].text,'尚未收取的留言')
  await publish()
  await a.restart()
  await assert.rejects(publish(),/审批无效/)
  assert.equal(a.notes().total,1)
  assert.match(a.notes().items[0].text,/一份验收记录/)
})
