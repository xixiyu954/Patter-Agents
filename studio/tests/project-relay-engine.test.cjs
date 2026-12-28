'use strict'
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const test=require('node:test'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {buildTests}=require('../tools/relay-pack.cjs')
test('Patter project relay engine runs decision, concurrency, snapshot, window matching, workflow and regression suites',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'RP-core-'))
 const real=fs.realpathSync(temp)
 try{
  const exe=buildTests(temp)
  const log=execFileSync(exe,[],{cwd:temp,encoding:'utf8',windowsHide:true,timeout:120000})
  assert.match(log,/ALL TESTS PASS/)
  console.log(log.trim())
 }finally{
  if(fs.realpathSync(temp)===real&&path.dirname(real)===fs.realpathSync(os.tmpdir())&&path.basename(real).startsWith('RP-core-'))
   fs.rmSync(real,{recursive:true,force:true,maxRetries:3})
 }
})
