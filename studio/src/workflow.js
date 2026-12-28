'use strict'
const {recommend,templates}=require('./plan')
const fresh=kind=>({kind,rows:templates(kind),selected:templates(kind)[0].id,stack:[]})
function start(goal,repo,session){
 return {goal,repo,session,sets:{},...fresh(recommend(goal))}
}
function changeKind(state,kind){
 if(state.kind===kind)return state
 const {kind:current,rows,stack,selected}=state
 const sets={...state.sets,[current]:{kind:current,rows,stack,selected}}
 return {...state,sets,...(sets[kind]||fresh(kind)),last:null}
}
function edit(state,id,patch,when=0){
 const fields=Object.keys(patch)
 const key=fields.length===1&&['title','prompt'].includes(fields[0])?id+'/'+fields[0]:null
 const coalesce=when&&key&&key===state.last?.key&&when-state.last.when<700
 const rows=state.rows.map(r=>r.id===id?{...r,...(patch.engine?{channelId:undefined,modelId:undefined}:{}),...patch}:r)
 const stack=coalesce?state.stack:[...state.stack.slice(-11),{rows:state.rows,selected:id}]
 return {...state,selected:id,rows,stack,last:{key,when}}
}
function undo(state){
 if(!state.stack.length)return state
 return {...state,...state.stack.at(-1),stack:state.stack.slice(0,-1),last:null}
}
module.exports={start,edit,undo,changeKind}
