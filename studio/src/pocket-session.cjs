'use strict'
const {requestDecisions}=require('./decisions.cjs')
const {savedForms,updateForm}=require('./pocket-model.cjs')
async function space(repo,session,crypto=globalThis.crypto){
 const root=String(repo||'').trim().replaceAll('/','\\').replace(/\\+$/,'').toLowerCase()
 const key=async s=>{
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('').slice(0,40)
 }
 const prefix='patter932.pocket.'+await key(JSON.stringify(root?['project',root]:['unbound',session||null]))
 return {forms:prefix+'.forms',options:prefix+'.options',stars:session?prefix+'.'+await key(JSON.stringify(['session',session]))+'.stars':null}
}
function read(key,fallback,storage=localStorage){
 if(!key)return fallback
 const item=storage.getItem(key)
 if(item==null)return fallback
 try{return JSON.parse(item)}catch{throw Error('保存记录损坏，已保留原数据')}
}
function change(key,value,storage=localStorage){
 if(!key)throw Error('请先选择会话')
 try{storage.setItem(key,JSON.stringify(value))}catch{throw Error('本地空间不足或不可用，请重试')}
 return value
}
function forms(scope,storage){return savedForms(read(scope.forms,[],storage))}
function writeForm(scope,form,remove,storage){
 return change(scope.forms,updateForm(forms(scope,storage),form,remove),storage)
}
function stars(scope,storage){
 const value=read(scope.stars,[],storage)
 if(!Array.isArray(value)||value.some(v=>typeof v!=='string'))throw Error('收藏记录无法读取')
 return new Set(value)
}
function toggleStar(scope,id,storage){
 if(typeof id!=='string'||!id.trim()||!id.isWellFormed()||id.includes('\0'))throw Error('请先选择有效消息')
 const ids=stars(scope,storage)
 if(ids.has(id))ids.delete(id)
 else ids.add(id)
 if(ids.size>500)throw Error('每个会话最多收藏 500 条消息')
 change(scope.stars,Array.from(ids),storage)
 return ids
}
function options(scope,storage){
 const o=read(scope.options,{},storage)
 const between=(v,a,b,x)=>Number.isInteger(v)&&v>=a&&v<=b?v:x
 return {suggest:o?.suggest!==false,limit:between(o?.limit,1,5,4),threshold:between(o?.threshold,0,100,30)}
}
async function loadRules(repo,active=()=>true,request=requestDecisions){
 if(!repo||!active())return []
 let result=[],offset=0
 do{
  const {items,total}=await request(repo,'list',{filter:'active',offset})
  if(!active())return []
  result.push(...items.slice(0,500-offset))
  offset+=items.length
  if(!items.length||offset>=total)break
 }while(offset<500)
 return result.filter(x=>x.state==='active')
}
function source(candidate,session){
 return ('会话提炼 · '+candidate.reason+' · '+String(session||'').slice(0,50)+' / '+String(candidate.sourceId||'').slice(0,58)).slice(0,160)
}
module.exports={space,forms,writeForm,options,stars,toggleStar,change,loadRules,source}
