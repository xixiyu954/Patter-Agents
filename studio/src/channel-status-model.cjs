'use strict'
const {summary}=require('./channel-model.cjs')
const minute=60000
const rows=[['short','5 小时额度',300],['week','周额度',10080]]
const names={ready:'就绪',unconfigured:'待配置',down:'不可用',degraded:'受限'}
const scrub=(s,fallback='')=>{
 if(typeof s!=='string'||!s.trim())return fallback
 if(/https?:\/\/|[?&#]\w+=|(?:^|\W)(?:sk-|gh[pousr]_|bearer\s|token\s*[:=]|password\s*[:=]|api[-_ ]?key\s*[:=])|[\w.-]+@[\w.-]+\.\w{2,}/i.test(s))return '信息已隐藏'
 return s.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,140)
}
function channelState(c){
 if(!c.local&&(!c.siteId||!c.keyId))return 'unconfigured'
 const health=String(c.health||c.state||'').toLowerCase()
 if(!c.callable||['down','offline'].includes(health))return 'down'
 return health==='degraded'?'degraded':'ready'
}
// A group or local executor may change without a corresponding change in
// worker kind, site or credential. Use the original send's route as well.
function snapshot(p,now){
 const c=p.channel,last=p.messages?.at(-1)
 if(!p.session||!c?.id||c.local||!c.siteId||!c.keyId||p.mustHandoff||p.workspaceMismatch||
   last?.sender!=='assistant'||last.conversationId!==p.session||last.streaming||
   last.authorWorker!==c.workerKind||last.model!==c.model)return
 const q=last.channelQuota
 if(!q||!Number.isSafeInteger(q.at)||q.at>now||q.at<=0)return
 const sent=p.channelStatusSource?.(last)
 if(!sent||sent.local||['id','workerKind','agentId','accountId','profileId','siteId','keyId','groupId','groupName','model'].some(k=>(sent[k]??null)!==(c[k]??null)))return
 const conv=p.conversations?.find(x=>x.id===p.session)
 if(!conv||(conv.workspacePath||'')!==(p.repo||'')||
    ['workerKind','siteId','keyId','model'].some(k=>conv[k]!==c[k]))return
 return q
}
const pad=n=>String(n).padStart(2,'0')
function stamp(at,now){
 const d=new Date(at),today=new Date(now)
 return (d.toDateString()===today.toDateString()?'':(d.getMonth()+1)+'/'+d.getDate()+' ')+pad(d.getHours())+':'+pad(d.getMinutes())
}
function quotaRow(q,[id,label,minutes],now){
 const value=q?.[id],empty={id,label,amount:null,text:'未提供',reset:'',expires:null}
 if(!value)return empty
 // When no reset was supplied, keep only a fresh observation. Never roll
 // the percentage forward into a new window or count down a guessed reset.
 const expires=value.until??q.at+30*minute
 if(!Number.isSafeInteger(expires)||expires<=now||expires>q.at+(minutes+1)*minute)return empty
 const n=value.remaining
 const amount=Number.isFinite(n)&&n>=0&&n<=100?n:null
 const text=amount==null?'未提供':(amount>0&&amount<0.1?'<0.1':amount<100&&amount>99.9?'>99.9':Number(amount.toFixed(1)))+'% 剩余'
 return {id,label,amount,text,expires,reset:value.until?stamp(value.until,now)+' 重置':''}
}
function channelStatus(p,now=Date.now()){
 const c=p.channel||{},source=scrub(c.source,'未选择智能体'),model=scrub(c.model,'未选择模型')
 const state=channelState(c),site=!c.local&&c.siteId?p.sites?.find(s=>s.id===c.siteId):null
 const {group,factor}=summary(c)
 // Local channels may carry a previous model before the agent scan resolves.
 // Use the agent identity at boot as well as when the catalog is ready.
 const localId=c.local&&['antigravity','codex'].includes(c.workerKind)?'ext:'+c.workerKind:''
 const brandId=c.local&&/^(?:(?:ext|local):)?[\w-]{1,60}$/.test(c.agentId||'')?c.agentId:localId
 const detached=c.workerKind==='branch'
 const target=detached?'在驾驶舱选择通道并确认关联':c.local?'本地直连 · 可能联网计费':!c.siteId?'尚未配置中转站':
  [scrub(c.siteName,'未知站点'),scrub(group,'默认分组'),factor==='—'?'':factor].filter(Boolean).join(' · ')
 const quota=snapshot(p,now),windows=rows.map(row=>quotaRow(quota,row,now))
 const active=windows.some(w=>w.amount!=null||w.reset)
 const updated=Date.parse(site?.balanceUpdatedAt)
 const knownUpdate=Number.isFinite(updated)&&updated>0&&updated<=now
 const freshUntil=knownUpdate?updated+30*minute:null
 const stale=freshUntil!=null&&freshUntil<=now
 const amount=site?.balanceUsd
 const balance=site?{
  label:Number.isFinite(amount)?'$'+amount.toFixed(2):'未知',
  stamp:!knownUpdate?'':stamp(updated,now),
  stale,canSync:typeof p.syncSite==='function'&&!p.disabled
 }:null
 const changes=windows.map(w=>w.expires).concat(freshUntil).filter(t=>t>now)
 return {
  source,model,target,brand:{name:source,model,id:brandId||(/^ext:[\w-]{1,60}$/.test(c.agentId)?c.agentId:'')},
  state,label:detached?'待关联':names[state],balance,windows,
  observed:active?stamp(quota.at,now):'',
  next:changes.length?Math.min(...changes):null
 }
}
module.exports={channelStatus}
