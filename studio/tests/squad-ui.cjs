'use strict'
// Isolate the real React view in a browser with fake IPC and in-memory tasks.
// No package, app profile, agent or actual fleet process is used.
const fs=require('node:fs'), assert=require('node:assert/strict')
const {chromium}=require('playwright'),esbuild=require('esbuild')
const read=f=>fs.readFileSync(f,'utf8')
async function test(){
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
 const page=await browser.newPage({viewport:{width:1024,height:660}})
 page.setDefaultTimeout(3500)
 const errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.warn(e.message)})
 await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<div class="p6-shell"><main class="br"></main></div>'}))
 await page.goto('https://board.invalid')
 await page.addStyleTag({content:[read('src/bridge.css'),read('src/board.css'),'body{margin:0}.p6-shell .br{height:100vh;display:flex;padding:0}'].join('\n')})
 const prefix='runtime/out/renderer-v55/assets/'
 const loader=read(prefix+'rolldown-runtime-C78Zp_UF.js').split('export {')[0]
 const react=read(prefix+'index-CugCbnOX.js').split('\n').slice(2,11394).join('\n')
 const bundle=esbuild.buildSync({entryPoints:['src/Board.jsx'],bundle:true,write:false,format:'iife',globalName:'moduleView'}).outputFiles[0].text
 await page.addScriptTag({content:loader+react+'\n'+bundle})
 await page.evaluate(()=>{
   const React=require_react(), root=require_client().createRoot(document.querySelector('main'))
   const Board=moduleView.createBoard(React,()=>null)
   const tasks=['整理草稿','复核授权'].map((title,i)=>({id:'t'+i,title,status:'todo',updatedAt:'A',description:'清点拍摄素材'}))
   const sessions=[]
   const update=async({id,status})=>Object.assign(tasks.find(t=>t.id===id),{status,updatedAt:crypto.randomUUID()})
   const bridge={tasks:{list:async()=>tasks},ecosystem:{fleetList:async()=>({sessions})}}
   const view=()=>root.render(React.createElement(Board,{tasks:structuredClone(tasks),connected:true,resolveCardRoute:()=>({route:{}}),
    onSquad:(goal,rows)=>{window.pending={goal,rows}},
    readSquad:async()=>structuredClone({tasks,sessions}),setSquadStatus:(id,status)=>update({id,status}),onRefresh:view}))
   window.start=async()=>{
    const {goal,rows}=window.pending,s=moduleView.squad
    const payload={tasks:rows.map(t=>({...t,prompt:goal+'\n'+t.prompt})),repoRoot:'D:/fixture'}
    const ticket=await s.beforeLaunch(rows,payload,bridge)
    sessions.push({fleetId:'f',workers:[{workerId:'w0',revisionNumber:0,diffHash:'v0',taskId:rows[0].id,engine:'native',status:'awaiting_review'}]})
    await s.launched(ticket,'f',payload,update)
    view()
   }
   view()
 })
 const get=id=>page.getByTestId('squad-'+id)
 await get('pick').first().check();await get('pick').last().check()
 await page.getByTestId('board-search').fill('g')
 assert.equal(await get('goal').count(),0)
 await page.getByTestId('board-search').fill('')
 await page.getByTestId('board-detail').first().press('g')
 await get('goal').fill('整理并交付可用的影像清单')
 await get('item').last().click()
 await get('dependency').check()
 assert.equal(await get('review').innerText(),'交给舰队复核 · 1')
 assert.equal(await page.evaluate(()=>!!window.pending),false)
 if(process.argv.includes('--preview'))console.log('preview:'+ (await page.screenshot()).toString('base64'))
 await get('review').click()
 assert.deepEqual(await page.evaluate(()=>pending.rows.map(r=>r.title)),['整理草稿'])
 await page.evaluate(()=>window.start())
 await page.locator('[data-task-id=t0]').getByTestId('squad-open').click()
 assert.equal(await get('accept').isDisabled(),true)
 await get('evidence').fill('清单.csv')
 await get('result').fill('共 24 行')
 await get('accept').click()
 await get('review').click()
 assert.deepEqual(await page.evaluate(()=>pending.rows.map(r=>r.title)),['复核授权'])
 assert.deepEqual(errors,[])
 console.log('Board React + simulated IPC, dependency, evidence and second batch passed')
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
