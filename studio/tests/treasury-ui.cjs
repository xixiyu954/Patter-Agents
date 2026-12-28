'use strict'
// Offline component check. Use the shipped React and the actual injected host
// with a private browser context. Only the IPC boundary is replaced.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const esbuild=require('esbuild')
const {chromium}=require('playwright')
const read=path=>fs.readFileSync(path,'utf8')
const assets='runtime/out/renderer-v55/assets/'
const {DEFAULT_SITES,DEFAULT_PURCHASE_LOTS,DEFAULT_GROUPS}=require('../runtime/out/shared/presets.js')
const data={
 sites:DEFAULT_SITES,keys:[],lots:DEFAULT_PURCHASE_LOTS,groups:DEFAULT_GROUPS,
 analytics:{totalBalanceUsd:31,balanceSiteCount:2,verifiableAssetCny:3,todayPaidCny:0,todaySavingCny:0,
  todaySavingPercent:0,todayCalls:0,todayTokens:0,total7dPaidCny:0,total7dSavingCny:0,
  settings:{autoKeyFailover:true,autoRelayFailover:false,strategy:'balanced'},
  dailyTrend:Array.from({length:7},(_,i)=>({date:'2026-12-'+(15+i),label:'12-'+(15+i),officialCny:0,paidCny:0,calls:0})),
  pools:DEFAULT_SITES.map((s,i)=>({siteId:s.id,siteName:s.name,baseUrl:s.baseUrl,panelKind:s.panelKind,balanceRatio:1,
   balanceUsd:s.balanceUsd,unitPriceCnyPerUsd:i?1:.0667,userConcurrency:s.userConcurrency,enabledKeyCount:0,
   estimatedBalanceCny:i?1:2,spend7dCny:0,hasLoginSession:false,health:'unconfigured'}))}
}

function fixture(){
 const index=read(assets+'index-v55.js')
 const roll=read(assets+'rolldown-runtime-C78Zp_UF.js').split('export {')[0]
 const react=index.slice(index.indexOf('var require_react_production'),index.indexOf('var import_react$1 ='))
 let host=read(assets+'extension-v55.js')
 require('../src/treasury-hooks.cjs')((needle,replacement)=>{
  assert.equal(host.split(needle).length,2,needle)
  host=host.replace(needle,()=>replacement)
 })
 const slice=name=>{
  const start=host.indexOf('function '+name+'(')
  assert.notEqual(start,-1)
  return host.slice(start,host.indexOf('\n}',start)+2)
 }
 const built=esbuild.buildSync({stdin:{contents:"Object.assign(exports,require('./src/Bridge.jsx'),require('./src/Treasury.jsx'))",resolveDir:process.cwd()},
  bundle:true,write:false,format:'iife',globalName:'PatterHome',target:'chrome130'}).outputFiles[0].text
 return [roll,react,built,...['p6Bridge','p6FmtUsd','p6FmtCny','p6HealthWord','createP6Motion','createP6QuotaViews'].map(slice),
  'function p6PrefersReducedMotion(){return true}', 'window.dataset='+JSON.stringify(data), '('+mount+')()'].join('\n;\n')
}
function mount(){
 const React=require_react(),jsx=require_jsx_runtime()
 const {P6TreasuryPage, P6QuickAddModal}=createP6QuotaViews({React,...jsx})
 const Bridge=PatterHome.createBridge(React)
 window.events=[]
 const track=name=>(...args)=>{window.events.push([name,...args])}
 window.patter={sites:{add:track('addSite'),update:track('updateSite')},keys:{add:async value=>{
  if(window.rejectKey)throw Error(value.apiKey)
  track('addKey')(value)
 }}}
 function Fixture(){
  const [modal,set]=React.useState(null)
  const [night,theme]=React.useState(false)
  const [patch,change]=React.useState({})
  window.patch=change
  window.openModal=(mode,site)=>set({mode,site})
  const p={bridgeMode:true,bridgeNight:night,...window.dataset,...patch}
  const view=jsx.jsx(P6TreasuryPage,{...p,
   onOpenAddSite:()=>openModal('site'),onOpenAddKey:sid=>openModal('key',sid),onOpenCalibrate:sid=>openModal('calibrate',sid),
   ...Object.fromEntries(['SyncSite','ProbeSite','OpenLogin','DeleteKey','DeleteSite','TestKey','InspectAll','Refresh',
     'UpdatePoolSettings','AddLot'].map(name=>['on'+name,track(name)]))
  })
  return jsx.jsxs('div',{className:'p6-shell','data-studio':'active','data-studio-skin':night?'night':'day',children:[
   p.bridgeMode?jsx.jsx(Bridge,{route:'treasury',night,toggleTheme:()=>theme(!night),children:jsx.jsx('main',{className:'br-work',children:view})}):view,
   jsx.jsx(P6QuickAddModal,{...p,mode:modal?.mode,initialSiteId:modal?.site,onClose:()=>set(null),onDone:()=>set(null)})
  ]})
 }
 require_client().createRoot(document.getElementById('root')).render(jsx.jsx(Fixture,{}))
}

