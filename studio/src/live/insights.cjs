'use strict'
const {randomUUID,createHash}=require('node:crypto')
const fs=require('node:fs/promises'),path=require('node:path')
const {createMonitor}=require('./monitor.cjs')
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
function text(value,limit){
 if(typeof value!=='string'||!value.trim()||value.length>limit||value.includes('\0')||!value.isWellFormed())throw Error('请填全用例，名称最多 80 字，每段正文最多 16384 字')
 return value.trim()
}
function compare({name,rule,rows},engine){
 name=text(name,80)
 if(!['exact','contains'].includes(rule)||!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('请提供一至一百条用例，并选择对照规则')
 const seen=new Set(),before=[],after=[]
 let regressions=0,improved=0
 const records=rows.map(r=>{
  const title=text(r?.title,80),expected=text(r.expected,16384)
  const a=text(r.before,16384),b=text(r.after,16384)
  if(seen.has(title))throw Error('同一组内用例名称不可重复')
  seen.add(title)
  const check=v=>rule==='exact'?v===expected:v.includes(expected)
  const prev=check(a),next=check(b)
  before.push(prev);after.push(next)
  if(prev&&!next)regressions++
  if(!prev&&next)improved++
  return {title,expected,before:a,after:b,prev,next}
 })
 const json=JSON.stringify({name,rule,records})
 if(Buffer.byteLength(json)>524288)throw Error('本次内容超过 512 KB，请分组比较')
 const {evaluateReleaseGate,computeCohenKappa}=engine('evalJudgeGate760')
 const baseline=before.filter(Boolean).length,pass=after.filter(Boolean).length
 const gate=evaluateReleaseGate({baselinePassPowK:baseline/rows.length,maxDrop:0,trialsByCase:records.map(r=>({caseId:r.title,trials:[{passed:r.next}]}))})
 return {name,rule,rows:records,pass,baseline,count:records.length,regressions,improved,kappa:computeCohenKappa(before,after),fingerprint:digest(json),ok:gate.approved&&regressions===0&&pass===rows.length}
}
async function verifyFiles(base,files){
 let checked=0
 if(!files||typeof files!=='object'||Array.isArray(files)||!Object.keys(files).length)return {ok:false,checked}
 for(const [file,hash] of Object.entries(files)){
  if(!/^[a-zA-Z0-9_./-]+$/.test(file)||file.split('/').some(s=>!s||s==='..'||s==='.')||!/^[a-f0-9]{64}$/.test(hash))return {ok:false,checked}
  try{
   if(digest(await fs.readFile(path.join(base,file)))!==hash)return {ok:false,checked}
  }catch{return {ok:false,checked}}
  checked++
 }
 return {ok:true,checked}
}
function createInsights(ctx){
 const {db,engine,electron}=ctx
 let monitor=null
 const getMonitor=()=>monitor||=createMonitor(ctx)
 db.exec('CREATE TABLE IF NOT EXISTS studio_eval_runs(id TEXT PRIMARY KEY,at INTEGER NOT NULL,body TEXT NOT NULL)')
 function history(){
  return db.prepare("SELECT id, at, json_extract(body,'$.name') name, json_extract(body,'$.ok') ok, json_extract(body,'$.count') count, json_extract(body,'$.pass') pass FROM studio_eval_runs ORDER BY rowid DESC LIMIT 50").all()
 }
 function evaluate(p){
  if(p.action==='history')return history()
  if(p.action==='evaluate'){
   const result=compare(p,engine)
   const id=randomUUID(),at=Date.now()
   db.prepare('INSERT INTO studio_eval_runs VALUES(?,?,?)').run(id,at,JSON.stringify(result))
   return {id,at,...result}
  }
  if(typeof p.id!=='string')throw Error('请选择一份记录')
  const row=db.prepare('SELECT * FROM studio_eval_runs WHERE id=?').get(p.id)
  if(!row)throw Error('评测记录不存在，请刷新')
  if(p.action==='read')return {id:p.id,at:row.at,...JSON.parse(row.body)}
  if(p.action==='delete'){db.prepare('DELETE FROM studio_eval_runs WHERE id=?').run(p.id);return history()}
  throw Error('未知评测操作')
 }
 async function check(full){
  const items=[]
  const add=(name,ok,value)=>items.push({name,ok:!!ok,value})
  const app=electron.app,at=new Date().toISOString()
  try{
   const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all()
   const required=['agent_memories','kb_chunks','studio_workflows','studio_workflow_runs','studio_eval_runs']
   const missing=required.filter(k=>!tables.some(t=>t.name===k))
   add('工作室数据表',!missing.length,missing.length?'缺少 '+missing.join('、'):tables.length+' 张表，必需表均可用')
   const ok=db.prepare('PRAGMA quick_check(1)').get().quick_check==='ok'
   add('SQLite 一致性',ok,ok?'快速检查正常':'存在异常，先备份独立资料')
  }catch{add('资料库访问',false,'数据库不可读，请检查资料目录')}
  const available=ctx.available?.()||[]
  add('工具接线',available.length===8,available.length+' / 8 组服务可用')
  try{await fs.access(ctx.home,require('node:fs').constants.W_OK);add('资料位置',true,'当前便携版独立目录可写')}catch{add('资料位置',false,'没有写入权限')}
  const version=app.getVersion()
  if(full){
   const root=app.getAppPath()
   try{
    const manifest=JSON.parse(await fs.readFile(path.join(root,'studio-integrity.json'),'utf8'))
    const scan=await verifyFiles(root,manifest.files)
    const paths=Object.keys(manifest.files)
    const mandatory=['package.json','out/main/index.js','out/preload/index.js','out/renderer-v55/assets/extension-v55.js','out/renderer-v55/assets/home.css',...['index','media','vault','relay','insights','monitor','polish','polish-worker','hub','hub-core','cabin','loopback','transcript','job-host','job-worker','sync-kit','sync-project','relay-reader'].map(n=>'out/main/p621/live/'+n+'.cjs')]
    add('程序文件完整性',scan.ok&&manifest.version===version&&paths.length>=70&&mandatory.every(key=>paths.includes(key)),scan.checked+' / '+paths.length+' 个文件与打包清单相符')
    const meta=JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8'))
    add('独立构建',app.isPackaged&&meta.patterPreview===true&&meta.version===version,version+' · '+(meta.patterPreview?'独立资料':'检查更新设置'))
   }catch{add('程序文件完整性',false,'未找到有效构建清单，请重新解压便携包')}
   const latest=history()[0]
   add('最近评测',!!latest?.ok,latest?latest.pass+' / '+latest.count+' 通过，按自定义规则核对':'暂无评测，请先完成一次结果对照')
   const m=getMonitor().state()
   add('运行负载',!m.alarm&&!m.active,m.alarm?'内存告警中':m.active?'请先结束压力测试':'无活动压力任务和内存告警')
  }
  return {at,version,items,ready:items.every(i=>i.ok)}
 }
 async function run(p){
  if(p.round===9)return require('./usage.cjs').usage(db,p)
  if(p.round===12)return evaluate(p)
  if([16,22].includes(p.round)&&p.action==='check')return check(p.round===22)
  if(p.round===21){
   const m=getMonitor()
   switch(p.action){
    case 'state':return m.state()
    case 'start':return m.start(p)
    case 'pause':return m.pause()
    case 'resume':return m.resume()
    case 'stop':return m.stop()
    case 'limit':m.limit(p.mb);return m.state()
   }
  }
  throw Error('未知运行状态操作')
 }
 return {run,dispose:()=>monitor?.dispose()}
}
module.exports={createInsights,verifyFiles,compare}
