'use strict'
const {appendDraft}=require('./pocket-model.cjs')
const {display}=require('./features/session/connections-model.cjs')
const tabs=[['overview','概览'],['workbench','项目接力'],['sessions','会话'],['usage','额度与用量'],['requests','请求']]
const validTab=id=>tabs.some(([key])=>key===id)?id:'overview'
const currentId=p=>p.session||p.activeConvId||''
const locked=p=>!!(p.disabled||p.streaming||p.creating||p.ready===false)
const fmt=n=>Number.isFinite(n)?n.toLocaleString('zh-CN'):'未提供'

// Small, renderer-safe helpers for the Agent HUD.  The HUD deliberately only
// consumes data that the host already exposes.  Missing vendor fields remain
// unknown instead of being inferred from another route or account.
const safeText=(value,fallback='')=>{
  if(value==null)return fallback
  const text=String(value).replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim()
  return text||fallback
}
const modelName=channel=>display(channel?.model,'未选择模型')
const agentName=(channel,status)=>display(status?.source||channel?.source||channel?.agentId,'未选择智能体')
const projectName=repo=>{
  const text=safeText(repo,'个人空间')
  return text.split(/[\\/]/).filter(Boolean).at(-1)||'个人空间'
}
const stamp=at=>{
  const n=Number(at)
  if(!Number.isFinite(n)||n<=0)return '时间未提供'
  try{return new Date(n).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}catch{return '时间未提供'}
}
const stateLabel=state=>({running:'运行中',waiting:'等待处理',blocked:'待确认',completed:'已完成',ended:'已结束',error:'出错'}[state]||'可继续')
const stateTone=state=>({running:'running',waiting:'waiting',blocked:'blocked',completed:'done',ended:'ended',error:'error'}[state]||'idle')
const sessionState=(row,activeId,streaming,pending=0)=>{
  if(row?.id===activeId&&streaming)return 'running'
  if(row?.id===activeId&&pending>0)return 'blocked'
  if(row?.ended||row?.status==='ended')return 'ended'
  if(row?.status==='failed')return 'error'
  if(row?.id===activeId&&!['running','blocked','completed','error'].includes(row?.status))return 'waiting'
  return ['running','waiting','blocked','completed','error'].includes(row?.status)?row.status:'idle'
}
function searchSessions(rows,query='',filter='all',repo=''){
 const terms=query.trim().toLowerCase().split(/\s+/).filter(Boolean)
 return rows.filter(row=>{
  if(filter==='local'&&row.workspace!==(repo||'未绑定工作区'))return false
  if(filter==='running'&&row.state!=='running')return false
  if(filter==='active'&&!['running','waiting','blocked','error'].includes(row.state))return false
  if(filter==='error'&&row.state!=='error')return false
  if(filter==='ended'&&!['ended','completed'].includes(row.state))return false
  const corpus=[row.title,row.project,row.workspace,row.model,row.agent,row.label].join(' ').toLowerCase()
  return terms.every(t=>corpus.includes(t))
 })
}
function sessions(p={}){
  const list=Array.isArray(p.conversations)?p.conversations:[]
  const active=currentId(p)
  // The editor can temporarily show a newly chosen root before an empty
  // conversation is rebound. Both persisted owners must match the slot.
  const owner=active&&list.find(row=>row?.id===active)
  const sameProject=!!owner&&!p.workspaceMismatch&&(owner.workspacePath||'')===(p.repo||'')
  return list.filter(row=>row&&row.id).map(row=>{
    const state=sessionState(row,active,!!p.streaming,Number(p.pending)||0)
    return {
      id:row.id,
      title:safeText(row.title,'新会话'),
      project:projectName(row.workspacePath),
      workspace:safeText(row.workspacePath,'未绑定工作区'),
      canReceive:sameProject&&row.id!==active&&(row.workspacePath||'')===(p.repo||'')&&!['running','ended'].includes(state),
      model:modelName(row),
      agent:display(row.source||row.agentId||row.workerKind,'智能体'),
      state,
      label:stateLabel(state),
      tone:stateTone(state),
      updatedAt:Number(row.updatedAt||row.lastMessageAt||row.createdAt)||0,
      branch:row.workerKind==='branch'
    }
  }).sort((a,b)=>{
    const priority={running:0,blocked:1,waiting:2,error:3,idle:4,completed:5,ended:6}
    return Number(b.id===active)-Number(a.id===active)||(priority[a.state]??9)-(priority[b.state]??9)||b.updatedAt-a.updatedAt
  })
}
const quotaRows=(status,now=Date.now())=>Array.isArray(status?.windows)?status.windows.filter(Boolean).map((row,index)=>{
  const fresh=row.expires==null||Number.isFinite(row.expires)&&row.expires>now
  const amount=fresh&&Number.isFinite(row.amount)&&row.amount>=0&&row.amount<=100?row.amount:null
  // Cockpit can return a numeric balance without a percentage denominator.
  const balance=fresh&&row.amount===null&&/^cockpit-\d+$/.test(row.id)&&typeof row.text==='string'&&
    /^余额 \d[\d,.]*(?: \/ \d[\d,.]*)?$/.test(row.text)
  return {id:safeText(row.id,'quota-'+index),label:display(row.label,'额度'),amount,known:amount!==null||balance,
    text:amount!==null?display(row.text,row.amount+'% 剩余'):balance?row.text:'未提供',
    reset:display(fresh?row.reset:null,'重置时间未提供')}
}):[]
function usage(p={},status={}){
  // The analytics feed spans several sites and accounts. Only the recorded
  // send route can attribute a reply to the current channel.
  const id=currentId(p),channel=p.channel
  const owner=p.conversations?.find(row=>row?.id===id)
  const valid=id&&channel?.id&&channel.model&&channel.workerKind&&owner&&!p.workspaceMismatch&&!p.mustHandoff&&
    (owner.workspacePath||'')===(p.repo||'')&&typeof p.channelStatusSource==='function'
  const replies=valid&&Array.isArray(p.messages)?p.messages.filter(m=>{
    if(m?.sender!=='assistant'||m.streaming||m.conversationId!==id||m.model!==channel.model||
       m.authorWorker!==channel.workerKind)return false
    const sent=p.channelStatusSource(m)
    return sent&&['id','local','agentId','workerKind','accountId','profileId','siteId','keyId','groupId','groupName','model']
      .every(k=>(sent[k]??null)===(channel[k]??null))
  }):[]
  const last=replies.at(-1)
  const tokens=last?.usage?.total_tokens??last?.tokens
  const cost=last?.costCny
  return {
    calls:replies.length||null,
    tokens:Number.isSafeInteger(tokens)&&tokens>=0?tokens:null,
    costCny:Number.isFinite(cost)&&cost>0?cost:null,
    quota:quotaRows(status),
    observed:safeText(status.observed,'未提供'),
    source:status.source==='本地直连'?'本地通道':display(status.source||status.target,'当前通道')
  }
}
function snapshot(p={},status={}){
  const rows=sessions(p)
  const active=rows.filter(row=>['running','waiting','blocked'].includes(row.state))
  const current=rows.find(row=>row.id===currentId(p))||null
  const stats=usage(p,status)
  const state=p.streaming?'running':Number(p.pending)>0?'blocked':current?.state||'waiting'
  return {
    sessions:rows,active,current,
    project:projectName(p.repo),
    agent:agentName(p.channel,status),model:modelName(p.channel),
    state,stateLabel:state==='waiting'?'等待输入':stateLabel(state),
    quota:stats.quota,usage:stats,
    pending:Number.isSafeInteger(p.pending)&&p.pending>0?p.pending:0,
    hasApproval:typeof p.approvals==='function',
    canSelect:typeof p.selectConv==='function',
    canDraft:typeof p.setDraft==='function'&&typeof p.draft==='string'&&!locked(p)&&!p.workspaceMismatch
  }
}
function appendMessage(p,target,message,parallel=false){
  if(locked(p)||p.workspaceMismatch)throw Error('会话正在处理或工作区已变化，请稍后重试。')
  if(currentId(p)&&p.handoffHost?.active?.({sourceId:currentId(p),repo:p.repo||''})===false)
    throw Error('当前会话已变化，请重新打开。')
  if(target===''){
    if(typeof p.setDraft!=='function')throw Error('请在驾驶舱编辑当前草稿。')
    const next=appendDraft(p.draft,message)
    p.setDraft(next)
    if(p.plan&&p.plan.goal!==next.trim()){p.setPlan?.(null);p.setStage?.('compose')}
    return '当前会话'
  }
  const row=sessions(p).find(r=>r.id===target&&r.canReceive)
  if(!row||typeof p.sessionState?.scope!=='function')throw Error('目标会话已变化，请在当前工作区重新选择。')
  if(parallel)throw Error('请先退出分屏，再向其他会话追加草稿。')
  const slot=p.sessionState.scope(p.repo||'',target)
  if(slot.getTask())throw Error('目标会话正在运行，请稍后重试。')
  slot.setDraft(appendDraft(slot.getDraft(),message))
  return row.title
}
module.exports={searchSessions,safeText,modelName,agentName,projectName,stamp,stateLabel,stateTone,sessionState,sessions,quotaRows,usage,snapshot,
  appendMessage,tabs,validTab,currentId,locked,fmt}
