'use strict'
const normalize=value=>String(value??'').normalize('NFKC').toLowerCase().replaceAll('×','x').trim()
function summary(channel){
 const raw=String(channel.groupName||'').trim()
 const has=Number.isFinite(channel.multiplier)&&channel.multiplier>=0
 const suffix=raw.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*[x×]$/i)
 const group=has&&suffix&&Number(suffix[1])===channel.multiplier?raw.slice(0,suffix.index).trim():raw
 const factor=has?Number(channel.multiplier.toFixed(8))+'×':'—'
 return {group:group||'默认分组',factor}
}
function indexChannels(channels,agents,localRoute){
 const groups=new Map()
 for(const item of channels){
  const id='cloud:'+item.model
  const state=!item.keyId?'key':item.callable?'ready':'blocked'
  const display=summary(item)
  const text=normalize([item.model,item.siteName,item.groupName,display.group,display.factor,item.protocol,item.hint,'中转 云端 API 内置灵枢',state==='ready'?'可用 就绪':state==='key'?'待配密钥 未配置':'暂停 不可用'].join(' '))
  if(!groups.has(id))groups.set(id,{id,kind:'cloud',label:item.model,rows:[]})
  groups.get(id).rows.push({item,state,text,...display})
 }
 const rank={ready:0,key:1,blocked:2}
 for(const entry of groups.values())entry.rows.sort((a,b)=>rank[a.state]-rank[b.state])
 for(const item of agents){
  const id='local:'+item.id,route=localRoute(item)
  const state=item.installed&&item.enabled!==false&&route?.callable?'ready':'manage'
  const text=normalize([item.name,item.id,item.family,item.version,item.description,'本机 智能体 CLI',item.installed?(item.enabled===false?'已安装 已停用':'已安装'):'未安装',state==='ready'?'可用 就绪':'管理'].join(' '))
  groups.set(id,{id,kind:'local',label:item.name,rows:[{item,state,text}]})
 }
 return Array.from(groups.values())
}
function filterChannels(index,{query='',tab='all',ready=false,current=''}) {
 const terms=normalize(query).split(/\s+/).filter(Boolean)
 const results=[]
 for(const entry of index){
  if(tab!=='all'&&entry.kind!==tab)continue
  const rows=entry.rows.filter(row=>(!ready||row.state==='ready')&&terms.every(term=>row.text.includes(term)))
  if(!rows.length)continue
  const count=rows.filter(row=>row.state==='ready').length
  const priority=entry.id===current?0:count?1:entry.kind==='cloud'?2:3
  results.push({...entry,rows,count,priority})
 }
 return results.sort((a,b)=>a.priority-b.priority)
}
const chunk=(list,page,size)=>list.slice(page*size,(page+1)*size)
module.exports={indexChannels,filterChannels,summary,chunk}
