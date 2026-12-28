'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const esbuild=require('esbuild')
const prefs=()=>require('../src/preferences-model.cjs')

test('设置搜索按相关性直达控件，兼容中文、全角与标点，不把用户输入当作正则',()=>{
 const {findSettings,groups,entries}=prefs()
 for(const [q,id] of [
  ['  主题 ','theme'],['深色','theme'],['减少  动效','motion'],['代理','proxy'],
  ['ＰＲＯＸＹ','proxy'],['目标数据目录','directory'],['迁移','directory'],
  ['额度 20%','quota'],['已归档','archives'],['检查更新','updates'],['工作流','flows'],
  ['外部 Agent','boundary'],['急停','stop'],['快捷键','keys'],['异常','events']
 ])assert.equal(findSettings(q)[0]?.id,id,q)
 for(const q of ['　 ','[','.*','\\','(a+)+$','没有这项设置','__proto__'])assert.deepEqual(findSettings(q),[])
 assert.equal(new Set(entries.map(x=>x.id)).size,entries.length)
 for(const item of entries){
  assert.ok(groups.some(g=>g.id===item.group),item.id)
  assert.ok(item.target,item.id)
  assert.ok(findSettings(item.title).some(x=>x.id===item.id))
 }
})
test('设置保存以主进程确认为准，异常、拒绝、错误回执均不污染缓存',async()=>{
 const {saveSetting}=prefs()
 const calls=[]
 const cache={setItem:(k,v)=>calls.push([k,v])}
 for(const set of [async()=>{throw Error('离线')},async()=>({ok:false}),async()=>undefined,async()=>({ok:true,key:'another',value:'off'})]){
  await assert.rejects(saveSetting({set},cache,'ui_quota_warning','off'))
  assert.deepEqual(calls,[])
 }
 await saveSetting({set:async(key,value)=>({ok:true,key,value})},cache,'ui_quota_warning','off')
 assert.deepEqual(calls,[['ui_quota_warning','off']])
})
test('网络模式向原生桥传递明确选择的 kind，不覆盖自定义配置或显示虚假成功',async()=>{
 const {saveProfile}=prefs()
 const calls=[]
 const network={applyProfile:async p=>{calls.push(p);return {activeProfile:p}}}
 await assert.rejects(saveProfile(network,'http'))
 assert.equal(calls.length,0)
 await saveProfile(network,'system')
 assert.deepEqual(calls,[{kind:'system'}])
 await assert.rejects(saveProfile({applyProfile:async()=>({activeProfile:{kind:'system'}})},'direct'))
})
test('注入兼容原页面与插槽，设置组件及样式可独立编译',()=>{
 let source=fs.readFileSync('runtime/out/renderer-v55/assets/extension-v55.js','utf8')
 require('../src/preferences-hooks.cjs')((needle,replacement)=>{
  assert.equal(source.split(needle).length,2,needle)
  source=source.replace(needle,()=>replacement)
 })
 assert.match(source,/PatterHome\.createPreferences/)
 assert.match(source,/return jsx\(Preferences,\{\s*\.\.\.props,Slot:P621Slot/)
 assert.doesNotMatch(source,/props\.bridgeMode/)
 esbuild.transformSync(source,{target:'chrome130'})
 const code=esbuild.buildSync({entryPoints:['src/Preferences.jsx'],bundle:true,write:false,format:'cjs',target:'chrome130'}).outputFiles[0].text
 assert.match(code,/bridge-settings/)
 assert.match(code,/pref-search/)
 const css=fs.readFileSync('src/preferences.css','utf8')
 assert.doesNotMatch(css,/infinite|backdrop-filter/i)
 assert.deepEqual(esbuild.transformSync(css,{loader:'css',target:'chrome130'}).warnings,[])
})

test('定位只移动焦点，等待原生控件读完后再接管，用户离开则取消',()=>{
 const {focusSetting}=prefs()
 let observer,active
 class Observer{
  constructor(fn){this.notify=fn}
  observe(){observer=this}
  disconnect(){observer=null}
 }
 const element=()=>Object.assign(new EventTarget(),{
  dataset:{},removeAttribute(name){delete this[name]},scrollIntoView(){},
  focus(){active=this},click(){assert.fail('搜索结果不得执行操作')}
 })
 const parent=element(),node=Object.assign(element(),{disabled:true,parentElement:parent})

 const release=focusSetting(node,Observer)
 assert.equal(active,parent)
 node.disabled=false
 observer.notify()
 assert.equal(active,node)
 assert.equal(observer,null)
 release()
 assert.deepEqual(node.dataset,{})
 node.disabled=true
 const stop=focusSetting(node,Observer)
 parent.dispatchEvent(new Event('blur'))
 assert.equal(observer,null)
 stop()
})
