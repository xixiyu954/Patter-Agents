'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const fs=require('node:fs'), path=require('node:path')
const {EventEmitter}=require('node:events')
const {workspaceScope}=require('../src/desk.cjs')
const {createFlows}=require('../src/flows.cjs')
const {createLibrary}=require('../src/library.cjs')
const {templates}=require('../src/plan.js')
const {tmpdir}=require('node:os')

const passphrase='月色里的合作者读取文件夹'
function room(t){
  const dir=fs.mkdtempSync(path.join(tmpdir(),'patter-relay-'))
  const folder=path.join(dir,'shared')
  fs.mkdirSync(folder)
  const profiles=[]
  t.after(()=>{
    profiles.forEach(p=>p.close())
    if(path.dirname(dir)===path.resolve(tmpdir())&&path.basename(dir).startsWith('patter-relay-'))
      fs.rmSync(dir,{recursive:true,force:true})
  })
  function profile(name){
    const home=path.join(dir,name)
    fs.mkdirSync(home)
    const db=new DatabaseSync(path.join(home,'studio.db'))
    const migrations=path.join(__dirname,'../extensions/out/main/db/p621Schema')
    require('../runtime/out/main/db/p621Schema').applyP621Schemas(db)
    for(const file of fs.readdirSync(migrations).filter(f=>/^\d.*\.js$/.test(f)).sort()){
      for(const sql of require(path.join(migrations,file)).sql)db.exec(sql)
    }
    const notifications=[], logs=[], powerMonitor=new EventEmitter()
    class Notification {
      static isSupported(){return true}
      constructor(data){this.data=data}
      show(){notifications.push(this.data)}
      on(){}
    }
    const electron={Notification,powerMonitor,dialog:{showOpenDialog:async()=>({canceled:false,filePaths:[folder]})}}
    const context={home,db,electron,window:()=>null,engine:id=>require('../extensions/out/main/p621/'+id),audit:(...args)=>logs.push(args)}
    let service
    const close=()=>{service?.dispose();if(db.isOpen)db.close()}
    const start=()=>{
      if(!db.isOpen)db.open()
      const factoryPath=path.join(__dirname,'../src/live/relay.cjs')
      assert.ok(fs.existsSync(factoryPath),'启动服务后可使用工作室的协作功能')
      service=require(factoryPath).createRelay(context)
    }
    const run=(round,action,packet={})=>service.run({round,action,...packet})
    const connect=(params={})=>run(11,'connect',{passphrase,...params})
    const p={db,logs,powerMonitor,notifications,run,connect,electron,close,restart(){close();start()}}
    profiles.push(p)
    start()
    return p
  }
  return {folder,profile}
}

test('14 定时到点自动提醒，通知隐藏正文，重启后不会重发',async t=>{
  const p=room(t).profile('a')
  const text='要复核的客户姓名'
  const res=await p.run(14,'schedule',{text,due:Date.now()+100,interval:0})
  assert.equal(res.reminders[0].text,text)
  for(let i=0;i<60&&!p.notifications.length;i++)await new Promise(resolve=>setTimeout(resolve,25))
  assert.equal(p.notifications.length,1)
  assert.ok(!JSON.stringify([p.notifications,p.logs]).includes(text))
  p.restart()
  const done=await p.run(14,'list')
  assert.equal(done.reminders[0].due,null)
  assert.equal(done.alerts[0].text,text)
  assert.equal(p.notifications.length,1)
  assert.equal((await p.run(14,'read',{id:done.alerts[0].id})).alerts.length,0)
})

test('14 休眠和锁屏期间错过的时间按原周期合并，重启可补偿，取消后终止',async t=>{
  const p=room(t).profile('a')
  const epoch=Date.now()
  t.mock.method(Date,'now',()=>epoch)
  await assert.rejects(p.run(14,'schedule',{text:'错误',due:epoch+1,interval:250}))
  const {reminders:[r]}=await p.run(14,'schedule',{text:'复查构建',due:epoch+1000,interval:60000})
  p.powerMonitor.emit('lock-screen')
  p.powerMonitor.emit('suspend')
  Date.now.mock.mockImplementation(()=>epoch+290000)
  p.powerMonitor.emit('resume')
  assert.equal((await p.run(14,'list')).alerts.length,0)
  p.powerMonitor.emit('unlock-screen')
  p.powerMonitor.emit('resume')
  const state=await p.run(14,'list')
  assert.equal(p.notifications.length,1)
  assert.equal(state.alerts[0].count,5)
  assert.equal(state.reminders[0].due,epoch+301000)
  p.close()
  Date.now.mock.mockImplementation(()=>epoch+370000)
  p.restart()
  assert.equal((await p.run(14,'list')).alerts[0].count,2)
  assert.equal(p.notifications.length,2)
  assert.equal((await p.run(14,'cancel',{id:r.id})).reminders.length,0)
  Date.now.mock.mockImplementation(()=>epoch+490000)
  p.powerMonitor.emit('resume')
  assert.equal(p.notifications.length,2)
  p.close()
  assert.equal(p.powerMonitor.listenerCount('resume'),0)
})

