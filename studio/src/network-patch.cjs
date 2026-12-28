'use strict'
// Apply narrowly scoped patches to both unpacked and portable builds.
// Build must fail on missing or ambiguous anchors instead of skipping a fix.
const prefix='out/main/services/'
const stage='out/stage12/main/'
const changes={
 [prefix+'network/networkProxyService.js']:[
  ['const timeoutMs = init.timeoutMs ?? settings.requestTimeoutMs;',
   'const cabin = require("../../p621/live/cabin.cjs");\n\t\tconst job = cabin.begin(this.db, url, init);\n\t\tconst timeoutMs = init.timeoutMs ?? settings.requestTimeoutMs;'],
  ['const timer = setTimeout(() => controller.abort(), timeoutMs);','const timer = job ? null : setTimeout(() => controller.abort(), timeoutMs);'],
  ['delete cleanInit.bypassProxy;','delete cleanInit.bypassProxy;\n\t\tdelete cleanInit.patterGateway;\n\t\tif (job) cleanInit.body = job.body;'],
  ['const res = await doFetch();','if (job) return await cabin.guardedFetch(job, doFetch, controller, () => externalSignal?.removeEventListener("abort", onExternalAbort));\n\t\t\tconst res = await doFetch();'],
  ['if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);\n\t\t\tthrow err;', 'if (externalSignal) externalSignal.removeEventListener("abort", onExternalAbort);\n\t\t\tjob?.finish("error");\n\t\t\tthrow err;']
 ],
 [prefix+'eventStream.js']:[
  ['idleMs = 120000','idleMs = body.patterIdleMs || 120000']
 ],
 [prefix+'productionAdapters.js']:[
  ['stream: false,\n\t\t...(wireTools','stream: true,\n\t\t...(wireTools']
 ],
 [prefix+'gatewayServer.js']:[
  ['req.once("close", onClientClose);','res.once("close", onClientClose);'],
  ['timeoutMs: 18e4','patterGateway: true, timeoutMs: 18e4'],
  ['await new Promise((resolve) => res.once("drain", resolve))','await require("node:events").once(res,"drain",{signal:abortCtrl.signal})'],
  ['lastErrorBody = err instanceof Error ? err.message : String(err);','if (res.headersSent || res.destroyed) {\n\t\t\t\t\tif (!res.destroyed) res.destroy();\n\t\t\t\t\treturn;\n\t\t\t\t}\n\t\t\t\tlastErrorBody = err instanceof Error ? err.message : String(err);']
 ],
 [prefix+'agent/toolRegistry.js']:[
  ['.min(1000).max(600000).optional()', '.min(1000).max(1800000).optional()'],
  ['timeoutMs: 610000,','timeoutMs: 1810000,'],
  ['.min(100).max(120000).optional()', '.min(100).max(1800000).optional()'],
  ['timeoutMs: 130e3,','timeoutMs: 1810000,']
 ],
 [stage+'workstation/localScriptRunner.js']:[
  ['Math.min(600_000, Math.trunc(timeout))','Math.min(1_800_000, Math.trunc(timeout))']
 ],
 [stage+'services/workspaceEngineeringTools.js']:[
  ['exports.MAX_COMMAND_TIMEOUT_MS = 120_000;','exports.MAX_COMMAND_TIMEOUT_MS = 1_800_000;']
 ]
}
function patch(file,before,once){
 const eol=before.includes('\r\n')?'\r\n':'\n'
 let output=before.replaceAll('\r\n','\n')
 if(file===prefix+'gatewayServer.js'){
  const anchor='req.removeListener("close", onClientClose);'
  if(output.split(anchor).length!==4)throw Error('Gateway close hook drifted')
  output=output.replaceAll(anchor,'res.removeListener("close", onClientClose);')
 }
 for(const [from,to] of changes[file])output=once(output,from,to)
 return output.replaceAll('\n',eol)
}
module.exports={files:Object.keys(changes),patch}
