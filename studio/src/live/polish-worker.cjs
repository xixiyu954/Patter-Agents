'use strict'
// Hashing, file copies and parsing are isolated from the Electron event loop.
const {parentPort,workerData}=require('node:worker_threads')
const path=require('node:path')
const root=path.basename(path.dirname(__dirname))==='src'?'../../extensions/out/main/p621':'..'
const engine=name=>require(path.join(__dirname,root,name+'.js'))
function find({body,query}){
 const parser=engine('docProvenanceParser880')
 const pages=[],tables=[]
 const parts=body.replace(/\r\n?/g,'\n').split(/\f|^---[ \t]*$/m)
 for(const [i,text] of parts.entries()){
  const pageNumber=i+1,blocks=[]
  let tableIndex=0
  for(const para of text.trim().split(/\n[ \t]*\n+/)){
   const lines=para.split('\n')
   if(lines.length>=2&&lines.every(line=>line.includes('\t'))){
    const [headers,...rows]=lines.map(line=>line.split('\t'))
    if(headers.length>100||rows.some(row=>row.length!==headers.length))throw Error('第 '+pageNumber+' 页表格列数不一致或超过 100 列')
    if(para.length+rows.length*lines[0].length>1000000)throw Error('表头过长，请缩短列名后重试')
    tables.push({pageNumber,tableIndex:++tableIndex,headers,rows})
   }else blocks.push(para)
  }
  pages.push({pageNumber,text:blocks.join('\n\n')})
 }
 const index=parser.indexComplexDocument({docId:require('node:crypto').randomUUID(),pages,tables})
 const hits=parser.queryWithProvenance({index,query,topK:6,exactTerms:true})
 return {hits,pages:pages.length,tables:tables.length,chunks:index.chunks.length}
}
try{
 const {action,params,flag}=workerData
 if(flag)params.cancelled=()=>Atomics.load(flag,0)===1
 const data=action==='find'?find(params):action==='plan'?engine('safeDataMigration890').runMigrationDryRun(params):
  engine('safeDataMigration890').exportMergedCopy(params)
 parentPort.postMessage({data})
}catch(error){
 const message=error.code?'操作失败，请检查目录权限、磁盘空间和文件占用':error.message
 parentPort.postMessage({error:message})
}
