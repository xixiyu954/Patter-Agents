'use strict'
// Keep search targets independent of translated labels and dynamic user data.
const groups=[
 ['general','外观与提醒','sun'],
 ['agents','智能体','chip'],
 ['network','网络与权限','plug'],
 ['station','工作站安全','shield'],
 ['archive','任务归档','shelf'],
 ['data','数据目录','folder'],
 ['about','关于与更新','help']
].map(([id,label,icon])=>({id,label,icon}))

const entries=[
 ['general','theme','工作台主题','浅色 明亮 深色 夜间 暗色 配色 颜色 白天 theme dark light','[data-testid="pref-theme"] [aria-pressed="true"]'],
 ['general','glass','玻璃效果','透明 玻璃 材质 磨砂 glass 导航 切换 动效 glassmorphism'],
 ['general','rain','侧栏雨滴','水珠 玻璃 侧栏 凝结 动画 rain'],
 ['general','motion','减少动效','动画 过渡 无障碍 动态效果 系统 motion 背景 海面 海浪 潮汐 动态海浪 ocean wave background'],
 ['general','assembly','渠道匹配提示','通道 价格 通知 自动装配 模型','[data-testid="pt-switch-ui_assembly_toast"]'],
 ['general','watchdog','智能体异常提醒','冻结 恢复 通知 监控 重启 watchdog','[data-testid="pt-switch-ui_watchdog_toast"]'],
 ['general','quota','额度预警','提醒 余额 20% 司库 低额度 用量 预算 quota','[data-testid="pt-switch-ui_quota_warning"]'],
 ['general','keys','键盘快捷键','快捷键 搜索 定位 Ctrl+F Esc Enter'],
 ['agents','agents','智能体状态','配置 一键配置 刷新 健康 agent codex claude cli','[data-testid="pt-agent-refresh"]'],
 ['agents','events','异常记录','最近异常 事件 日志 历史','[data-testid="pt-agent-recent-events"] summary'],
 ['network','proxy','网络代理','系统代理 直连 连接模式 proxy direct system'],
 ['network','boundary','外部智能体数据边界','外部 Agent 数据权限 访问范围 指定任务 开放','[data-testid="pt-external-agent-boundary"]'],
 ['station','stop','全局急停','停止 暂停 解除急停 锁存 Ctrl+Alt+Shift+F8'],
 ['station','flows','工作流调度','刷新 立即触发 运行 定时 DAG workflow'],
 ['station','fleet','舰队与审批','安全边界 Git Worktree 隔离 并行 Orca 交叉审阅'],
 ['archive','auto','自动归档','完成 7 天 七天','[data-testid="pt-switch-ui_auto_archive"]'],
 ['archive','archives','已归档任务','恢复任务 还原 历史 归档列表 archive','[data-testid="pt-archive-list"]'],
 ['data','directory','目标数据目录','迁移 迁移并重启 数据库 位置 路径 搬迁','[data-testid="pt-datadir-target-input"]'],
 ['data','folder','打开本地数据目录','当前数据目录 资料库 文件夹'],
 ['data','program','程序目录','安装位置 应用路径 打开程序目录','[aria-label="打开程序目录"]'],
 ['data','choose','选择目录','选择路径 更改目录','[data-testid="pt-datadir-choose"]'],
 ['about','updates','检查更新','版本 升级 云端更新 差分更新 update','[data-testid="pt-update-check"]'],
 ['about','channel','更新通道','测试版 预发布版 正式版 beta latest','[data-testid="pt-update-channel-select"]']
].map(([group,id,title,keywords,target])=>({
 group,id,title,keywords,target:target||'[data-testid="pref-'+id+'"]',
 section:groups.find(g=>g.id===group).label
}))
const normalize=s=>s.normalize('NFKC').trim().toLowerCase()
function findSettings(input){
 const q=normalize(input)
 if(!q)return []
 const terms=q.split(/\s+/)
 const score=x=>x.title===q?3:x.title.startsWith(q)?2:x.title.includes(q)?1:0
 return entries.filter(x=>{
  const value=normalize([x.title,x.keywords,x.section].join(' '))
  return terms.every(term=>value.includes(term))
 }).sort((a,b)=>score(b)-score(a))
}

async function saveSetting(settings,cache,key,value){
 const reply=await settings?.set?.(key,value)
 if(!reply?.ok||reply.key!==key||reply.value!==value)throw Error('保存失败，请重试')
 // Sync the legacy read cache only after the authoritative write.
 try{cache.setItem(key,value)}catch{return '已保存，重启后生效'}
 return '已保存'
}
async function saveProfile(network,kind){
 if(kind!=='system'&&kind!=='direct')throw Error('请选择连接模式')
 const saved=await network.applyProfile({kind})
 if(saved?.activeProfile?.kind!==kind)throw Error('无法确认保存结果，请刷新')
 return saved
}

// Native data and update controls start disabled during their initial IPC read.
// A user who has moved on must never have focus pulled back by a late response.
function focusSetting(node,Observer=MutationObserver){
 let observer
 let active=node.disabled?node.parentElement:node
 function release(){
  observer?.disconnect()
  active.removeEventListener('blur',release)
  delete active.dataset.bpJump
  if(active!==node)active.removeAttribute('tabindex')
 }
 function focus(){
  active.dataset.bpJump='true'
  active.focus({preventScroll:true})
  active.scrollIntoView({block:'center',behavior:'instant'})
  active.addEventListener('blur',release,{once:true})
 }
 if(active!==node){
  active.tabIndex=-1
  observer=new Observer(()=>{
   if(!node.disabled){
    release()
    active=node
    focus()
   }
  })
  observer.observe(node,{attributes:true,attributeFilter:['disabled']})
 }
 focus()
 return release
}
module.exports={groups,entries,findSettings,saveSetting,saveProfile,focusSetting}
