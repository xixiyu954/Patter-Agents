'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {createDecisions}=require('../src/decisions-store.cjs')
const model=require('../src/pocket-model.cjs')
const session=require('../src/pocket-session.cjs')
const {extract,recall}=require('../src/distill-model.cjs')

// An in-memory test double makes accidental reads from a real profile fail.
function memory(){
 const values=new Map()
 return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value))}
}
const repo='D:/demo/Pocket',other='D:/other/Pocket'
const tool={id:'u-local1',title:'日报',body:'为{{角色|导演|剪辑}}整理{{材料:长文本}}，最后列出{{要点}}'}
const entry=(id,content,extra={})=>({conversationId:'c1',id,sender:'user',content,...extra})

test('提示应用 · 内置工具可填写，选项、长文本和重复字段保持顺序',()=>{
 const ids=new Set(model.presets.map(x=>x.id))
 assert.equal(ids.size,model.presets.length)
 for(const {body} of model.presets){
  const values=Object.fromEntries(model.fields(body).map(f=>[f.key,f.choices[0]||'样例']))
  assert.doesNotMatch(model.fill(body,values),/\{\{/)
 }
 assert.deepEqual(model.fields(tool.body+'补充{{ 要点 }}'),[
  {type:'select',key:'角色',choices:['导演','剪辑']},
  {type:'area',key:'材料',choices:[]},{type:'text',key:'要点',choices:[]}
 ])
 assert.equal(model.fill(tool.body+'。{{要点}}',{角色:'剪辑',材料:'  A\nB\n',要点:'拍摄计划'}),'为剪辑整理A\nB，最后列出拍摄计划。拍摄计划')
 assert.equal(model.fill('固定文本',{}),'固定文本')
})

test('提示应用 · 值作为纯文本一次插入，不能求值、解引用或使用继承属性',()=>{
 const payload='{{角色}} <script>不可执行</script> $& undefined \\n'
 const data=Object.freeze({角色:'导演',材料:payload,要点:'结果'})
 assert.equal(model.fill(tool.body,data),'为导演整理'+payload+'，最后列出结果')
 assert.throws(()=>model.fill('{{constructor}}',{}))
 assert.throws(()=>model.fill('{{__proto__}}',{}))
 assert.throws(()=>model.fill('{{user.name}}',{user:{name:'x'}}))
 assert.equal(model.fill('{{__proto__}}',Object.fromEntries([['__proto__','普通文字']])),'普通文字')
 assert.throws(()=>model.fill(tool.body,{...data,角色:'制片'}))
 assert.throws(()=>model.fill(tool.body,{...data,材料:'\t'}))
 assert.throws(()=>model.fill(tool.body,Object.create(data)))
})

test('提示应用 · 拒绝不完整字段、重复及矛盾的规范和超长输出',()=>{
 for(const body of [null,'',' ','{{}}','{{未闭合','剩余}}','{{标题|}}','{{标题|甲|甲}}',
  '{{标题:长文本|甲}}','{{标题}}{{标题:长文本}}','{{标题|甲|乙}}{{标题|乙|甲}}',
  '{{选项|'+Array.from({length:13},(_,i)=>i).join('|')+'}}',
  Array.from({length:13},(_,i)=>'{{标题'+i+'}}').join(''),
  '{{'+'项'.repeat(37)+'}}','\u0000','\ud800','字'.repeat(6001)])assert.throws(()=>model.fields(body))
 for(const v of ['\u0000','\udfff',true,'a'.repeat(8193)])assert.throws(()=>model.fill('{{标题}}',{标题:v}))
 assert.equal(model.fill('{{标题}}'.repeat(4),{标题:'a'.repeat(8192)}).length,32768)
 assert.throws(()=>model.fill('{{标题}}'.repeat(5),{标题:'a'.repeat(8192)}))
})

test('提示应用 · 自建工具仅保存定义，同名冲突、凭据和损坏记录不能覆盖原数据',async()=>{
 const scope=await session.space(repo,'c1'),storage=memory()
 const withValues={...tool,values:{材料:'临时内容'},draft:'输入草稿'}
 assert.deepEqual(session.writeForm(scope,withValues,false,storage),[tool])
 const initial=storage.getItem(scope.forms)
 assert.doesNotMatch(initial,/临时内容|输入草稿/)
 for(const value of [
  {...tool,id:'u-local2',title:' 日报  '},{...tool,id:'brief'},
  {...tool,title:'sk-local_sample_only'}, {...tool,body:'api_key: EXAMPLE_ONLY'},
  {...tool,body:'密码：占位'}, {...tool,body:'-----BEGIN RSA PRIVATE KEY-----'},
  {...tool,body:'{{}}'}, {...tool,title:' '}
 ])assert.throws(()=>session.writeForm(scope,value,false,storage))
 assert.equal(storage.getItem(scope.forms),initial)
 const modified={...tool,title:'新版日报'}
 session.writeForm(scope,modified,false,storage)
 assert.deepEqual(session.forms(scope,storage),[modified])
 assert.deepEqual(session.writeForm(scope,modified,true,storage),[])
 for(const bad of ['[invalid','{}','[null]',JSON.stringify([tool,tool])]){
  storage.setItem(scope.forms,bad)
  assert.throws(()=>session.writeForm(scope,tool,false,storage))
  assert.equal(storage.getItem(scope.forms),bad)
 }
})

test('提示应用 · 达到 60 个后仍可修改或移除，新增操作拒绝且不改变原数组',()=>{
 const forms=Object.freeze(Array.from({length:60},(_,i)=>Object.freeze({...tool,id:'u-local'+i,title:'工具'+i})))
 assert.throws(()=>model.updateForm(forms,{...tool,id:'u-local60'}))
 assert.equal(model.updateForm(forms,tool).length,60)
 assert.equal(model.updateForm(forms,tool,true).length,59)
 assert.equal(forms[1].title,'工具1')
})

test('会话工具 · 草稿原文、空行与边界明确保留，空引用及溢出不能静默覆盖',()=>{
 for(const [start,expected] of [['','引用'],['  原文','  原文\n\n引用'],['原文\n','原文\n\n引用'],['原文\n\n','原文\n\n引用'],['原文\n\n\n','原文\n\n\n引用']]){
  assert.equal(model.appendDraft(start,'引用'),expected)
 }
 for(const value of [' \n','\u0000',undefined,'\udfff'])assert.throws(()=>model.appendDraft('未发草稿',value))
 assert.equal(model.appendDraft('A'.repeat(65533),'B').length,65536)
 assert.throws(()=>model.appendDraft('A'.repeat(65534),'B'))
 assert.throws(()=>model.appendDraft(undefined,'引用'))
})

test('会话工具 · 当前会话中按新到旧检索，只返回用户和已完成的回复',()=>{
 const rows=[null,entry('first','您好\nCSV'),entry('tool','csv',{sender:'tool'}),
  entry('other','csv',{conversationId:'c2'}),entry('ongoing','csv',{streaming:true}),
  entry('last','a'.repeat(90)+'C s v CSV'+'b'.repeat(800),{sender:'assistant'})]
 const current=model.cleanMessages({session:'c1',messages:rows})
 const hits=model.findMessages(current,' Csv ')
 assert.deepEqual(hits.map(h=>h.id),['last','first'])
 assert.equal(hits[1].excerpt,'您好 CSV')
 assert.ok(hits[0].excerpt.startsWith('…')&&hits[0].excerpt.includes('CSV')&&hits[0].excerpt.length<=194)
 assert.deepEqual(model.findMessages(current,'',new Set(['first'])),[hits[1]])
 assert.deepEqual(model.findMessages(current,'CSV',new Set()),[])
 assert.deepEqual(model.findMessages(current,'不可用'),[])
})

test('提示应用 · 拒绝多余双花括号，允许保留单花括号和嵌套 JSON',()=>{
 for(const text of ['{{{名称}}','{{名称}}}','{{{名称}}}','{{{{名称}}}}','{{名称}}{{'])assert.throws(()=>model.fields(text))
 for(const text of ['{}','{"摘要":"{{材料}}","结果":{}}','{"结果":{"信息":{}}}']){
  const json=model.fill(text,{材料:'纯文本'})
  assert.doesNotThrow(()=>JSON.parse(json))
 }
 for(const text of ['Bearer localTestOnlyNotToken','ＡＰＩ　ＫＥＹ：demo','-----BEGIN PRIVATE KEY-----']){
  assert.throws(()=>model.updateForm([],{...tool,body:text}),/密钥/)
 }
})

test('会话工具 · 摘要两端遇到 emoji 不拆分，缺失归属的消息不能进入结果',()=>{
 const rows=[entry('start','a😊'+'b'.repeat(43)+'CSV'),entry('end','CSV'+'b'.repeat(188)+'🙂尾部'),
  entry('missing','CSV',{conversationId:null}),entry('absent','CSV',{conversationId:undefined})]
 const hits=model.findMessages(model.cleanMessages({session:'c1',messages:rows}),'CSV')
 assert.deepEqual(hits.map(h=>h.id),['end','start'])
 for(const hit of hits)assert.ok(hit.excerpt.isWellFormed()&&!hit.excerpt.includes('\ufffd'))
 assert.match(hits[0].excerpt,/🙂/)
 assert.match(hits[1].excerpt,/😊/)
 assert.deepEqual(model.cleanMessages({messages:rows}),[])
})

test('存储 · 统一 Windows 路径大小写，项目共享表单及选项，单个会话独占收藏',async()=>{
 const storage=memory()
 const first=await session.space(repo,'chat-secret')
 const alias=await session.space('d:\\DEMO\\pocket\\','chat-secret')
 const sibling=await session.space(repo,'chat-two')
 const unrelated=await session.space(other,'chat-secret')
 assert.deepEqual(first,alias)
 assert.doesNotMatch(JSON.stringify(first),/chat-secret|demo/i)
 session.writeForm(first,tool,false,storage)
 const options={suggest:false,limit:2,threshold:80}
 session.change(first.options,options,storage)
 assert.deepEqual(session.toggleStar(first,'msg-1',storage),new Set(['msg-1']))
 assert.equal(storage.getItem(first.stars),'["msg-1"]')
 assert.deepEqual(session.stars(alias,storage),new Set(['msg-1']))
 assert.equal(session.stars(sibling,storage).size,0)
 assert.equal(session.stars(unrelated,storage).size,0)
 assert.deepEqual(session.forms(sibling,storage),[tool])
 assert.deepEqual(session.forms(unrelated,storage),[])
 assert.deepEqual(session.options(sibling,storage),options)
 assert.deepEqual(session.options(unrelated,storage),{suggest:true,limit:4,threshold:30})
 assert.equal(session.toggleStar(alias,'msg-1',storage).size,0)
})

test('存储 · 未绑定项目的会话单独保存工具，空会话不能收藏，异常设置回落到可用值',async()=>{
 const storage=memory(),first=await session.space(null,'scratch'),sibling=await session.space(null,'c2')
 const blank=await session.space(null,null)
 session.writeForm(first,tool,false,storage)
 assert.deepEqual(session.forms(blank,storage),[])
 assert.deepEqual(session.forms(sibling,storage),[])
 assert.throws(()=>session.toggleStar(blank,'m',storage))
 session.change(first.options,{limit:6,threshold:-10,suggest:'false'},storage)
 assert.deepEqual(session.options(first,storage),{suggest:true,limit:4,threshold:30})
 session.change(first.options,{limit:5,threshold:0,suggest:false},storage)
 assert.deepEqual(session.options(first,storage),{suggest:false,limit:5,threshold:0})
})

test('收藏 · 失败写入、异常编号和超过上限均保留原先记录',async()=>{
 const storage=memory(),scope=await session.space(repo,'c1')
 const original=Array.from({length:500},(_,i)=>'m-'+i)
 session.change(scope.stars,original,storage)
 for(const id of ['new',null,'','  ','\udfff','\0',0,{},undefined])assert.throws(()=>session.toggleStar(scope,id,storage))
 assert.deepEqual(session.stars(scope,storage),new Set(original))
 assert.equal(session.toggleStar(scope,'m-1',storage).size,499)
 const broken={...storage,setItem(){throw Error('quota')}}
 assert.throws(()=>session.toggleStar(scope,'new',broken),/空间/)
 assert.equal(session.stars(scope,storage).size,499)
 for(const value of ['null','{"m":1}','[null]','not JSON']){
  storage.setItem(scope.stars,value)
  assert.throws(()=>session.toggleStar(scope,'new',storage))
  assert.equal(storage.getItem(scope.stars),value)
 }
})

test('提炼 · 只读取本项目有效规则，分页异步返回后切换项目时放弃旧结果',async()=>{
 const offsets=[]
 let active=false
 const request=async(root,action,{filter,offset})=>{
  assert.equal(root,repo)
  assert.equal(action,'list')
  assert.equal(filter,'active')
  offsets.push(offset)
  if(offset===50)active=false
  return {total:120,items:Array.from({length:50},(_,i)=>({state:'active',id:i+offset}))}
 }
 assert.deepEqual(await session.loadRules('',()=>true,request),[])
 assert.deepEqual(await session.loadRules(repo,()=>active,request),[])
 assert.deepEqual(offsets,[])
 active=true
 assert.deepEqual(await session.loadRules(repo,()=>active,request),[])
 assert.deepEqual(offsets,[0,50])
 const many=await session.loadRules(repo,()=>true,async(_,a,{offset})=>({
  total:1000,items:Array.from({length:49},(_,i)=>({state:'active',id:i+offset}))
 }))
 assert.equal(many.length,500)
 assert.equal(many.at(-1).id,499)
})

test('提炼 · 真实内存 SQLite 手动写入、隔离召回、版本校验及撤销联动',async t=>{
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 db.exec('CREATE TABLE agent_memories(id TEXT,namespace TEXT,scope_agent TEXT,updated_at INTEGER,summary TEXT)')
 const decisions=createDecisions(db)
 const request=async(root,action,payload)=>decisions.run(root===repo?'a'.repeat(32):'b'.repeat(32),{...payload,action})
 const load=root=>session.loadRules(root,()=>true,request)
 const [candidate]=extract([entry('m1','我更喜欢使用简体中文。')])
 assert.equal(candidate.kind,'preference')
 assert.deepEqual(await load(repo),[])
 const source=session.source(candidate,'c1')
 assert.match(source,/c1.*m1/)
 assert.ok(source.length<=160)
 const saved=await request(repo,'save',{text:candidate.text,source})
 const rows=recall('简体中文',await load(repo))
 assert.deepEqual(rows,[saved])
 assert.deepEqual(recall('简体中文',await load(other)),[])
 assert.equal(await request(repo,'verify',{rows}),true)
 await assert.rejects(request(other,'verify',{rows}))
 const updated=await request(repo,'edit',{...saved,text:'我更喜欢使用繁体中文。'})
 await assert.rejects(request(repo,'verify',{rows}))
 assert.deepEqual(recall('简体',await load(repo)),[])
 assert.deepEqual(recall('繁体',await load(repo)),[updated])
 await request(repo,'revoke',updated)
 assert.deepEqual(await load(repo),[])
 await assert.rejects(request(repo,'verify',{rows:[updated]}))
})

test('route transition cannot leak a previous project into an open tool',()=>{
 const p={session:'one',repo:'D:\\Home',messages:[{conversationId:'one'}],conversations:[{id:'one',workspacePath:'d:/home/'}]}
 assert.equal(model.contextMismatch(p),false)
 assert.equal(model.contextMismatch({...p,session:'two'}),true)
 assert.equal(model.contextMismatch({...p,repo:'D:\\Elsewhere'}),true)
 assert.equal(model.contextMismatch({...p,messages:[{conversationId:'two'}]}),true)
 assert.equal(model.contextMismatch({...p,messages:[],repo:'D:\\Elsewhere'}),false)
})
