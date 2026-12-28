"use strict";
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { unwrapNpmCmdShim } = require("../../stage12/main/security/safeExecWindows.js");

// Keep raw provider messages, rejected payloads and environment values outside
// persisted messages and cooldown diagnostics. A 429 alone does not prove debt.
function httpIssue(res, body) {
  const status = res.status;
  let declared;
  try {
    const parsed = JSON.parse(body);
    declared = parsed.error?.code || parsed.error?.type || parsed.code;
  } catch {}
  if (status === 402 || ([400,403,429].includes(status) &&
      ["insufficient_quota","quota_exhausted","billing_hard_limit_reached","insufficient_balance"].includes(declared)))
    return { code:"QUOTA_EXHAUSTED", status, partial:false };
  if (status === 429) {
    const issue = { code:"RATE_LIMITED", status, partial:false };
    const raw = res.headers?.get("retry-after")?.trim();
    if (raw) {
      const seconds = /^\d+$/.test(raw) ? Number(raw) : Math.ceil((Date.parse(raw) - Date.now())/1000);
      if (Number.isSafeInteger(seconds) && seconds >= 0) issue.retryAfterSec = seconds;
    }
    return issue;
  }
  const code = status === 401 || status === 403 ? "AUTH_REQUIRED" :
      status === 408 || status >= 500 ? "RESULT_UNKNOWN" : "REQUEST_REJECTED";
  return { code, status, partial:false };
}
function interrupted(aborted, partial) {
  if (aborted) return { code:"CANCELLED", partial:Boolean(partial), note:"已停止接收。请核实已执行的操作。" };
  if (partial) return { code:"INCOMPLETE", partial:true, note:"接收不完整，已保留收到的内容。请核实原任务，未自动重试。" };
  return { code:"RESULT_UNKNOWN", partial:false, note:"请求结果未知。请先核实原任务，未自动重试。" };
}
function requireDirect(input, existing, roles) {
  const h = input.handoff;
  // Explicit delegation and the legacy automatic @name mechanism both need to
  // resolve before any messages are written. Do not interpret unrelated emails.
  const named = String(input.content).match(/@([^\s]+)/)?.[1];
  const actor = input.delegatedRoleId ? roles.find(r=>r.id===input.delegatedRoleId) :
    named ? roles.find(r=>r.name===named || r.name.includes(named)) : null;
  if (h) {
    if (!["codex","api"].includes(input.workerKind))
      throw new Error("该执行器无法保证仅接收交接正文，请改选支持独立会话的通道。");
    if (!h.requestId || !h.sourceId || h.sourceId === input.conversationId || existing.length)
      throw new Error("交接必须使用新的空会话。请返回原会话核实。");
    if (input.mode !== "direct" || input.teamId || input.arenaLeft || input.arenaRight ||
        input.delegatedRoleId || actor || input.attachedFiles?.length || input.attachments?.length ||
        !["ask","plan"].includes(input.permissionMode))
      throw new Error("交接仅支持已预览的正文。请移除附件、角色委派或自动编辑权限后重新确认。");
    if (["workerKind","siteId","keyId","model"].some(k=>(input[k] ?? null)!==(h[k] ?? null)) ||
        ((input.workerKind==="api" || input.siteId) && (!input.siteId || !input.keyId)))
      throw new Error("执行通道或凭据已变化，请重新确认交接。");
  }
  if (input.delegatedRoleId && !actor) throw new Error("委派角色已失效，请重新选择。");
  if (actor && (actor.workerKind !== input.workerKind || actor.preferredModel !== input.model))
    throw new Error("角色的执行通道或模型与当前选择不同，请先切换到匹配的通道。");
  if ((input.workerKind==="codex" && !input.siteId && input.keyId) ||
      (input.workerKind==="antigravity" && (input.siteId || input.keyId)))
    throw new Error("本机执行不能附带中转凭据。请重新选择通道。");
  return actor;
}
function localIssue(note, siteName="本机 Codex", code="ROUTE_UNAVAILABLE") {
  return { ok:false, mode:"live", siteId:null, siteName, text:note, error:{code,partial:false},
    promptTokens:0, completionTokens:0, costCny:0, officialUsd:0, ttftMs:null, durationMs:0 };
}
function resolveCodex(bin) {
  if (!bin || !path.isAbsolute(bin) || !fs.existsSync(bin)) return null;
  if (process.platform !== "win32" || /\.exe$/i.test(bin)) return [bin];
  const shim = /\.cmd$/i.test(bin) && unwrapNpmCmdShim(bin);
  if (!shim || !/[\\/]@openai[\\/]codex[\\/]bin[\\/]codex\.js$/i.test(shim.scriptPath)) return null;
  const node = path.isAbsolute(shim.nodeBin) ? shim.nodeBin :
      (process.env.PATH || "").split(path.delimiter).filter(path.isAbsolute)
       .map(d=>path.join(d,"node.exe")).find(f=>fs.existsSync(f));
  return node ? [node,shim.scriptPath] : null;
}
function minimalEnv() {
  // Keep OS and login paths only. App-level relay secrets, base URLs, external
  // API keys and node injection variables never enter the CLI environment.
  return Object.fromEntries(Object.entries(process.env).filter(([name])=>
    /^(systemroot|windir|comspec|path|pathext|home|userprofile|homedrive|homepath|username|temp|tmp|tmpdir|appdata|localappdata|programdata|programfiles|programfiles\(x86\)|lang|lc_all|term|codex_home)$/i.test(name)));
}
async function runCodex(db, tools, params) {
  const started = Date.now(), {signal, model, prompt, onDelta} = params;
  const config = ()=>db.v5?.listExternalAgentConfigs?.()?.get("ext:codex");
  const cancelled = ()=>localIssue("已取消，未启动本机 Codex。","本机 Codex","CANCELLED");
  const unavailable = ()=>localIssue("本机 Codex 不可用，请检查安装、启用状态和模型名称。未改用中转。");
  if (signal.aborted) return cancelled();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,119}$/.test(model || "") || config()?.enabled === false) return unavailable();
  let env;
  try { env = (await tools.detectEnvironment()).codex; } catch { return unavailable(); }
  if (signal.aborted) return cancelled();
  const current = config();
  if (current?.enabled === false || (params.handoff && current?.customPath)) return unavailable();
  if (current?.gatewayConnected || env?.currentBaseUrl || (env?.currentProvider && env.currentProvider !== "openai"))
    return localIssue("Codex 配有网关或自定义端点，无法确认默认登录路径。请核对配置或主动选择中转。");
  const command = resolveCodex(current?.customPath || (env?.installed && env.binaryPath));
  if (!command) return unavailable();
  const [bin, ...prefix] = command;
  // No project config, workspace context, shell expansion, active thread or
  // inherited memory. Unsupported CLI versions must fail; never retry looser.
  const args = [...prefix, "exec","--skip-git-repo-check","--ephemeral","--ignore-user-config",
    "--sandbox","read-only","--no-read-memories","--no-subagents","--web-search","disabled",
    ...(["low","medium","high","xhigh"].includes(params.reasoningEffort) ? ["--effort",params.reasoningEffort] : []),
    "-c","features.shell_tool=false","-c","project_doc_max_bytes=0","-m",model,"-"];
  let cwd;
  try { cwd = await fs.promises.mkdtemp(path.join(os.tmpdir(),"patter-chat-")); } catch { return unavailable(); }
  try {
    if (signal.aborted) return cancelled();
    if (config()?.enabled === false || config()?.gatewayConnected || config()?.customPath !== current?.customPath) return unavailable();
    return await new Promise(resolve=>{
      let child;
      try {
        child = cp.spawn(bin,args,{cwd, env:minimalEnv(), shell:false, windowsHide:true, stdio:["pipe","pipe","pipe"]});
      } catch { resolve(unavailable()); return; }
      let output="", ttftMs=null, finished=false, inputFailed=false, timer;
      const stop = ()=>{
        if (child.exitCode != null) return;
        if (process.platform==="win32" && Number.isSafeInteger(child.pid) && child.pid>1 && child.pid!==process.pid) {
          const kill=path.join(process.env.SystemRoot || "C:\\Windows","System32","taskkill.exe");
          cp.execFile(kill,["/PID",String(child.pid),"/T","/F"],{shell:false,windowsHide:true,timeout:5000},err=>{
            if (err && child.exitCode == null) { try { child.kill(); } catch {} }
          });
        } else { try { child.kill(); } catch {} }
      };
      const finish = (code,spawnFailed=false)=>{
        if (finished) return;
        finished=true;
        signal.removeEventListener("abort",stop);
        clearTimeout(timer);
        const ok=!signal.aborted && !inputFailed && code===0 && !!output.trim();
        const error=interrupted(signal.aborted,output);
        const note=spawnFailed ? "无法启动本机 Codex，未改用中转。" :
          !ok && !signal.aborted && !output ? "本机 Codex 未返回正文。请检查登录、模型和 CLI 版本，未改用中转。" : error.note;
        resolve({ ...localIssue(note), ok, text:ok?output:output?output+"\n\n> "+note:note,
          error:ok?null:spawnFailed?{code:"ROUTE_UNAVAILABLE",partial:false}:error,
          promptTokens:Math.ceil(prompt.length/3), completionTokens:Math.ceil(output.length/3),
          ttftMs, durationMs:Date.now()-started });
      };
      signal.addEventListener("abort",stop,{once:true});
      timer=setTimeout(stop,30*60*1000);
      timer.unref?.();
      child.once("error",()=>finish(null,true));
      child.once("close",code=>finish(code));
      child.stdout.setEncoding("utf8");
      child.stderr.resume(); // never echo CLI diagnostics containing sensitive config
      child.stdout.on("data",chunk=>{
        if (finished || signal.aborted || !chunk) return;
        ttftMs ??= Date.now()-started;
        output+=chunk;
        onDelta(chunk,ttftMs);
      });
      child.stdin.on("error",()=>{inputFailed=true;});
      child.stdin.end(prompt,"utf8");
    });
  } finally {
    // Remove only the empty directory we own. Never recursively remove files.
    await fs.promises.rmdir(cwd).catch(()=>{});
  }
}
module.exports={minimalEnv,httpIssue,interrupted,requireDirect,localIssue,runCodex};
