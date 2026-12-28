'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {pane,skyCrop,mirrorUV,detector}=require('../src/condensation.js')
const {materialLevel,shouldPlay,cellAt}=require('../src/scene.cjs')
const {insertion,locate,preview}=require('../src/attachments.cjs')
test('beads stick, merge, release, drain and remain bounded on the narrow pane',()=>{
 let seed=772
 const random=()=>((seed=seed*16807%2147483647)/2147483647)
 const stage=pane(200,880,random)
 for(let i=0;i<3600;i++){
  if(i%100===0)stage.touch(145,70)
  stage.step(1/32)
  const {count,trails}=stage.stats()
  assert.ok(count<=89&&trails<=240)
  assert.ok(stage.water.every(d=>Number.isFinite(d.r+d.x+d.y)&&d.r>0))
 }
 assert.ok(stage.stats().joins>20&&stage.stats().slips>5)
 assert.ok(stage.trace.every(s=>s.life<=1.35&&s.life>0))
})
test('the fixed film scene honors lightweight hardware and playback gates',()=>{
 assert.equal(require('../src/scene.cjs').current(),'./assets/shore.jpg')
 assert.equal(require('../src/scene.cjs').movie,'./assets/shore.mp4')
 assert.deepEqual(require('../src/scene.cjs').atlasSize,{width:160,height:90,columns:12,rows:12,fps:12})
 for(let i=0;i<720;i++)assert.equal(cellAt(i/60),Math.floor(i/5))
 assert.equal(cellAt(12),0)
 assert.equal(cellAt(12.25),3)
 assert.equal(cellAt(NaN),0)
 assert.equal(cellAt(-1),0)
 assert.equal(shouldPlay({active:true,focus:true,hidden:false,reduce:false,forced:false,appReduce:false,optics:'full'}),true)
 assert.equal(shouldPlay({active:true,focus:false,hidden:false,reduce:false,forced:false,appReduce:false,optics:'full'}),false)
 assert.equal(shouldPlay({active:true,focus:true,hidden:false,reduce:true,forced:false,appReduce:false,optics:'full'}),false)
 const gpu={cores:8,memory:8,canFilter:true}
 assert.equal(materialLevel(gpu),'full')
 for(const change of [{cores:4},{memory:2},{canFilter:false},{saveData:true}])assert.equal(materialLevel({...gpu,...change}),'light')
})
test('only explicit UTF-8 excerpts are accepted, original draft survives removal',async()=>{
 const file=(name,text)=>({name,size:Buffer.from(text).length,arrayBuffer:async()=>Buffer.from(text)})
 for(const f of [file('run.exe','a'),file('token.env','x'),file('.env.json','token'),file('no.txt','\x00'),file('bad.csv',[255,254]),file('big.md','a'.repeat(98305))])await assert.rejects(()=>preview(f))
 const info=await preview(file('brief.md','新任务'))
 const original='ab cd'
 const {block,next}=insertion(original,info,2)
 const typed='前'+next+'后',i=locate(typed,block)
 assert.equal(i,3)
 assert.equal(typed.slice(0,i)+typed.slice(i+block.length),'前'+original+'后')
 assert.equal(locate(typed+block,block),-1)
 assert.equal(locate(typed.replace('新任务','编辑'),block),-1)
})

