'use strict'

// Unknown balances have no meter. Zero is a measured value.
const water=ratio=>Number.isFinite(ratio)&&ratio>=0&&ratio<=1?ratio*100:null
const normal=s=>String(s??'').normalize('NFKC').trim().toLowerCase()
function bySite(items){
 const grouped=new Map()
 for(const item of items||[]){
  if(!grouped.has(item.siteId))grouped.set(item.siteId,[])
  grouped.get(item.siteId).push(item)
 }
 return grouped
}
function siteRows({analytics,sites,keys,lots,groups}){
 const pools=new Map((analytics?.pools||[]).map(pool=>[pool.siteId,pool]))
 const byKey=bySite(keys),byLot=bySite(lots),byGroup=bySite(groups)
 // A failed analytics request must not hide the configured sites.
 return (sites||[]).map(site=>{
  const id=site.id,siteKeys=byKey.get(id)||[]
  const pool={...site,...pools.get(id),siteId:id,siteName:site.name}
  if(!pools.has(id)){
   pool.enabledKeyCount=siteKeys.filter(k=>k.enabled).length
   if(pool.enabledKeyCount||site.hasLoginSession){
    if(Number.isFinite(site.balanceUsd)&&site.balanceUsd<=1)pool.health='low_balance'
    else if(site.lastProbeOk===false)pool.health='cooldown'
   }
  }
  return {pool,keys:siteKeys,lots:byLot.get(id)||[],groups:byGroup.get(id)||[]}
 })
}
function filterSites(rows,term,filter){
 const parts=normal(term).split(/\s+/).filter(Boolean)
 return rows.filter(({pool,keys})=>{
  if(filter==='missing'&&pool.enabledKeyCount>0)return false
  if(filter==='low'&&pool.health!=='low_balance')return false
  if(filter==='cooldown'&&pool.health!=='cooldown')return false
  if(!parts.length)return true
  const text=normal([pool.siteName,pool.baseUrl,pool.panelKind,...keys.map(k=>k.label)].join(' '))
  return parts.every(part=>text.includes(part))
 })
}
function groupName(g){
 const name=g.groupName.trim()
 return Number.isFinite(g.multiplier)&&!/\d+(?:\.\d+)?\s*x$/i.test(name)?name+' · '+g.multiplier+'x':name
}
function keyGroups(groups,id,selectedId){
 const unique=new Map()
 for(const g of groups||[])if(g.siteId===id){
  const name=g.groupName.trim().toLowerCase()
  if(!selectedId||unique.get(name)?.id!==selectedId)unique.set(name,g)
 }
 return [...unique.values()].map(g=>({id:g.id,label:groupName(g)}))
}
function amount(raw){
 const str=String(raw??'').trim()
 return /^(?:\d+\.?\d*|\.\d+)$/.test(str)&&Number.isFinite(Number(str))?Number(str):null
}
function lotIssue(cny,usd){
 if(amount(cny)===null)return '请填写实付人民币金额，免费领取可填 0。'
 if(!(amount(usd)>0))return '到账美元必须大于 0。'
 return ''
}
module.exports={water,siteRows,filterSites,keyGroups,groupName,amount,lotIssue}
