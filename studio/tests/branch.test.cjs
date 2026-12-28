'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {PatterDatabase}=require('../runtime/out/main/db/database.js')

function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'patter-branch-'))
 const db=new PatterDatabase(dir,{})
 t.after(()=>{db.close();fs.rmSync(dir,{recursive:true,force:true})})
 const sql=db.getRawDb(),repo='D:\\studio\\A',chat={controllers:new Map()}
 const sourceId=db.createConversation({
  workspacePath:repo,title:'春季影像',siteId:'private-site',keyId:'private-key',workerKind:'api',
  teamId:'private-team',roleId:'private-role',routeOfferId:'private-offer',expertId:'private-expert',
  permissionModeV3:'full_access',mode:'ensemble',model:'fixture'
 }).id
 db.updateConversation(sourceId,{pinned:true})
 ;['第一条','第二条','后续内容'].forEach((content,i)=>db.addMessage({
  conversationId:sourceId,id:'original-'+i,sender:i===1?'assistant':'user',authorName:'原始作者',content,
  attachedFiles:['附件路径'],attachments:[{text:'仅旧文件'}],variantOfMessageId:'original-0',expertId:'private-expert',
  delegation:{grant:true},ensemble:{state:'pending',steps:[]},arena:{state:'running',left:{},right:{}},costCny:35,ttftMs:80,durationMs:120
 }))
 // SQLite can put several messages in the same millisecond. The cut must be
 // inclusive in the order shown, not the set of all rows with this timestamp.
 sql.prepare("UPDATE messages SET created_at='2026-01-01T00:00:00Z' WHERE conversation_id=?").run(sourceId)
 const store=require('../src/branch-store.cjs').createBranch
 const make=()=>store(db,chat)
 const run=make()
 const request={sourceId,repo,messageId:'original-1'}
 const preview=(patch={})=>run({...request,action:'preview',...patch})
 const create=(token,patch={})=>run({...request,action:'create',title:'另一种剪辑',token,...patch})
 const links=id=>make()({action:'links',repo,sourceId:id})
 return {db,sql,chat,make,run,repo,sourceId,request,preview,create,links}
}

test('inclusive, message-level branch has fresh rows and no later turns, credentials, grants, attachments, costs or tasks',async t=>{
 const {db,sql,sourceId,preview,create,links,repo}=fixture(t)
 const original=()=>[db.getConversation(sourceId),db.listMessages(sourceId)]
 const before=original(),n=db.listConversations().length
 const p=await preview()
 assert.equal(db.listConversations().length,n)
 assert.equal(p.count,2)
 assert.deepEqual(p.messages.map(m=>[m.sender,m.content]),[['user','第一条'],['assistant','第二条']])
 assert.doesNotMatch(JSON.stringify(p),/private-|仅旧文件|后续内容/)
 const {child}=await create(p.token,{permissionMode:'auto-edit',keyId:'forged-key',messages:[{content:'伪造'}]})
 assert.equal(db.listConversations().length,n+1)
 assert.deepEqual(original(),before)
 assert.deepEqual(child,db.getConversation(child.id))
 assert.equal(child.title,'另一种剪辑')
 assert.equal(child.workspacePath,repo)
 assert.equal(child.mode,'direct')
 assert.equal(child.status,'idle')
 assert.equal(child.pinned,false)
 assert.equal(child.permissionMode,'ask')
 assert.equal(child.permissionModeV3,'ask')
 for(const key of ['siteId','keyId','teamId','roleId','routeOfferId'])assert.equal(child[key],null)
 const rows=db.listMessages(child.id)
 assert.deepEqual(rows.map(m=>[m.sender,m.content]),[['user','第一条'],['assistant','第二条']])
 for(const row of rows){
  assert.equal(row.conversationId,child.id)
  assert(!row.id.startsWith('original-'))
  for(const field of ['attachedFiles','attachments','delegation','ensemble','arena','costCny','ttftMs','durationMs','variantOfMessageId'])assert(row[field]==null)
 }
 assert.doesNotMatch(JSON.stringify([child,rows]),/private-|forged-|附件路径|仅旧文件|伪造/)
 assert.equal((await links(sourceId)).children[0].id,child.id)
 const parent=(await links(child.id)).parent
 assert.equal(parent.id,sourceId)
 assert.equal(parent.messageId,'original-1')
 db.updateMessage('original-0',{content:'修改原话'})
 assert.equal(db.listMessages(child.id)[0].content,'第一条')
 db.updateMessage(rows[1].id,{content:'只改分支'})
 assert.equal(db.listMessages(sourceId)[1].content,'第二条')
 assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(),[])
})

test('first message and a nested branch keep their own links after the original is removed',async t=>{
 const {db,sourceId,run,preview,create,links,repo}=fixture(t)
 const p=await preview({messageId:'original-0'})
 const {child}=await create(p.token,{messageId:'original-0'})
 assert.equal(db.listMessages(child.id).length,1)
 const req={sourceId:child.id,messageId:db.listMessages(child.id)[0].id,repo}
 const q=await run({...req,action:'preview'})
 const grand=(await run({...req,action:'create',token:q.token,title:'第三版'})).child
 db.deleteConversation(sourceId)
 assert.equal((await links(child.id)).parent,null)
 assert.equal((await links(grand.id)).parent.id,child.id)
 assert.equal(db.listMessages(grand.id)[0].content,'第一条')
 db.deleteConversation(grand.id)
 assert.deepEqual((await links(child.id)).children,[])
})

