'use strict'
// Assemble only the explicit, isolated captures. No profile directories or
// workspace paths are included in the public-facing proof set.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const [root,old,output]=process.argv.slice(2)
const read=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'))
const portable=path.resolve('build/portable/Patter-Preview/resources/app.asar')
const hash=require('node:crypto').createHash('sha256').update(fs.readFileSync(portable)).digest('hex')
const items=[],media=path.join(output,'media')
fs.mkdirSync(media,{recursive:true})
function add(folder,src,name=src){
 const file=path.join(folder,src)
 assert.ok(fs.statSync(file).size>0,file)
 fs.copyFileSync(file,path.join(media,name))
 return 'media/'+name
}
const shot=(dir,id)=>add(path.join(root,dir),id+'.png',dir+'-'+id+'.png')
const pages={home:'工作室',cockpit:'驾驶舱',agents:'智能体',relay:'中转台',tools:'工具台',commands:'快速操作',hub:'协作中心',settings:'设置',library:'资料库',gallery:'外观与背景',fleet:'舰队'}
const hist=read('verification/history.json'),forms=read('forms/forms.json'),workflow=read('workflow/workflow.json'),perf=read('workspace-perf.json')
for(const data of [hist,forms,workflow]){assert.ok(data.passed);assert.deepEqual(data.errors,[])}
assert.ok(perf.done)
const routes=read('routes/routes.json')
assert.ok(routes.passed&&routes.errors.length===0&&routes.probes.length===0)
const cabin=read('cabin/forms.json'),guard=read('guard/guard.json'),side=read('parallel/parallel-run-1.json')
assert.ok(cabin.passed&&guard.passed&&side.pass&&side.concurrent&&side.abortedOnlySecond)
for(const data of [cabin,guard,side])assert.deepEqual(data.errors,[])
for(const [id,label] of [['split','进入分屏'],['cockpit','会话操作']]){
 items.push({section:'驾驶舱与分屏',label,prev:shot('old-split',id),file:shot('cabin',id)})
}
for(const [dir,list] of Object.entries({
 cabin:{'new-side':'新建独立会话','side-by-side':'两份草稿',matches:'查找会话',unbound:'未关联通道'},
 parallel:{'parallel-compact-1':'窄窗口分屏','parallel-streaming-1':'并发回复 · 本机测试服务','parallel-complete-1':'停止右侧后 · 本机测试服务'},
 guard:{'cockpit-carry-pending':'保留草稿并新建','studio-blank-failure':'失败时保留草稿'}
}))for(const [id,label] of Object.entries(list))items.push({section:'驾驶舱与分屏',label,file:shot(dir,id)})
for(const [id,label] of Object.entries({connections:'本机与直连',pool:'淅语额度池',accounts:'官方平台目录',mcp:'本机 MCP 工具','fixture-quota':'额度与时窗 · 模拟账号','fixture-pool':'API 服务池 · 模拟账号','fixture-records':'T3 实例与评测 · 模拟账号'})){
 items.push({section:'账号与通道',label,file:shot('cabin',id)})
}
for(const [id,label] of Object.entries({'choose-local':'选择本机模型 · 测试值','approve-api':'确认切换 · 模拟登录',reload:'重新打开后的目标 · 演示站点',night:'窄窗口 · 账号', 'night-mcp':'窄窗口 · MCP'})){
 items.push({section:'账号与通道',label,file:shot('routes',id)})
}
for(const scale of ['1','1.25']){
 const views=read('views/views-'+scale+'.json')
 const baseline=JSON.parse(fs.readFileSync(path.join(old,'views','views-'+scale+'.json'),'utf8'))
 assert.ok(views.pass&&baseline.pass)
 assert.equal(views.sha256,hash)
 for(const theme of ['day','night'])for(const [id,label] of Object.entries(pages)){
  const get=r=>r.pages.find(p=>p.name===id&&p.theme===theme)
  const dim=r=>[get(r).width,get(r).height,get(r).dpr]
  assert.deepEqual(dim(views),dim(baseline))
  const n=theme+'-'+id+'-'+scale+'.png'
  items.push({section:'界面对照',label,theme,scale,prev:add(path.join(old,'views'),n,'before-'+n),file:add(path.join(root,'views'),n)})
 }
}
items.push({section:'会话工具',label:'带消息的驾驶舱',prev:add(path.join(old,'verification'),'history.png','before-history.png'),file:shot('verification','history')})
for(const [dir,list] of Object.entries({
 forms:{shortcuts:'斜线快捷操作',replacement:'选区替换',forms:'提示应用',edit:'创建应用',custom:'字段与预览',inserted:'追加到草稿','compact-long':'窄窗口长文',compact:'深色工作室','compact-cockpit':'深色驾驶舱'},
 verification:{find:'在消息中查找',starred:'筛选收藏',quote:'引用到草稿',diff:'版本差异',reverse:'上一个差异',search:'查找与收藏',located:'定位原文',memory:'提炼记忆',recall:'匹配规则',revoked:'撤销规则','artifact-v2':'成果预览','artifact-source':'查看源码','branch-preview':'分支范围','branch-child':'独立子会话','branch-return':'返回原会话','different-workspace':'项目隔离'},
 workflow:{'sky-studio':'动态天空',channels:'通道选择',effort:'推理深度',context:'上下文','studio-file':'附件预览','cockpit-expanded':'额度详情',template:'从模板起稿',plain:'实底模式'}
})){
 for(const [id,label] of Object.entries(list))items.push({section:dir==='workflow'?'输入与通道':'会话工具',label,file:shot(dir,id)})
}
for(const [dir,id,label] of [['cabin','cabins','分屏、账号与 MCP'],['verification','pocket-history','会话与分支'],['forms','prompt-tools','提示应用'],['workflow','sky-flight','天空与侧栏'],['workflow','composer-controls','模型与输入']]){
 items.push({section:'实机录屏',label,file:add(path.join(root,dir),id+'.webm'),video:true})
}
const perfRows=perf.samples.map(({name,p95,max,long})=>({name,p95,max,long}))
const previous=read('baseline-perf.json')
const passes=[previous,perf]
for(const name of ['baseline-recheck','workspace-recheck']){
 if(fs.existsSync(path.join(root,name+'.json'))){
  const run=read(name+'.json')
  if(run.done)passes.push(run)
 }
}
const timings=passes.map(r=>({
 version:r.tag.startsWith('baseline')?'R1':'R2',tag:r.tag,gpu:r.gpu.compositing,device:r.gpu.devices?.find(x=>x[0])?.[1]||'',
 home:r.startup?.homeReady,catalog:r.startup?.catalogReady,
 samples:r.samples.map(({name,p95,max,long,routes})=>({name,p95,max,long,routes:routes?.map(({route,toDom})=>({route,toDom}))}))
}))
const summary={hash,timings,routes:routes.checks,cabin:cabin.checks,guards:guard.checks,parallel:{concurrent:side.concurrent,abort:side.abortedOnlySecond,counts:side.persistedRowCounts},baseline:previous.samples.map(({name,p95,max,long})=>({name,p95,max,long})),profile:'Local fixtures',history:hist.checks,forms:forms.checks,graphics:hist.gpuEnd,performance:perfRows}
fs.writeFileSync(path.join(output,'checks.json'),JSON.stringify(summary,null,2))
const doc=fs.readFileSync('tests/workspace-report.html','utf8')
fs.writeFileSync(path.join(output,'index.html'),doc.replace('/*SCREENS*/[]',()=>JSON.stringify(items)).replace('/*TIMINGS*/[]',()=>JSON.stringify(timings)))
console.log('Assembled',items.length,'views, including 47 comparison pairs')
