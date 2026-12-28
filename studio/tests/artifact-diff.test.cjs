'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {compareVersions,referenceVersion,changedPart}=require('../src/artifact-diff.cjs')

test('reference defaults to previous, goes forward for first and ignores unknown or self comparisons',()=>{
 const versions=Object.freeze([{id:'x'},{id:'y'},{id:'z'}])
 assert.equal(referenceVersion(versions,versions[2]),versions[1])
 assert.equal(referenceVersion(versions,versions[0]),versions[1])
 assert.equal(referenceVersion(versions,versions[2],'x'),versions[0])
 assert.equal(referenceVersion(versions,versions[2],'z'),versions[1])
 assert.equal(referenceVersion(versions,versions[1],'other-group'),versions[0])
 assert.equal(referenceVersion(versions.slice(0,1),versions[0]),undefined)
})
test('keeps exact line numbers, orders removals before additions and groups adjacent revisions',()=>{
 const d=compareVersions('a\nx\nb\nc\nd','a\ny\nz\nb\nd')
 assert.deepEqual(d.blocks,[1,5])
 assert.deepEqual(d.rows.map(r=>[r.kind,r.old,r.now,r.text]),[
  ['same',1,1,'a'],['remove',2,null,'x'],['add',null,2,'y'],['add',null,3,'z'],
  ['same',3,4,'b'],['remove',4,null,'c'],['same',5,5,'d']
 ])
 assert.deepEqual(d.stats,{added:1,removed:1,modified:1})
 assert.equal(d.coarse,false)
})
test('reversing direction swaps the counts and retains inert text including markup',()=>{
 const source='显示\n<script>doNotRun()</script>\n\n  '
 const a=compareVersions('显示',source),b=compareVersions(source,'显示')
 assert.deepEqual(a.stats,{added:3,removed:0,modified:0})
 assert.deepEqual(b.stats,{added:0,removed:3,modified:0})
 assert.deepEqual(a.rows.filter(r=>r.kind==='add').map(r=>r.text),['<script>doNotRun()</script>','','  '])
 assert.deepEqual(compareVersions('one\r\ntwo','one\ntwo').blocks,[])
 assert.deepEqual(compareVersions('a','a\n').stats,{added:1,removed:0,modified:0})
 assert.deepEqual(compareVersions('','a').stats,{added:1,removed:0,modified:0})
})
test('inline changes stay on Unicode boundaries, including a shared high surrogate',()=>{
 assert.deepEqual(changedPart('天🌤蓝','天🌥蓝'),['天','🌤','蓝'])
 assert.deepEqual(changedPart('aaa','aa'),['aa','a',''])
 assert.deepEqual(changedPart('a☔z','az'),['a','☔','z'])
})
test('large sparse changes retain their positions, oversized and dissimilar files have bounded fallbacks',()=>{
 const lines=Array.from({length:7000},(_,i)=>'quote '+i)
 const edited=lines.with(20,'new A').with(6995,'new B')
 const d=compareVersions(lines.join('\n'),edited.join('\n'))
 assert.equal(d.blocks.length,2)
 assert.deepEqual(d.blocks.map(i=>d.rows[i].old),[21,6996])
 assert.equal(d.coarse,false)
 assert.ok(d.rows.length<30)
 assert.equal(compareVersions('a\n'.repeat(3000),'b\n'.repeat(3000)).coarse,true)
 assert.equal(compareVersions('a'.repeat(700000),'b').limited,true)
 assert.equal(compareVersions('\n'.repeat(40000),'b').limited,true)
})
test('small edits with repeated lines round trip both inputs and totals',()=>{
 let seed=1234
 const n=k=>((seed=seed*16807%2147483647)%k)
 const sample=()=>Array.from({length:n(6)+1},()=>String(n(3)))
 for(let i=0;i<400;i++){
  const a=sample(),b=sample(),{rows,stats,blocks}=compareVersions(a.join('\n'),b.join('\n'))
  if(!blocks.length)assert.deepEqual(a,b)
  else{
   assert.deepEqual(rows.filter(r=>r.old).map(r=>r.text),a)
   assert.deepEqual(rows.filter(r=>r.now).map(r=>r.text),b)
   assert.equal(stats.added-stats.removed,b.length-a.length)
  }
 }
})
