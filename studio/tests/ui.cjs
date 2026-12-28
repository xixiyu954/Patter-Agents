const { _electron } = require('playwright')
const path = require('node:path')
const assert = require('node:assert/strict')
const {locate,cleanCopy,scratch,evidence,quitPreview}=require('./preview-path.cjs')
const mode=process.argv[2]||'all'
assert.ok('all composer probe boot approve recover reject bridge studio desk surfaces quality starters cabin hub polish desktop live vault media relay layout'.split(' ').includes(mode),'Unknown acceptance mode')
const selected=locate()
const {dir}=scratch('ui-sandbox')
const executablePath=cleanCopy(selected,dir)
const snap = (page, name) => page.screenshot({path:evidence(mode+'-'+name+'.png')})
async function run(){
 if(mode==='approve'||mode==='recover')await require('./approve.cjs').prepare(dir)
 const app = await _electron.launch({executablePath, args: [...(process.env.PATTER_TEST_SOFTWARE==='1'?['--disable-gpu']:[]),...(mode==='cabin'&&['1.25','1.5','2'].includes(process.env.PATTER_TEST_DPI)?['--force-device-scale-factor='+process.env.PATTER_TEST_DPI]:[]),...(mode==='media'?['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']:[])],timeout:45000})
 // Recovery deliberately exits and relaunches. Once Playwright detaches it
 // can no longer return the original process object, even on a clean exit.
 let page,closed=false
 app.once('close',()=>{closed=true})
 const errors=[]
 try{
  app.on('window', p=>p.on('pageerror',e=>errors.push(String(e))))
  page = await app.firstWindow({timeout:45000})
  page.setDefaultTimeout(mode==='approve'||mode==='reject'?45000:25000)
  const paths=await app.evaluate(({app})=>['userData','sessionData'].map(k=>app.getPath(k)))
  console.log('profiles',paths)
  for (const p of paths) assert.equal(p,path.join(dir,'Preview-Data'))
  const input = page.locator('.p6-composer-textarea').first()
  await input.waitFor({state:'attached',timeout:45000})
  if(['live','vault','media','relay','layout'].includes(mode))return await require('./workbench.cjs')(mode,app,page,dir,errors)
  if(mode==='quality')return await require('./quality-ui.cjs')(app,page,input,errors,dir)
  if(mode==='starters')return await require('./starters-ui.cjs')(app,page,input,errors,dir)
  if(mode==='cabin')return await require('./cabin-ui.cjs')(app,page,input,errors,dir)
  if(mode==='hub')return await require('./hub-ui.cjs')(app,page,input,errors,dir)
  if(mode==='polish')return await require('./polish-ui.cjs')(app,page,input,errors,dir)
  if(mode==='surfaces')return await require('./surfaces-ui.cjs')(app,page,input,errors)
  if(mode==='bridge')return await require('./bridge-ui.cjs')(app,page,input,errors)
  if(mode==='recover')return await require('./recover.cjs')(app,page,input,dir,executablePath)
  if(mode==='desktop')return await require('./desktop.cjs')(app,page,input,errors)
  if(mode==='studio'||mode==='desk')return await require('./studio.cjs')(app,page,input,errors,mode)
  if(mode==='approve')return await require('./approve.cjs').check(app,page,input,dir)
  if(mode==='reject')return await require('./reject.cjs')(app,page,input,dir)
  if(mode==='boot')return await require('./boot.cjs')(app,page,input)
  await require('./unified-ui.cjs')(app,page,input,mode)
  assert.deepEqual(errors,[])
  console.log('PASS',mode)
 }catch(e){ if(page){await snap(page,'failure').catch(()=>{});console.error('UI errors',errors)}throw e}
 finally{ if(!closed)await quitPreview(app,dir) }
}
run().then(()=>mode==='polish'?require('./polish-restart.cjs')(_electron,executablePath):undefined).catch(e=>{console.error(e);process.exitCode=1})
