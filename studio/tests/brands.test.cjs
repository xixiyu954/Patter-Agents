'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {assets,agents,identity}=require('../src/brand-map.cjs')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
test('every built-in agent is mapped and cannot be impersonated via its display name',()=>{
 const expected=Array.from(fs.readFileSync('runtime/out/shared/externalAgentCatalog.js','utf8').matchAll(/id: "ext:([^"]+)"/g),m=>m[1])
 assert.equal(expected.length,24)
 assert.deepEqual(Object.keys(agents).sort(),expected.sort())
 for(const id of expected){
  const [k,abbr]=identity({id:'ext:'+id,name:'Claude Code',model:'gpt-4'})
  assert.ok(abbr&&(!k||assets[k]));assert.deepEqual([k,abbr],agents[id])
 }
 for(const name of ['fake-claude','xgpt-4','constructor','__proto__'])assert.equal(identity({model:name})[0],'')
 assert.equal(identity({model:'claude-opus-5-6'})[0],'claude')
 assert.equal(identity({id:'ext:wrong',model:'gpt-4'})[0],'')
})
test('unchanged, offline, self-contained brand files and notices',()=>{
 for(const entry of Object.values(assets)){
  for(const file of [entry.day,entry.night].filter(Boolean)){
   assert.match(file.name,/^[a-z-]+\.(png|svg)$/)
   const b=fs.readFileSync(path.join('src/marks',file.name))
   assert.equal(crypto.createHash('sha256').update(b).digest('hex'),file.sha256)
   if(file.name.endsWith('.svg'))assert.doesNotMatch(String(b),/<(?:script|image|iframe|foreignObject)\b|\son\w+\s*=|href=["'](?!#)/i)
  }
  if(entry.license)assert.ok(fs.statSync('src/marks/'+entry.license).size>400)
 }
})
