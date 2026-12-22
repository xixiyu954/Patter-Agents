'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {createLive,permitAudio}=require('../src/live/index.cjs')
const {createLibrary}=require('../src/library.cjs')
test('10 · 只允许已明确同意的主窗口顶层音频请求',async()=>{
 const page={getURL:()=> 'file:///studio/index.html'}
 const window={webContents:page,isDestroyed:()=>false,isVisible:()=>true}
 let n=0
 const dialog={showMessageBox:async()=>({response:++n===1?0:1})}
 const ok={isMainFrame:true,mediaTypes:['audio'],requestingUrl:page.getURL()}
 const req=(wc,p,d)=>permitAudio(window,dialog,url=>url===page.getURL(),wc,p,d)
 for(const alt of [{mediaTypes:['video']},{mediaTypes:['audio','video']},{isMainFrame:false},{requestingUrl:'file:///else'}]){
  assert.equal(await req(page,'media',{...ok,...alt}),false)
 }
 assert.equal(await req({},'media',ok),false)
 assert.equal(await req(page,'display-capture',ok),false)
 assert.equal(n,0)
 assert.equal(await req(page,'media',ok),false)
 assert.equal(await req(page,'media',ok),true)
})
test('工具台 · 禁止原型查找与跨域，读取不增加审计，写入与错误不带内容，清理只执行一次',async t=>{
 const ops=[],closed=[],db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 const factory=ctx=>({async run(p){if(p.action==='bad')throw Error('服务暂停');return p.round},dispose:()=>closed.push(1)})
 const app=createLive({db,home:process.cwd(),electron:{},window:()=>null},{relay:factory,insights:factory,media:factory,vault:factory,trail:{append:(...args)=>ops.push(args)}})
 app.start()
 const call=(round,action)=>app.run({round,action,private:'私密草稿'})
 for(const round of [3,0,'4',99,'__proto__'])await assert.rejects(call(round,'write'))
 await assert.rejects(call(4,'../../hi'))
 assert.equal(await call(4,'state'),4)
 assert.equal(ops.length,0)
 await call(7,'capture');await assert.rejects(call(12,'bad'))
 assert.deepEqual(ops,[[7,'capture','ok'],[12,'bad','error']])
 await app.dispose();await app.dispose()
 assert.equal(closed.length,4)
 await assert.rejects(call(7,'capture'))
})
test('03/13 · 修改原记忆保留标识与创建时间，刷新引用并拦截旧版本覆盖',()=>{
 const db=new DatabaseSync(':memory:')
 for(const root of ['runtime','extensions'])for(const name of require('node:fs').readdirSync(root+'/out/main/db/p621Schema')){
  if(name!=='index.js')for(const sql of require('../'+root+'/out/main/db/p621Schema/'+name).sql)db.exec(sql)
 }
 const {run}=createLibrary(db),scope='global'
 const old=run({action:'save',text:'昨天的描述',scope}).items[0]
 const patch={action:'edit',text:'今天的修订',id:old.id,updatedAt:old.updatedAt,scope}
 assert.throws(()=>run({...patch,scope:'a'.repeat(32)}))
 const next=run(patch).items[0]
 assert.equal(next.id,old.id)
 assert.ok(next.updatedAt>old.updatedAt)
 assert.throws(()=>run(patch))
 assert.equal(run({action:'list',query:'昨天',scope}).total,0)
 assert.equal(run({action:'list',query:'今天',scope}).items[0].text,'今天的修订')
 db.close()
})
