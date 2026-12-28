'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {DatabaseSync}=require('node:sqlite')
const {runWorkstationMigrations,validateWorkstationSchema}=require('../runtime/out/stage12/main/workstation/workstationDbMigration')
const {createFlows}=require('../src/flows.cjs')
const {templates}=require('../src/plan')
function install(db){
 for(const root of ['runtime','extensions']){
  const dir=root+'/out/main/db/p621Schema'
  for(const file of fs.readdirSync(dir).sort()){
   if(file==='index.js')continue
   for(const sql of require('../'+dir+'/'+file).sql)db.exec(sql)
  }
 }
}
for(const oldFirst of [true,false]){
 test('原舰队工作流与新建计划共存 · '+(oldFirst?'已存在的工作区':'首次启动'),()=>{
  const db=new DatabaseSync(':memory:')
  try{
   db.exec('PRAGMA foreign_keys=ON')
   if(!oldFirst)install(db)
   runWorkstationMigrations(db)
   db.exec("INSERT INTO workflows(id,name,workspace_root,definition_json,created_at,updated_at) VALUES('a','old','demo','{}','1','1')")
   db.exec("INSERT INTO workflow_runs(run_id,workflow_id,trigger_source,status,started_at) VALUES('run','a','manual','awaiting_approval','1')")
   const state=()=>JSON.stringify(db.prepare('SELECT * FROM workflows JOIN workflow_runs ON workflows.id=workflow_runs.workflow_id').all())
   const saved=state()
   install(db)
   const run=createFlows(db).run
   const draft=run({action:'save',scope:'global',goal:'新工作流',kind:'dev',rows:templates('dev')}).items[0]
   runWorkstationMigrations(db)
   install(db)
   assert.equal(run({action:'open',scope:'global',id:draft.id}).goal,'新工作流')
   assert.equal(validateWorkstationSchema(db).ok,true)
   assert.equal(state(),saved)
   assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
   assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[])
  }finally{db.close()}
 })
}
