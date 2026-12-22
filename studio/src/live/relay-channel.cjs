'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const {promisify}=require('node:util')
const crypto=require('node:crypto')
const scrypt=promisify(crypto.scrypt)
const hash=value=>crypto.createHash('sha256').update(value).digest('hex')
const header='patter.v1.room'
const one=1024*1024,total=32*one,limit=2000
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const filename=id=>'pt-'+id+'.relay'

async function read(root,name,max){
  const p=path.join(root,name),st=await fs.lstat(p)
  if(!st.isFile()||st.isSymbolicLink()||st.size>max||st.size<1)throw Error('协作文件异常')
  const f=await fs.open(p,'r')
  try{
    const buf=Buffer.alloc(st.size+1)
    if((await f.read(buf,0,buf.length,0)).bytesRead!==st.size)throw Error('协作文件正在变化')
    return buf.toString('utf8',0,st.size)
  }finally{await f.close()}
}
async function write(root,name,blob){
  const p=path.join(root,name)
  const file=await fs.open(p,'wx',0o600)
  try{await file.writeFile(blob,'utf8');await file.sync()}finally{await file.close()}
}
function init(db){
  db.exec('CREATE TABLE IF NOT EXISTS relay_identity(room TEXT PRIMARY KEY,scope TEXT NOT NULL,identity TEXT NOT NULL);'+
    'CREATE TABLE IF NOT EXISTS relay_events(room TEXT NOT NULL,id TEXT NOT NULL,body TEXT NOT NULL,queued INTEGER NOT NULL,seen INTEGER NOT NULL,PRIMARY KEY(room,id));'+
    'CREATE TABLE IF NOT EXISTS relay_links(room TEXT NOT NULL,key TEXT NOT NULL,kind TEXT NOT NULL,local TEXT NOT NULL,head TEXT NOT NULL,digest TEXT NOT NULL,PRIMARY KEY(room,key),UNIQUE(room,local));'+
    'CREATE TABLE IF NOT EXISTS relay_published(room TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(room,id))')
}
async function openChannel(ctx,scope,passphrase,validate){
  const {db,engine,check,electron,window,home}=ctx
  if(check(passphrase,256).length<10)throw Error('请使用至少 10 个字符的共享口令')
  const opts={title:'选择两端共用的加密协作目录',properties:['openDirectory','createDirectory']}
  const win=window(),dialog=electron.dialog
  const result=await (win?dialog.showOpenDialog(win,opts):dialog.showOpenDialog(opts))
  if(result.canceled||!result.filePaths?.[0])return null
  const root=await fs.realpath(result.filePaths[0])
  const data=await fs.realpath(home)
  if(!path.isAbsolute(root)||root===path.parse(root).root||[root,data].some(dir=>{
    const rel=path.relative(dir,dir===data?root:data)
    return !rel||(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))
  }))throw Error('请选择资料目录之外的专用文件夹')
  let stamp,room
  try{
    stamp=await read(root,header,4096)
    room=JSON.parse(stamp).room
    if(typeof room!=='string'||!uuid.test(room))throw Error()
  }catch(err){
    if(err.code!=='ENOENT')throw Error('协作目录标记损坏，请核对目录')
    if((await fs.readdir(root)).some(n=>n.endsWith('.relay')))throw Error('缺少目录标记，请等待同步完成')
    room=crypto.randomUUID()
  }
  const master=await scrypt(passphrase,'Patter relay v1 '+room,32,{N:32768,r:8,p:3,maxmem:67108864})
  const {createRecordEncryptor}=engine('e2eeCrypto750')
  const box=createRecordEncryptor(master)
  const meta=id=>({entityType:'task_checkpoint',entityId:room,fieldKey:id,hlc:'1',deviceId:'relay'})
  function seal(id,body){return JSON.stringify(box.encryptPayload(body,meta(id)))}
  function unseal(id,blob){return box.decryptPayload(JSON.parse(blob),meta(id))}
  try{
    if(stamp){
      try{if(unseal('room',JSON.parse(stamp).proof)!==room)throw Error()}
      catch{throw Error('口令不匹配或协作目录损坏')}
    }else{
      stamp=JSON.stringify({room,proof:seal('room',room)})
      try{await write(root,header,stamp)}catch{throw Error('无法初始化，请检查目录权限后重试')}
    }
    const saved=db.prepare('SELECT * FROM relay_identity WHERE room=?').get(room)
    if(saved&&saved.scope!==scope)throw Error('本机已将此目录绑定到另一范围，请切回原项目')
    let secret
    if(saved)secret=crypto.createPrivateKey(unseal('identity',saved.identity))
    else{
      secret=crypto.generateKeyPairSync('ed25519').privateKey
      const encrypted=seal('identity',secret.export({format:'pem',type:'pkcs8'}))
      db.prepare('INSERT INTO relay_identity VALUES(?,?,?)').run(room,scope,encrypted)
    }
    const pub=crypto.createPublicKey(secret).export({format:'der',type:'spki'}).toString('base64')
    const device=hash(pub)
    const events=new Map()
    let invalid=0,offline=false,dead=false,bytes=0
    const append=db.prepare('INSERT INTO relay_events(room,id,body,queued,seen) VALUES(?,?,?,?,?)')
    function decode(id,blob){
      const {key,signature,content}=unseal(id,blob)
      if(typeof key!=='string'||key.length!==60||typeof signature!=='string'||signature.length!==88)throw Error()
      const exported=Buffer.from(key,'base64')
      const publicKey=crypto.createPublicKey({type:'spki',format:'der',key:exported})
      if(publicKey.asymmetricKeyType!=='ed25519'||publicKey.export({format:'der',type:'spki'}).toString('base64')!==key)throw Error()
      if(!crypto.verify(null,Buffer.from(content),publicKey,Buffer.from(signature,'base64')))throw Error()
      const event=JSON.parse(content)
      if(event.room!==room||event.id!==id||event.by!==hash(key)||!Number.isSafeInteger(event.time)||event.time<1)throw Error()
      validate(event)
      return event
    }
    for(const row of db.prepare('SELECT * FROM relay_events WHERE room=? ORDER BY rowid').iterate(room)){
      const event=decode(row.id,row.body)
      bytes+=row.body.length
      events.set(row.id,{...event,seen:!!row.seen,queued:!!row.queued})
    }
    function assertLive(){if(dead)throw Error('此协作目录已锁定')}
    function post(type,body={}){
      assertLive()
      const event={id:crypto.randomUUID(),room,time:Date.now(),by:device,type,...body}
      validate(event)
      const content=JSON.stringify(event)
      const signature=crypto.sign(null,Buffer.from(content),secret).toString('base64')
      const blob=seal(event.id,{key:pub,signature,content})
      if(blob.length>one)throw Error('加密后的单条内容超过 1 兆，请精简后再试')
      if(events.size>=limit||bytes+blob.length>total)throw Error('协作记录已满，请新建协作目录')
      append.run(room,event.id,blob,1,1)
      bytes+=blob.length
      events.set(event.id,{...event,seen:true,queued:true})
      return event
    }
    if(!saved||![...events.values()].some(e=>e.by===device&&e.type==='hello'))post('hello')
    async function sync(){
      assertLive()
      invalid=0
      offline=false
      try{
        if(await fs.realpath(root)!==root||await read(root,header,4096)!==stamp)throw Error()
        const files=(await fs.readdir(root)).filter(s=>s.startsWith('pt-')&&s.endsWith('.relay')&&uuid.test(s.slice(3,-6)))
        if(files.length>limit)throw Error()
        assertLive()
        for(const {id,body} of db.prepare('SELECT * FROM relay_events WHERE room=? AND queued=1').all(room)){
          const name=filename(id)
          try{await write(root,name,body)}
          catch(err){if(err.code!=='EEXIST'||await read(root,name,one)!==body)throw err}
          assertLive()
          db.prepare('UPDATE relay_events SET queued=0 WHERE room=? AND id=?').run(room,id)
          events.get(id).queued=false
        }
        for(const name of files){
          assertLive()
          const id=name.slice(3,-6)
          if(events.has(id))continue
          try{
            const blob=await read(root,name,one)
            assertLive()
            if(bytes+blob.length>total||events.size>=limit)throw Error()
            const event=decode(id,blob)
            // Clock rollback must not prevent reopening previously accepted local events.
            if(event.time>Date.now()+300000)throw Error()
            append.run(room,id,blob,0,0)
            bytes+=blob.length
            events.set(id,{...event,seen:false,queued:false})
          }catch{invalid++}
        }
      }catch{offline=true}
      assertLive()
    }
    function status(){
      const list=[...events.values()]
      return {connected:true,root,device,offline,invalid,queued:list.filter(e=>e.queued).length,
        peers:[...new Set(list.filter(e=>e.type==='hello'&&e.by!==device).map(e=>e.by))]}
    }
    return {room,events,device,scope,post,sync,status,close(){dead=true;master.fill(0);secret=null;events.clear()}}
  }catch(error){master.fill(0);throw error}
}
module.exports={openChannel,init,hash}
