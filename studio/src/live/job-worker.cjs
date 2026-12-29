'use strict'
// Private parent channel only. This module does not load project code or
// receive any user data. The wall clock cap also applies if the host dies.
const port=process.parentPort
const {performance}=require('node:perf_hooks')
let n=0,sent=0,pending=false
function ping(){
 pending=true
 sent=performance.now()
 port.postMessage(++n)
}
port.on('message',({data})=>{
 if(data===0&&!pending)process.exit(0)
 if(!pending||data!==n)process.exit(1)
 const ms=performance.now()-sent
 pending=false
 port.postMessage([n,ms,process.memoryUsage.rss()])
 if(n<20)setTimeout(ping,500)
})
setTimeout(()=>process.exit(1),24000)
ping()