test('19 项目黑板以角色和版本控制改写，保留移交记录，重启后能交回草稿',async t=>{
  const p=room(t).profile('a'), repo='C:/Projects/book'
  const board=(action,params={})=>p.run(19,action,{repo,...params})
  const {cards:[c]}=await board('create',{title:'图表',text:'需要完整图例',owner:'策划'})
  const card={id:c.id,version:1,owner:'策划'}
  assert.equal((await board('list',{repo:'C:/Projects/other'})).cards.length,0)
  await assert.rejects(board('edit',{...card,owner:'复核',text:'无权限'}),/角色/)
  const sent=await board('transfer',{...card,to:'校对',note:'请核颜色'})
  assert.equal(sent.cards[0].owner,'校对')
  await assert.rejects(board('edit',{...card,owner:'校对',text:'过期修改'}),/版本/)
  p.restart()
  const current=await board('edit',{...card,owner:'校对',version:2,text:'已校色，需要完整图例'})
  assert.equal(current.cards[0].version,3)
  assert.ok(current.cards[0].history.some(item=>item.note==='请核颜色'))
  const {draft}=await board('draft',{id:c.id,version:3})
  for(const s of ['校对','图表','已校色'])assert.ok(draft.includes(s))
  await assert.rejects(board('draft',{id:c.id,version:3,repo:''}))
  const archived=await board('archive',{id:c.id,version:3,owner:'校对'})
  assert.equal(archived.cards.length,0)
})

test('19 可将当前工作流的实际启用分工拆成卡片，保留前置依赖及执行端',async t=>{
  const p=room(t).profile('b')
  const flows=createFlows(p.db)
  const rows=templates('video')
  rows.at(-1).enabled=false
  const [flow]=flows.run({scope:'global',action:'save',goal:'短片',kind:'video',rows}).items
  const {cards}=await p.run(19,'fromFlow',{id:flow.id})
  assert.equal(cards.length,3)
  const shot=cards.find(c=>c.title==='分镜设计')
  assert.match(shot.text,/选题策划/)
  assert.match(shot.text,/短片/)
  assert.match(shot.text,/镜头/)
  assert.ok(shot.owner)
  await assert.rejects(p.run(19,'fromFlow',{repo:'C:/Projects/book',id:flow.id}))
})

test('14 通知不可用时站内提醒在下次打开后仍可确认',async t=>{
  const p=room(t).profile('a')
  const epoch=Date.now()
  t.mock.method(Date,'now',()=>epoch)
  p.electron.Notification.isSupported=()=>false
  await p.run(14,'schedule',{text:'未读消息',due:epoch+500,interval:0})
  Date.now.mock.mockImplementation(()=>epoch+550)
  p.restart()
  const state=await p.run(14,'list')
  assert.equal(state.system,false)
  assert.equal(state.alerts[0].text,'未读消息')
})

