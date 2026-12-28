'use strict'
// Local-only prompt forms and chat navigation. The form language is declarative:
// no JavaScript, property access, network requests or nested evaluations.
const presets=[
 {id:'brief',title:'项目简报',body:'将下面的材料整理为面向{{读者|项目成员|管理层|客户}}的简报。\n优先说明目标、最新进展、阻塞和下一个负责人。缺失的信息标注待确认。\n\n{{材料:长文本}}'},
 {id:'review',title:'交付复核',body:'请从{{视角|使用者|开发者|测试工程师}}的视角核对{{交付物}}。列出可复现步骤、预期结果、实际结果和可查证的依据。\n\n{{验收条件:长文本}}'},
 {id:'lang',title:'双语润色',body:'将下文翻译成{{目标语言|简体中文|英文|日文|法文}}，语气{{语气|自然|正式|简练}}。保留数字、链接和专有名词，仅输出译文。\n\n{{原文:长文本}}'}
]
const invalid=v=>typeof v!=='string'||!v.isWellFormed()||v.includes('\0')
const placeholder=/\{\{([^{}\r\n]{1,220})\}\}/gu
function validBraces(text){
 // A NUL is not permitted in the original input. Use it to mark parsed fields
 // without merging adjacent literal braces, including nested JSON examples.
 const literal=text.replace(placeholder,'\0')
 let depth=0
 for(let i=0;i<literal.length;i++){
  if(literal[i]==='{'){
   if(literal[i+1]==='{'||literal[i+1]==='\0')return false
   depth++
  }else if(literal[i]==='}'){
   if(depth)depth--
   else if(literal[i-1]==='}'||literal[i-1]==='\0')return false
  }
 }
 return true
}
function fields(text){
 if(invalid(text)||!text.trim()||text.length>6000)throw Error('请填写 1–6,000 字的提示词')
 if(!validBraces(text))throw Error('请检查双花括号是否配对')
 const names=new Map()
 for(const m of text.matchAll(placeholder)){
  const parts=m[1].split('|').map(s=>s.trim())
  const label=parts.shift(),long=label.endsWith(':长文本')
  const key=long?label.slice(0,-4).trim():label
  if(!key||key.length>36||parts.length>12||parts.some(x=>!x||x.length>64)||long&&parts.length||new Set(parts).size!==parts.length)throw Error('请检查字段名称或选项，每个字段最多 12 个不同选项')
  const item={key,type:parts.length?'select':long?'area':'text',choices:parts}
  if(names.has(key)&&JSON.stringify(names.get(key))!==JSON.stringify(item))throw Error('同名字段的设置需要一致')
  names.set(key,item)
 }
 if(names.size>12)throw Error('每个工具最多 12 个字段')
 return [...names.values()]
}
function fill(body,values){
 const ready=new Map()
 for(const item of fields(body)){
  const v=Object.hasOwn(values,item.key)?values[item.key]:''
  if(invalid(v)||!v.trim()||v.length>8192||(item.choices.length&&!item.choices.includes(v)))throw Error('请填写「'+item.key+'」')
  ready.set(item.key,v.trim())
 }
 let total=body.length
 const output=body.replace(placeholder,(_,spec)=>{
  const text=ready.get(spec.split('|')[0].trim().replace(/:长文本$/u,'').trim())
  if((total+=text.length-_.length)>32768)throw Error('请缩短填入的内容')
  return text
 })
 return output
}
function savedForms(input){
 if(!Array.isArray(input))throw Error('本地提示词数据无法读取')
 const ids=new Set()
 return input.map(row=>{
  if(!row||invalid(row.title)||!row.title.trim()||row.title.length>48||invalid(row.id)||!/^u-[a-z0-9-]{5,50}$/i.test(row.id)||ids.has(row.id))throw Error('本地提示词记录不完整')
  fields(row.body);ids.add(row.id)
  return {title:row.title.trim(),body:row.body,id:row.id}
 })
}
function updateForm(items,form,remove=false){
 const rows=savedForms(items)
 const [next]=savedForms([form])
 if(remove)return rows.filter(x=>x.id!==next.id)
 const content=(next.body+'\n'+next.title).normalize('NFKC')
 if(/(?:\b(?:sk|pk|gh[pousr]|github_pat|xox[baprs])[-_][\w-]{10,}|\bbearer\s+[\w.~+\/-]{8,}|-----BEGIN\s+(?:\w+\s+)?PRIVATE KEY|(?:passw(?:or)?d|secret|api[-_ ]?key|token|authorization|密钥|密码)\s*[:=]\s*\S+)/iu.test(content))throw Error('提示词中可能包含密钥，请移除后再保存')
 if(rows.some(x=>x.id!==next.id&&x.title===next.title))throw Error('同名提示词已存在')
 if(rows.length>=60&&!rows.some(x=>x.id===next.id))throw Error('每个工作区最多保存 60 个工具')
 return [next,...rows.filter(x=>x.id!==next.id)]
}
function findMessages(messages,query='',ids=null){
 const needle=query.trim().slice(0,128).toLocaleLowerCase()
 const hits=[]
 for(let i=messages.length-1;i>=0;i--){
  const m=messages[i]
  if(m.streaming||!m.id||!m.content||typeof m.content!=='string'||!['user','assistant'].includes(m.sender)||ids&&!ids.has(m.id))continue
  const pos=m.content.toLocaleLowerCase().indexOf(needle)
  if(pos<0)continue
  let from=Math.max(0,pos-44),end=from+192
  if(from&&/[\uDC00-\uDFFF]/.test(m.content[from]))from--
  if(end<m.content.length&&/[\uDC00-\uDFFF]/.test(m.content[end]))end++
  const excerpt=m.content.slice(from,end).toWellFormed().replace(/\s+/gu,' ')
  hits.push({id:m.id,sender:m.sender,excerpt:(from?'…':'')+excerpt,number:i+1})
 }
 return hits
}
function appendDraft(draft,part){
 if(invalid(draft)||invalid(part)||!part.trim())throw Error('没有可插入的内容')
 const next=draft+(draft&&!draft.endsWith('\n\n')?draft.endsWith('\n')?'\n':'\n\n':'')+part
 if(next.length>65536)throw Error('草稿超过 65,536 字，请缩短后再插入')
 return next
}
function cleanMessages(p){
 return (p.messages||[]).filter(m=>m&&m.id&&p.session&&m.conversationId===p.session&&!m.streaming)
}
function contextMismatch(p){
 if(!p.messages?.length)return false
 const owner=p.conversations?.find(c=>c.id===p.session)
 const norm=v=>(v||'').replaceAll('/','\\').replace(/\\+$/,'').toLowerCase()
 return !owner||norm(owner.workspacePath)!==norm(p.repo)||p.messages.some(m=>m.conversationId&&m.conversationId!==p.session)
}
module.exports={contextMismatch,fields,fill,savedForms,updateForm,presets,appendDraft,findMessages,cleanMessages}