test('impact spreads then releases into a curved track and sheds small drops',()=>{
 let seed=8833
 const stage=pane(196,880,()=>((seed=seed*16807%2147483647)/2147483647))
 stage.water.length=0
 stage.touch(153,130)
 const first=stage.water[0]
 assert.ok(first.lift===1&&first.pulse<0&&!first.vy)
 let rebound=false
 for(let i=0;i<7;i++){
  stage.step(1/32)
  if(first.pulse>0)rebound=true
 }
 assert.ok(rebound,'the impact must rebound before the lift dissipates')
 assert.ok(first.lift<.25)
 for(let i=0;i<60;i++)stage.step(1/32)
 const {joins,slips,shed}=stage.stats()
 assert.ok(joins&&slips&&shed)
 assert.ok(stage.trace.some(t=>Math.abs(t.x-t.u)>.1))
 assert.ok(stage.trace.some(t=>t.life<.5))
 assert.ok(stage.water.some(v=>!v.vy&&v.r<2))
})
test('sky projection matches the fixed, centered cover crop on both window axes',()=>{
 const src=[1672,941]
 const normal=skyCrop([1440,900,10,10,196,880],src)
 const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} differs from ${b}`)
 close(normal.u,.5-(720-10)*941/(900*1672))
 close(normal.v,10/900)
 close(normal.du,196*941/(900*1672))
 close(normal.dv,880/900)
 const narrow=skyCrop([1030,900,10,10,196,880],src)
 assert.ok(narrow.u>normal.u)
 close(narrow.du,normal.du)
 const wide=skyCrop([2200,900,10,10,196,880],src)
 close(wide.u,10/2200)
 close(wide.v,.5-(450-10)*1672/(2200*941))
 close(wide.dv,880*1672/(2200*941))
})
test('rays turn back at both sky edges instead of stretching border texels',()=>{
 for(const d of [.01,.125,.27,.42]){
  assert.ok(Math.abs(mirrorUV(-d)-d)<1e-8)
  assert.ok(Math.abs(mirrorUV(1+d)-(1-d))<1e-8)
 }
 assert.equal(mirrorUV(1),1)
 assert.equal(mirrorUV(0),0)
})
test('lens reverses both sky axes, respects the text mask and clears dried pixels',()=>{
 let img
 const ctx={canvas:{},createImageData:(width,height)=>({data:new Uint8ClampedArray(width*height*4)}),putImageData:i=>{img=i.data}}
 const {surface}=require('../src/condensation.js')
 const view=surface(ctx,80,64,1)
 const sky={width:64,height:64,data:new Uint8ClampedArray(64*64*4)}
 for(let i=0;i<64*64;i++){
  sky.data[4*i]=(i%64)*4
  sky.data[4*i+1]=Math.floor(i/64)*4
 }
 const stage={trace:[],water:[{x:40.5,y:32.5,r:13,flat:1,vx:0,vy:0,bend:0,tilt:0,pulse:0,lift:0}]}
 const sample=(x,y,c)=>img[4*(80*y+x)+c]
 view.draw(stage,sky,false)
 assert.ok(sample(37,32,0)>sample(43,32,0))
 assert.ok(sample(40,29,1)>sample(40,35,1))
 assert.ok(sample(40,32,3)>0)
 // A normal ray should hit the scenery directly behind the droplet.
 const centre=sample(40,32,0)
 view.draw(stage,sky,false,skyCrop([1440,900,10,10,196,880],[1672,941]))
 assert.ok(sample(40,32,0)<centre*.4)
 assert.ok(sample(47,32,0)>sample(43,32,0),'the off-axis ray reflects back into the sky')
 view.protect([[37,28,43,39]])
 view.draw(stage,sky,false)
 assert.equal(sample(40,32,3),0)
 assert.ok(sample(49,32,3)>0)
 stage.water.length=0
 view.draw(stage,sky,false)
 assert.equal(sample(49,32,3),0)
})
test('a stationary drop inherits the moving contact line when it absorbs a runner',()=>{
 const stage=pane(196,880,()=>.5)
 stage.water.length=2
 const [a,b]=stage.water
 Object.assign(a,{x:145,y:201,r:2,grip:0})
 Object.assign(b,{x:145,y:200,r:6,grip:.88,turn:28,vy:104})
 stage.step(1/32)
 assert.equal(stage.water.length,1)
 assert.equal(a.grip,.88)
 for(let i=0;i<17;i++)stage.step(1/32)
 assert.ok(a.y>228)
})

test('only advancing foam at the rail boundary makes spray, including at the loop seam',()=>{
 const image={width:144,height:90,data:new Uint8ClampedArray(144*90*4)}
 const crop={u:0,v:0,du:.25,dv:1}
 const watch=detector()
 assert.equal(watch(image,crop,142),null)
 const band=x=>{for(let y=33;y<41;y++)image.data.fill(255,(y*144+x-2)*4,(y*144+x+3)*4)}
 band(80)
 assert.equal(watch(image,crop,143),null)
 band(36)
 const [y,power]=watch(image,crop,0)
 assert.ok(y>.35&&y<.47&&power>.5)
 assert.equal(watch(image,crop,0),null)
 assert.equal(watch(image,crop,1),null)
 const seek=detector()
 image.data.fill(0)
 assert.equal(seek(image,crop,20),null)
 band(36)
 assert.equal(seek(image,crop,34),null)
})
test('non-visible, forced-color, slow and reduced sessions never start the ocean player',()=>{
 const live={focus:true,active:true,optics:'full'}
 for(const flag of [{hidden:true},{forced:true},{appReduce:true},{active:false},{optics:'light'}]){
  assert.equal(shouldPlay({...live,...flag}),false)
 }
})
