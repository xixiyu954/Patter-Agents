'use strict'
// Exercise the real desktop gateway with only local fixtures. Use a throwaway
// app copy and an in-memory clipboard. No account import or external endpoint.
const {_electron}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),http=require('node:http')
const assert=require('node:assert/strict'),{createHash,randomBytes}=require('node:crypto')
const [evidence='build/clients-evidence',type='portable',scale='1']=process.argv.slice(2)
assert.ok(['portable','preview'].includes(type))
assert.ok(['1','1.25','1.5'].includes(scale))
const portable=type==='portable'
const base=path.resolve(portable?'build/portable/Patter-Preview':'build/Patter-Preview')
const out=path.resolve(evidence)
fs.mkdirSync(out,{recursive:true})
const dir=fs.mkdtempSync(path.resolve('build/clients-'))
const dest=name=>path.join(out,'clients-'+name+'-'+scale)
const name='分镜工作室',sites=['青松主站','白鹭备用']
const trials=[],errors=[],layout=[]
const keys=sites.map(()=>randomBytes(20).toString('hex'))
const log={type,scale,errors,layout,trials}
const server=http.createServer(async(req,res)=>{
 let data=''
 for await(const chunk of req)data+=chunk
 if(req.method!=='POST'||!/^\/[01]\/v1\/chat\/completions$/.test(req.url)){
  res.writeHead(404);res.end();return
 }
 const index=Number(req.url[1])
 let body
 try{body=JSON.parse(data)}catch{res.writeHead(400);res.end();return}
 const good=req.headers.authorization==='Bearer '+keys[index]&&!req.headers['x-api-key']
 trials.push({site:sites[index],validAuth:good,expectedInput:body.messages?.[0]?.content==='local-check-'+trials.length})
 if(!good){res.writeHead(401);res.end();return}
 if(!index){
  res.writeHead(429,{'Content-Type':'application/json','Retry-After':'90'})
  return res.end('{"error":{"message":"synthetic-provider-diagnostic"}}')
 }
 res.writeHead(200,{'Content-Type':'application/json'})
 res.end(JSON.stringify({choices:[{message:{role:'assistant',content:'已核对样片。'},finish_reason:'stop'}],usage:{prompt_tokens:120,completion_tokens:36}}))
})
async function main(){
 fs.cpSync(base,dir,{recursive:true,filter:f=>!['Preview-Data','patter-data.json'].includes(path.basename(f))})
 if(portable)log.sha256=createHash('sha256').update(fs.readFileSync(path.join(dir,'resources/app.asar'))).digest('hex')
 await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve)})
 const origin='http://127.0.0.1:'+server.address().port
 const app=await _electron.launch({executablePath:path.join(dir,portable?'Patter-Studio.exe':'Patter-Preview.exe'),args:scale==='1'?[]:['--force-device-scale-factor='+scale],timeout:95000})
 let page
 try{
  const info=await app.evaluate(({app,ipcMain,clipboard})=>{
   const box=globalThis.__qaClients={calls:[],text:'',copies:0}
   for(const action of ['chat:send','ecosystem:fleetLaunch']){
    const name='patter:'+action
    if(!ipcMain._invokeHandlers.has(name))throw Error('Missing '+name)
    ipcMain._invokeHandlers.set(name,()=>{box.calls.push(action);throw Error('Unexpected execution')})
   }
   const replace={writeText:value=>{box.text=value;box.copies++},readText:()=>box.text,clear:()=>{box.text=''}}
   for(const [name,fn] of Object.entries(replace)){
    clipboard[name]=fn
    if(clipboard[name]!==fn)throw Error('Unable to isolate clipboard')
   }
   return {version:app.getVersion(),profile:app.getPath('userData')}
  })
  assert.equal(info.profile,path.join(dir,'Preview-Data'))
  log.version=info.version
  page=await app.firstWindow({timeout:70000})
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(16000)
  const tx=id=>page.getByTestId('tx-'+id),click=id=>tx(id).click(),field=id=>tx('client-'+id)
  const resize=async(w,h)=>{
   await app.evaluate(({BrowserWindow},[w,h])=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(w,h);win.show()},[w,h])
   await page.evaluate(()=>document.fonts.ready)
   await page.waitForTimeout(320)
  }
  const ready=()=>page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:75000})
  const status=async()=>page.evaluate(async()=>{
   const r=await window.patter.studioDesk({domain:'live',round:28,action:'state'})
   if(!r.ok)throw Error(r.error)
   return r.data.gateway
  })
  const snap=async(stage)=>{
   await page.mouse.move(4,5);await page.waitForTimeout(340)
   const metrics=await page.evaluate(()=>{
    const rows=[...document.querySelectorAll('.tx-wrap,.tx-bar,.tx-split,.tx-list,.tx-details,.tx-frame,.tx-dialog,.tx-panel,.br-rail,[data-testid="tx-client-row"],[data-testid="tx-client-request"]')]
    const bad=rows.filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>[el.tagName,el.className,el.scrollWidth,el.clientWidth])
    const controls=[...document.querySelectorAll('dialog[open] button,dialog[open] input,dialog[open] select')].filter(el=>el.getClientRects().length)
    for(const el of controls){
     const r=el.getBoundingClientRect()
     if(r.left<0||r.right>innerWidth+1)bad.push([el.dataset.testid||el.tagName,r.x,r.width])
    }
    return {width:innerWidth,height:innerHeight,scale:devicePixelRatio,bad}
   })
   layout.push({stage,...metrics})
   const rendered=await page.locator('body').innerText()
   assert.ok(keys.every(k=>!rendered.includes(k)))
   assert.ok(!rendered.includes('synthetic-provider-diagnostic')&&!rendered.includes('local-check-'))
   await page.screenshot({path:dest(stage)+'.png'})
   assert.deepEqual(metrics.bad,[],stage+' overflow')
  }
  await ready();await resize(1440,900)
  const ids=await page.evaluate(async({origin,sites,keys})=>{
   const ids=[]
   for(let i=0;i<sites.length;i++){
    const site=await window.patter.sites.add({name:sites[i],baseUrl:origin+'/'+i,panelKind:'generic-openai'})
    const key=await window.patter.keys.add({siteId:site.id,apiKey:keys[i],label:'验证专线 '+(i+1),groupId:null})
    ids.push({siteId:site.id,keyId:key.id})
   }
   return ids
  },{origin,sites,keys})
  await page.reload();await ready()
  await page.getByTestId('studio-cabin').click()
  await tx('search').fill(sites[0])
  await tx('route').first().click()
  await click('launch');await click('confirm')
  await tx('endpoint').waitFor()
  const gw=await status()
  assert.equal(gw.siteId,ids[0].siteId)
  assert.match(gw.url,/^http:\/\/127\.0\.0\.1:\d+\/v1$/)
  await snap('gateway')
  await click('clients');await click('client-new')
  const values={name,daily:2,rpm:5,concurrency:1,dailyTokens:5000}
  for(const [k,v] of Object.entries(values))await field(k).fill(String(v))
  const spare=field('fallback').locator('option').filter({hasText:sites[1]}).first()
  await field('fallback').selectOption(await spare.getAttribute('value'))
  await snap('form')
  await click('client-save')
  const row=field('row').filter({hasText:name})
  await row.waitFor()
  const saved=(await status()).clients.find(c=>c.name===name)
  for(const [k,v] of Object.entries(values))assert.equal(saved[k],v,k)
  assert.equal(saved.fallback.siteId,ids[1].siteId)
  await row.getByTestId('tx-client-copy').click()
  await page.locator('.gc-note').filter({hasText:'已复制'}).waitFor()
  const reports=[]
  for(let i=0;i<3;i++){
   // Make requests from the test harness. Never expose the client key to the renderer.
   reports.push(await app.evaluate(async({clipboard},{url,model,i})=>{
    const token=globalThis.__qaClients.text
    if(!token||token!==clipboard.readText())throw Error('Missing in-memory credential')
    const res=await fetch(url+'/chat/completions',{
     method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},redirect:'error',
     body:JSON.stringify({model,stream:false,messages:[{role:'user',content:'local-check-'+i}]}),
     signal:AbortSignal.timeout(20000)
    })
    const text=await res.text()
    return {id:res.headers.get('x-patter-request-id'),code:res.status,isolated:!text.includes(token)&&!text.includes('synthetic-provider-diagnostic')}
   },{url:gw.url,model:gw.model,i}))
  }
  assert.deepEqual(reports.map(r=>r.code),[429,200,429])
  assert.ok(reports.every(r=>r.id&&r.isolated))
  assert.deepEqual(trials,sites.map(site=>({site,validAuth:true,expectedInput:true})))
  const final=await status(),client=final.clients.find(c=>c.id===saved.id)
  assert.equal(client.today,2);assert.equal(client.tokens,156)
  assert.ok(keys.every(k=>!JSON.stringify(final).includes(k)))
  const records=reports.map(r=>final.requests.find(req=>req.id===r.id))
  assert.deepEqual(records.map(r=>r.reason),['upstream','ok','daily'])
  assert.deepEqual(records.slice(0,2).map(r=>r.siteId),[ids[0].siteId,ids[1].siteId])
  log.usage={today:client.today,tokens:client.tokens}
  log.requests=records.map(({code,reason,tokens,backup})=>({code,reason,tokens,backup}))
  await page.getByRole('button',{name:'刷新用量'}).click()
  await row.filter({hasText:'156'}).waitFor()
  await click('client-new')
  await field('name').fill('资产整理')
  await click('client-save')
  const second=field('row').filter({hasText:'资产整理'})
  await second.waitFor()
  assert.match(await second.innerText(),/今日 0 \/ 100/)
  await snap('limits')
  await click('client-logs')
  await field('request').nth(2).waitFor()
  assert.equal(await field('request').count(),3)
  await field('request').filter({hasText:'已返回'}).click()
  await page.locator('.gc-detail').filter({hasText:reports[1].id}).waitFor()
  await snap('ledger')
  await field('search').fill(reports[0].id)
  assert.equal(await field('request').count(),1)
  assert.match(await field('request').innerText(),/上游拒绝/)
  await field('search').fill('')
  await resize(1024,660)
  await snap('ledger-compact')
  await page.keyboard.press('Escape')
  await tx('clients').waitFor()
  await snap('gateway-compact')
  await click('clients');await row.waitFor()
  await snap('limits-compact')
  await page.keyboard.press('Escape')
  await click('theme')
  await page.locator('.tx-shell.night').waitFor()
  await page.emulateMedia({reducedMotion:'reduce'})
  await click('clients')
  await row.waitFor()
  await snap('limits-night')
  await click('client-logs')
  await field('request').filter({hasText:'今日次数已满'}).click()
  await snap('ledger-night')
  log.idleAnimations=await page.locator('dialog[open]').evaluate(el=>el.getAnimations({subtree:true}).map(a=>a.animationName||a.transitionProperty||'other'))
  assert.deepEqual(log.idleAnimations,[])
  await click('client-keys')
  await row.getByTestId('tx-client-edit').click()
  await field('daily').fill('6')
  await snap('edit-compact')
  await click('client-save');await row.waitFor()
  const edited=(await status()).clients.find(c=>c.id===saved.id)
  assert.equal(edited.daily,6);assert.equal(edited.today,2)
  await row.getByTestId('tx-client-rotate').click()
  await click('client-confirm')
  await page.locator('.gc-note').filter({hasText:'已轮换'}).waitFor()
  assert.ok(await app.evaluate(()=>!globalThis.__qaClients.text))
  await row.getByTestId('tx-client-copy').click()
  await page.locator('.gc-note').filter({hasText:'已复制'}).waitFor()
  assert.equal((await status()).clients.find(c=>c.id===saved.id).today,2)
  await row.getByTestId('tx-client-revoke').click()
  await click('client-confirm')
  await row.waitFor({state:'hidden'})
  assert.equal((await status()).clients.length,1)
  await page.keyboard.press('Escape')
  await click('stop');await click('confirm');await tx('launch').waitFor()
  assert.equal((await status()).running,false)
  const state=await app.evaluate(()=>({calls:globalThis.__qaClients.calls,copies:globalThis.__qaClients.copies,empty:globalThis.__qaClients.text===''}))
  assert.deepEqual(state,{calls:[],copies:2,empty:true})
  assert.deepEqual(errors,[])
  log.pass=true;console.log('PASS',JSON.stringify({version:log.version,scale,usage:log.usage,requests:log.requests,views:layout.length}))
 }catch(err){
  if(page)await page.screenshot({path:dest('failure')+'.png'}).catch(()=>{})
  throw err
 }finally{
  await app.evaluate(({app})=>app.exit(0)).catch(()=>{})
  await app.close().catch(()=>{})
 }
}
main().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>{
 server.closeAllConnections();server.close()
 fs.writeFileSync(dest('run')+'.json',JSON.stringify(log,null,2))
})
