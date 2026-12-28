'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
const {patchMain}=require('../src/chrome-patch.cjs')
const once=(src,token,value)=>{assert.equal(src.split(token).length,2);return src.replace(token,()=>value)}
const main=patchMain(fs.readFileSync('runtime/out/main/index.js','utf8'),once)
const handler=main.slice(main.indexOf('electron.app.on("before-quit"'),main.indexOf('electron.app.on("window-all-closed"'))
function fixture(initial='none'){
 const gate=Promise.withResolvers(),events=[]
 let listener,reason=initial
 const context={
  electron:{app:{on:(name,fn)=>{listener=fn},quit:()=>events.push('quit')}},
  stage4QuitState:'idle',quitCleanupStarted:false,stage4QuitInProgress:false,
  stage4Services:{beginShutdown:()=>events.push('stop')},stage12Timers:[],
  stage67Services:{dispose:()=>gate.promise},
  stage3Services:null,stage5Services:null,approvalService:null,
  desktopLifecycle:{getQuitReason:()=>reason,setQuitReason:value=>{reason=value},dispose:()=>events.push('dispose')},
  gatewayServer:{stop:async()=>events.push('gateway')},db:{close:()=>events.push('db')},console
 }
 vm.runInNewContext(handler,context,{timeout:2000})
 function fire(){
  const event={blocked:false,preventDefault(){this.blocked=true}}
  const done=listener(event)
  return {event,done}
 }
 return {fire,gate,context,events,reason:()=>reason}
}
test('明确退出时等待资源关闭，期间不退回托盘，连点只关闭一次',async()=>{
 for(const initial of ['none','user-exit']){
  const f=fixture(initial),first=f.fire(),second=f.fire()
  assert.equal(first.event.blocked,true)
  assert.equal(second.event.blocked,true)
  assert.equal(f.reason(),initial==='none'?'system-shutdown':initial)
  assert.deepEqual(f.events,['stop'])
  f.gate.resolve()
  await Promise.all([first.done,second.done])
  assert.deepEqual(f.events,['stop','dispose','gateway','db','quit'])
  assert.equal(f.context.stage4QuitState,'drained')
  const last=f.fire()
  await last.done
  assert.equal(last.event.blocked,false)
  assert.equal(f.events.filter(k=>k==='db').length,1)
 }
})
test('有未结束的运行时，退出仍需等现有执行器确认停止',async()=>{
 const f=fixture()
 f.context.stage4Services.activeRunIds=()=>['busy']
 f.context.stage4Services.dispose=()=>f.gate.promise
 const first=f.fire()
 assert.equal(first.event.blocked,true)
 assert.ok(!f.events.includes('db'))
 f.gate.resolve({settled:true})
 await first.done
 assert.equal(f.events.at(-1),'quit')
 assert.equal(f.events.filter(k=>k==='db').length,1)
})
