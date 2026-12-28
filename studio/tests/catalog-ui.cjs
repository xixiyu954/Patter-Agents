'use strict'
// Isolated, offline component exercise. The React runtime and controller come
// from the shipped renderer. No Electron main process, profile or installers.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const esbuild=require('esbuild')
const dir='runtime/out/renderer-v55/assets/'
const read=path=>fs.readFileSync(path,'utf8')
const agents=require('../runtime/out/shared/externalAgentCatalog.js').EXTERNAL_AGENT_CATALOG.map(a=>({
 id:a.id,name:a.name,family:'',description:a.description,installHint:a.installCommand||'',
 enabled:a.id!=='ext:claude-code',installed:['ext:codex','ext:claude-code'].includes(a.id),
 version:a.id==='ext:codex'?'1.2.3':null,gatewayConnected:false
}))
function fragment(text,first,next){
 const start=text.indexOf(first),end=text.indexOf(next,start)
 assert.ok(start>=0&&end>start,first)
 return text.slice(start,end)
}
async function exercise(page,snapshot=async()=>{}){
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(4000)
 const font='node_modules/@fontsource-variable/noto-sans-sc/'
 await page.route('**/*',route=>{
  const {pathname:path,origin}=new URL(route.request().url())
  if(origin!=='https://catalog.invalid'){errors.push('unexpected remote request');return route.abort()}
  if(/^\/assets\/marks\/[\w-]+\.(?:svg|png)$/.test(path)&&fs.existsSync('src/'+path.slice(8))){
   return route.fulfill({path:'src/'+path.slice(8)})
  }
  if(/^\/files\/[\w-]+\.woff2$/.test(path))return route.fulfill({path:font+path.slice(1)})
  if(/^\/fonts\/[\w-]+\.woff2$/.test(path))return route.fulfill({path:dir+path.slice(1)})
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<body class="p6-shell" data-studio="active"><div id="root"></div></body>'})
  errors.push(path)
  return route.abort()
 })
 await page.goto('https://catalog.invalid/')
 let source=read(dir+'extension-v55.js')
 if(fs.existsSync('src/catalog-hooks.cjs'))require('../src/catalog-hooks.cjs')((needle,replacement)=>{
  assert.equal(source.split(needle).length,2,needle)
  source=source.replace(needle,()=>replacement)
 })
 const bundle=esbuild.buildSync({
  stdin:{contents:'module.exports={...require("./src/Bridge.jsx")'+(fs.existsSync('src/Catalog.jsx')?',...require("./src/Catalog.jsx")':'')+'}',resolveDir:process.cwd()},
  bundle:true,write:false,target:'chrome130',format:'iife',globalName:'PatterHome'
 }).outputFiles[0].text
 const scripts=[
  read(dir+'rolldown-runtime-C78Zp_UF.js').split('\nexport {')[0],
  fragment(read(dir+'index-v55.js'),'var require_react_production','var import_react$1'),
  fragment(source,'function p6Bridge()','function p6FmtUsd('),
  fragment(source,'function createP621SlotHost(host)','let p621PortalResolver'),
  fragment(source,'function createP6SecondaryViews(host)','// ---- renderer-extension/cockpit/markdown'),
  bundle
 ]
 await page.addScriptTag({content:scripts.join('\n')})
 const css=[dir+'fonts.css',font+'index.css','src/bridge.css','src/catalog.css','src/brands.css']
 await page.addStyleTag({content:css.filter(f=>fs.existsSync(f)).map(read).join('\n')})
 await page.evaluate(agents=>{
  const host={React:require_react(),...require_jsx_runtime()}
  const {P6SkillsAgentsPage}=createP6SecondaryViews(host)
  const Bridge=PatterHome.createBridge(host.React)
  const root=require_client().createRoot(document.getElementById('root'))
  const skills=[
   {skillId:'builtin:summary',name:'summary',displayName:'长文摘要',description:'提炼文稿中的关键信息。',source:'builtin',enabled:true,version:'1.2.0',trustState:'builtin',tags:['文档','摘要']},
   {skillId:'global:search',name:'search',displayName:'跨库检索',description:'search'.repeat(150),source:'global',enabled:true,trustState:'blocked'},
   {skillId:'global:test',name:'test',displayName:'前端测试',source:'global',enabled:false,trustState:'unreviewed'}
  ]
  const library=Array.from({length:113},(_,i)=>({id:'gh-'+i,name:'test-'+i,description:'整理测试计划，归纳关键依赖和优先级。',displayName:i?'任务 '+i:'项目计划',owner:'example',repo:'product',skillPath:'skills/test-'+i+'/SKILL.md',category:'development',installed:i===0}))
  const calls=window.calls=[],notes=window.notes=[]
  window.patter={
   externalAgents:{
    rescan:async()=>calls.push('scan-agents'),
    setEnabled:async(id,v)=>calls.push([id,v]),
    launchInstall:async id=>{calls.push(id);return {ok:false,message:'安装被拒绝'}}
   },
   skills:{scan:async()=>calls.push('scan-skills'),setEnabled:async(id,v)=>calls.push([id,v])},
   skillhub:{
    importFromFolder:async()=>{calls.push('folder');return {ok:false,cancelled:true}},
    listCatalog:async()=>{calls.push('index');return library},
    search:async(q,kind)=>{calls.push([q,kind]);return {items:[library[5]],fromGitHub:false}},
    importFromUrl:async url=>{calls.push(url);return {items:[library[7]]}},
    install:async id=>{calls.push(id);return {ok:window.succeed===true,message:'安装校验未通过'}}
   }
  }
  window.draw=(night=false,bridgeMode=true)=>{
   const props={agents,skills,bridgeMode,bridgeNight:night,onToast:t=>notes.push(t),onRefresh:()=>calls.push('refresh')}
   root.render(host.jsx(Bridge,{route:'agents',night,children:host.jsx(P6SkillsAgentsPage,props)}))
  }
  window.draw()
 },agents)
 const by=id=>page.getByTestId('catalog-'+id),click=id=>by(id).click()
 const calls=()=>page.evaluate(()=>window.calls)
 const info=()=>by('details').innerText()
 await page.locator('#root > *').waitFor()
 await page.locator('img[src*="marks/"]').first().waitFor({state:'attached'})
 await page.locator('img[src*="marks/"]').evaluateAll(images=>Promise.all(images.map(image=>image.decode())))
 assert.deepEqual(errors,[])
 assert.equal(await page.getByTestId('surface-catalog').count(),1,'新版布局不应渲染旧卡片')
 async function measure(name,width,height,night=false){
  await page.setViewportSize({width,height})
  await page.evaluate(night=>window.draw(night),night)
  await page.locator('.br.'+(night?'night':'day')).waitFor()
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForTimeout(210)
  const bad=await page.evaluate(()=>[...document.querySelectorAll('.bc-root,.bc-list,.bc-details,.bc-body,.bc-top,.bc-toolbar,.bc-nav,.bc-row,.bc-footer')].filter(el=>el.scrollWidth>el.clientWidth+1||el.getBoundingClientRect().right>innerWidth+1).map(el=>[el.className,el.scrollWidth,el.clientWidth]))
  assert.deepEqual(bad,[],name)
  await snapshot(name)
 }
 await measure('agents',1536,864)
 assert.equal(await page.getByRole('option').count(),24)
 assert.match(await info(),/OpenAI Codex/)
 await by('list').focus()
 await page.keyboard.press('ArrowDown')
 await page.keyboard.press('Enter')
 assert.match(await info(),/Claude Code/)
 await page.keyboard.press('Control+f')
 assert.equal(await by('search').evaluate(el=>el===document.activeElement),true)
 await by('search').fill('Ｃｏｄｅｘ')
 await by('search').press('Enter')
 assert.match(await info(),/OpenAI Codex/)
 await by('search').fill('nothing')
 assert.equal(await by('action').count(),0)
 await by('search').press('Escape')
 await click('filter-missing')
 await measure('missing',1024,660,true)
 assert.deepEqual(await calls(),[])
 await by('search').fill('Gemini CLI')
 await click('action')
 assert.deepEqual(await calls(),['ext:gemini-cli'])
 assert.deepEqual(await page.evaluate(()=>notes),['安装被拒绝'])
 await click('clear')
 await click('filter-enabled')
 await click('action')
 await click('scan')
 assert.deepEqual((await calls()).slice(-4),[['ext:codex',false],'refresh','scan-agents','refresh'])
 await click('tab-skills')
 await measure('skills',1024,660)
 await click('action')
 await click('scan')
 await click('import')
 assert.deepEqual((await calls()).slice(-5),[['builtin:summary',false],'refresh','scan-skills','refresh','folder'])
 await click('tab-hub')
 await by('list').waitFor()
 await measure('market',1280,720,true)
 assert.equal(await page.getByRole('option').count(),50)
 await click('next')
 assert.match(await info(),/任务 50/)
 await by('search').fill('任务 5')
 await by('search').dispatchEvent('keydown',{key:'Enter',isComposing:true})
 assert.equal((await calls()).at(-1),'index')
 await by('search').press('Enter')
 assert.deepEqual((await calls()).at(-1),['任务 5','all'])
 await click('action')
 assert.equal((await calls()).at(-1),'gh-5')
 assert.equal(await page.evaluate(()=>notes.at(-1)),'安装校验未通过')
 assert.doesNotMatch(await by('action').innerText(),/重新安装|重装/)
 await page.evaluate(()=>{window.succeed=true})
 await click('action')
 assert.match(await by('action').innerText(),/重新安装|重装/)
 await click('import')
 await by('link').fill(' owner/repo ')
 await measure('link',1024,660,true)
 await click('submit')
 assert.deepEqual((await calls()).slice(-2),['owner/repo','refresh'])
 assert.match(await info(),/任务 7/)
 await page.evaluate(()=>window.draw(false,false))
 await page.locator('.p6-secondary-page').waitFor()
 assert.equal(await page.getByTestId('surface-catalog').count(),0)
 assert.deepEqual(errors,[])
}
async function run(snapshot){
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage({offline:true})
  await exercise(page,async name=>snapshot?.(page,name))
 }finally{await browser.close()}
}
module.exports=run
if(require.main===module)run().then(()=>console.log('Catalog UI OK')).catch(e=>{console.error(e);process.exitCode=1})
