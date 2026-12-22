'use strict'
const ALIASES = '\n  "ext:codex": "codex_cli",\n  "ext:claude-code": "claude_cli",'
// Resolve only a selection in the current project. An empty selection must
// never use another project's most recent route.
function scopedSelection(db, projectId, modelId) {
 const sel={projectId:typeof projectId==='string'?projectId.trim():'',modelId:typeof modelId==='string'?modelId.trim():'',channelPref:'auto'}
 if(sel.modelId||!sel.projectId)return sel
 try {
  const raw=db?.getRawDb?.()||db?.db
  const row=raw?.prepare("SELECT model_id FROM route_assignments WHERE project_id=? AND TRIM(model_id)<>'' ORDER BY decided_at DESC, model_id ASC LIMIT 1").get(sel.projectId)
  if(typeof row?.model_id==='string')sel.modelId=row.model_id.trim()
 } catch { /* A profile without the migration can still edit local drafts. */ }
 return sel
}
function patchReadiness(text,once) {
 const map='const ID_MAP = Object.freeze({'
 text=once(text,map,scopedSelection.toString()+'\n'+map+ALIASES)
 text=once(text,`    const sel = {
      projectId: typeof projectId === "string" ? projectId : "",
      modelId: typeof modelId === "string" ? modelId : "",
      channelPref: "auto"
    };`,'    const sel = scopedSelection(db,projectId,modelId);')
 const original='if (typeof planAssembly === "function") {\n      try {\n        const candidate = await planAssembly(sel);'
 return once(text,original,`if (typeof planAssembly === "function" && !sel.modelId) {
      assemblyNote = "当前项目未选择模型，仅检查了本机配置。";
    } else `+original)
}
module.exports={patchReadiness,ALIASES,scopedSelection}
