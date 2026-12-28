'use strict'
const {createPublicKey}=require('node:crypto')

const exact=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join()===keys
const clean=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n&&s.isWellFormed()&&!/[\x00-\x08\x0b-\x1f\u202a-\u202e\u2066-\u2069]/.test(s)
function createPlugins({db,engine,sha,importText,confirm,preview,consume}){
 const supply=engine('pluginSupplyChain840')
 db.exec('CREATE TABLE IF NOT EXISTS vault_trust(fingerprint TEXT PRIMARY KEY,pem TEXT NOT NULL);'+
  'CREATE TABLE IF NOT EXISTS vault_plugins(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,active TEXT NOT NULL,previous TEXT)')
 const lookup=id=>db.prepare('SELECT * FROM vault_plugins WHERE id=?').get(id)
 function publicKey(pem){
  try{
   if(!/^-----BEGIN PUBLIC KEY-----\s+[a-z0-9+/=\r\n]+\s+-----END PUBLIC KEY-----$/i.test(pem.trim()))throw Error()
   const key=createPublicKey(pem)
   if(key.asymmetricKeyType!=='ed25519')throw Error()
   return {pem:key.export({type:'spki',format:'pem'}),fingerprint:sha(key.export({type:'spki',format:'der'}))}
  }catch{throw Error('请选择独立取得的 Ed25519 公钥，使用 PEM 格式')}
 }
 const keys=()=>db.prepare('SELECT * FROM vault_trust').all()
 function verify(pack,pinned){
  if(!exact(pack,'manifest,signatureB64'))throw Error('插件只接收 manifest 与 signatureB64，请单独选择公钥')
  const {manifest:m,signatureB64}=pack
  if(!exact(m,'name,permissions,pluginId,template,version')||!clean(m.pluginId,64)||!/^[a-z0-9][a-z0-9.-]+$/.test(m.pluginId)||!clean(m.name,60)||m.name.includes('\n')||!clean(m.version,32)||!/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(m.version)||!clean(m.template,16000)||!Array.isArray(m.permissions)||m.permissions.length!==1||m.permissions[0]!=='draft'){
   throw Error('仅支持声明 draft 权限的纯文本模板，请检查清单字段与版本号')
  }
  if(typeof signatureB64!=='string'||signatureB64.length!==88||Buffer.from(signatureB64,'base64').length!==64||Buffer.from(signatureB64,'base64').toString('base64')!==signatureB64)throw Error('签名格式无效')
  const publishers=keys()
  if(!publishers.length)throw Error('请先从独立渠道取得并信任发布者公钥')
  for(const row of publishers){
   if(pinned&&pinned!==row.fingerprint)continue
   const key=publicKey(row.pem)
   if(key.fingerprint!==row.fingerprint)continue
   const guard=supply.createPluginSupplyChainGuard()
   guard.trustPublisher(key.pem)
   const verified=guard.verifyPluginBundle({...pack,publicKeyPem:key.pem})
   if(verified.ok)return {fingerprint:key.fingerprint,manifest:m,digest:verified.manifestSha256}
  }
  throw Error('未通过受信发布者签名验证，请核对公钥或重新取得安装包')
 }
 function state(){
  const plugins=db.prepare('SELECT * FROM vault_plugins ORDER BY id').all().map(row=>{
   const meta={id:row.id,fingerprint:row.fingerprint,canRollback:!!row.previous}
   try{
    const verified=verify(JSON.parse(row.active),row.fingerprint)
    if(verified.manifest.pluginId!==row.id)throw Error()
    return {...meta,...verified,enabled:true}
   }catch{return {...meta,enabled:false}}
  })
  return {publishers:keys().map(x=>x.fingerprint),plugins}
 }
 async function run(p){
  const {action,id}=p
  if(action==='state')return state()
  if(action==='trustPreview'){
   const key=publicKey(await importText('选择发布者公钥',['pem','pub'],4096))
   return {fingerprint:key.fingerprint,token:preview('key',key)}
  }
  if(action==='trust'){
   const key=consume('key',p.token)
   await confirm('信任此发布者？','请通过独立渠道核对 SHA-256 指纹\n'+key.fingerprint+'\n仅可安装经此公钥验签的纯文本模板。','信任公钥')
   if(keys().length>=32)throw Error('最多保存 32 位发布者，请先撤销不再使用的公钥')
   db.prepare('INSERT OR IGNORE INTO vault_trust VALUES(?,?)').run(key.fingerprint,key.pem)
   return state()
  }
  if(action==='revoke'){
   if(!keys().some(k=>k.fingerprint===p.fingerprint))throw Error('未找到此公钥')
   await confirm('撤销信任并停用相关插件？',p.fingerprint,'撤销信任')
   db.prepare('DELETE FROM vault_trust WHERE fingerprint=?').run(p.fingerprint)
   return state()
  }
  if(action==='inspect'){
   const raw=await importText('选择签名模板插件',['json'])
   let pack
   try{pack=JSON.parse(raw)}catch{throw Error('安装包不是有效的 JSON')}
   const verified=verify(pack)
   const current=lookup(verified.manifest.pluginId)
   if(current&&current.fingerprint!==verified.fingerprint)throw Error('发布者已变化，禁止覆盖安装')
   return {...verified,token:preview('plugin',pack),update:!!current}
  }
  if(action==='install'){
   const pack=consume('plugin',p.token),{manifest:m,fingerprint}=verify(pack)
   const current=lookup(m.pluginId)
   if(current&&current.fingerprint!==fingerprint)throw Error('发布者已变化')
   await confirm((current?'更新':'安装')+'「'+m.name+'」？',m.pluginId+' · '+m.version+'\n只可生成草稿文本。发布者指纹\n'+fingerprint,'确认安装')
   verify(pack,fingerprint)
   db.prepare('INSERT INTO vault_plugins VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET previous=active, active=excluded.active').run(m.pluginId,fingerprint,JSON.stringify(pack),null)
   return state()
  }
  const row=lookup(id)
  if(!row)throw Error('插件不存在，请刷新列表')
  if(action==='render'){
   const {manifest}=verify(JSON.parse(row.active),row.fingerprint)
   if(manifest.pluginId!==id)throw Error('插件标识不相符')
   if(typeof p.input!=='string'||p.input.length>8000)throw Error('输入最多 8000 字')
   const parts=manifest.template.split('{{input}}')
   if(manifest.template.length+(parts.length-1)*p.input.length>64000)throw Error('文本过长，请缩短输入')
   return {text:parts.join(p.input)}
  }
  if(action==='rollback'&&row.previous){
   const {manifest:m}=verify(JSON.parse(row.previous),row.fingerprint)
   if(m.pluginId!==id)throw Error('插件标识不相符')
   await confirm('恢复上一版模板？',m.name+' · '+m.version,'恢复上一版')
   const restored=db.prepare(`UPDATE vault_plugins SET active=previous,previous=active
    WHERE id=? AND active=? AND previous=? AND fingerprint=?
    AND EXISTS(SELECT 1 FROM vault_trust WHERE fingerprint=vault_plugins.fingerprint)`)
    .run(id,row.active,row.previous,row.fingerprint)
   if(!restored.changes)throw Error('模板版本或发布者信任已变化，请刷新后重新核对')
   return state()
  }
  if(action==='uninstall'){
   await confirm('卸载模板及保留版本？',id,'卸载')
   db.prepare('DELETE FROM vault_plugins WHERE id=?').run(id)
   return state()
  }
  throw Error('未知插件操作')
 }
 return {run}
}
module.exports={createPlugins}
