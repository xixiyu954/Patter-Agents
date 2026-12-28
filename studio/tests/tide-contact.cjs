'use strict'
// Offline comparison. No Electron, profile, account or network access.
// node tests/tide-contact.cjs <ffmpeg> <report directory>
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync,spawn}=require('node:child_process')
const {createHash}=require('node:crypto')
const {detector,pane,skyCrop}=require('../src/condensation.js')
const {atlasSize,cellAt}=require('../src/scene.cjs')
const {railWidth,railSlim}=require('../src/tokens.json').common
const [ffmpeg,output]=process.argv.slice(2)
const asset=name=>path.resolve(__dirname,'../src/art/scenes',name)
const movie=asset('shore.mp4'),atlas=asset('foam.jpg')
const {width:tw,height:th,fps,columns,rows}=atlasSize
const count=columns*rows,stride=60/fps,round=x=>Math.round(x*1000)/1000
assert.equal(count,144);assert.equal(stride,5);assert.equal(tw*24,3840);assert.equal(th*24,2160)
fs.mkdirSync(output,{recursive:true})
const bytes=execFileSync(ffmpeg,['-v','error','-i',atlas,'-pix_fmt','rgba','-f','rawvideo','-'],{maxBuffer:10000000,windowsHide:true})
assert.equal(bytes.length,tw*th*count*4)
const cells=Array.from({length:count},(_,cell)=>{
 const data=Buffer.alloc(tw*th*4)
 for(let i=0;i<th;i++){
  const start=4*tw*((Math.floor(cell/columns)*th+i)*columns+cell%columns)
  bytes.copy(data,i*tw*4,start,start+tw*4)
 }
 return {width:tw,height:th,data}
})
function replay(w,h,folded){
 const edge=parseInt(folded?railSlim:railWidth),scale=Math.max(w/3840,h/2160)
 const viewport=[w,h,10,10,edge-12,h-20,edge]
 const crop=skyCrop(viewport,[tw,th]),watch=detector(atlasSize),events=[]
 let seed=311,maxTrace=0,maxWater=0
 const stage=pane(edge-12,h-20,()=>((seed=seed*16807%2147483647)/2147483647),true)
 const srcX=Math.floor(1920+(edge-w/2)/scale)
 assert.equal(Math.floor(crop.edge*3840),srcX)
 for(let f=0;f<count*stride;f++){
  const cell=cellAt(f/60)
  assert.equal(cell,Math.floor(f/stride))
  const hit=watch(cells[cell],crop,cell)
  if(hit){
   const [v,power]=hit,y=10+v*(h-20),srcY=Math.round(1080+(y-h/2)/scale)
   const tx=Math.floor(srcX/24),ty=Math.floor(srcY/24),i=4*(ty*tw+tx)
   assert.ok(y>10&&y<h-10)
   assert.ok(Math.abs(ty*24+12-srcY)<=1)
   stage.splash(v,power)
   assert.ok(stage.water.some(a=>a.pin>0&&!a.vy&&Math.abs(a.y-v*(h-20))<1))
   events.push({cell,frame:f,sec:round(f/60),y:round(y),srcY,power:round(power),tileRGB:[...cells[cell].data.subarray(i,i+3)]})
  }
  stage.step(1/60)
  maxTrace=Math.max(maxTrace,stage.trace.length);maxWater=Math.max(maxWater,stage.water.length)
 }
 const stats=stage.stats()
 assert.equal(stats.breakers,events.length)
 assert.ok(stats.joins&&stats.slips&&stats.shed&&maxTrace)
 assert.ok(maxTrace<=240&&maxWater<=89)
 const delta=events.slice(1).map((e,j)=>(e.frame-events[j].frame)/60)
 return {w,h,folded,css:w<=1160&&!folded?'hypothetical expanded, CSS auto-folds here':'active',
  edge,srcX,stats,maxTrace,maxWater,intervalSec:[round(Math.min(...delta)),round(Math.max(...delta))],events}
}
const runs=[[1024,720],[1440,900],[3840,2160],[3440,1440]].flatMap(([w,h])=>[true,false].map(f=>replay(w,h,f)))
// Read an unscaled left strip from the actual encoded source. This includes
// every projected contact, with a complete 24x24 texel on both sides.
const sw=Math.ceil((Math.max(...runs.map(r=>r.srcX))+60)/24)*24
const raw=Buffer.alloc(sw*2160*3)
function rgb(x,y){
 let r=0,g=0,b=0
 for(let j=y;j<y+24;j++)for(let i=x;i<x+24;i++){
  const k=3*(j*sw+i);r+=raw[k];g+=raw[k+1];b+=raw[k+2]
 }
 return [r,g,b].map(n=>Math.round(n/576))
}
const brightness=([r,g,b])=>.2126*r+.7152*g+.0722*b
const average=values=>round(values.reduce((s,n)=>s+n,0)/values.length)
const panels=Buffer.alloc(112*4*112*runs.length*3)
for(const run of runs)run.stripCell=run.events.find(e=>e.power>.5&&e.cell>1&&e.cell<count-2&&e.srcY>60&&e.srcY<2100)?.cell
function compare(cell){
 runs.forEach((run,row)=>{
  const x=run.srcX
  for(const hit of run.events){
   const y=hit.srcY
   if(cell===hit.cell-1)hit.beforeRGB=rgb(x-12,y-12)
   if(cell===(hit.cell+1)%count)hit.afterRGB=rgb(x-12,y-12)
   if(cell===hit.cell){
    hit.edgeRGB=rgb(x-12,y-12)
    hit.edgeLumaRise=round(brightness(hit.edgeRGB)-brightness(hit.beforeRGB))
    hit.srcRGB=rgb(Math.floor(x/24)*24,y-12)
    hit.error=round(hit.srcRGB.reduce((n,v,k)=>n+Math.abs(v-hit.tileRGB[k]),0)/3)
   }
   if(hit.cell===run.stripCell&&cell>=hit.cell-1&&cell<=hit.cell+2){
    const col=cell-hit.cell+1
    for(let j=0;j<112;j++){
     const start=3*((y-56+j)*sw+x-56)
     raw.copy(panels,3*((row*112+j)*448+112*col),start,start+336)
    }
   }
  }
 })
}
async function main(){
 const child=spawn(ffmpeg,['-nostdin','-v','error','-threads','4','-filter_threads','1','-i',movie,
  '-vf','select=not(mod(n\\,5)),crop='+sw+':2160:0:0','-fps_mode','passthrough','-pix_fmt','rgb24','-f','rawvideo','-'],
  {windowsHide:true,stdio:['ignore','pipe','inherit']})
 const status=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)})
 let used=0,frames=0
 for await(const chunk of child.stdout){
  let i=0
  while(i<chunk.length){
   const len=chunk.copy(raw,used,i)
   used+=len;i+=len
   if(used===raw.length){compare(frames++);used=0}
  }
 }
 assert.equal(await status,0);assert.equal(used,0);assert.equal(frames,count)
 execFileSync(ffmpeg,['-v','error','-y','-pix_fmt','rgb24','-video_size','448x'+runs.length*112,'-f','rawvideo','-i','-','-frames:v','1',path.join(output,'contact.png')],{input:panels,windowsHide:true})
 const digest=createHash('sha256')
 for await(const chunk of fs.createReadStream(movie))digest.update(chunk)
 for(const run of runs){
  const events=run.events
  run.meanAtlasError=average(events.map(e=>e.error))
  run.meanEdgeLumaRise=average(events.map(e=>e.edgeLumaRise))
  run.risingAtEdge=events.filter(e=>e.edgeLumaRise>0).length
 }
 const active=runs.filter(r=>r.css==='active').flatMap(r=>r.events)
 const report={mode:'Offline. One cycle, CSS geometry, seeded physics at 60 Hz, no pointer events.',
  measurement:'edgeRGB averages a 24x24 source patch centered on the CSS edge. beforeRGB / afterRGB use the same patch 5 frames earlier / later. srcRGB averages the source area covered by one atlas pixel. RGB error is mean absolute channel difference on a 0-255 scale.',
  activeLayouts:{count:runs.filter(r=>r.css==='active').length,contacts:active.length,risingAtEdge:active.filter(e=>e.edgeLumaRise>0).length,
   meanAtlasError:average(active.map(e=>e.error)),meanEdgeLumaRise:average(active.map(e=>e.edgeLumaRise))},
  sheet:'Each row matches one run, centered on (srcX, srcY) for stripCell. Left to right: -5, 0, +5 and +10 source frames.',
  filmSha256:digest.digest('hex'),atlasSha256:createHash('sha256').update(fs.readFileSync(atlas)).digest('hex'),atlasSize,frames,runs}
 fs.writeFileSync(path.join(output,'contact.json'),JSON.stringify(report,null,2))
 for(const r of runs){
  console.log(r.w,r.edge,r.stats.breakers,r.stats.slips,r.intervalSec,'mean RGB error',r.meanAtlasError,'edge luma rose',r.risingAtEdge)
  assert.ok(r.meanAtlasError<10,'large discrepancy between optical atlas and decoded movie')
  assert.equal(r.risingAtEdge,r.events.length,'impact without visible brightening at glass edge')
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})
