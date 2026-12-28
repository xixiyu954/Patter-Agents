'use strict'
// Each window owns one of these. No serialization or module-global conversation data.
function createSessionState(){
 const projects=new Map()
 function scope(repo,id){
  const project=repo||''
  if(!projects.has(project))projects.set(project,new Map())
  const slots=projects.get(project)
  if(!slots.has(id)){
   let draft='',revision=0,edit=null,open=false,task=null
   slots.set(id,Object.freeze({
    getDraft:()=>draft,
    setDraft(text){draft=text;return ++revision},
    restoreDraft(text,expected){if(revision===expected){draft=text;revision++}},
    getEdit:()=>edit,setEdit(value){edit=value},
    requestOpen(){open=true},consumeOpen(){const once=open;open=false;return once},
    getTask:()=>task,setTask(value){task=value}
   }))
  }
  return slots.get(id)
 }
 return {scope}
}
module.exports={createSessionState}
