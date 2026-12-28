'use strict'
const fields=['已完成','改动文件','未解决','下一步']
// Match the same four level-2 headings as RelayHost. Keep arbitrary raw notes,
// the original preamble and spacing, even if a user changes just one field.
function handoffSections(text){
 if(typeof text!=='string')return null
 const all=Array.from(text.matchAll(/^##[ \t]+(已完成|改动文件|未解决|下一步)[ \t]*(?:\r?\n|$)/gm))
 if(all.length!==4||all.some((m,i)=>m[1]!==fields[i]))return null
 return all.map((m,i)=>{
  const start=m.index+m[0].length,end=all[i+1]?.index??text.length
  let tail=text.slice(start,end).match(/(?:\r?\n)+$/)?.[0]||''
  // The browser's own editable trailing newlines belong to the field.
  const stop=end-tail.length
  return {label:fields[i],value:text.slice(start,stop).replaceAll('\r\n','\n'),start,stop}
 })
}
function replaceSection(text,index,value){
 const item=handoffSections(text)?.[index]
 if(!item)return null
 const eol=text.includes('\r\n')?'\r\n':'\n'
 const before=text.slice(0,item.start),after=text.slice(item.stop)
 return before+(before.endsWith('\n')?'':eol)+value.replace(/\r?\n/g,eol)+
  (after.startsWith('## ')?eol:'')+after
}
function filterRows(rows,q){
 const words=q.trim().toLowerCase().split(/\s+/)
 if(!words[0])return rows
 return rows.filter(r=>{
  const text=[r.Id,r.ParentId,r.Title,r.Agent,r.Summary,r.Blocker,r.Status,r.NodeId,r.Payload,r.From,r.To,r.sha,r.name].join(' ').toLowerCase()
  return words.every(k=>text.includes(k))
 })
}
// Prefix and suffix trim makes edits cheap. Bound the LCS table for long
// documents, and present large replacements as full removed/added ranges.
function compareDocs(oldText,newText){
 const lines=t=>t?t.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n'):[]
 const a=lines(oldText),b=lines(newText),out=[]
 let i=0,x=a.length,y=b.length
 while(i<x&&i<y&&a[i]===b[i])i++
 while(x>i&&y>i&&a[x-1]===b[y-1]){x--;y--}
 const from=i,w=y-i+1,h=x-i+1
 const table=w*h<=180000&&w>1&&h>1?new Uint32Array(w*h):null
 if(table)for(let m=h-2;m>=0;m--)for(let n=w-2;n>=0;n--){
  const p=m*w+n
  table[p]=a[from+m]===b[from+n]?1+table[p+w+1]:Math.max(table[p+w],table[p+1])
 }
 let j=from
 while(i<x||j<y){
  const k=(i-from)*w+j-from
  if(table&&i<x&&j<y&&a[i]===b[j]){i++;j++}
  else if(i<x&&(!table||j>=y||table[k+w]>=table[k+1]))out.push({sign:'-',line:i+1,text:a[i++]})
  else out.push({sign:'+',line:j+1,text:b[j++]})
 }
 return out
}
function findNotes(text,query=''){
 const words=query.trim().toLowerCase().split(/\s+/)
 const matches=[]
 for(const [line,raw] of (text||'').split(/\r?\n/).entries()){
  if(!raw.trim()||!words.every(w=>raw.toLowerCase().includes(w)))continue
  const heading=/^(#{1,5})\s+(.+)$/.exec(raw)
  matches.push({level:heading?.[1].length||0,body:heading?.[2]||raw,line})
 }
 return matches
}
module.exports={findNotes,fields,handoffSections,replaceSection,filterRows,compareDocs}