test('11 双向加密交换工作流、记忆与黑板，明文与口令不出现在文件和审计中',async t=>{
  const {folder,profile}=room(t), a=profile('a'), b=profile('b')
  const scope='global', flows=createFlows(a.db).run
  const goal='保密的月球调查', text='保密的夜间记录'
  const [flow]=flows({scope,action:'save',goal,kind:'fix',rows:templates('fix')}).items
  const [memo]=createLibrary(b.db).run({scope,action:'save',text}).items
  const [card]=(await a.run(19,'create',{title:'月亮',text:'移交备忘',owner:'小林'})).cards
  const first=await a.connect()
  assert.ok(first.connected&&first.device)
  await assert.rejects(b.connect({passphrase:'故意不匹配的测试口令'}),/口令/)
  await b.connect()
  await a.run(11,'push',{kind:'flow',id:flow.id})
  await a.run(11,'push',{kind:'card',id:card.id})
  await b.run(11,'push',{kind:'memory',id:memo.id})
  await assert.rejects(b.run(11,'push',{kind:'memory',id:memo.id,repo:'C:/other'}))
  for(const file of fs.readdirSync(folder)){
    const bytes=fs.readFileSync(path.join(folder,file),'utf8')
    for(const secret of [goal,text,'移交备忘',passphrase])assert.ok(!bytes.includes(secret))
  }
  assert.ok(!JSON.stringify([first,a.logs,b.logs]).includes(passphrase))
  for(const p of [a,b]){
    const {inbox}=await p.run(11,'sync')
    assert.equal(inbox.length,p===a?1:2)
    for(const item of inbox)await p.run(11,'apply',{id:item.id})
    assert.equal((await p.run(11,'sync')).inbox.length,0)
  }
  assert.equal(createFlows(b.db).run({scope,action:'list'}).items[0].goal,goal)
  assert.equal(createLibrary(a.db).run({scope,action:'list',query:'夜间'}).items[0].text,text)
  assert.equal((await b.run(19,'list')).cards[0].owner,'小林')
  b.restart()
  assert.equal((await b.run(11,'list')).connected,false)
  const again=await b.connect()
  assert.equal(again.inbox.length,0)
  assert.equal(again.peers[0],first.device)
})

test('11 离线排队，重连后并发编辑保留两份，重复到达不会重复导入',async t=>{
  const {folder,profile}=room(t), a=profile('a'), b=profile('b')
  const x=createLibrary(a.db).run,y=createLibrary(b.db).run,scope='global'
  const [before]=x({scope,action:'save',text:'共同的记忆'}).items
  await a.connect()
  await b.connect()
  fs.renameSync(folder,folder+'-offline')
  assert.equal((await a.run(11,'push',{kind:'memory',id:before.id})).queued,1)
  fs.renameSync(folder+'-offline',folder)
  a.restart()
  await a.connect()
  const {inbox:[next]}=await b.run(11,'sync')
  await b.run(11,'apply',{id:next.id})
  const [old]=y({scope,action:'list'}).items
  createLibrary(a.db).run({scope,action:'edit',id:before.id,updatedAt:before.updatedAt,text:'甲的新记录'})
  y({scope,action:'edit',id:old.id,updatedAt:old.updatedAt,text:'乙的新记录'})
  await a.run(11,'push',{kind:'memory',id:before.id})
  const {inbox:[change]}=await b.run(11,'sync')
  assert.ok(change.conflict)
  await assert.rejects(b.run(11,'apply',{id:change.id}),/冲突/)
  await b.run(11,'apply',{id:change.id,copy:true})
  await assert.rejects(b.run(11,'apply',{id:change.id}))
  assert.deepEqual(y({scope,action:'list'}).items.map(m=>m.text).sort(),['甲的新记录','乙的新记录'].sort())
})

test('11 用户取消目录授权不写盘，拒收破损数据，锁定后禁止读取或继续写入',async t=>{
  const {folder,profile}=room(t), a=profile('a'), b=profile('b')
  a.electron.dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]})
  const cancelled=await a.connect({folder})
  assert.equal(cancelled.connected,false)
  assert.deepEqual(fs.readdirSync(folder),[])
  await b.connect()
  const before=new Set(fs.readdirSync(folder))
  await b.run(15,'send',{text:'不会解密'})
  const file=path.join(folder,fs.readdirSync(folder).find(f=>!before.has(f)))
  fs.writeFileSync(file,'{}')
  a.electron.dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})
  const state=await a.connect()
  assert.equal(state.invalid,1)
  assert.equal((await a.run(15,'list')).messages.length,0)
  await a.run(11,'lock')
  await assert.rejects(a.run(15,'send',{text:'不允许'}))
})

