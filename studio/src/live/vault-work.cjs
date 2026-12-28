'use strict'
// The only worker payload is the selected text and a fixed operation.
// No path, command line, user code or credentials are passed to the worker.
const {workerData:{task,text},parentPort}=require('node:worker_threads')
const nl=text.includes('\r\n')?'\r\n':'\n'
const end=text.endsWith('\n')
const lines=text.split(/\r?\n/)
if(end)lines.pop()
let output
switch(task){
 case 'unique': output=[...new Set(lines)].join(nl)+(end?nl:'');break
 case 'trim': output=lines.map(l=>l.trimEnd()).join(nl)+(end?nl:'');break
 case 'sort': output=lines.sort().join(nl)+(end?nl:'');break
 case 'count':output=['行数 '+lines.length,'非空行 '+lines.filter(l=>l.trim()).length,'字符 '+Array.from(text).length,'字节 '+Buffer.byteLength(text)].join(nl);break
 default:throw Error('未知任务')
}
parentPort.postMessage({text:output,lines:lines.length})
