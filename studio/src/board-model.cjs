'use strict'
const stages=[
 {id:'todo',label:'待办',icon:'pen',hint:'写下目标和要求'},
 {id:'in_progress',label:'进行中',icon:'pulse',hint:'派发后跟踪进度'},
 {id:'review',label:'待审阅',icon:'eye',hint:'查看会话和结果'},
 {id:'done',label:'已完成',icon:'check',hint:'随时可以重新打开'}
]
const actions={todo:['dispatch','done'],in_progress:['review','done'],review:['done'],done:['todo']}
// TASKS_CREATE accepts 200K. The conversation selector's 256K is rejected here.
const budgets=[1000,200,128,32]
const efforts=['xhigh','high','medium','low','off']
const normalize=s=>s.normalize('NFKC').trim().toLowerCase()

// Only index the visible fields. Never stringify channel objects or React nodes.
function prepareCards(tasks,resolve){
 return tasks.map(task=>{
  const source=resolve(task),r=source.route
  const text=normalize([task.title,task.description,task.modelId,r.agent,r.station,r.group,r.model,r.label].join('\n'))
  return {task,source,text}
 })
}
function filterCards(rows,term='',filter='all'){
 const words=normalize(term).split(/\s+/).filter(Boolean)
 const columns=stages.filter(s=>filter==='all'||s.id===filter||(filter==='open'&&s.id!=='done'))
   .map(stage=>({...stage,cards:[]}))
 const byId=new Map(columns.map(c=>[c.id,c.cards]))
 for(const row of rows){
  const cards=byId.get(row.task.status)
  if(cards&&words.every(w=>row.text.includes(w)))cards.push(row)
 }
 return columns
}
module.exports={stages,actions,budgets,efforts,prepareCards,filterCards}
