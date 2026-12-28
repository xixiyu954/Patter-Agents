'use strict'
// The host projects a subset of each manifest into its live agent list.
// Only use the shipped catalog for labels. Installation stays with the host.
const {getExternalAgentManifest}=require('../runtime/out/shared/externalAgentCatalog.js')
const sources={builtin:'内置',global:'全局',github:'GitHub'}
const categories={
 development:'开发',design:'设计',office:'办公',writing:'写作',research:'研究',data:'数据',
 productivity:'效率',automation:'自动化',marketing:'营销',other:'其他'
}
const status={enabled:'已启用',disabled:'已停用',missing:'未安装',blocked:'已阻止',installed:'已安装'}
const order={enabled:0,disabled:1,missing:2}
const clean=value=>typeof value==='string'?value.trim():''
const normalize=text=>text.normalize('NFKC').toLowerCase()
const version=v=>/^\d/.test(v)?'v'+v:v

function indexCatalog(kind,items){
 const agents=kind==='agents',skills=kind==='skills'
 const rows=items.map((item,i)=>{
  const id=(skills&&clean(item.skillId))||clean(item.id)
  const manifest=agents?getExternalAgentManifest(id):null
  const name=clean(item.name)
  const label=clean(item.displayName)||name||id||(agents?'未命名智能体':'未命名技能')
  const provider=agents?manifest?.vendor||clean(item.family):
   skills?sources[item.source]||clean(item.source):[item.owner,item.repo].filter(Boolean).join('/')
  const state=kind==='hub'?(item.installed?'installed':'missing'):
   agents&&!item.installed?'missing':skills&&item.trustState==='blocked'?'blocked':
   item.enabled?'enabled':'disabled'
  const info=agents?manifest?.runModeLabel:skills?version(clean(item.version)):categories[item.category]||clean(item.category)
  const description=clean(item.description)||clean(item.summary)||manifest?.description||''
  const tags=Array.isArray(item.tags)?item.tags.filter(t=>typeof t==='string'):[]
  const text=normalize([label,id,name,provider,info,item.version,description,status[state],...tags].join(' '))
  return {item,id,key:id||'missing-'+i,label,provider,info,description,state,tags,text,version:version(clean(item.version)),manifest}
 })
 return agents?rows.sort((a,b)=>order[a.state]-order[b.state]):rows
}
function filterCatalog(rows,query='',state='all'){
 const terms=normalize(query.trim()).split(/\s+/).filter(Boolean)
 return rows.filter(row=>(state==='all'||row.state===state)&&terms.every(term=>row.text.includes(term)))
}
// Deriving the page from the selection keeps a refreshed entry in view.
function catalogPage(rows,key,size=50){
 const index=Math.max(0,rows.findIndex(row=>row.key===key))
 const start=Math.floor(index/size)*size
 return {current:rows[index],index,start,size,items:rows.slice(start,start+size)}
}
module.exports={indexCatalog,filterCatalog,catalogPage,status}
