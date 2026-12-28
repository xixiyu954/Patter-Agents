'use strict'
const test=require('node:test'),a=require('node:assert/strict')
const {choose,report,dimensions}=require('../src/video-compare.cjs')
const files=['a.mp4','b.webm'].map((name,i)=>({name,size:300+i,lastModified:i,path:'private',type:'video/'+name.split('.')[1]}))
test('仅接受两份非空本机视频，顺序由盲评随机位决定',()=>{
 a.deepEqual(choose(files,0),files)
 a.deepEqual(choose(files,1),files.slice().reverse())
 for(const bad of [[],[files[0]],files.concat(files),[files[0],files[0]],[files[1],{...files[0],size:0}],[files[1],{...files[0],name:'URL.m3u8'}]])a.throws(()=>choose(bad,0))
})
test('揭晓须先完成所有维度，结果包含逐项分差但无本机路径',()=>{
 const marks=dimensions.map(()=>[5,3])
 for(const bad of [[],[[1,1]],dimensions.map(()=>[1,6]),dimensions.map(()=>[0,2])])a.throws(()=>report(files,bad,''))
 const r=report(files,marks,' 观察记录 ')
 a.equal(r.评分[0].差值,2);a.equal(r.备注,'观察记录');a.doesNotMatch(JSON.stringify(r),/private/)
})
