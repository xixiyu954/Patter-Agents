'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs')
const tokens=require('../src/tokens.json')
test('reference ink, violet, and neutral workspaces are distinct from editable paper',()=>{
 assert.equal(tokens.day.base,'#f4f2ee')
 assert.equal(tokens.day.ink,'#16151b')
 assert.equal(tokens.day.brand,'#6a57f2')
 assert.equal(tokens.night.base,'#07080d')
 assert.equal(tokens.night.surface,'#13141c')
 for(const set of [tokens.day,tokens.night]){
  assert.notEqual(set.surface,set.base)
  assert.match(set.surface,/^#[a-f0-9]{6}$/)
 }
})
test('glass preferences leave keyboard actions and real labels intact',()=>{
 const {appearance,optionsFor}=require('../src/material.cjs')
 const opt=appearance({saved:'off'})
 assert.equal(opt.glass,false)
 assert.equal(appearance({forced:true}).glass,false)
 assert.equal(appearance({reduced:true}).motion,false)
 assert.equal(appearance({saved:'on',less:true}).glass,false)
 assert.equal(appearance({saved:'on',system:true}).motion,false)
 const x=optionsFor()
 assert.equal(x.keyboard,true)
 assert.equal(x.tabMode,'original')
 assert.equal(x.tabAccent,false)
 assert.equal(x.onSelect,undefined)
 assert.equal(x.backdrop,undefined)
})
test('pinned offline runtime is attributed and limited to the requested interface',()=>{
 for(const f of ['core.js','tabs.js','glass.css']){
  const b=fs.readFileSync('src/qyin/'+f,'utf8')
  assert.match(b,/Qyin Liquid Glass 3\.0\.0/)
  assert.doesNotMatch(b,/\bfetch\(|new WebSocket\(|getDisplayMedia|screenCapture|XMLHttpRequest/)
 }
 assert.match(fs.readFileSync('src/qyin/LICENSE-MIT','utf8'),/Qyin24/)
 assert.ok(!fs.existsSync('src/qyin/GlassStudio.html'))
})
