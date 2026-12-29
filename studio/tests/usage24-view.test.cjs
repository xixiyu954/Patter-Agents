'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {createRequire}=require('node:module')
const {DatabaseSync}=require('node:sqlite')
const {transformSync}=require('esbuild')
const {usage}=require('../src/live/usage.cjs')

// Drive the real compiled view with an isolated local call and minimal hooks.
// The native window's layout, focus paint and theme need separate UI checks.
function view(t,populate){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec('CREATE TABLE usage_logs(created_at TEXT,source TEXT,prompt_tokens INTEGER,completion_tokens INTEGER,cost_cny REAL,official_usd REAL,ok INTEGER,cached_tokens INTEGER)')
 const now=Date.parse('2026-12-01T02:41:02Z')
 populate?.(db,new Date(now).toISOString())
 const file=require.resolve('../src/Usage.jsx'),compiled={exports:{}},state=[],calls=[],notices=[]
 const {code}=transformSync(readFileSync(file,'utf8'),{loader:'jsx',target:'chrome130'})
 new Function('module','require',code)(compiled,createRequire(file))
 let pos=0,mounted=false
 const React={
  useState(initial){
   const n=pos++
   if(!(n in state))state[n]=typeof initial==='function'?initial():initial
   return [state[n],v=>{state[n]=typeof v==='function'?v(state[n]):v}]
  },
  useEffect(run){if(!mounted)run()},
  useRef(initial){return state[pos++]||={current:initial}},
  createElement(type,props,...children){
   if(typeof type==='function')return type({...props,children})
   return {type,props:props||{},children}
  }
 }
 const Usage=compiled.exports(React)
 const props={notice:v=>notices.push(v),go:n=>calls.push(n),call:async(action,p)=>{
  calls.push(action)
  return usage(db,{action,...p},now)
 }}
 function render(){
  pos=0
  const tree=Usage(props)
  mounted=true
  return tree
 }
 render()
 return {render,calls,notices}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
const nodes=tree=>Array.isArray(tree)?tree.flatMap(nodes):tree?.props?[tree,...nodes(tree.children)]:[]
const by=(tree,id)=>nodes(tree).find(n=>n.props['data-testid']===id)
const text=tree=>Array.isArray(tree)?tree.map(text).join(''):tree?.props?text(tree.children):typeof tree==='number'||typeof tree==='string'?String(tree):''

test('24h · 空状态与未提供区分，24 个时段只有一个 Tab 入口，方向键选择并聚焦，无后台调用',async t=>{
 const {render,calls}=view(t)
 await tick()
 let tree=render()
 assert.ok(by(tree,'usage24-dashboard'))
 assert.match(text(tree),/暂无调用记录/)
 assert.match(text(by(tree,'usage24-metric-cacheRate')),/未提供/)
 const bars=nodes(tree).filter(n=>n.props['data-testid']?.startsWith('usage24-hour-'))
 assert.equal(bars.length,24)
 assert.equal(bars.filter(n=>n.props.tabIndex===0).length,1)
 assert.ok(bars.every(n=>n.props['aria-label']))
 let focusIndex
 const children=bars.map((_,i)=>({focus(){focusIndex=i}}))
 const key=(i,key)=>by(render(),'usage24-hour-'+i).props.onKeyDown({key,preventDefault(){},currentTarget:{parentElement:{children}}})
 key(23,'Home')
 assert.equal(focusIndex,0)
 key(0,'ArrowRight')
 assert.equal(focusIndex,1)
 key(1,'End')
 assert.equal(focusIndex,23)
 key(23,'ArrowLeft')
 assert.equal(focusIndex,22)
 assert.equal(by(render(),'usage24-hour-22').props.tabIndex,0)
 assert.deepEqual(calls,['state'])
})

test('24h · 指标切换与详情显示真实缓存值和参考币种，刷新保留预算草稿，保存后能再次读取',async t=>{
 const {render,calls,notices}=view(t,(db,at)=>{
  db.prepare("INSERT INTO usage_logs VALUES(?,'chat',100,12,.17,.04,1,0),(?,'gateway',20,0,0,0,0,NULL)").run(at,at)
 })
 await tick()
 let tree=render()
 assert.ok(by(tree,'usage24-source'))
 assert.match(text(by(tree,'usage24-metric-cacheRate')),/0%/)
 assert.match(text(tree),/对话/)
 assert.match(text(tree),/网关/)
 assert.match(text(tree),/USD/)
 by(tree,'usage24-metric-cacheRate').props.onClick()
 tree=render()
 assert.equal(by(tree,'usage24-metric-cacheRate').props['aria-pressed'],true)
 assert.match(text(by(tree,'usage24-detail')),/0%/)
 by(tree,'usage-amount').props.onChange({target:{value:'8.52'}})
 by(render(),'usage24-refresh').props.onClick()
 await tick()
 assert.equal(by(render(),'usage-amount').props.value,'8.52')
 by(render(),'usage-save').props.onClick()
 await tick()
 assert.equal(by(render(),'usage-amount').props.value,'8.52')
 assert.match(notices.at(-1),/已保存/)
 assert.deepEqual(calls,['state','state','budget'])
 const css=readFileSync(require.resolve('../src/usage24.css'),'utf8')
 assert.deepEqual(transformSync(css,{loader:'css',target:'chrome130'}).warnings,[])
})

test('24h · 原版表没有缓存 Token 时，路由命中率明确按次，未提供费用不显示为零价',async t=>{
 const {render}=view(t,(db,at)=>{
  db.exec('ALTER TABLE usage_logs DROP COLUMN cached_tokens; CREATE TABLE model_routing_logs(created_at INTEGER,cache_hit INTEGER)')
  db.prepare('INSERT INTO model_routing_logs VALUES(?,0),(?,1)').run(Date.parse(at),Date.parse(at))
  db.prepare("INSERT INTO usage_logs VALUES(?,'gateway',0,0,0,0,0)").run(at)
 })
 await tick()
 const tree=render(),metric=text(by(tree,'usage24-metric-cacheRate'))
 assert.match(metric,/路由缓存命中50%1 \/ 2 次命中/)
 assert.match(text(by(tree,'usage24-metric-spent')),/未提供/)
 assert.match(text(by(tree,'usage24-source')),/未保存缓存 Token/)
 assert.match(text(by(tree,'usage24-detail')),/费用未提供/)
 assert.doesNotMatch(text(tree),/¥ 0\.00/)
})
