'use strict'
const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
const {resolve}=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
async function run(){
 const folder=resolve(process.argv[2])
 const browser=await chromium.launch({headless:true,executablePath:process.env.PATTER_CHROMIUM||undefined})
 try{
  const page=await browser.newPage({viewport:{width:1440,height:940}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route(/^https?:/,r=>{errors.push(r.request().url());return r.abort()})
  await page.goto(pathToFileURL(resolve(folder,'index.html')).href)
  const checks=await page.evaluate(async()=>{
   let images=0,pairs=0
   const clips=[]
   for(const it of data){
    group.value=it.section
    selectGroup()
    view.value=it.label
    if(it.theme){theme.value=it.theme;scale.value=it.scale}
    render()
    if(it.video){
     player.muted=true
     await player.play()
     if(!player.videoWidth||!player.videoHeight)throw Error(it.file)
     clips.push([it.file,player.duration,player.videoWidth,player.videoHeight])
     player.pause()
    }else{
     await now.decode();images++
     if(it.prev){
      await old.decode();images++;pairs++
      if(old.naturalWidth!==now.naturalWidth||old.naturalHeight!==now.naturalHeight)throw Error(it.file)
      toggle.children[1].click()
      if(!old.style.clipPath.includes('50%'))throw Error('Comparison control')
     }
    }
   }
   return {images,pairs,clips}
  })
  assert.equal(checks.pairs,47)
  assert.equal(checks.clips.length,5)
  assert.ok(checks.clips.every(c=>c[1]>4))
  assert.deepEqual(errors,[])
  fs.writeFileSync(resolve(folder,'playback.json'),JSON.stringify(checks,null,2))
  console.log('PASS',checks)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
