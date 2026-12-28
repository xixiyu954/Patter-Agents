'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path')
const asar=require('@electron/asar')
const vm=require('node:vm')
const {patchMain,patchPreload,patchRenderer}=require('../src/chrome-patch.cjs')
const tokens=require('../src/tokens.json')
const read=file=>asar.extractFile('base/app.asar',path.normalize('out/'+file+'/index.js')).toString()
function once(source,anchor,value) {
 assert.equal(source.split(anchor).length,2,anchor)
 return source.replace(anchor,()=>value)
}
function setup(stored='day'){
 const events=[],writes=[],handlers={}
 const scope={
  db:{getSetting:(k,d)=>stored??d,setSetting:(k,v)=>writes.push([k,v]),getTheme:()=>'paper'},
  mainWindow:{isDestroyed:()=>false,setBackgroundColor:v=>events.push(v),setTitleBarOverlay:v=>events.push({...v})},
  handleIpc:(id,fn)=>{handlers[id]=fn},
  assertTrustedSender:e=>{if(!e.mainFrame)throw Error('untrusted')},p621SenderDeps:{}
 }
 const source=patchMain(read('main'),once)
 new Function(source)
 const body=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)))
 vm.runInNewContext(body('const studioPalette =','async function buildBootstrap()')+
   body('handleIpc("patter:studio:chrome"','handleIpc(IPC_CHANNELS.BOOTSTRAP')+
   body('studioSkin = readStudioSkin();','const windowIcon ='),scope)
 return {events,writes,scope,send:(s,e={mainFrame:true})=>handlers['patter:studio:chrome'](e,s),source}
}
test('new and returning profiles set overlay and splash from shared tokens before React mounts',()=>{
 for(const [stored,expected] of [['day','day'],['night','night'],['__proto__','day']]){
  const {scope,source}=setup(stored)
  const skin=vm.runInNewContext('studioPalette[studioSkin]',scope)
  assert.equal(skin.bg,tokens[expected].surface)
  assert.equal(skin.overlay.symbolColor,tokens[expected].ink)
  assert.equal(skin.overlay.height,parseInt(tokens.common.toolbar))
  assert.equal(skin.overlay.color,'#00000000')
  assert.match(source,/titleBarStyle: "hidden",\s*titleBarOverlay: startupSkin.overlay/)
  assert.match(source,/backgroundColor: startupSkin.bg/)
  assert.doesNotMatch(source,/正在唤醒灵枢/)
 }
})
test('only trusted main frame may select a known theme, never raw window options',()=>{
 const {send,events,writes}=setup()
 assert.throws(()=>send('night',{}),/untrusted/)
 for(const input of [undefined,null,{},['night'],'constructor','__proto__',{symbolColor:'red'}])assert.equal(send(input),false)
 assert.deepEqual(events,[])
 assert.deepEqual(writes,[])
 const pre=patchPreload(read('preload'),once)
 new Function(pre)
 assert.match(pre,/studioChrome: \(skin\) => electron\.ipcRenderer\.invoke\("patter:studio:chrome", skin\)/)
})
test('retired window theme is rejected without side effects or duplicate writes',()=>{
 const {send,events,writes,scope}=setup()
 send('night')
 assert.equal(events[0],tokens.night.surface)
 assert.equal(events[1].symbolColor,tokens.night.ink)
 assert.equal(send('classic'),false)
 assert.equal(events.length,2)
 send('night')
 assert.equal(events.at(-1).symbolColor,tokens.night.ink)
 send('day')
 assert.deepEqual(writes,[['studio.chrome','night'],['studio.chrome','day']])
})
test('one layout effect follows effective shell and theme across every workspace',()=>{
 let fragment=''
 require('../src/studio-hooks.cjs')((a,b)=>{if(a==='const dockTabs = [')fragment=b})
 const result=patchRenderer(fragment,once)
 assert.match(result,/React\.useLayoutEffect/)
 assert.match(result,/const nativeSkin = studioNight \? "night" : "day"/)
 assert.match(result,/window\.patter\.studioChrome\(nativeSkin\)/)
 assert.throws(()=>patchRenderer('no shell',once))
})

test('native foreground notification suspends on blur, minimize, hide, reload without exposing IPC',()=>{
 const {source}=setup()
 const start=source.indexOf('const win=mainWindow;\n        const signal=')
 const end=source.indexOf('for (const [eventName, visible]',start)
 assert.ok(start>=0&&end>start)
 const {EventEmitter}=require('node:events'),win=new EventEmitter(),sent=[]
 let focused=true,minimized=false,visible=true
 win.isVisible=()=>visible;win.isFocused=()=>focused;win.isMinimized=()=>minimized
 win.isDestroyed=()=>false;win.webContents=new EventEmitter()
 win.webContents.isDestroyed=()=>false
 win.webContents.send=(channel,active)=>{assert.equal(channel,'patter:studio:visibility');sent.push(active)}
 vm.runInNewContext(source.slice(start,source.lastIndexOf('}',end)),{mainWindow:win})
 win.webContents.emit('did-finish-load')
 focused=false;win.emit('blur')
 focused=true;win.emit('focus')
 minimized=true;win.emit('minimize')
 visible=false;win.emit('hide')
 minimized=false;win.emit('restore')
 visible=true;win.emit('show')
 win.isDestroyed=()=>true;win.emit('blur')
 assert.deepEqual(sent,[true,false,true,false,false,false,true])
})
