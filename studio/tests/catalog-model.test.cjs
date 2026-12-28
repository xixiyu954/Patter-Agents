'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {existsSync,readFileSync}=require('node:fs')
const esbuild=require('esbuild')
const catalog=()=>{
 assert.ok(existsSync('src/catalog-model.cjs'),'需要按安装状态和原始标识建立目录')
 return require('../src/catalog-model.cjs')
}

test('本机清单优先显示已启用项，不把未检测到的默认 enabled 当成已安装',()=>{
 const {indexCatalog,filterCatalog}=catalog()
 const source=[
  {id:'ext:gemini-cli',installed:false,enabled:true,name:'Gemini CLI'},
  {id:'ext:claude-code',installed:true,enabled:false,name:'Claude Code'},
  {id:'ext:codex',installed:true,enabled:true,name:'OpenAI Codex',version:'v2.0.1'}
 ]
 const rows=indexCatalog('agents',source)
 assert.deepEqual(rows.map(r=>[r.id,r.state]),[['ext:codex','enabled'],['ext:claude-code','disabled'],['ext:gemini-cli','missing']])
 assert.deepEqual(source.map(r=>r.id),['ext:gemini-cli','ext:claude-code','ext:codex'])
 assert.equal(rows[0].version,'v2.0.1')
 assert.equal(rows[0].provider,'OpenAI')
 assert.deepEqual(filterCatalog(rows,'  ＣＯＤＥＸ 2.0 ','enabled').map(r=>r.id),['ext:codex'])
 assert.deepEqual(filterCatalog(rows,'Anthropic','disabled').map(r=>r.id),['ext:claude-code'])
 assert.deepEqual(filterCatalog(rows,'Google','enabled'),[])
 assert.deepEqual(filterCatalog(rows,'','missing').map(r=>r.id),['ext:gemini-cli'])
})

test('本地技能使用注册表 skillId；同名技能可区分，信任限制不显示为已启用',()=>{
 const {indexCatalog,filterCatalog}=catalog()
 const items=[
  {name:'review',skillId:'builtin:review',displayName:'代码评审',source:'builtin',tags:['diff'],enabled:true},
  {name:'review',skillId:'global:review',displayName:'代码评审',source:'global',enabled:true,trustState:'blocked'},
  {id:'other',name:'check',enabled:false,description:'[C++] 语法检查'}
 ]
 const rows=indexCatalog('skills',items)
 assert.deepEqual(rows.map(r=>[r.id,r.state]),[['builtin:review','enabled'],['global:review','blocked'],['other','disabled']])
 assert.deepEqual(filterCatalog(rows,'评审 DIFF').map(r=>r.id),['builtin:review'])
 assert.deepEqual(filterCatalog(rows,'review 全局').map(r=>r.id),['global:review'])
 assert.deepEqual(filterCatalog(rows,'[C++]').map(r=>r.id),['other'])
 assert.deepEqual(filterCatalog(rows,'.*'),[])
 assert.equal(items[0].id,undefined)
})

test('市场不截断第 25 项以后的结果，支持按仓库和状态定位，缺失标识时不能安装',()=>{
 const {indexCatalog,filterCatalog,catalogPage}=catalog()
 const items=Array.from({length:131},(_,i)=>({id:'s'+i,owner:'team',repo:'task',name:'demo-'+i,installed:i===130}))
 items.push({name:'无标识',id:'   '})
 const rows=indexCatalog('hub',items)
 assert.deepEqual(filterCatalog(rows,'team/task','installed').map(r=>r.id),['s130'])
 assert.equal(rows.at(-1).id,'')
 const page=catalogPage(rows,'s130',40)
 assert.equal(page.current.id,'s130')
 assert.equal(page.items.length,12)
 assert.equal(page.start,120)
 assert.equal(catalogPage(rows.slice(0,3),'s130').current.id,'s0')
 assert.equal(catalogPage([],'s130').current,undefined)
})

test('唯一控制器适配点与新视图能在宿主编译；低动态样式不引入常驻动画',()=>{
 assert.ok(existsSync('src/catalog-hooks.cjs'),'需要接入原生技能和智能体控制器')
 let source=readFileSync('runtime/out/renderer-v55/assets/extension-v55.js','utf8')
 require('../src/catalog-hooks.cjs')((needle,replacement)=>{
  assert.equal(source.split(needle).length,2,needle)
  source=source.replace(needle,()=>replacement)
 })
 assert.deepEqual(esbuild.transformSync(source,{target:'chrome130'}).warnings,[])
 assert.deepEqual(esbuild.buildSync({entryPoints:['src/Catalog.jsx'],bundle:true,write:false,target:'chrome130'}).warnings,[])
 const css=readFileSync('src/catalog.css','utf8')
 assert.doesNotMatch(css,/infinite|backdrop-filter/i)
 assert.deepEqual(esbuild.transformSync(css,{loader:'css',target:'chrome130'}).warnings,[])
})