test('15 离线消息可双向收发，只有指定签名设备批准的原卡片才可一次性入库',async t=>{
  const {profile}=room(t),a=profile('a'),b=profile('b'),c=profile('c')
  const [card]=(await a.run(19,'create',{title:'三月',owner:'小王',text:'确认完成'})).cards
  const from=await a.connect(), to=await b.connect()
  await c.connect()
  await a.run(15,'send',{text:'请复核'})
  assert.equal((await b.run(15,'sync')).messages[0].text,'请复核')
  await b.run(15,'send',{text:'收到'})
  assert.equal((await a.run(15,'sync')).messages[0].text,'收到')
  await assert.rejects(a.run(15,'request',{id:card.id,version:1,to:from.device}))
  const [req]=(await a.run(15,'request',{id:card.id,version:1,to:to.device})).requests
  await assert.rejects(a.run(15,'publish',{id:req.id}))
  await assert.rejects(a.run(15,'decide',{id:req.id,decision:'approve'}))
  await c.run(15,'sync')
  await assert.rejects(c.run(15,'decide',{id:req.id,decision:'approve'}))
  const received=await b.run(15,'sync')
  assert.equal(received.requests[0].text,'确认完成')
  await assert.rejects(b.run(15,'decide',{id:req.id,decision:'launch'}))
  await b.run(15,'decide',{id:req.id,decision:'approve'})
  await assert.rejects(b.run(15,'decide',{id:req.id,decision:'deny'}))
  a.restart()
  await a.connect()
  assert.equal((await a.run(15,'sync')).requests[0].status,'approved')
  const list=()=>createLibrary(a.db).run({scope:'global',action:'list'})
  assert.equal(list().total,0)
  await a.run(15,'publish',{id:req.id})
  await assert.rejects(a.run(15,'publish',{id:req.id}))
  assert.equal(list().total,1)
  assert.match(list().items[0].text,/确认完成/)
  await assert.rejects(a.run(15,'launch',{id:req.id}))
})

test('15 驳回、改版与过期均阻止入库',async t=>{
  const {profile}=room(t),a=profile('a'),b=profile('b')
  await a.connect()
  const {device:to}=await b.connect()
  await a.run(15,'sync')
  for(const reason of ['denied','stale','expired']){
    const [card]=(await a.run(19,'create',{title:reason,text:'任务',owner:'小王'})).cards
    const [req]=(await a.run(15,'request',{id:card.id,version:1,to})).requests
    await b.run(15,'sync')
    if(reason==='expired'){
      t.mock.method(Date,'now',()=>req.expires)
      await assert.rejects(b.run(15,'decide',{id:req.id,decision:'approve'}))
    }else await b.run(15,'decide',{id:req.id,decision:reason==='denied'?'deny':'approve'})
    if(reason==='stale')await a.run(19,'edit',{id:card.id,version:1,owner:'小王',text:'已改'})
    const state=await a.run(15,'sync')
    assert.equal(state.requests.find(r=>r.id===req.id).status,reason)
    await assert.rejects(a.run(15,'publish',{id:req.id}))
  }
  assert.equal(createLibrary(a.db).run({scope:'global',action:'list'}).total,0)
})

test('11 多次离线更新按版本链收敛，停用旧快照，移除需双方确认，删除标记不复活',async t=>{
  const {profile}=room(t),a=profile('a'),b=profile('b'),c=profile('c')
  const save=createLibrary(a.db).run,other=createLibrary(b.db).run,scope='global'
  const [m]=save({scope,action:'save',text:'第一版'}).items
  await a.connect();await b.connect()
  const send=()=>a.run(11,'push',{kind:'memory',id:m.id})
  await send()
  const [initial]=(await b.run(11,'sync')).inbox
  await b.run(11,'apply',{id:initial.id})
  let version=m.updatedAt
  for(const text of ['二版','三版']){
    version=save({scope,action:'edit',id:m.id,updatedAt:version,text}).items[0].updatedAt
    await send()
  }
  const {inbox}=await b.run(11,'sync')
  assert.equal(inbox.length,1)
  assert.equal(inbox[0].data.text,'三版')
  assert.equal(inbox[0].conflict,false)
  await assert.rejects(b.run(11,'apply',{id:inbox[0].id}),/确认/)
  await b.run(11,'apply',{id:inbox[0].id,confirm:true})
  assert.equal(other({scope,action:'list',query:'三版'}).total,1)
  save({scope,action:'remove',id:m.id})
  assert.equal((await a.run(11,'list')).removed.length,1)
  await assert.rejects(a.run(11,'withdraw',{id:m.id}))
  await a.run(11,'withdraw',{id:m.id,confirm:true})
  const {inbox:[rm]}=await b.run(11,'sync')
  assert.equal(rm.data,null)
  await assert.rejects(b.run(11,'apply',{id:rm.id}))
  await b.run(11,'apply',{id:rm.id,confirm:true})
  assert.equal(other({scope,action:'list'}).total,0)
  b.restart()
  assert.equal((await b.connect()).inbox.length,0)
  const late=await c.connect()
  assert.equal(late.inbox.filter(e=>e.data!==null).length,0)
  assert.equal(createLibrary(c.db).run({action:'list',scope}).total,0)
})

