'use strict'
// The desktop lab accepts a round number or a manual quote, never a tool,
// server address, script, file path or executable callback from the UI.
const dev=require('node:path').basename(__dirname)==='src'
const get=name=>require((dev?'../extensions/out/main/p621/':'./')+name)
function createLab(db){
 const result=(assertion,detail)=>{
  if(!assertion)throw Error('样本结果与预期不符，本项尚未通过')
  return {detail}
 }
 const checks={
  1(){
   const has=db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE type='table' AND name='route_assignments'").get().n
   return result(has===1,'当前资料库已配置项目路由表。未选择模型时，只检查同一项目，不会向模型发送请求。')
  },
  2(){
   const d=get('dagEngine630').validateAndScheduleDag([{id:'read'},{id:'build',dependsOn:['read']},{id:'check',dependsOn:['read']}])
   return result(d.waves.length===2&&d.maxParallelism===2,'示例先收集需求，再并行实现与核验。3 项任务分 2 批，可以同时执行 2 项。')
  },
  3(){
   const keys=db.prepare('SELECT namespace FROM agent_memories LIMIT 0').all()
   return result(keys.length===0,'记忆表可访问。打开「记忆」后可以分别检索全局与项目资料，只有选择插入才会进入草稿。')
  },
  4(){
   const verdict=get('sandboxGuard650').evaluatePathAccess({taskWorkspaceDir:__dirname,targetPath:__filename,operation:'write',boundary:'read-only'})
   return result(verdict.allowed===false,'只读范围内的写入已被策略拒绝。这里没有执行命令，也没有创建系统级沙箱。')
  },
  async 5(){
   const {templates}=require('./plan')
   const r=await require('./flows.cjs').createFlows(db).run({action:'preview',goal:'短片预演',kind:'video',rows:templates('video'),scope:'global'})
   return result(r.dryRun&&r.count===4,'短片模板已编译，分镜与旁白并行，等待二者完成再交付。预演没有启动智能体。')
  },
  6(){
   const start=performance.now()
   const n=db.prepare("SELECT count(*) AS n FROM sqlite_schema WHERE type='table'").get().n
   return result(n>0,'当前 SQLite 可读，共 '+n+' 张表。查询耗时 '+(performance.now()-start).toFixed(2)+' 毫秒，未修改持久化参数。')
  },
  async 7(){
   const m=get('actionReplay710'),rec=m.createActionRecorder(),target={automationId:'search'}
   rec.record({type:'click',target,elementLabel:'搜索'})
   const r=await m.replayRecording(rec.exportRecording(),{candidatesByStep:{0:[target,{...target,x:10}]}})
   return result(r.reason==='ambiguous_target','发现两个同名目标，回放已暂停。没有连接浏览器或操作桌面。')
  },
  8(){
   const r=get('mcpRegistryGuard720').createMcpRegistryGuard().registerServer({namespace:'io.patter/sample',scopes:['read_only'],tools:[{name:'notes',description:'Read notes'}]})
   return result(r.ok,'已在内存中校验只读工具清单。没有安装技能，也没有连接服务器。')
  },
  9(){
   const c=get('semanticCacheBudget730').createSemanticCache()
   c.set('片段检索','sample',{scope:'A'})
   return result(!c.lookup('片段检索',Date.now(),'B').hit,'同一句查询切换到另一个项目后没有命中旧缓存。下方可按自己的报价试算费用。')
  },
  10(){
   const v=get('voiceSession740').createVoiceSessionController()
   v.startAssistantItem('sample');v.onUserBargeIn()
   const r=v.acceptAudioDelta({itemId:'sample',chunk:Buffer.alloc(640)})
   return result(!r.accepted,'打断后到达的旧音频片段已丢弃。只使用了 640 字节静音样本，未启用麦克风或截屏。')
  },
  11(){
   const a={opId:'a',entityType:'memory_entry',entityId:'memo',fieldKey:'body',hlc:'000176639000200:000000:devA',deviceId:'devA',tombstone:true,value:null}
   const b={...a,opId:'b',deviceId:'devB',hlc:'000176639000150:000000:devB',tombstone:false,value:'older'}
   const merge=get('crdtSyncEngine750').mergeCrdtOps
   return result([[a,b],[b,a]].every(([x,y])=>merge([x],[y]).entities['memory_entry::memo'].tombstones.body===a.hlc),'两种到达顺序都保留了删除标记。较早的编辑未恢复已删除内容，未连接其他设备。')
  },
  12(){
   const k=get('evalJudgeGate760').computeCohenKappa
   return result(k(['pass','fail'],['pass','fail'])===1&&k(['pass'],['pass'])===null,'两类完整标签的一致性系数为 1。只有一种标签时显示未验证，不作为满分。')
  },
  13(){
   const {verifyCitationsStrict}=get('hybridRrfCitation770')
   const r=verifyCitationsStrict([{claimId:'q',verbatimQuote:'不存在的片段',citedChunkIds:['demo']}],[{chunkId:'demo',text:'原文'}])
   return result(r.allGrounded===false,'样本中的引用未出现在原文，已拒绝。资料库实际检索返回与本地原文核对过的摘录。')
  },
  14(){
   const r=get('triggerScheduler780').reconcileMisfiresOnResume([{triggerId:'demo',enabled:true,intervalMs:60000,nextFireAt:60000}],{suspendedAtMs:1,resumedAtMs:300000})[0]
   return result(r?.missedCount===5&&r.firesToRun===1,'睡眠期间错过 5 次提醒，唤醒后合并为 1 次。没有创建后台任务。')
  },
  15(){
   const gate=get('remoteApprovalHitl790').createRemoteApprovalGate()
   const a=gate.requestApproval({toolName:'demo',args:{},allowedApprovers:['tester'],nowMs:1000,ttlMs:60000})
   return result(gate.getApproval(a.approvalId,a.expiresAt)?.status==='expired','样本审批到期后已失效，不能继续批准。它与真实的舰队审批相互独立。')
  },
  16(){
   const bus=get('unifiedGovernanceBus800').createUnifiedGovernanceBus()
   const states=bus.inspectEngines()
   return result(states.length===9&&states.every(s=>s.status==='loaded'),'已在本机载入 9 组基础引擎。只验证模块可用性，不代表外部服务已连接。')
  },
  17(){
   const registry=get('localClusterRegistry810').createLocalClusterRegistry()
   const r=get('hybridPowerRouter810').routeHybridRequest({registry,request:{privacyLevel:'strict_local',modelSizeMb:200,localModel:'demo'}})
   return result(r.targetType==='rejected','仅限本机模式找不到可用节点时会停止，不回退到云端。没有扫描真实设备。')
  },
  18(){
   const check=get('scriptPrecheckGuard820').precheckScript
   const verdict=check('console.log("sample")')
   return result(verdict.verdict==='allow','示例文本通过静态预检，未运行脚本。实际快照恢复仅在隔离的测试工作区验证。')
  },
  19(){
   const b=get('sharedBlackboard830').createSharedBlackboard()
   b.write({key:'outline',agentId:'planner',value:{status:'new'}})
   const read=b.read('outline');read.value.status='changed'
   return result(b.read('outline').value.status==='new','读取后改写副本不会更改原计划，避免多个智能体互相覆盖。此处使用内存样本。')
  },
  20(){
   const a=get('complianceExport840').createComplianceAuditLog()
   a.append({actorId:'test',eventType:'preview',payload:{stage:1}})
   return result(a.verifyChain().ok,'样本审计记录可验证。未安装插件，记录只保存在本次检查的内存中。')
  },
  21(){
   const m=get('memorySoakWatchdog850').createMemorySoakWatchdog({windowSize:4,maxHeapMb:500,leakSlopeThresholdMb:20})
   const r=[100,110,120,135].map(heapUsedMb=>m.recordSample({heapUsedMb,rssMb:200})).at(-1)
   return result(r.leakSuspected,'4 个样本连续上升 35 MB，触发一次趋势预警。未结束进程，未改变系统内存。')
  },
  22(){
   const r=dev?null:get('l3Acceptance700').auditSchemas()
   if(dev){
    const {DatabaseSync}=require('node:sqlite'),tmp=new DatabaseSync(':memory:')
    try{
     const scripts=[]
     for(const folder of ['runtime','extensions']){
      const dir=require('node:path').join(__dirname,'..',folder,'out/main/db/p621Schema')
      for(const file of require('node:fs').readdirSync(dir).sort())if(file!=='index.js')scripts.push(require(dir+'/'+file))
     }
     for(let i=0;i<2;i++)for(const s of scripts)for(const sql of s.sql)tmp.exec(sql)
     return result(scripts.length===24&&tmp.prepare('PRAGMA integrity_check').get().integrity_check==='ok','内存库验证 24 个迁移可重复执行。')
    }finally{tmp.close()}
   }
   return result(r.ok,'临时内存库已重复应用 '+r.applied.length+' 个迁移，核对 '+r.tableCount+' 张表和 '+r.indexCount+' 个索引。完整性检查通过。')
  }
 }
 async function run(q){
  if(q.action==='quote'){
   const {price,units,limit}=q
   if(![price,units,limit].every(n=>Number.isFinite(n)&&n>=0&&n<=1e8)||!Number.isSafeInteger(units)||!units||!price||!limit)throw Error('请输入有效的用量、报价和预算')
   const estimated=Math.round(price*units/1000*1e6)/1e6
   const gov=get('semanticCacheBudget730').createBudgetGovernor({dailyLimitUsd:limit})
   return {estimated,allowed:gov.canAfford(estimated).allowed}
  }
  if(q.action!=='inspect'||!Number.isInteger(q.id)||!Object.hasOwn(checks,q.id))throw Error('未知检查项目')
  const start=performance.now(),info=await checks[q.id]()
  return {...info,ms:Math.round((performance.now()-start)*100)/100}
 }
 return {run}
}
module.exports={createLab}
