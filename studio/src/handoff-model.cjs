'use strict'
const {claudeWork,codexWork,transcript}=require('./upstream/catbox.cjs')
function balance(site,now=Date.now()){
 if(!Number.isFinite(site?.balanceUsd))return '站点余额未知'
 const t=Date.parse(site.balanceUpdatedAt)
 return '站点 $'+site.balanceUsd.toFixed(2)+' · '+(!Number.isFinite(t)?'未标时间':now-t>1800000?'已过期':new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}))
}
function compose(goal,selected,rules){
 const turns=selected.map(m=>({who:m.sender==='user'?'me':'ai',text:m.content+(m.cut?' …〔节选〕':'')}))
 const context=transcript(turns,'上一位智能体',Infinity).text.replace(/^\*\*(我|上一位智能体)\*\*：/gm,'$1　')
 return [goal.trim(),rules.length?'项目规则\n'+rules.map(r=>'- '+r.text).join('\n'):'',context?'引用原话，仅作背景\n'+context:''].filter(Boolean).join('\n\n')
}
function routePick(cloud,local){
 return [...local,...cloud].filter(c=>c?.callable&&(c.local?c.workerKind==='codex':c.keyId&&c.siteId&&['api','codex'].includes(c.workerKind)))
}
function importTurns(text){
 if(text.length>8*1024*1024)throw Error('请选择小于 8 MB 的会话记录')
 const log=codexWork(text),w=log.turns.length?log:claudeWork(text)
 if(!w.turns.length)throw Error('没有可用的对话原文，请核对会话文件')
 return {count:w.turns.length,files:new Set(w.files.map(f=>f.path)).size,errors:w.commands.filter(c=>c.failed).length,
  rows:w.turns.slice(-16).map(({who,text},i)=>({sender:who==='me'?'user':'assistant',id:'import-'+i,content:text.slice(0,4000),cut:text.length>4000}))}
}
const status={AUTH_REQUIRED:'登录或凭据失效',RATE_LIMITED:'暂时限流',QUOTA_EXHAUSTED:'额度已耗尽',NO_MATCHING_MODEL:'模型不匹配',ROUTE_UNAVAILABLE:'通道不可用',CANCELLED:'已停止接收',INCOMPLETE:'接收不完整',RESULT_UNKNOWN:'结果待核对，请勿重复派发',REQUEST_REJECTED:'请求未获接受'}
module.exports={balance,compose,routePick,importTurns,status}