test('11 接收记录按实际行号绑定，本机有未来时间戳条目时不得覆盖无关资料',async t=>{
  const {profile}=room(t),a=profile('a'),b=profile('b')
  const x=createLibrary(a.db).run,y=createLibrary(b.db).run,scope='global'
  const [before]=x({scope,action:'save',text:'对端记录'}).items
  const [unrelated]=y({scope,action:'save',text:'本机其他记录'}).items
  b.db.prepare('UPDATE agent_memories SET updated_at=? WHERE id=?').run(Date.now()+3600000,unrelated.id)
  await a.connect();await b.connect()
  const send=()=>a.run(11,'push',{kind:'memory',id:before.id})
  await send()
  const [first]=(await b.run(11,'sync')).inbox
  await b.run(11,'apply',{id:first.id})
  x({scope,action:'edit',id:before.id,updatedAt:before.updatedAt,text:'对端第二版'})
  await send()
  const [next]=(await b.run(11,'sync')).inbox
  assert.equal(next.current.text,'对端记录')
  await b.run(11,'apply',{id:next.id,confirm:true})
  assert.equal(y({scope,action:'list',query:'本机其他记录'}).items[0].id,unrelated.id)
})

test('19 离线卡片交接保留接手人、交接说明，同步冲突不可覆盖本机改写',async t=>{
  const {profile}=room(t),a=profile('a'),b=profile('b')
  const [card]=(await a.run(19,'create',{title:'图形',owner:'策划',text:'初稿'})).cards
  await a.connect();await b.connect()
  const send=()=>a.run(11,'push',{kind:'card',id:card.id})
  await send()
  const [first]=(await b.run(11,'sync')).inbox
  await b.run(11,'apply',{id:first.id})
  await a.run(19,'transfer',{owner:'策划',id:card.id,version:1,to:'复核',note:'检查颜色'})
  await send()
  const [second]=(await b.run(11,'sync')).inbox
  await b.run(11,'apply',{id:second.id,confirm:true})
  const [saved]=(await b.run(19,'list')).cards
  assert.equal(saved.owner,'复核')
  assert.equal(saved.history.at(-1).note,'检查颜色')
  await a.run(19,'edit',{id:card.id,owner:'复核',version:2,text:'甲的版本'})
  await send()
  const [third]=(await b.run(11,'sync')).inbox
  await b.run(19,'edit',{id:saved.id,owner:saved.owner,version:saved.version,text:'乙的版本'})
  const [conflict]=(await b.run(11,'sync')).inbox
  assert.match(conflict.conflictId,/^cnf_[0-9a-f]{24}$/)
  assert.equal((await b.run(11,'sync')).inbox[0].conflictId,conflict.conflictId)
  assert.equal(conflict.reason,'已在本机修改')
  await assert.rejects(b.run(11,'apply',{id:third.id,confirm:true}),/冲突/)
  assert.equal((await b.run(19,'list')).cards[0].text,'乙的版本')
})

test('15 请求到期后回拨系统时钟并重启也不能再次批准',async t=>{
  const {profile}=room(t),a=profile('a'),b=profile('b')
  await a.connect()
  const {device:to}=await b.connect()
  await a.run(15,'sync')
  const [card]=(await a.run(19,'create',{title:'到期',owner:'策划',text:'测试'})).cards
  const [req]=(await a.run(15,'request',{id:card.id,version:1,to})).requests
  await b.run(15,'sync')
  t.mock.method(Date,'now',()=>req.expires)
  assert.equal((await b.run(15,'list')).requests[0].status,'expired')
  Date.now.mock.mockImplementation(()=>req.expires-50000)
  b.restart()
  await b.connect()
  await assert.rejects(b.run(15,'decide',{id:req.id,decision:'approve'}))
})
