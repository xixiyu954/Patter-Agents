'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {createSessionState}=require('../src/features/session/state.cjs')
const {inspect,accept,forget}=require('../src/features/session/attachment-vm.cjs')
const {preview}=require('../src/attachments.cjs')
const repo='D:\\Studio\\clips'
const file={name:'scene.md',text:'首行\r\n第二行'}
const original='分析这段文本'
const plan={repo,session:'a',goal:original}

test('preview remains transient; a confirmed Windows excerpt stays removable when switching views',async()=>{
 const state=createSessionState(),studio=state.scope(repo,'a')
 const item=await preview(new File([file.text],file.name))
 assert.equal(inspect(studio,original).index,-1)
 const {draft,at}=accept(studio,original,item,2,plan)
 assert.equal(draft.includes('\r'),false)
 assert.equal(draft.slice(at),original.slice(2))
 for(let i=0;i<5;i++){
  const current=state.scope(repo,'a')
  const {applied,index}=inspect(current,draft)
  assert.equal(applied.name,file.name)
  assert.equal(index,2)
  assert.equal(applied.previous,plan)
  assert.equal(draft.split('【文件 · ').length,2)
  assert.equal(draft.slice(0,index)+draft.slice(index+applied.block.length),original)
 }
 const edited='附记：'+draft
 const cockpit=state.scope(repo,'a')
 const {index,applied}=inspect(cockpit,edited)
 assert.equal(edited.slice(0,index)+edited.slice(index+applied.block.length),'附记：'+original)
 forget(cockpit,applied)
 assert.equal(inspect(studio,draft).index,-1)
})

test('an identical draft never grants another project, session, or window an attachment',()=>{
 const state=createSessionState(),source=state.scope(repo,'a')
 const {draft}=accept(source,original,file,0,plan)
 for(const foreign of [state.scope(repo,'b'),state.scope('E:\\Studio','a'),state.scope('','a'),createSessionState().scope(repo,'a')]){
  assert.deepEqual(inspect(foreign,draft),{applied:undefined,index:-1})
  assert.equal(foreign.getDraft(),'')
 }
 assert.equal(inspect(source,draft).index,0)
 assert.equal(source.getDraft(),'')
})

test('editing the attached block or creating two identical copies makes removal unsafe',()=>{
 const source=createSessionState().scope(repo,'a')
 const {draft}=accept(source,original,file,0,plan)
 const {applied}=inspect(source,draft)
 for(const text of [draft.replace('首行','用户已编辑'),draft+applied.block,'']){
  assert.equal(inspect(source,text).index,-1)
 }
 forget(source,applied)
 assert.equal(inspect(source,draft).applied,undefined)
 const newer=accept(source,original,{name:'new.txt',text:'刚选取'},1,null)
 forget(source,applied)
 assert.equal(inspect(source,newer.draft).applied.name,'new.txt')
})
