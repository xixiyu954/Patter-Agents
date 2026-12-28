'use strict'
// These are authoring aids, not tasks or execution routes. The existing planner
// decides how to handle the final, user-edited draft.
const categories=[
 {id:'all',label:'全部'},
 {id:'content',label:'创作调研'},
 {id:'engineering',label:'开发排错'}
]
const catalog=[
 {
  id:'video',category:'content',icon:'film',title:'短片脚本',subtitle:'开场、分镜与旁白',
  prompt:'拍摄什么内容？写下受众和片长。',example:'围绕江南的雨，写一支 60 秒短片脚本。',
  delivery:'按时间顺序写出开场、分镜、旁白和收尾，注明每个镜头的时长。',exampleDelivery:'给出前 3 秒的开场、六个分镜、旁白和收尾。',
  notes:'可写明拍摄场地、画幅或可用器材。',keywords:'短视频 摄影 视频脚本 口播 字幕 镜头 文案 storyboard video'
 },
 {
  id:'dev',category:'engineering',icon:'code',title:'研发交付',subtitle:'功能实现与测试',
  prompt:'要在哪个产品中解决什么问题？',example:'为桌面端新增会话搜索与标签筛选。',
  delivery:'给出接口、实现、边界测试与验收清单。',
  notes:'可注明运行环境、兼容范围或不能改动的模块。',keywords:'开发 编程 软件 工程 代码 需求 dev code'
 },
 {
  id:'research',category:'content',icon:'search',title:'选题调研',subtitle:'对比资料与观点',
  prompt:'希望核实什么问题？写下调查对象和范围。',example:'调研城市声音如何影响短视频叙事。',
  delivery:'对比不同观点，附可查证的来源和反例，标明仍待核实的结论。',exampleDelivery:'对比三种拍摄方法，附可查证的来源和反例。',
  notes:'可限定日期、资料范围或引用格式。',keywords:'分析报告 报告 调研成稿 竞品 文献 研究 比较 证据 综述 research survey'
 },
 {
  id:'fix',category:'engineering',icon:'pulse',title:'故障排查',subtitle:'复现、定位与修复',
  prompt:'在什么情况下出现了与预期不同的结果？',example:'排查导出大文件时界面卡顿的问题。',
  delivery:'整理复现步骤，排查原因并给出回归测试。',exampleDelivery:'整理复现步骤，定位原因并给出回归测试。',
  notes:'可注明触发条件、系统版本或排查边界。',keywords:'问题 调试 排错 报错 异常 崩溃 故障 闪退 卡死 bug debug fix crash'
 }
]
const normalize=s=>s.normalize('NFKC').trim().toLowerCase()
const index=catalog.map(t=>normalize([t.title,t.subtitle,t.keywords,t.delivery,t.prompt].join(' ')))
function matching(query,category='all'){
 const terms=normalize(query).split(/\s+/)
 return catalog.filter((item,i)=>(category==='all'||item.category===category)&&terms.every(term=>index[i].includes(term)))
}

// A caller-owned ref is the only storage. Do not retain the user's original
// draft, selection, query, rendered preview or references to DOM nodes.
const valid=id=>catalog.some(t=>t.id===id)
const field=s=>typeof s==='string'?s:''
function session(prior={},id,fields){
 const active=valid(id)?id:valid(prior.active)?prior.active:catalog[0].id
 const edits={...prior.edits}
 if(valid(id)){
  if(fields===null)delete edits[id]
  else if(fields)edits[id]={goal:field(fields.goal),delivery:field(fields.delivery),notes:field(fields.notes)}
 }
 return {active,edits}
}
function fieldsFor(t,state){
 return state?.edits?.[t.id]||{goal:'',delivery:t.delivery,notes:''}
}

function withExample(t,fields){
 if(fields.goal.trim())return fields
 const delivery=fields.delivery===t.delivery&&t.exampleDelivery?t.exampleDelivery:fields.delivery
 return {...fields,goal:t.example,delivery}
}

// Textarea selectionStart/End and the existing planning limit use UTF-16.
// Keep the selected range exact, including when the draft contains emoji.
function compose(fields,draft='',range){
 const invalid=issue=>({issue,text:''})
 const goal=field(fields?.goal).trim()
 if(!goal)return invalid('请填写任务目标')
 const delivery=field(fields?.delivery).trim()
 if(!delivery)return invalid('请填写交付要求')
 const bounds=range??[draft.length,draft.length]
 const boundary=i=>Number.isInteger(i)&&i>=0&&i<=draft.length&&
   !(/[\ud800-\udbff]/.test(draft.charAt(i-1))&&/[\udc00-\udfff]/.test(draft.charAt(i)))
 if(!Array.isArray(bounds)||bounds.length!==2||!bounds.every(boundary)||bounds[0]>bounds[1])
  return invalid('选区已改变，请回到草稿重新选择')
 const [a,b]=bounds
 const before=draft.slice(0,a),after=draft.slice(b)
 const text=[goal,delivery,field(fields.notes).trim()].filter(Boolean).join('\n')
 if((before+text+after).trim().length>32000)return invalid('插入后将超过规划上限 32,000 字，请精简内容')
 return {issue:'',before,after,text,replaced:Array.from(draft.slice(a,b)).length}
}
module.exports={catalog,categories,matching,session,fieldsFor,compose,withExample}
