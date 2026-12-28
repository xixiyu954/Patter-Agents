'use strict'
// Runs in a fresh, offline browser context. Only silent solid-color test frames.
const fs=require('node:fs'), assert=require('node:assert/strict')
const {chromium}=require('playwright'),esbuild=require('esbuild')
const read=f=>fs.readFileSync(f,'utf8')
async function test(){
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
 const page=await browser.newPage({viewport:{width:1024,height:730},acceptDownloads:true})
 page.setDefaultTimeout(4500)
 const external=[],errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.warn(e.message)})
 await page.route('**/*',route=>{
   if(route.request().url()!=='https://video.invalid/')external.push(route.request().url())
   return route.fulfill({contentType:'text/html',body:'<div class="p6-shell"><main class="ps"><section class="live-pane"></section></main></div>'})
 })
 await page.goto('https://video.invalid')
 await page.addStyleTag({content:[read('src/studio.css'),read('src/live.css'),read('src/video-compare.css'),'.p6-shell .ps{display:block;padding:16px}.live-pane{max-width:790px;margin:auto}'].join('\n')})
 const prefix='runtime/out/renderer-v55/assets/'
 const loader=read(prefix+'rolldown-runtime-C78Zp_UF.js').split('export {')[0]
 const react=read(prefix+'index-CugCbnOX.js').split('\n').slice(2,11394).join('\n')
 const bundle=esbuild.buildSync({entryPoints:['src/video-compare.jsx'],bundle:true,write:false,format:'iife',globalName:'moduleView'}).outputFiles[0].text
 await page.addScriptTag({content:loader+react+'\n'+bundle})
 await page.evaluate(()=>{
   const policy=document.createElement('meta')
   policy.httpEquiv='Content-Security-Policy'
   policy.content="default-src 'self'; media-src 'self' blob:; style-src 'unsafe-inline'"
   document.head.appendChild(policy)
   const React=require_react(),root=require_client().createRoot(document.querySelector('.live-pane'))
   root.render(React.createElement(moduleView(React)))
   window.links=new Set()
   const create=URL.createObjectURL.bind(URL),remove=URL.revokeObjectURL.bind(URL)
   URL.createObjectURL=b=>{const u=create(b);links.add(u);return u}
   URL.revokeObjectURL=u=>{links.delete(u);remove(u)}
 })
 const get=id=>page.getByTestId('video-'+id)
 await get('mode').click()
 await page.evaluate(async()=>{
  const make=async(color,name)=>{
   const canvas=document.createElement('canvas');canvas.width=352;canvas.height=198
   const ctx=canvas.getContext('2d'),stream=canvas.captureStream(16),rec=new MediaRecorder(stream,{mimeType:'video/webm'})
   const data=[];rec.ondataavailable=e=>data.push(e.data)
   const done=new Promise(r=>rec.onstop=r)
   rec.start()
   ctx.fillStyle=color
   for(let i=0;i<24;i++){ctx.fillRect(0,0,352,198);await new Promise(r=>setTimeout(r,75))}
   rec.stop();await done
   stream.getTracks().forEach(t=>t.stop())
   return new File(data,name,{type:'video/webm'})
  }
  const pair=await Promise.all([make('#336666','first.webm'),make('#226688','second.webm')])
  const dt=new DataTransfer()
  pair.forEach(f=>dt.items.add(f))
  const input=document.querySelector('input[type=file]')
  input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))
 })
 const play=get('play')
 await play.waitFor()
 const states=()=>page.evaluate(()=>[...document.querySelectorAll('video')].map(v=>[v.duration,v.currentTime,v.paused,v.readyState,v.error?.message]))
 try{
  assert.doesNotMatch(await page.locator('body').innerText(),/first\.webm|second\.webm/)
  if(process.argv.includes('--preview'))console.log('preview:'+(await page.screenshot()).toString('base64'))
  await play.click()
  await page.waitForFunction(()=>[...document.querySelectorAll('video')].every(v=>!v.paused&&v.currentTime>.2))
  await play.click()
  const [a,b]=await states()
  assert.ok(a[2]&&b[2]&&Math.abs(a[1]-b[1])<.25)
  // Pausing between timeupdate events must not leave the next seek at an old frame.
  const atPause=Number(await page.getByRole('slider',{name:'同步进度'}).inputValue())
  assert.ok(a[1]>.2&&Math.abs(atPause-a[1])<.02,`Paused video at ${a[1]}s, slider at ${atPause}s`)
  assert.equal(await get('reveal').isDisabled(),true)
  for(let i=0;i<3;i++)for(let j=0;j<2;j++)await get('score-'+i+'-'+j).selectOption(String(3+j))
  await get('reveal').click()
  assert.match(await page.locator('body').innerText(),/first\.webm/)
  const [download]=await Promise.all([page.waitForEvent('download'),get('export').click()])
  const json=JSON.parse(read(await download.path()))
  assert.equal(json.评分[0].差值,-1)
  await download.delete()
  await get('reset').click()
  await page.getByRole('button',{name:'确认清空'}).click()
  await page.waitForFunction(()=>links.size<2)
  assert.deepEqual(external,[])
  assert.deepEqual(errors,[])
  console.log('Video blind playback, synchronized pause, score lock, JSON export and cleanup passed.')
 }catch(e){console.error(await states(),await page.locator('body').innerText());throw e}
 }finally{await browser.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1})
