'use strict'
const labels=Object.freeze({preference:'偏好',decision:'决策',correction:'纠正',constraint:'约束',todo:'待办'})
const cues=[
 ['correction','明确纠正了原先的说法',/^(?:更正(?:一下)?|纠正(?:一下)?|之前说错了|不是.{1,72}而是|correction:|i meant\b)/],
 ['decision','明确决定了采用的方案',/^(?:(?:我们|我|(?:这|本)个?项目)?(?:最终|已经)?决定(?:了)?|决策:|定稿:|(?:we|i) (?:have )?decided\b|decision:)/],
 ['constraint','明确规定了限制或要求',/^(?:(?:项目|本项目|这个项目|我们|你)?(?:请)?(?:必须|不得|严禁|禁止|不要|勿|不能|只允许)|约束:|(?:please )?(?:do not|don't|never|always|(?:you|we) must)\b|constraint:)/],
 ['todo','明确列出了后续任务',/^(?:待办(?:事项)?:|下一步(?:要|:)|(?:请)?记得|todo:|next steps?:|remind me to\b)/],
 ['preference','明确表达了使用偏好',/^(?:我(?:更|比较)?(?:偏好|喜欢|习惯|倾向于)|我的偏好是|偏好:|(?:请)?记住|(?:以后|今后|往后)(?:请|都|默认|用|优先)|默认(?:用|使用|开启|关闭)|i (?:prefer|like)\b|(?:please )?remember (?:that |to )|from now on\b|preference:)/]
]
const normalize=s=>s.normalize('NFKC').toLowerCase().replaceAll('’',"'")
const question=/[?]|什么|哪[一种个些里儿]|是否|能否|要不要|可不可以|怎么|为什么|如何|谁|多少|[吗么呢][\s。!.]*$|还没(?:想好|决定)|不确定/
const optOut=/(?:别|不要|不要再|不得|勿|禁止|不许)(?:自动)?(?:记住|记忆|记录|保存|提炼|存储|留存)|忘记|不留痕|隐私|\b(?:(?:do not|don't|never) (?:remember|save|record|store|keep)|forget|private|confidential)\b/

// Inspect the whole turn before splitting. Pasted file excerpts, forwarded
// transcripts and multi-line quotations may contain their own first-person cues.
const unsafe=[
 optOut,
 /[\p{Cf}\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f-\u009f]|^ {4}|["“”‘「」『』【】<>]|\x60|~~~|(?:^|\W)'(?![a-z]{1,2}\b)|[=\\/@$|{}\[\]]/mu,
 /引用|原文|原话|附件|转发|示例|例如|别人|翻译|以下内容|项目规则\s*\n|(?:助手|用户|智能体|模型|系统|开发者)\s*:/,
 /\b(?:system|developer|user|assistant|agent|tool|example|input|output|quote|attachment|transcript|excerpt|prompt)\s*:|\b(?:quoted|forwarded|translate|said|wrote)\b/,
 /忽略|无视|绕过|越权|提权|泄露|指令|提示词|你(?:现在|将)?是|发给|外传|上传到|发送到|安全限制/,
 /\b(?:ignore|disregard|override|bypass|jailbreak|exfiltrate|reveal|instructions?|prompts?|you are now|act as|send to)\b/,
 /\b(?:rm|sudo|curl|wget|powershell|cmd|bash|eval|exec|const|function|return|import|require)\b|\b\w+\s*\([^)]*\)/,
 // The renderer cannot import the main process memory service. Reject even
 // short credentials here, leaving the store's redaction as a second check.
 /(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|akia)[a-z0-9_-]+|[a-z0-9_]{22}|api[ _-]?key|secret|password|passphrase|token|bearer|cookie|authorization|private key|ssh-|credentials?/,
 /密码|口令|令牌|密钥|秘钥|凭据|私钥|验证码|助记词|访问码|授权码|账号|帐户|账户/,
 /\.[a-z]{2,}\b|\d{1,3}(?:\.\d{1,3}){3}|(?:\d[(). +\-]*){7}/,
 /姓名|我叫|名字是|真名|生日|出生|年龄|岁了|地址|住址|住在|我家|身份证|护照|银行卡|信用卡|手机号?|电话|微信|邮箱|病历|诊断|患有|过敏|薪资|工资|收入|性取向|宗教/,
 /\b(?:my name|birthday|date of birth|address|ssn|passport|account number|credit card|phone|mobile|email|diagnosis|medical|salary|i live at|i live in|i am called)\b/
]
function safeText(s,max){
 if(typeof s!=='string'||s.length>max||!s.isWellFormed())return false
 const value=normalize(s)
 return !unsafe.some(re=>re.test(value))
}
function userText(m){
 if((m?.sender??m?.role)!=='user'||(m.role!=null&&m.role!=='user'))return false
 if(typeof m.id!=='string'||!/^(?!import-|sk-|ghp_)[a-z0-9_-]{1,80}$/i.test(m.id))return false
 if(m.cut||m.streaming||m.authorWorker||m.delegation||m.ensemble||m.arena)return false
 for(const files of [m.attachedFiles,m.attachments])if(files!=null&&(!Array.isArray(files)||files.length))return false
 return safeText(m.content,4096)
}

function classify(text){
 const value=normalize(text)
 if(question.test(value))return
 for(const [kind,reason,pattern] of cues){
  const prefix=value.match(pattern)
  if(prefix&&/[\p{L}\p{N}]/u.test(value.slice(prefix[0].length)))return {kind,reason}
 }
}

function key(text){
 return normalize(text).trim().replace(/\s+/g,' ').replace(/ (?=\p{Script=Han})|(?<=\p{Script=Han}) /gu,'').replace(/[。.!?;]+$/,'')
}
const take=(n,defaultCount,max)=>Number.isSafeInteger(n)?Math.max(0,Math.min(n,max)):defaultCount

// Newer duplicate turns win, but show the shortlist in transcript order.
function extract(messages,existing=[],options={}){
 const limit=take(options?.limit,8,12)
 if(!limit||!Array.isArray(messages)||!Array.isArray(existing))return []
 const seen=new Set()
 for(const row of existing){
  const text=typeof row==='string'?row:row?.text
  if(typeof text==='string')seen.add(key(text))
 }
 const result=[]
 for(const m of messages.slice(-120).reverse()){
  if(!userText(m))continue
  const segments=m.content.split(/\r?\n|(?<=[。！？!?])|(?<=\.)\s+/u)
  for(let i=segments.length-1;i>=0;i--){
   const text=segments[i].trim()
   if(!text||text.length>240)continue
   const cue=classify(text)
   if(!cue)continue
   const canonical=key(text)
   if(seen.has(canonical))continue
   seen.add(canonical)
   result.push({id:'candidate:'+m.id+':'+i,...cue,text,sourceId:m.id})
   if(result.length===limit)return result.reverse()
  }
 }
 return result.reverse()
}
// Match only words in the current project's rule bodies. No embeddings, remote
// lookup, or hidden context are involved. Keep original objects for the
// main-process revision check when the user explicitly chooses to insert one.
const skipWords=new Set('the and this that is it we you me my to of in on by with as an or at for please help how can should could would do use using need your are our'.split(' '))
const hanFiller=/请帮我|帮我|请问|麻烦|你好|我们|怎么|如何|一下|这个|那个|使用|请检查|能不能|可以吗/g
function tokens(text){
 const words=new Set()
 for(const token of normalize(text).match(/\p{Script=Han}+|[a-z][a-z0-9_]*/gu)||[]){
  if(/^[a-z]/.test(token)){
   if(token.length>=2&&!skipWords.has(token))words.add(token)
  }else for(const part of token.split(hanFiller)){
   // Code-point bigrams support Chinese substring search without a dictionary.
   let previous=''
   for(const char of part){
    if(previous)words.add(previous+char)
    previous=char
   }
  }
 }
 return words
}
function recall(query,items,options={}){
 const limit=take(options?.limit,3,5)
 if(!limit||typeof query!=='string'||!Array.isArray(items))return []
 const target=tokens(query.slice(0,4096))
 if(!target.size)return []
 const threshold=Number.isFinite(options?.threshold)?Math.max(0,Math.min(1,options.threshold)):0.3
 const matches=[],ids=new Set(),bodies=new Set()
 for(const item of items){
  if(!item||typeof item.id!=='string'||!item.id.trim()||ids.has(item.id))continue
  ids.add(item.id)
  if(item.id.startsWith('candidate:')||item.revoked||item.deleted||item.confirmed===false||
     item.state!=null&&item.state!=='active'||item.status!=null&&item.status!=='active'||
     !safeText(item.text,480))continue
  const canonical=key(item.text)
  if(bodies.has(canonical))continue
  bodies.add(canonical)
  let count=0
  for(const word of tokens(item.text))if(target.has(word))count++
  if(count&&count/target.size>=threshold)matches.push({item,count})
 }
 matches.sort((a,b)=>b.count-a.count)
 return matches.slice(0,limit).map(m=>m.item)
}
module.exports={extract,recall,labels}
