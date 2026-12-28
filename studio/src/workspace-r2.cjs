'use strict'
const {appendDraft,presets}=require('./pocket-model.cjs')

// Renderer lifetime only. Never serialize a half-completed form or query.
function createShelf(limit=8){
 const entries=new Map()
 return {
  get:key=>entries.get(key)||null,
  put(key,row){
   entries.delete(key)
   if(row)entries.set(key,row)
   if(entries.size>limit)entries.delete(entries.keys().next().value)
  }
 }
}
const formShelf=createShelf()
function insertAt(text,part,range){
 if(!range){
  const next=appendDraft(text,part)
  return {next,a:text.length,b:text.length,caret:next.length}
 }
 const [a,b]=range
 if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<a||b>text.length)throw Error('插入位置已变化，请重新选择')
 const body=appendDraft('',part)
 const next=text.slice(0,a)+body+text.slice(b)
 if(!next.isWellFormed())throw Error('请重新选择完整文字')
 if(next.length>65536)throw Error('草稿超过 65,536 字，请缩短后再插入')
 return {next,a,b,caret:a+body.length}
}
const shortcuts=[
 ...presets.map((f,i)=>({id:f.id,label:f.title,tab:'forms',icon:['notes','check','pen'][i],alias:['brief 简报 项目','review 检查 验收','translate 翻译 译文'][i]})),
 {label:'项目记忆',tab:'memory',icon:'shelf',alias:'memory 规则'},
 {label:'查找与收藏',tab:'chat',icon:'search',alias:'find search 搜索'},
 {label:'成果预览',tab:'artifacts',icon:'box',alias:'artifacts 版本 对比 代码'}
]
function commands(text,caret,personal=[]){
 if(caret<1||caret>text.length||caret<text.length&&text[caret]!=='\n')return []
 const line=text.slice(Math.max(0,caret-52),caret)
 const token=/(?:^|\n)\/([^/\s\\]{0,48})$/u.exec(line)
 if(!token||caret>52&&token.index===0&&line[0]==='/')return []
 const q=token[1].toLocaleLowerCase()
 const mine=personal.map(f=>({id:f.id,label:f.title,icon:'notes',tab:'forms',alias:'我的'}))
 const list=[...shortcuts,...mine].filter(x=>!q||(x.label+' '+x.alias).toLocaleLowerCase().includes(q))
 const range=[caret-token[1].length-1,caret]
 return list.map(x=>({...x,range}))
}
function findLiteral(text,query,limit=450){
 const q=query.trim().slice(0,128)
 if(!q||!text||limit<=0)return []
 const pattern=new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu')
 const out=[]
 for(const m of text.matchAll(pattern)){
  out.push([m.index,m.index+m[0].length])
  if(out.length>=limit)break
 }
 return out
}
module.exports={createShelf,formShelf,insertAt,commands,findLiteral}
