'use strict'
// Offline React test. Fake renderer IPC is isolated from local profiles and network.
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {chromium}=require('playwright')
const read=p=>fs.readFileSync(p,'utf8')
async function exercise(){
 const browser=await chromium.launch({channel:'msedge',headless:true})
 try{
  const page=await browser.newPage({viewport:{width:1024,height:660}})
  const errors=[]
  page.setDefaultTimeout(4000)
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div id="body"></div>'}))
  await page.goto('http://127.0.0.1/')
  const assets='runtime/out/renderer-v55/assets/'
  const source=read(assets+'index-v55.js')
  const runtime=read(assets+'rolldown-runtime-C78Zp_UF.js').split('export {')[0]
  const client=source.slice(source.indexOf('var require_react_production ='),source.indexOf('module.exports = require_react_dom_client_production();')+'module.exports = require_react_dom_client_production();'.length)+'\n}));'
  const widget=require('esbuild').buildSync({entryPoints:['src/Vault.jsx'],bundle:true,write:false,globalName:'Widget'}).outputFiles[0].text
  await page.addScriptTag({content:runtime+'\n'+client+'\n'+widget+
   'const React=require_react(),Vault=Widget(React);'+
   'window.pending=new Map();window.cancelled=[];'+
   'async function call(action,p){if(action==="state")return {servers:[{id:"local",url:"http://127.0.0.1:8899/mcp",enabled:true,tools:[{name:"echo"}]}],skills:[]};'+
   'if(action==="call")return new Promise((ok,fail)=>pending.set(p.operationId,{ok,fail,n:JSON.parse(p.args).n}));'+
   'if(action==="cancel"){cancelled.push(pending.get(p.operationId).n);pending.get(p.operationId).fail(Error("已停止"));pending.delete(p.operationId);return {stopped:true}}}'+
   'require_client().createRoot(document.getElementById("body")).render(React.createElement(Vault,{round:8,call,notice:()=>{},repo:"D:/project",insert:v=>window.inserted=v}));'})
  const by=id=>page.getByTestId("vault-"+id)
  for(let n=1;n<=5;n++){
   await by('args').fill(JSON.stringify({n}))
   await by('call').click()
   assert.equal(await by('call').isDisabled(),true)
  }
  assert.equal(await by('job').count(),5)
  await by('job').nth(1).getByTestId('vault-cancel').click()
  await by('job').nth(1).getByText('已停止').waitFor()
  assert.deepEqual(await page.evaluate(()=>cancelled),[4])
  await page.evaluate(()=>{for(const [id,job] of pending)if(job.n===1){job.ok({ok:true,text:"第一项"});pending.delete(id)}})
  assert.equal(await by('output').innerText(),'第一项')
  await page.getByText('插入草稿').click()
  assert.equal(await page.evaluate(()=>window.inserted),'第一项')
  await by('skills').click()
  await page.waitForFunction(()=>pending.size===0)
  assert.deepEqual(await page.evaluate(()=>cancelled),[4,2,3,5])
  assert.deepEqual(errors,[])
  console.log('PASS · MCP 并行五项，逐项停止、结果绑定、重复提交保护、切页取消')
 }finally{await browser.close()}
}
exercise().catch(e=>{console.error(e);process.exitCode=1})