async function run(check){
 const executablePath=[chromium.executablePath(),process.env.PROGRAMFILES+'/Google/Chrome/Application/chrome.exe',
   process.env['ProgramFiles(x86)']+'/Microsoft/Edge/Application/msedge.exe'].find(f=>fs.existsSync(f))
 const browser=await chromium.launch({headless:true,executablePath})
 try{
  const page=await browser.newPage({viewport:{width:1366,height:768}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(3500)
  await page.route('**/*',route=>{
   const path=new URL(route.request().url()).pathname
   if(/^\/(fonts|studio-font)\/[\w.-]+\.woff2$/.test(path)){
    const file=path.startsWith('/fonts')?assets+path.slice(1):'node_modules/@fontsource-variable/noto-sans-sc/files/'+path.split('/').at(-1)
    return route.fulfill({path:file})
   }
   return route.abort()
  })
  await page.setContent('<base href="https://fixture.invalid/"><div id="root"></div>')
  const stock=['index-B-I931l_.css','fonts.css','suzhou-contract.css','suzhou-cockpit.css','p621-shell.css','p621-quota.css']
  const custom=['studio','bridge','treasury']
  await page.addStyleTag({content:[...stock.map(f=>read(assets+f)),...custom.map(f=>read('src/'+f+'.css')),
   read('node_modules/@fontsource-variable/noto-sans-sc/index.css').replaceAll('./files/','./studio-font/')].join('\n')})
  await page.addScriptTag({content:fixture()})
  await page.evaluate(()=>document.fonts.ready)
  assert.deepEqual(errors,[])
  await check(page)
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
}

async function verify(page){
 const by=id=>page.getByTestId(id),click=id=>by(id).click(),field=name=>page.locator('dialog [name="'+name+'"]')
 const patch=v=>page.evaluate(value=>window.patch(value),v)
 const log=()=>page.evaluate(()=>window.events)
 const reset=()=>page.evaluate(()=>window.events=[])
 const close=async()=>{await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'hidden'})}
 const card=by('pt-quota-provider-card').first()
 await by('surface-treasury').waitFor()
 assert.equal(await by('pt-quota-total').innerText(),'$31.00')
 assert.equal(await by('pt-quota-provider-card').count(),2)
 for(const [width,height] of [[1024,660],[1161,690],[1280,720],[1536,864]]){
  await page.setViewportSize({width,height})
  await page.evaluate(()=>document.fonts.ready)
  const overflow=await page.evaluate(()=>[...document.querySelectorAll('.br-work,.bt-page,.bt-site,.bt-board,.bt-summary,.bt-side,.bt-tools,.bt-heading')]
   .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className))
  assert.deepEqual(overflow,[])
  for(const id of ['bt-add-site','bt-search','pt-schedule-pref-priority','bt-relay-failover']){
   const rect=await by(id).boundingBox()
   assert.ok(rect&&rect.y>=0&&rect.y+rect.height<=height&&rect.x+rect.width<=width,id+' at '+width)
  }
 }
 await page.keyboard.press('Control+f')
 assert.equal(await by('bt-search').evaluate(el=>el===document.activeElement),true)
 await by('bt-search').fill('ＤＩＧＩＴＡＬ')
 await by('bt-search').press('Enter')
 assert.equal(await by('pt-quota-provider-card').count(),1)
 assert.deepEqual(await log(),[])
 await by('bt-search').press('Escape')
 await by('bt-filter').selectOption('low')
 assert.equal(await by('pt-quota-provider-card').count(),0)
 await click('bt-reset')
 await click('pt-schedule-pref-cost')
 await click('bt-key-failover')
 await click('bt-relay-failover')
 assert.deepEqual(await log(),[['UpdatePoolSettings',{strategy:'cost'}],['UpdatePoolSettings',{autoKeyFailover:false}],['UpdatePoolSettings',{autoRelayFailover:true}]])
 await reset()
 await card.getByTestId('bt-sync').click()
 await card.getByTestId('bt-login').click()
 await card.getByTestId('bt-probe').click()
 assert.deepEqual(await log(),[['SyncSite','site-autocode'],['OpenLogin','site-autocode'],['ProbeSite','site-autocode']])
 await reset()
 await click('br-theme')
 await click('pt-channel-config-digitalcats')
 assert.equal(await field('site').inputValue(),'site-digitalcats')
 assert.equal(await field('apiKey').getAttribute('type'),'password')
 assert.equal(await page.locator('.br.night dialog[open]').count(),1)
 await field('apiKey').fill('test-cancelled')
 await close()
 assert.equal(await by('pt-channel-config-digitalcats').evaluate(el=>el===document.activeElement),true)
 await click('pt-channel-config-digitalcats')
 assert.equal(await field('apiKey').inputValue(),'')
 await field('group').selectOption({index:1})
 await field('site').selectOption('site-autocode')
 assert.equal(await field('group').inputValue(),'')
 await field('apiKey').fill('short')
 await click('bt-submit')
 assert.deepEqual(await log(),[])
 await field('apiKey').fill('  synthetic-test-value  ')
 await page.evaluate(()=>window.rejectKey=true)
 await click('bt-submit')
 await page.getByRole('alert').waitFor()
 assert.ok(!(await page.locator('body').innerText()).includes('synthetic-test-value'))
 await page.evaluate(()=>window.rejectKey=false)
 await click('bt-submit')
 assert.deepEqual(await log(),[['addKey',{siteId:'site-autocode',groupId:null,label:'主用密钥',apiKey:'synthetic-test-value'}]])
 await reset()
 await card.getByTestId('bt-calibrate').click()
 assert.equal(await field('balance').inputValue(),'30')
 await field('site').selectOption('site-digitalcats')
 assert.equal(await field('balance').inputValue(),'1')
 await field('balance').fill('')
 await click('bt-submit')
 assert.deepEqual(await log(),[])
 await field('balance').fill('0')
 await click('bt-submit')
 const [[call,id,change]]=await log()
 assert.deepEqual([call,id,change.balanceUsd],['updateSite','site-digitalcats',0])
 assert.ok(Number.isFinite(Date.parse(change.balanceUpdatedAt)))
 await reset()
 await click('bt-add-site')
 await field('siteName').fill(' 本机 ')
 await field('baseUrl').fill('http://localhost:8000///')
 await field('panelKind').selectOption('generic-openai')
 await field('paidCny').fill('1')
 await field('receivedUsd').fill('10')
 await click('bt-submit')
 assert.deepEqual(await log(),[['addSite',{name:'本机',baseUrl:'http://localhost:8000',panelKind:'generic-openai',paidCny:1,receivedUsd:10}]])
 await reset()
 await card.getByTestId('bt-add-lot').click()
 await field('paidCny').fill('0')
 await field('receivedUsd').fill('0')
 await click('bt-submit')
 assert.deepEqual(await log(),[])
 await field('receivedUsd').fill('5')
 await field('note').fill('  赠送  ')
 await click('bt-submit')
 assert.deepEqual(await log(),[['AddLot','site-autocode',0,5,'赠送']])
 await reset()
 await card.getByTestId('bt-details').click()
 await card.getByTestId('bt-delete-site').click()
 await close()
 assert.deepEqual(await log(),[])
 await card.getByTestId('bt-delete-site').click()
 await click('bt-submit')
 assert.deepEqual(await log(),[['DeleteSite','site-autocode','Auto-Code']])
 await reset()
 await patch({keys:[{id:'synthetic',siteId:'site-autocode',label:'日常',enabled:true,keyTail:'****4567',apiKey:'secret-marker'}]})
 await card.getByTestId('bt-test-key').click()
 assert.ok(!(await card.innerText()).includes('secret-marker'))
 await card.getByTestId('bt-delete-key').click()
 assert.deepEqual(await log(),[['TestKey','synthetic']])
 await click('bt-submit')
 assert.deepEqual(await log(),[['TestKey','synthetic'],['DeleteKey','synthetic']])
 await patch({busy:true})
 await page.waitForFunction(()=>document.querySelector('[data-testid=bt-sync]').disabled)
 assert.equal(await by('pt-schedule-pref-latency').isDisabled(),true)
 await patch({sites:[],keys:[],analytics:null})
 await by('bt-empty').waitFor()
 await page.evaluate(()=>window.openModal('key'))
 await field('siteName').waitFor()
 await close()
 await patch({bridgeMode:false})
 await page.locator('.pt-quota-page').waitFor()
 await page.evaluate(()=>window.openModal('site'))
 await page.locator('.p6-modal-backdrop .p6-modal').waitFor()
}
module.exports=run
if(require.main===module)run(verify).then(()=>console.log('Offline treasury interactions and both layouts passed.'),
 error=>{console.error(error);process.exitCode=1})
