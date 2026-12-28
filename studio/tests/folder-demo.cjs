'use strict'
const {_electron}=require('playwright')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const [source,output]=process.argv.slice(2)
const out=path.resolve(output)
fs.mkdirSync(out,{recursive:true})
const dir=fs.mkdtempSync(path.resolve('build/folder-check-'))
fs.cpSync(source,dir,{recursive:true,filter:f=>!['Preview-Data','patter-data.json'].includes(path.basename(f))})
const workspace=path.resolve(out,'WindowLab')
fs.mkdirSync(workspace,{recursive:true})
fs.writeFileSync(path.join(workspace,'brief.md'),'对照昼夜模式，核对水珠滑落和标题清晰度。')
async function run(){
 const app=await _electron.launch({executablePath:path.join(dir,'Patter-Studio.exe'),timeout:95000})
 try{
  const page=await app.firstWindow({timeout:85000})
  const profile=await app.evaluate(({app,BrowserWindow})=>{
   const w=BrowserWindow.getAllWindows()[0]
   w.unmaximize();w.setContentSize(1440,900);w.show();w.focus()
   return app.getPath('userData')
  })
  assert.equal(profile,path.join(dir,'Preview-Data'))
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:75000})
  await page.waitForFunction(()=>document.querySelector('[data-catalog-scan]')?.dataset.catalogScan==='ready',null,{timeout:90000})
  await require('./native-folder.cjs')(app,page,page.locator('#folder'),workspace)
  assert.match(await page.locator('#folder').innerText(),/WindowLab/)
  await page.screenshot({path:path.join(out,'folder-dialog.png')})
  await page.getByTestId('studio-classic').click()
  await page.getByTestId('br-folder').waitFor()
  assert.match(await page.getByTestId('br-folder').innerText(),/WindowLab/)
  assert.equal(await page.getByTestId('br-folder').getAttribute('title'),workspace)
  await page.screenshot({path:path.join(out,'folder-cockpit.png')})
  console.log('PASS native Windows chooser accepted WindowLab in Studio, full workspace path verified in both Studio and Cockpit')
 }finally{
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  await app.close().catch(()=>{})
 }
}
run().catch(e=>{console.error(e.stdout||'',e.message.slice(0,90),e.stderr?.slice(0,450));process.exitCode=1})
