'use strict'
// Attach a user-selected excerpt to the actual visible draft. Never stage a
// path, hidden upload or durable copy. Removal preserves subsequent edits.
const MAX=96*1024
const known=/\.(?:txt|md|markdown|csv|tsv|jsonl?|xml|yaml|yml|html?|css|tsx?|jsx?|mjs|cjs|py|java|rs|go|c|cpp|h|sql|log|srt|vtt)$/i
async function preview(file){
 if(!file||!known.test(file.name)||/^\.env(?:\.|$)/i.test(file.name))throw Error('请选择 UTF-8 文稿或源代码文件。')
 if(file.size>MAX)throw Error('文件超过 96 KB，请先选取所需片段。')
 let text
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())}catch{throw Error('无法按 UTF-8 读取此文件。')}
 if(!text.trim()||text.includes('\u0000'))throw Error('文件为空或包含二进制内容。')
 if(text.length>32768)throw Error('内容超过 32,768 个字符，请先选取所需片段。')
 return {name:file.name.replace(/[\r\n\p{Cf}]/gu,''),text}
}
function insertion(original,item,at){
 const start=Math.min(original.length,Math.max(0,at))
 const block=(start?'\n\n':'')+'【文件 · '+item.name+'】\n'+item.text+'\n【文件结束】'+(start<original.length?'\n\n':'')
 return {block,start,next:original.slice(0,start)+block+original.slice(start)}
}
function locate(draft,block){
 if(!block)return -1
 const index=draft.indexOf(block)
 return index===draft.lastIndexOf(block)?index:-1
}
module.exports={preview,insertion,locate}
