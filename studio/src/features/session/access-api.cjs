'use strict'
async function call(action,values={},host=window.patter){
 const result=await host.studioDesk({...values,domain:'cockpit',action})
 if(!result?.ok)throw Error(result?.error||'连接失败，请重试')
 return result.data
}
async function login(id,host=window.patter){
 if(typeof id!=='string'||!id)throw Error('请选择有效站点')
 const result=await host.sites.openLoginWindow(id)
 if(result!==true&&result?.opened!==true)throw Error('登录窗口未打开')
}
function cliPath(path){
 if(typeof path!=='string'||!/^[a-z]:\\(?:[^\\/:*?"<>|\u0000-\u001f\u2018-\u201f\u2028-\u202e\u2066-\u2069]+\\)*cockpit-cli(?:-bundled)?\.exe$/i.test(path)||
  /[. ]\\/.test(path))throw Error('CLI 安装路径不可用，请重新检测。')
 return path
}
function mcpJSON(path){
 return JSON.stringify({mcpServers:{'cockpit-tools':{command:cliPath(path),args:['mcp']}}},null,2)
}
function doctorCommand(path){
 return "& '"+cliPath(path).replaceAll("'","''")+"' doctor --json"
}
// These two diagnostics are read-only. Limit the renderer wait even if the
// IPC response is lost after the host's own 4 s / 10 s process deadline.
async function diagnostic(invoke,action,timeout){
 let timer
 try{
  const deadline=new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('本机连接超时，请重试。')),timeout)
  })
  return await Promise.race([invoke(action),deadline])
 }finally{clearTimeout(timer)}
}
async function readCli(invoke=call){
 const row=await diagnostic(invoke,'status',8000)
 if(typeof row?.installed!=='boolean')throw Error('无法读取本机 CLI 状态。')
 if(!row.installed)return {installed:false}
 const path=cliPath(row.path)
 const version=typeof row.version==='string'&&/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(row.version)?row.version:''
 return {installed:true,path,version}
}
async function probeMcp(invoke=call){
 const row=await diagnostic(invoke,'probe',15000)
 if(typeof row?.version!=='string'||!/^\d{4}-\d\d-\d\d$/.test(row.version)||
  !Number.isFinite(Date.parse(row.version))||new Date(row.version).toISOString().slice(0,10)!==row.version||
  !Array.isArray(row.tools)||row.tools.length>400||![...row.tools].every(v=>typeof v==='string'&&/^[a-z0-9._-]{1,96}$/i.test(v)))throw Error('工具清单格式异常，请重新检查 MCP 连接。')
 return {version:row.version,tools:[...new Set(row.tools)]}
}
module.exports={call,login,mcpJSON,doctorCommand,readCli,probeMcp}
