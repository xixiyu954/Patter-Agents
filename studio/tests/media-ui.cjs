'use strict'
const fs=require('node:fs')
const path=require('node:path')
const http=require('node:http')

// Runs exclusively in the disposable Electron profile from the live UI runner.
module.exports=async function checkMedia({app,page,dir,open,by,invoke,assert,snap}){
 await open(7)
 const source=path.join(dir,'local-fixture.html')
 const doc='<details><summary id="fold">展开</summary><input id="ready" type="checkbox"></details>'+
  '<input type="password" value="private-password"><input value="private-value">'+
  '<button id="blocked">登录</button><script>document.title="untrusted-script"</script><p style="height:3600px">reading</p>'
 fs.writeFileSync(source,doc)
 await app.evaluate(({dialog},source)=>{
  globalThis.mediaDialog=dialog.showOpenDialog
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[source]})
 },source)
 try{
  const recorded=app.waitForEvent('window')
  await by('media-file').click()
  const child=await recorded
  await child.locator('#fold').click()
  await child.locator('#ready').check()
  assert.ok(await child.locator('input[type=password]').isDisabled())
  assert.notEqual(await child.title(),'untrusted-script')
  await child.locator('#blocked').click({force:true})
  assert.equal((await invoke(7,'poll')).count,2)
  await child.evaluate(()=>scrollTo(0,document.scrollingElement.scrollHeight))
  for(let i=0;i<40&&(await invoke(7,'poll')).count===2;i++)await page.waitForTimeout(40)
  assert.equal((await invoke(7,'poll')).count,3)
  await by('media-stop').click()
  await by('media-name').fill('本机折叠工作流')
  await by('media-save').click()
  await by('media-preview').first().waitFor()
  const {items}=await invoke(7,'state')
  const {id}=items[0]
  assert.equal(items[0].count,3)
  await assert.rejects(invoke(7,'replay',{id,confirm:true}))
  await by('media-preview').first().click()
  await by('media-confirm').waitFor()
  assert.ok(child.isClosed())
  const replayed=app.waitForEvent('window')
  await by('media-confirm').click()
  const result=await replayed
  await result.waitForFunction(()=>document.querySelector('#ready')?.checked)
  assert.ok(await result.locator('details').evaluate(el=>el.open))
  await result.waitForFunction(()=>scrollY>1600&&Math.abs(document.scrollingElement.scrollHeight-innerHeight-scrollY)<3)
  await by('media-close').click()
  const preview=await invoke(7,'preview',{id})
  assert.doesNotMatch(JSON.stringify(preview),/private-|local-fixture/)
  fs.writeFileSync(source,doc+'<p>changed</p>')
  await assert.rejects(invoke(7,'replay',{id,token:preview.token,confirm:true}),/变化|不符/)
  await assert.rejects(invoke(7,'replay',{id,token:preview.token,confirm:true}),/确认|预览/)
  await by('media-remove').first().click()
  await by('media-delete').click()
  await by('media-preview').first().waitFor({state:'hidden'})
  console.log('PASS media 07 isolated local HTML clicks and scroll, explicit replay, stale page refusal and deletion')
 }finally{
  await app.evaluate(({dialog})=>{dialog.showOpenDialog=globalThis.mediaDialog;delete globalThis.mediaDialog})
 }
 await open(10)
 assert.ok(await app.evaluate(({app})=>app.commandLine.hasSwitch('use-fake-device-for-media-stream')),'only synthetic devices may be used')
 await by('media-text').fill('今天天气很好。我们一起整理今天的工作。')
 await by('media-say').click()
 await page.getByText('正在朗读',{exact:true}).waitFor()
 await by('media-interrupt').click()
 await page.getByText('已打断',{exact:true}).waitFor()
 await by('media-protect').click()
 await page.waitForFunction(()=>document.querySelector('[data-testid=media-protect]')?.getAttribute('aria-pressed')==='true')
 assert.equal((await invoke(10,'state')).protected,true)
 await by('media-protect').click()
 await page.waitForFunction(()=>document.querySelector('[data-testid=media-protect]')?.getAttribute('aria-pressed')==='false')
 await page.evaluate(()=>{
  window.getMediaForTest=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
  navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('blocked','NotAllowedError')}
 })
 await by('media-record').click()
 await by('media-error').filter({hasText:/拒绝|权限/}).waitFor()
 await page.evaluate(()=>{
  navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('missing','NotFoundError')}
 })
 await by('media-record').click()
 await by('media-error').filter({hasText:/设备|麦克风/}).waitFor()
 await page.evaluate(()=>{
  navigator.mediaDevices.getUserMedia=async options=>{
   const stream=await window.getMediaForTest(options)
   window.mediaTracks=stream.getTracks()
   return stream
  }
 })
 await by('media-record').click()
 await by('media-finish').waitFor()
 await by('media-level').waitFor()
 await page.waitForTimeout(1400)
 await by('media-finish').click()
 await by('media-wave').waitFor()
 assert.equal(await by('media-wave').locator('rect').count(),80)
 await page.screenshot({path:'build/polish-voice.png'})
 await by('media-play').click()
 await page.getByText('正在回放',{exact:true}).waitFor()
 assert.ok(await page.evaluate(()=>window.mediaTracks.length>0&&window.mediaTracks.every(t=>t.readyState==='ended')))
 await by('media-interrupt').click()
 await by('media-erase').click()
 await by('media-play').waitFor({state:'hidden'})
 assert.equal(await by('media-wave').count(),0)
 await by('media-record').click()
 await by('media-finish').waitFor()
 await open(17)
 await page.waitForFunction(()=>window.mediaTracks.every(t=>t.readyState==='ended'))
 await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=window.getMediaForTest;delete window.getMediaForTest;delete window.mediaTracks})
 console.log('PASS media 10 Windows offline synthesis, interruption, privacy toggle, denial, missing and synthetic devices, playback and teardown')
 let server
 try{
  let endpoint=process.env.PATTER_LOCAL_LLM
  if(!endpoint){
   server=http.createServer((req,res)=>{
    req.resume()
    res.end(JSON.stringify(req.url==='/v1/models'?{data:[{id:'fixture'}]}:{choices:[{message:{content:'5'}}]}))
   })
   await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
   endpoint='http://127.0.0.1:'+server.address().port
  }
  await by('media-preset').click()
  await by('media-endpoint').fill(endpoint)
  await by('media-probe').click()
  await by('media-choose').click()
  await by('media-prompt').fill('只输出 2 加 3 的结果。')
  await by('media-infer').click()
  await by('media-answer').waitFor({timeout:120000})
  await snap('inference')
  assert.match(await by('media-answer').innerText(),/5|五/)
  console.log('PASS media 17 '+(server?'protocol fixture':'offline model inference')+' returned the expected sum')
 }finally{server?.close()}
}
