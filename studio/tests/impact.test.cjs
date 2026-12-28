'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {detector,pane,skyCrop,surface}=require('../src/condensation.js')
const grid={width:160,height:90,columns:12,rows:12,fps:12}
const random=seed=>()=>((seed=seed*16807%2147483647)/2147483647)
const blank=()=>({width:160,height:90,data:new Uint8ClampedArray(160*90*4)})
function foam(x,y,w=1,h=5,color=[244,248,249,255]){
 const image=blank()
 for(let j=y;j<y+h;j++)for(let k=x;k<x+w;k++)image.data.set(color,(j*image.width+k)*4)
 return image
}

test('a movie-driven pane holds residual moisture without inventing an opening storm',()=>{
 const stage=pane(196,880,random(513),true)
 for(let i=0;i<60*8;i++)stage.step(1/60)
 assert.equal(stage.stats().breakers,0)
 assert.equal(stage.stats().slips,0)
 assert.equal(stage.stats().trails,0)
 assert.ok(stage.water.length>0&&stage.water.every(a=>a.r<3.5))
})

test('a fine crest lands on the actual glass edge at both cover crops',()=>{
 for(const rect of [[1152,900,10,10,196,880],[2240,900,10,10,196,880],[1440,900,10,10,54,880]]){
  const crop=skyCrop(rect,[3840,2160]),watch=detector(grid)
  const x=Math.floor((crop.u+crop.du)*160)
  const y=Math.floor((crop.v+crop.dv*.68)*90)
  assert.equal(watch(foam(x+2,y,3),crop,142),null)
  assert.equal(watch(foam(x+1,y,3),crop,143),null,'no spray while foam is still outside the glass')
  const hit=watch(foam(x,y),crop,0)
  assert.ok(hit&&hit[1]>.2,'a single atlas column represents a visible 24px crest')
  assert.ok(Math.abs(hit[0]-((y+2.5)/90-crop.v)/crop.dv)<.04)
  assert.equal(watch(foam(x,y),crop,0),null)
  assert.equal(watch(foam(x,y),crop,1),null)
 }
})

test('blue glints, receding foam, and jumps in media time cannot trigger a breaker',()=>{
 const crop={u:0,v:0,du:.25,dv:1}
 const watch=detector(grid)
 assert.equal(watch(blank(),crop,0),null)
 assert.equal(watch(foam(38,50,6,8,[123,229,254,255]),crop,1),null)
 assert.equal(watch(blank(),crop,10),null)
 assert.equal(watch(foam(36,43,4,8),crop,11),null)
 assert.equal(watch(foam(40,43,4,8),crop,12),null)
 assert.equal(watch(foam(40,20,4,8),crop,82),null)
})

test('spray travels inwards, pins, then leaves a curved wet track and shed beads',()=>{
 const stage=pane(196,880,random(2261),true)
 stage.water.length=0
 stage.splash(.26,.84)
 const first=stage.water[0],start=first.x
 assert.ok(start>=184&&Math.abs(first.y-.26*880)<2)
 for(let i=0;i<6;i++)stage.step(1/60)
 assert.ok(first.x<start-4&&first.vy===0)
 for(let i=0;i<130;i++)stage.step(1/60)
 assert.ok(stage.stats().slips&&stage.stats().shed&&stage.stats().breakers===1)
 assert.ok(stage.trace.some(t=>t.life<.8&&t.u!==t.x))
 assert.ok(stage.water.some(a=>a.r<2&&!a.vy))
})

test('a folded rail limits spray density and clips jets at the top and bottom of the glass',()=>{
 const stage=pane(52,680,random(871),true)
 for(let i=0;i<1200;i++){
  if(i%40===0)stage.splash((i%120)/120,.8)
  stage.step(1/60)
  assert.ok(stage.water.length<=30)
  assert.ok(stage.water.every(a=>a.x>=0&&a.x<=52&&a.y>=0&&(a.vy||a.y<=680)))
 }
})

test('inset optical surface still detects the outer glass boundary',()=>{
 const crop=skyCrop([1600,900,10,10,198,880,211],[160,90])
 const watch=detector(grid)
 assert.equal(watch(blank(),crop,0),null)
 assert.ok(watch(foam(21,45),crop,1))
})

test('droplet optics interpolate the foam atlas rather than flashing between texels',()=>{
 let pixels
 const ctx={canvas:{},createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData:p=>{pixels=p.data}}
 const view=surface(ctx,31,31,1)
 const tile={width:2,height:2,data:Uint8ClampedArray.of(0,0,0,255,200,0,0,255,0,200,0,255,200,200,0,255)}
 const stage={trace:[],water:[{x:15.5,y:15.5,r:7,vx:0,vy:0,flat:1,tilt:0,bend:0,lift:0,pulse:0}]}
 view.draw(stage,tile,false)
 const i=(15*31+15)*4
 assert.ok(pixels[i]>90&&pixels[i]<120&&pixels[i+1]>90&&pixels[i+1]<120)
})

test('worker reads the final 16:9 atlas tile, wraps, and stops on pause',()=>{
 const reads=[],reports=[],timers=new Set()
 const context={
  self:{},performance:{now:()=>25},setTimeout:fn=>{timers.add(fn);return fn},clearTimeout:fn=>timers.delete(fn),
  postMessage:value=>reports.push(value),
  OffscreenCanvas:class{
   getContext(){return {drawImage(){},getImageData(...args){reads.push(args);return args[0]===160?foam(28,30,2):blank()}}}
  }
 }
 vm.runInNewContext(fs.readFileSync(require.resolve('../src/condensation.js'),'utf8'),context)
 const post=data=>context.self.onmessage({data})
 post({canvas:{getContext:()=>({canvas:{},createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}})}})
 post({width:196,height:880,ratio:1,viewport:[1440,900,10,10,196,880],play:true})
 post({atlasSize:grid,source:[160,90],atlas:{width:1920,height:1080,close(){}}})
 post({cell:143});post({cell:0})
 assert.equal(timers.size,0,'still glass only redraws on movie ticks')
 assert.deepEqual(reads.slice(-2),[[1760,990,160,90],[0,0,160,90]])
 post({cell:1})
 assert.equal(reports.at(-1).lastHit?.cell,1,'the impact report identifies the movie frame that triggered it')
 assert.equal(timers.size,1,'the advancing edge immediately wakes the glass')
 post({touch:[140,90]})
 assert.equal(timers.size,1,'touching the glass does not create a second animation loop')
 post({play:false});post({cell:2})
 assert.equal(timers.size,0,'pause cancels even an active splash')
 assert.equal(reports.at(-1).cell,1)
 assert.equal(reports.at(-1).film,true)
})
