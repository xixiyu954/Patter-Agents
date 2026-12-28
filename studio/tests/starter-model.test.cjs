'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {kinds,recommend,analyze,templates}=require('../src/plan')
const {catalog,matching,fieldsFor,compose,session,withExample}=require('../src/starter-model.cjs')

test('The four previous starters only provide examples on request and still lead to the original planning workflows',()=>{
 assert.deepEqual(catalog.map(t=>t.id),['video','dev','research','fix'])
 for(const t of catalog){
  assert.ok(kinds[t.id])
  const fields=fieldsFor(t)
  assert.equal(fields.goal,'')
  assert.equal(fields.notes,'')
  assert.ok(fields.delivery.length>0)
  const initial=compose(fields,'',[0,0])
  assert.ok(initial.issue)
  assert.equal(initial.text,'')
  const example=compose({...fields,goal:t.example},'',[0,0])
  assert.equal(example.issue,'')
  assert.equal(example.text,t.example+'\n'+fields.delivery)
  assert.equal(recommend(example.text),t.id)
  assert.equal(analyze(templates(t.id),example.text).error,'')
 }
})

test('Template search combines Chinese terms, normalizes full-width aliases, and leaves an empty result empty',()=>{
 const ids=q=>matching(q).map(t=>t.id)
 assert.deepEqual(ids('  '),['video','dev','research','fix'])
 assert.deepEqual(ids('短视频  旁白'),['video'])
 assert.deepEqual(ids('ＢｕＧ　排查'),['fix'])
 assert.deepEqual(ids('调研 来源'),['research'])
 assert.deepEqual(ids('开发 接口'),['dev'])
 assert.deepEqual(ids('故障 旁白'),[])
 assert.deepEqual(ids('[不存在'),[])
})

test('Preview reflects the actual selection, preserves literal markup, inner newlines and emoji, and never replaces the rest of the draft',()=>{
 const draft='保留头。旧片段🛶保留尾。'
 const a=draft.indexOf('旧'),b=draft.indexOf('🛶')
 const fields={goal:'  介绍江南的雨  ',delivery:'保留环境声\n列出分镜 <img>  ',notes:' \n控制在 60 秒内。 '}
 const item=compose(fields,draft,[a,b])
 assert.equal(item.issue,'')
 assert.equal(item.text,'介绍江南的雨\n保留环境声\n列出分镜 <img>\n控制在 60 秒内。')
 assert.equal(item.before,'保留头。')
 assert.equal(item.after,'🛶保留尾。')
 assert.equal(item.replaced,3)
 assert.equal(item.before+item.text+item.after,draft.slice(0,a)+item.text+draft.slice(b))
 assert.equal(compose(fields,draft,[b,b]).replaced,0)
 assert.equal(compose(fields,draft).before,draft)
 assert.equal(compose({...fields,notes:' \n'},draft).text,'介绍江南的雨\n保留环境声\n列出分镜 <img>')
})

test('Empty fields, stale selections and an over-limit composite draft cannot silently corrupt or truncate content',()=>{
 const f={goal:'主题',delivery:'分镜'}
 for(const fields of [{...f,goal:'\n  '},{...f,delivery:' \t'},{},null]){
  assert.ok(compose(fields,'已有草稿').issue)
  assert.equal(compose(fields,'已有草稿').text,'')
 }
 for(const range of [[2,1],[0,9],[-1,0],[0,2.1],[0,1]]){
  assert.ok(compose(f,'🛶abc',range).issue)
 }
 const large='x'.repeat(32000)
 assert.ok(compose(f,large).issue)
 assert.equal(compose(f,large,[0,32000]).issue,'')
 assert.equal(compose({goal:'x'.repeat(31997),delivery:'分镜'},'').issue,'')
 assert.ok(compose({goal:'x'.repeat(31998),delivery:'分镜'},'').issue)
})

test('Window memory retains per-template edits on close, clears only applied content, and does not record surrounding text',()=>{
 const t=catalog[0],other=catalog[1]
 const blank=session()
 const edited=session(blank,t.id,{goal:'第一条',delivery:'第一份',notes:'限制',draft:'不要记住'})
 const switched=session(edited,other.id,{goal:'第二条',delivery:'第二份'})
 const reopened=session(switched,t.id)
 assert.equal(blank.active,'video')
 assert.equal(fieldsFor(t,blank).goal,'')
 assert.equal(fieldsFor(t,reopened).goal,'第一条')
 assert.equal(fieldsFor(other,reopened).goal,'第二条')
 assert.doesNotMatch(JSON.stringify(reopened),/不要记住/)
 const done=session(reopened,t.id,null)
 assert.equal(fieldsFor(t,done).goal,'')
 assert.equal(fieldsFor(other,done).goal,'第二条')
 assert.equal(fieldsFor(t,reopened).goal,'第一条')
 assert.equal(session(done,'__proto__').active,done.active)
})
test('Custom research does not prescribe a video, and opting in to an example never erases edited fields',()=>{
 const research=catalog.find(t=>t.id==='research')
 const blank=fieldsFor(research)
 assert.doesNotMatch(blank.delivery,/拍摄/)
 assert.match(withExample(research,blank).delivery,/拍摄/)
 const custom={...blank,delivery:'一页表格',notes:'中文'}
 assert.deepEqual(withExample(research,custom),{...custom,goal:research.example})
 const typed={...custom,goal:'我自己的目标'}
 assert.deepEqual(withExample(research,typed),typed)
})
test('A goal without routing keywords still recommends the workflow of the chosen template',()=>{
 for(const t of catalog){
  const fields=fieldsFor(t)
  const plain=compose({...fields,goal:'导出文件时界面卡顿'},'')
  assert.equal(recommend(plain.text),t.id)
  assert.equal(recommend(compose(withExample(t,fields),'').text),t.id)
 }
})
