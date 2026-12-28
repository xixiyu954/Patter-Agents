'use strict'
const assert=require('node:assert/strict')
module.exports=async function restart(launcher,executablePath){
 const app=await launcher.launch({executablePath,args:['--disable-gpu'],timeout:45000})
 try{
  const page=await app.firstWindow({timeout:45000}),by=id=>page.getByTestId(id)
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:45000})
  page.setDefaultTimeout(6500)
  await page.locator('.ps.night').waitFor()
  await by('pt-channel-selector').click()
  assert.equal(await by('channel-search').inputValue(),'')
  assert.equal(await by('channel-resume').count(),0)
  await by('channel-favorites').click()
  assert.equal(await by('channel-result').count(),2)
  assert.match(await page.locator('.cx-index').innerText(),/claude-opus-5-5/)
  await page.screenshot({path:'build/polish-restart.png'})
  await by('channel-close').click()
  await by('studio-tools').click()
  await by('live-round-24').click()
  assert.equal(await by('pz-body').inputValue(),'')
  await by('live-round-23').click()
  await page.getByText('上次已正常退出',{exact:true}).waitFor()
  assert.equal(await page.locator('.pz-line').count(),2)
  console.log('PASS full restart: theme, favorites, transient search, transient document, exactly one healthy startup per process')
 }finally{await app.evaluate(({app})=>app.quit()).catch(()=>{});await app.close().catch(()=>{})}
}
