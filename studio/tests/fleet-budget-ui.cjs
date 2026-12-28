'use strict'
// Exercise the real board and the review boundary in an isolated Edge profile.
// No native bridge, credentials, external resources, fleet launch or model.
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const esbuild=require('esbuild')
const read=file=>fs.readFileSync(file,'utf8')
async function test(){
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1024,height:660}})
  const errors=[],external=[]
  page.setDefaultTimeout(4500)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{
   if(r.request().url()!=='https://budget.invalid/')external.push(r.request().url())
   return r.fulfill({contentType:'text/html',body:'<div class="p6-shell"><main class="br"></main></div>'})
  })
  await page.goto('https://budget.invalid')
  await page.addStyleTag({content:[read('src/bridge.css'),read('src/board.css'),'body{margin:0}.p6-shell .br{height:100vh;display:flex;padding:0}'].join('\n')})
  const prefix='runtime/out/renderer-v55/assets/'
  const loader=read(prefix+'rolldown-runtime-C78Zp_UF.js').split('export {')[0]
  const react=read(prefix+'index-CugCbnOX.js').split('\n').slice(2,11394).join('\n')
  const bundle=esbuild.buildSync({entryPoints:['src/Board.jsx'],bundle:true,write:false,format:'iife',globalName:'view'}).outputFiles[0].text
  await page.addScriptTag({content:loader+react+'\n'+bundle})
  await page.evaluate(()=>{
   const React=require_react(),root=require_client().createRoot(document.querySelector('main'))
   const Board=view.createBoard(React,()=>null)
   const tasks=['核验素材授权','导出交付清单'].map((title,i)=>({id:'t'+i,title,status:'todo',updatedAt:'1',description:'保留原文件，提供验收记录。'}))
   window.approvals=[]
   const draw=()=>root.render(React.createElement(Board,{
    tasks:structuredClone(tasks),connected:true,resolveCardRoute:()=>({route:{}}),
    readSquad:async()=>structuredClone({tasks,sessions:[]}),onRefresh:draw,
    onSquad:(goal,rows)=>window.approvals.push({goal,rows})
   }))
   draw()
  })
  const get=id=>page.getByTestId('squad-'+id)
  const count=()=>page.evaluate(()=>window.approvals.length)
  await get('pick').first().check()
  await get('pick').last().check()
  await page.getByTestId('board-detail').first().press('g')
  const goal='整理并交付影像清单'
  await get('goal').fill(goal)
  await get('hours').fill('2')
  await get('minutes').fill('45')
  await get('item').last().click()
  await get('minutes').fill('60')
  await get('dependency').check()
  await page.locator('[data-testid=squad-review]:enabled').waitFor()
  assert.equal(await get('review').innerText(),'交给舰队复核 · 1')
  await get('hours').fill('1')
  assert(await get('review').isDisabled(),'total budget must include tasks waiting on dependencies')
  assert.equal(await count(),0)
  assert(await page.getByRole('alert').first().isVisible())
  if(process.argv[2])await page.screenshot({path:process.argv[2]})
  await get('hours').fill('2')
  await get('minutes').fill('60.5')
  assert(await get('review').isDisabled(),'minutes must be whole numbers')
  await get('minutes').fill('75')
  assert(await get('review').isEnabled(),'exact budget should pass')
  await get('item').first().click()
  assert.equal(await get('minutes').inputValue(),'45')
  assert.equal(await get('hours').inputValue(),'2')
  assert.equal(await count(),0)
  await get('save').click()
  await page.locator('[data-task-id=t0]').getByTestId('squad-open').click()
  assert.equal(await get('minutes').inputValue(),'45')
  assert.equal(await get('hours').inputValue(),'2')
  await get('item').last().click()
  assert.equal(await get('minutes').inputValue(),'75')
  if(process.argv[3])await page.screenshot({path:process.argv[3]})
  await get('review').click()
  await page.waitForFunction(()=>window.approvals.length===1)
  const approvals=await page.evaluate(()=>window.approvals)
  assert.equal(approvals.length,1)
  assert.equal(approvals[0].goal,goal)
  assert.deepEqual(approvals[0].rows.map(r=>r.title),['核验素材授权'])
  assert.deepEqual(errors,[])
  assert.deepEqual(external,[])
  console.log('PASS · 组队预算、超额阻断、依赖、按成员保存、重新打开、仅放行已就绪的一项')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
