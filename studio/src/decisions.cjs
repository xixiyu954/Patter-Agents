'use strict'
const changed='patter:decisions-changed'
const key=repo=>String(repo||'').trim().replaceAll('/','\\').replace(/\\+$/,'').toLowerCase()
async function requestDecisions(repo,action,values={}){
 if(!key(repo))throw Error('请先选择工作区')
 const r=await window.patter.studioDesk({...values,domain:'decisions',layer:'project',repo,action})
 if(!r?.ok)throw Error(r?.error||'无法读取项目规则，请重试')
 if(['edit','save','revoke'].includes(action))notifyDecisions(repo)
 return r.data
}
// Notify the current window, with no decision content in the event.
// The main process must recheck before sending, even if this event was missed.
function notifyDecisions(repo){
 if(key(repo))window.dispatchEvent(new CustomEvent(changed,{detail:key(repo)}))
}
function subscribeDecisions(repo,refresh){
 const project=key(repo)
 if(!project)return ()=>{}
 const handler=e=>{if(e.detail===project)refresh()}
 window.addEventListener(changed,handler)
 return ()=>window.removeEventListener(changed,handler)
}
async function listDecisions(repo,query=''){
 if(!key(repo))return []
 const page=await requestDecisions(repo,'list',{query})
 return page.items.map(({id,revision,text,source,updatedAt})=>({id,revision,text,source,updatedAt}))
}
async function verifyDecisions(repo,selectedItems){
 if(!Array.isArray(selectedItems))throw Error('请核对已选规则')
 if(!selectedItems.length)return true
 return requestDecisions(repo,'verify',{rows:selectedItems.map(({id,revision,text})=>({id,revision,text}))})
}
module.exports={requestDecisions,listDecisions,verifyDecisions,notifyDecisions,subscribeDecisions}

