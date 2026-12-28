'use strict'
// The planner only builds data. It has no bridge to launch, chat or storage.
const kinds = {dev:'研发交付', research:'调研成稿', fix:'故障排查', video:'短片脚本'}
const engines = {native:'内置 Agent', codex_cli:'Codex CLI', claude_cli:'Claude Code CLI'}
const preset = {
 video:[
  ['brief','选题策划','根据目标列出受众、片长、情绪和核心承诺，提出可拍摄的开场与收尾。',[]],
  ['shots','分镜设计','按目标拆分带时间码的镜头，注明景别、机位、画面与转场。',['brief']],
  ['voice','撰写旁白','写出适合朗读的旁白、字幕和停顿位置，核对目标时长。',['brief']],
  ['cut','节奏与交付','逐段检查镜头、文案与时间轴。无法看到的前置内容注明待复核，不虚构成片。',['shots','voice']]
 ],
 dev:[
  ['design','需求与接口','只读梳理项目结构和边界，给出接口约定与可验证的验收条件。',[]],
  ['build','功能实现','在独立工作树实现最小改动，说明兼容性与自测结果。',['design']],
  ['tests','测试设计','在独立分支编写边界和回归用例，注明哪些需要合并实现后复跑。',['design']],
  ['review','交付核对','核对交付证据，给出合并顺序与复验命令。未看到差异或测试结果时标为待核实。',['build','tests']]
 ],
 research:[
  ['evidence','证据整理','只读检查项目中与目标相关的材料，附来源路径及适用条件。',[]],
  ['counter','独立复核','独立查找反例、遗漏和替代解释，注明证据强度。',[]],
  ['editor','汇总成稿','对照可见证据，区分结论、分歧和待核实项。未收到上游材料时明确说明。',['evidence','counter']]
 ],
 fix:[
  ['repro','最小复现','记录可重复的触发条件、预期结果和实际表现，不改动业务数据。',[]],
  ['trace','调用链排查','只读跟踪相关调用链，用证据排除无关因素，标出首个异常点。',[]],
  ['fix','修复与回归','在隔离工作树定位并修复根因，添加回归用例并报告实测结果。',['repro','trace']]
 ]
}
function recommend(goal){
 if(/修复|排查|崩溃|异常|报错|卡死|闪退|无法|故障|\b(bug|fix|debug|crash)\b/i.test(goal)) return 'fix'
 if(/调研|分析报告|资料|竞品|对比|文献|综述|成稿|\b(research|survey|compare)\b/i.test(goal)) return 'research'
 if(/短片|视频脚本|短视频|分镜|口播|旁白|storyboard/i.test(goal))return 'video'
 return 'dev'
}
function templates(kind){
 return preset[kind].map(([id,title,prompt,deps])=>({id,title,prompt,dependsOn:[...deps],engine:'native',enabled:true}))
}
function analyze(rows,goal){
 const active=rows.filter(r=>r.enabled)
 const fail=(error,affected=[],field)=>({error,batches:[],count:active.length,affected,field})
 if(!active.length)return fail('请至少保留一项分工')
 if(goal!==undefined&&!goal.trim()) return fail('请先填写目标')
 if(goal?.trim().length>32000)return fail('总目标超过 32000 字，请精简')
 const ids=new Set(rows.map(r=>r.id))
 if(ids.size!==rows.length)return fail('分工编号重复')
 const enabled=new Set(active.map(r=>r.id))
 for(const r of active){
  if(!r.title.trim()||r.title.trim().length>256)return fail('请填写 1–256 字的分工名称',[r.id],'title')
  if(!r.prompt.trim())return fail('请填写分工说明',[r.id],'prompt')
  if(!Object.hasOwn(engines,r.engine))return fail('请选择执行端',[r.id],'engine')
  if((goal?.trim().length||0)+r.title.trim().length+r.prompt.trim().length+32>(r.engine==='native'?20000:64000))
    return fail('「'+r.title+'」超过执行端长度限制，请精简目标或说明',[r.id],'prompt')
  if(new Set(r.dependsOn).size!==r.dependsOn.length)return fail('前置任务重复',[r.id],'dependsOn')
  for(const id of r.dependsOn){
   if(!ids.has(id))return fail('缺少前置任务',[r.id],'dependsOn')
   if(!enabled.has(id))return fail('「'+r.title+'」依赖已停用的任务，请恢复或解除依赖',[r.id,id],'dependsOn')
  }
 }
 const done=new Set(), batches=[]
 while(done.size<active.length){
  const ready=active.filter(r=>!done.has(r.id)&&r.dependsOn.every(id=>done.has(id)))
  if(!ready.length){
   // A blocked successor need not belong to the cycle. Only mark nodes
   // that can return to themselves by following prerequisite edges.
   const edges=new Map(active.filter(r=>!done.has(r.id)).map(r=>[r.id,r.dependsOn]))
   const cycle=[...edges.keys()].filter(start=>{
    const queue=[...edges.get(start)],seen=new Set()
    while(queue.length){
     const id=queue.pop()
     if(id===start)return true
     if(seen.has(id)||!edges.has(id))continue
     seen.add(id);queue.push(...edges.get(id))
    }
    return false
   })
   return fail('存在循环依赖，请解除相互等待的任务',cycle,'dependsOn')
  }
  batches.push(ready.map(r=>r.id))
  ready.forEach(r=>done.add(r.id))
 }
 return {error:'',batches,count:active.length}
}
function toFleet(rows,goal){
 const {error}=analyze(rows,goal)
 if(error)throw Error(error)
 return rows.filter(r=>r.enabled).map(r=>({id:r.id,title:r.title.trim(),engine:r.engine,...(r.channelId?{channelId:r.channelId,...(r.modelId!==undefined?{modelId:r.modelId}:{})}:{}),prompt:r.prompt.trim(),dependsOn:r.dependsOn.slice()}))
}
// At review, IDs may be renamed while edges still refer to immutable row UIDs.
function validatePlan(rows,goal,shareResults=false){
 const ids=new Map(rows.map(r=>[r.uid,r.id.trim()]))
 if(ids.size!==rows.length||[...ids.values()].some(id=>!/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(id)))return '请检查分工编号，使用 1–32 位字母、数字、下划线或连字符'
 const issue=analyze(rows.map(r=>({...r,id:ids.get(r.uid),enabled:true,dependsOn:r.dependsOn.map(uid=>ids.get(uid))})),goal).error
 if(issue||!shareResults)return issue
 // beta.2 withFleetHandoff reserves 62 characters for its boundary notice,
 // plus at least 160 per immediate predecessor, even for CLI workers.
 for(const row of rows){
  const prompt=goal.trim()+"\n\n[本 Worker 专属分工："+row.title.trim()+"]\n"+row.prompt.trim()
  if(row.dependsOn.length && prompt.length+62+160*row.dependsOn.length>20000)return "交接摘要空间不足，请精简目标与说明，或关闭成果交接"
 }
 return ""
}
module.exports={validatePlan,kinds,engines,templates,recommend,analyze,toFleet}
