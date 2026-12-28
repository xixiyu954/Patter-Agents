'use strict'

// Comparisons are local to a single artifact group. Never select the same
// revision on both sides or use another file's preferred baseline.
function referenceVersion(versions,item,preferred){
 const at=versions.indexOf(item)
 return versions.find(v=>v!==item&&v.id===preferred) || versions[at-1] || versions[at+1]
}

// Common affixes are enough to highlight a wording change inside a line.
// Compare code points, so different emoji sharing a surrogate never split.
function changedPart(text,other){
 if(text.length>4096||other.length>4096)return ['',text,'']
 const a=Array.from(text),b=Array.from(other)
 let i=0,j=0
 const n=Math.min(a.length,b.length)
 while(i<n&&a[i]===b[i])i++
 while(i+j<n&&a[a.length-j-1]===b[b.length-j-1])j++
 return [a.slice(0,i).join(''),a.slice(i,a.length-j).join(''),a.slice(a.length-j).join('')]
}

// For large sparse edits, align unambiguous lines in order before comparing
// their intervening regions. This keeps insertions near the start from
// shifting the rest of the file. Indices and ranges are zero-based here.
function anchors(a,b,left,right,top,bottom){
 function unique(lines,from,to){
  const seen=new Map()
  for(let i=from;i<to;i++)seen.set(lines[i],seen.has(lines[i])?-1:i)
  return seen
 }
 const x=unique(a,left,right),y=unique(b,top,bottom)
 const tails=[]
 for(const [text,i] of x){
  const j=y.get(text)
  if(i<0||j==null||j<0)continue
  let lo=0,hi=tails.length
  while(lo<hi){
   const mid=(lo+hi)>>1
   if(tails[mid].j<j)lo=mid+1
   else hi=mid
  }
  tails[lo]={i,j,previous:tails[lo-1]}
 }
 const matched=[]
 for(let k=tails.at(-1);k;k=k.previous)matched.push([k.i,k.j])
 return matched.reverse()
}

function compareVersions(before,after){
 const split=s=>s?s.split(/\r\n?|\n/,24001):[]
 if(before.length>524288||after.length>524288)return {limited:true}
 const a=split(before),b=split(after)
 if(a.length>24000||b.length>24000)return {limited:true}
 const rows=[],blocks=[],stats={added:0,removed:0,modified:0}
 let coarse=false,budget=2000000
 let old=0,now=0,pending=0
 function common(count){old+=count;now+=count;pending+=count}
 function flush(){
  const emit=i=>rows.push({kind:'same',text:a[old-i],old:old-i+1,now:now-i+1})
  if(pending<=8){
   for(let i=pending;i>0;i--)emit(i)
  }else{
   for(let i=pending;i>pending-3;i--)emit(i)
   rows.push({kind:'gap',count:pending-6})
   for(let i=3;i>0;i--)emit(i)
  }
  pending=0
 }
 function change(endA,endB){
  const A=endA-old,B=endB-now
  if(!A&&!B)return
  flush()
  blocks.push(rows.length)
  const pairs=Math.min(A,B)
  stats.modified+=pairs;stats.added+=B-pairs;stats.removed+=A-pairs
  for(let i=0;i<A;i++)rows.push({kind:'remove',text:a[old+i],old:old+i+1,now:null,pair:i<pairs?b[now+i]:null})
  for(let i=0;i<B;i++)rows.push({kind:'add',text:b[now+i],old:null,now:now+i+1,pair:i<pairs?a[old+i]:null})
  old=endA;now=endB
 }
 function region(endA,endB,partition){
  let prefix=0,suffix=0
  while(old+prefix<endA&&now+prefix<endB&&a[old+prefix]===b[now+prefix])prefix++
  common(prefix)
  while(old<endA-suffix&&now<endB-suffix&&a[endA-suffix-1]===b[endB-suffix-1])suffix++
  endA-=suffix;endB-=suffix
  const A=endA-old,B=endB-now
  // Bound the total LCS matrix allocation across all regions, not per gap.
  const cells=(A+1)*(B+1)
  if(A&&B&&cells<=budget){
   budget-=cells
   const stride=B+1,table=new Uint16Array(cells)
   for(let i=A-1;i>=0;i--)for(let j=B-1;j>=0;j--){
    const k=i*stride+j
    table[k]=a[old+i]===b[now+j]?table[k+stride+1]+1:Math.max(table[k+stride],table[k+1])
   }
   const startA=old,startB=now
   let i=0,j=0
   while(i<A&&j<B){
    if(a[startA+i]===b[startB+j]){
     change(startA+i,startB+j)
     common(1);i++;j++
    }else{
     const k=i*stride+j
     if(table[k+stride]>=table[k+1])i++
     else j++
    }
   }
  }else if(A&&B){
   const matches=partition?anchors(a,b,old,endA,now,endB):[]
   if(!matches.length)coarse=true
   for(const [i,j] of matches){
    region(i,j,false)
    common(1)
   }
   if(matches.length)region(endA,endB,false)
  }
  change(endA,endB)
  common(suffix)
 }
 region(a.length,b.length,true)
 if(blocks.length)flush()
 return {rows,blocks,stats,coarse,limited:false}
}
module.exports={compareVersions,referenceVersion,changedPart}