test('preview is single-use and crossing a workspace, conversation or message boundary never forks',async t=>{
 const {db,sourceId,preview,create,run,request,chat}=fixture(t)
 const other=db.createConversation({title:'别的项目',workspacePath:'D:\\studio\\B'})
 db.addMessage({conversationId:other.id,id:'other',sender:'user',authorName:'我',content:'B'})
 for(const patch of [{repo:'D:\\studio\\B'},{repo:undefined},{messageId:'other'},{messageId:''},{sourceId:'missing'}])
  await assert.rejects(preview(patch))
 const n=db.listConversations().length
 const p=await preview()
 await assert.rejects(create(p.token,{messageId:'original-2'}))
 const q=await preview()
 await run({...request,action:'discard',token:q.token})
 await assert.rejects(create(q.token))
 const r=await preview()
 db.updateMessage('original-0',{content:'内容有更改'})
 await assert.rejects(create(r.token))
 const s=await preview()
 chat.controllers.set(sourceId,{})
 await assert.rejects(create(s.token))
 await assert.rejects(preview())
 chat.controllers.clear()
 assert.equal(db.listConversations().length,n)
 const done=await preview()
 await create(done.token)
 await assert.rejects(create(done.token))
 assert.equal(db.listConversations().length,n+1)
})

test('a copy failure in SQLite leaves no partial child, messages or branch links',async t=>{
 const {db,sql,sourceId,preview,create,links}=fixture(t)
 const n=db.listConversations().length,p=await preview()
 sql.exec("CREATE TRIGGER fail_halfway BEFORE INSERT ON messages WHEN NEW.content='第二条' BEGIN SELECT RAISE(ABORT,'disk error'); END")
 await assert.rejects(create(p.token))
 assert.equal(db.listConversations().length,n)
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM messages WHERE content='第一条'").get().n,1)
 assert.deepEqual((await links(sourceId)).children,[])
 assert.equal(sql.isTransaction,false)
})

test('suspected credentials, embedded local files and non-chat records never become copied context',async t=>{
 const {db,sourceId,preview,create}=fixture(t)
 db.updateMessage('original-0',{content:'Authorization: Bearer abcdefghijklmnop'})
 db.updateMessage('original-1',{content:'参考\n\n【文件 · 文件名.txt】\n私密文本\n【文件结束】'})
 db.addMessage({conversationId:sourceId,id:'sys',sender:'system',authorName:'系统',content:'内部状态'})
 const p=await preview({messageId:'sys'})
 assert.equal(p.omitted,3)
 assert.doesNotMatch(JSON.stringify(p),/abcdefghijk|文件名|私密文本|内部状态/)
 const {child}=await create(p.token,{messageId:'sys'})
 assert.doesNotMatch(JSON.stringify(db.listMessages(child.id)),/abcdefghijk|文件名|私密文本|内部状态/)
 assert.match(db.exportConversationMarkdown(child.id),/参考/)
 assert.match(db.exportConversationMarkdown(sourceId),/私密文本/)
})

test('only a detached branch may bind once, using a valid, explicit route without sending',async t=>{
 const {db,run,sourceId,preview,create,repo}=fixture(t)
 const {child}=await create((await preview()).token)
 const bind=(patch={})=>run({action:'bind',sourceId:child.id,repo,route:{workerKind:'codex',siteId:null,keyId:null,model:'test-model'},...patch})
 await assert.rejects(bind({sourceId}))
 await assert.rejects(bind({repo:'D:\\outside'}))
 await assert.rejects(bind({route:{workerKind:'api',siteId:'s',keyId:'absent',model:'demo'}}))
 await assert.rejects(bind({route:{workerKind:'codex',siteId:null,keyId:'wrong',model:'demo'}}))
 const record=await bind({permissionMode:'auto-edit'})
 assert.equal(record.permissionMode,'ask')
 assert.equal(record.workerKind,'codex')
 assert.equal(record.siteId,null)
 assert.equal(db.listMessages(child.id).length,2)
 await assert.rejects(bind())
})

test('only an empty, detached independent pane can bind without branch metadata',async t=>{
 const {db,run,repo}=fixture(t)
 const {id}=db.createConversation({title:'空白',workerKind:'branch',model:'待选通道',workspacePath:repo,mode:'direct'})
 db.updateConversation(id,{siteId:null,keyId:null})
 const bind=()=>run({action:'bind',sourceId:id,repo,route:{workerKind:'antigravity',siteId:null,keyId:null,model:'test'}})
 const row=await bind()
 assert.equal(row.workerKind,'antigravity')
 assert.equal(row.permissionMode,'ask')
 await assert.rejects(bind())
})
