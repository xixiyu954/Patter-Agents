'use strict'
// Isolated renderer, in-memory SQLite, no user profile or network access.
// Run from studio with node tests/decisions-ui.cjs
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {chromium}=require('playwright')
const {createDesk}=require('../src/desk.cjs')
const read=p=>fs.readFileSync(p,'utf8')
async function exercise(){
 const db=new DatabaseSync(':memory:')
 for(const root of ['runtime','extensions'])for(const name of fs.readdirSync(root+'/out/main/db/p621Schema')){
  if(name!=='index.js')for(const sql of require('../'+root+'/out/main/db/p621Schema/'+name).sql)db.exec(sql)
 }
 const run=createDesk({getRawDb:()=>db})
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1024,height:660},offline:true})
  const errors=[]
  page.setDefaultTimeout(3300)
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  await page.exposeFunction('studioDesk',async p=>{
   try{return {ok:true,data:await run(p)}}catch(e){return {ok:false,error:e.message}}
  })
  const assets='runtime/out/renderer-v55/assets/'
  const source=read(assets+'index-v55.js')
  const runtime=read(assets+'rolldown-runtime-C78Zp_UF.js').split('export {')[0]
  const client=source.slice(source.indexOf('var require_react_production ='),source.indexOf('module.exports = require_react_dom_client_production();')+'module.exports = require_react_dom_client_production();'.length)+'\n}));'
  const widget=require('esbuild').buildSync({entryPoints:['src/Desk.jsx'],bundle:true,write:false,globalName:'Widget'}).outputFiles[0].text
  const css=['home','plan','studio','desk','desktop','material'].map(k=>read('src/'+k+'.css')).join('\n')
  const palette=require('../src/tokens.json')
  const vars=Object.entries({...palette.common,...palette.day}).map(([k,v])=>'--'+k+':'+v).join(';')
  await page.setContent('<style>'+css+'\n:root{'+vars+'}</style><div class="ps day"><dialog open class="ps-sheet"><div class="heading"><h2>资料库</h2></div><div id="body"></div></dialog></div>')
  await page.addScriptTag({content:runtime+'\n'+client+'\n'+widget+
   'window.patter={studioDesk};const React=require_react(),Desk=Widget.createDeskView(React,()=>null);'+
   'function Test(){const [notes,setNotes]=React.useState({}),[repo,setRepo]=React.useState("");window.setRepo=setRepo;return React.createElement(Desk,{repo,notes,setNotes,initial:"library"})}'+
   'require_client().createRoot(document.getElementById("body")).render(React.createElement(Test));'})
  const by=id=>page.getByTestId(id)
  await by('tab-decisions').click()
  await by('rule-no-project').waitFor()
  await page.evaluate(()=>window.setRepo('D:/project/demo'))
  await by('rule-empty').waitFor()
  await by('tab-library').click()
  const original='只做授权标注，不移动原始文件。'
  await by('memo-new').fill(original)
  await by('memo-save').click()
  await by('memo-rule').click()
  assert.equal(await by('rule-text').inputValue(),original)
  await by('rule-save').click()
  await by('rule-item').waitFor()
  await by('rule-origin').click()
  assert.equal(await by('rule-original').innerText(),original)
  await by('rule-edit').click()
  await by('rule-text').fill('只导出已确认的清单。')
  await by('rule-save').click()
  await by('rule-item').getByText('有效 · v2').waitFor()
  await by('rule-history').click()
  assert.match(await by('rule-versions').innerText(),/历史版本/)
  for(const width of [1024,720]){
   await page.setViewportSize({width,height:660})
   const overflow=await page.locator('.ps-sheet').evaluate(el=>el.scrollWidth>el.clientWidth+1)
   assert.equal(overflow,false,'overflow '+width)
  }
  await page.setViewportSize({width:1024,height:660})
  await by('rule-revoke').click()
  await by('rule-confirm').click()
  await by('rule-empty').waitFor()
  await by('rule-all').click()
  await by('rule-item').getByText('已撤销 · v3').waitFor()
  await by('rule-edit').click()
  await by('rule-save').click()
  await by('rule-item').getByText('有效 · v4').waitFor()
  await by('rule-filter').fill('no-match')
  await by('rule-empty').waitFor()
  await by('rule-filter').fill('')
  await by('rule-item').waitFor()
  await page.evaluate(()=>window.setRepo('D:/other/demo'))
  await by('rule-empty').waitFor()
  assert.equal(await by('rule-item').count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS · 项目规则 · 记忆转入、版本历史、来源、撤销、恢复、搜索、隔离、窄窗')
 }finally{await browser.close();db.close()}
}
exercise().catch(e=>{console.error(e);process.exitCode=1})
