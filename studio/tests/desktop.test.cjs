'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const tokens=require('../src/tokens.json')
const {clampPane,stepPane,motionAllowed}=require('../src/desktop-behavior.cjs')
function luminance(c){
 const [r,g,b]=c.slice(1).match(/../g).map(hex=>parseInt(hex,16)/255).map(x=>x<.04045?x/12.92:((x+.055)/1.055)**2.4)
 return .2126*r+.7152*g+.0722*b
}
function contrast(a,b){
 const x=luminance(a),y=luminance(b)
 return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)
}
test('ink, muted labels and selected text stay legible on every material',()=>{
 for(const t of [tokens.day,tokens.night]){
  for(const [ink,paper] of [['ink','surface'],['muted','surface'],['muted','panel'],['muted','inspector'],['accent','tint'],['white','fill'],['white','highlight'],['accent','surface'],['error','surface']]){
   assert.ok(contrast(t[ink],t[paper])>=4.5,ink+' on '+paper)
  }
 }
})
test('drag and keyboard share 240..420 range, RTL-independent logical resizing',()=>{
 const opts={min:240,max:420,defaultSize:320}
 assert.equal(clampPane(2,opts),240)
 assert.equal(clampPane(291.7,opts),292)
 assert.equal(clampPane(431,opts),420)
 assert.equal(clampPane(NaN,opts),320)
 for(const [key,expected] of [['ArrowLeft',304],['ArrowRight',336],['Home',240],['End',420],['Enter',320],['Tab',null]])assert.equal(stepPane(key,320,opts),expected)
 assert.equal(stepPane('ArrowLeft',320,{...opts,end:true}),336)
})
test('either OS or app reduction turns off motion and it never runs on startup',()=>{
 assert.ok(motionAllowed({ready:true}))
 for(const opts of [{ready:false},{ready:true,system:true},{ready:true,app:true}])assert.equal(motionAllowed(opts),false)
})
