'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {createRequire}=require('node:module')
const {runInNewContext}=require('node:vm')
const {transformSync}=require('esbuild')
const {categories,catalog,matching,compose}=require('../src/starter-model.cjs')
const {findSettings}=require('../src/preferences-model.cjs')

function jsx(name,context={}){
 const path=require.resolve('../src/'+name+'.jsx'),mod={exports:{}}
 const {code}=transformSync(readFileSync(path,'utf8'),{target:'chrome130',loader:'jsx',format:'cjs'})
 runInNewContext(code,{module:mod,exports:mod.exports,require:createRequire(path),...context},{filename:path})
 return mod.exports
}
test('Search keeps the fixed ocean scene out of the settings picker',()=>{
 for(const query of ['图库','封面','ＣＯＶＥＲ','自定义背景']){
  assert.ok(!findSettings(query).some(x=>x.id==='background'),query)
 }
 for(const query of ['海面','潮汐','动态海浪']){
  const [item]=findSettings(query)
  assert.ok(item,query)
  assert.equal(item.id,'motion',query)
  assert.equal(item.group,'general')
  assert.equal(item.target,'[data-testid="pref-motion"]',query)
 }
 const [rain]=findSettings('雨滴')
 assert.equal(rain.id,'rain')
 assert.equal(rain.target,'[data-testid="pref-rain"]')
})
test('The ocean scene is fixed and the old cover gallery is not part of the settings flow',()=>{
 const scene=require('../src/scene.cjs')
 assert.equal(scene.current(),'./assets/shore.jpg')
 assert.equal(scene.movie,'./assets/shore.mp4')
 assert.equal(scene.atlas,'./assets/foam.jpg')
 assert.equal(scene.materialLevel({cores:8,memory:8,canFilter:true}),'full')
})
test('Template categories preserve every starter and the original all-items keyboard order',()=>{
 const ids=(query,group)=>matching(query,group).map(t=>t.id)
 assert.deepEqual(ids('','all'),catalog.map(t=>t.id))
 const grouped=categories.filter(g=>g.id!=='all').flatMap(g=>ids('',g.id))
 assert.deepEqual(grouped.sort(),catalog.map(t=>t.id).sort())
 assert.deepEqual(ids('','content'),['video','research'])
 assert.deepEqual(ids('','engineering'),['dev','fix'])
 assert.deepEqual(ids('ＢｕＧ','engineering'),['fix'])
 assert.deepEqual(ids('ＢｕＧ','content'),[])
 assert.deepEqual(ids('短视频 旁白','content'),['video'])
 assert.deepEqual(ids('','bad'),[])
})
test('Shared template sheets and appearance rules compile for the embedded renderer',()=>{
 for(const file of ['appearance','starters']){
  const css=readFileSync(require.resolve('../src/'+file+'.css'),'utf8')
  assert.deepEqual(transformSync(css,{loader:'css',target:'chrome130'}).warnings,[])
  assert.doesNotMatch(css,/\binfinite\b|backdrop-filter/i)
 }
 assert.equal(typeof jsx('StarterLibrary').forComposer,'function')
})

// Drive the cockpit connector without ReactDOM, Electron, IPC or a real profile.
// Native dialog layout, focus and accessibility require an Electron UI check.
function cockpit(){
 let cursor=0
 const state=[],refs=[],effects=[],cleanup=[]
 const hooks={
  createElement:(type,props,...children)=>({type,props,children}),
  useState(initial){
   const i=cursor++
   if(!(i in state))state[i]=initial
   return [state[i],value=>{state[i]=value}]
  },
  useRef(initial){return refs[cursor++]||={current:initial}},
  useLayoutEffect(effect){effects.push(effect)}
 }
 const Button=jsx('StarterLibrary').forComposer(hooks,()=>null)
 const p={repo:'a',session:'one',workspaceSlot:{},draft:'前旧后',plan:{repo:'a',session:'one'},
  setDraft:value=>{p.draft=value},setPlan:value=>{p.plan=value}}
 const el=Object.assign(new EventTarget(),{selectionStart:1,selectionEnd:2,focus(){},setSelectionRange(a,b){
  this.selectionStart=a;this.selectionEnd=b
 }})
 function render(){
  for(const fn of cleanup.splice(0))fn?.()
  el.value=p.draft;cursor=0
  const {children:[button,sheet]}=Button({p,field:{current:el}})
  for(const fn of effects.splice(0))cleanup.push(fn())
  return {open:button.props.onClick,sheet:sheet?.props}
 }
 return {p,el,render}
}
test('Cockpit inserts only into the chosen range, restores the plan on undo and ignores IME shortcuts',()=>{
 const {p,el,render}=cockpit()
 const prior=p.plan
 render().open()
 const {sheet}=render()
 assert.deepEqual([...sheet.range],[1,2])
 const result=compose({goal:'新',delivery:'正文'},sheet.draft,sheet.range)
 sheet.add(result.text,'短片脚本',result)
 assert.equal(render().sheet,undefined)
 assert.equal(el.value,'前新\n正文后')
 assert.equal(el.selectionStart,5)
 assert.equal(p.plan,null)
 const undo=composing=>el.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key:'z',ctrlKey:true,isComposing:composing}))
 assert.equal(undo(true),true)
 assert.equal(p.draft,'前新\n正文后')
 assert.equal(undo(false),false)
 render()
 assert.equal(el.value,'前旧后')
 assert.deepEqual([el.selectionStart,el.selectionEnd],[1,2])
 assert.equal(p.plan,prior)
})
test('Cockpit discards a stale modal on external edits and isolates memory by project and conversation',()=>{
 for(const [key,value] of [['draft','不同的草稿'],['session','two'],['repo','b']]){
  const {p,render}=cockpit()
  render().open()
  const {sheet}=render()
  sheet.memory.current={active:'research',edits:{research:{goal:'本地草稿'}}}
  p[key]=value
  assert.equal(render().sheet,undefined)
  render().open()
  const next=render().sheet
  assert.equal(next.draft,p.draft)
  assert.equal(next.memory===sheet.memory,key==='draft')
  assert.equal(!!next.memory.current.edits,key==='draft')
 }
})
test('Immediate undo expires once ordinary typing or a new session takes ownership of the field',()=>{
 for(const key of ['draft','session']){
  const {p,el,render}=cockpit()
  render().open()
  const {sheet}=render()
  const result=compose({goal:'新',delivery:'正文'},sheet.draft,sheet.range)
  sheet.add(result.text,'短片脚本',result)
  render()
  p[key]+='2'
  render()
  const before=p.draft
  const handled=el.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key:'z',ctrlKey:true}))
  assert.equal(handled,true)
  assert.equal(p.draft,before)
 }
})
