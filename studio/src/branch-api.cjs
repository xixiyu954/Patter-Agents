'use strict'
async function ask(scope,action,fields={}){
 const reply=await window.patter.studioDesk({...scope,...fields,domain:'branch',action})
 if(!reply?.ok)throw Error(reply?.error||'无法读取会话分支，请重试')
 return reply.data
}
const discard=(scope,t)=>{if(t)ask(scope,'discard',{token:t}).catch(()=>{})}
module.exports={ask,discard}
