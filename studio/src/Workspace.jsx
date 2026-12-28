'use strict'
const tools=require('./Tools.jsx')
const {createRelayHooks}=require('./features/relay/use-relay.cjs')
const {ranked,remember,routeMemory}=require('./workspace-model.cjs')
const nav=[
 ['home','home','工作室','目标 草稿 输入','起草任务，预览分工与依赖。','Ctrl 1'],
 ['cockpit','compass','驾驶舱','对话 消息','查看当前会话并继续对话。','Ctrl 2'],
 ['fleet','ship','舰队','工作树 并行','查看任务、审批和文件差异。','Ctrl 3'],
 ['cabin','pulse','中转台','通道 网关 模型 API','查看通道和余额，管理本机网关。','Ctrl 4'],
 ['settings','gear','应用设置','偏好 配置 网络','查找工作台、站点与网络配置。','Ctrl 5'],
 ['records','history','输出记录','断流 续写 恢复 中转台','检查本机已保留的正文与断点。'],
 ['usage','coins','站点用量','token 调用 费用','查看今日、7 天或 30 天的请求与失败统计。'],
 ['templates','shelf','从模板起稿','示例 脚本 研发 调研 排查','填写目标，核对预览后再插入草稿。'],
 ['desk','shelf','资料库','记忆 搜索','查看保存的项目记忆和资料。'],
 ['history','inbox','会话记录','历史 对话','找回已有会话。'],
 ['project','split','接力工作台','切换 并排 窗口 交接单','在独立页面打开接力工作台，保留草稿。','Ctrl 6'],
 ['hub','hub','协作中心 · Agent Hub','分工 交接','组织协作角色，检查分工依赖和交接。'],
 ['board','grid','项目看板','任务','查看或创建本地待办。'],
 ['agents','group','智能体与技能','Agent CLI 技能管理','查看智能体安装状态和技能。'],
 ['quota','coins','司库与额度','密钥 key 站点','配置站点密钥，核对用量和额度。'],
 ['tools','box','工具台 · 总览','所有工具','按工作场景浏览本地工具。'],
 ['help','help','键盘与帮助','快捷键','了解工作室快捷键和版本信息。']
]
const destinations=new Set(['home','cockpit','fleet','cabin','settings','hub','board','agents','quota','project'])
const commands=[
 ['pocket:forms','grid','提示应用','会话工具 提示词 表单 prompt','填入变量并预览提示词，插入当前草稿。'],
 ['pocket:chat','search','查找与收藏','会话工具 消息 搜索 引用','在已载入的消息中查找、收藏或引用。'],
 ['pocket:memory','shelf','项目记忆','会话工具 提炼 偏好 项目规则','逐条确认项目规则，按草稿关键词匹配。'],
 ['pocket:artifacts','box','成果预览','会话工具 代码 文件 版本 artifacts','浏览当前会话的代码、文稿和不同版本。'],
 ['project-relay','split','项目接力','Relay Agent HUD 反重力 Antigravity Codex Claude Code 传话 阻塞 共享记忆','在 Agent HUD 中查看任务分支、传话、冻结进度或接手。'],
 ['handoff','split','交接会话','换人 接手 导入 JSONL Codex Claude','预览需要交给下一位的内容，确认后再发送。'],
 ['context','tune','推理与上下文','深度','调整推理深度与上下文预算。'],
 ['folder','folder','选择工作区','目录 项目','打开工作区目录选择器。'],
 ['flows','split','打开工作流','依赖','查看已有工作流及任务批次。'],
 ['lab','pulse','本地验证室','检查','打开本地回归与诊断。'],
 ['theme','moon','切换主题','深色 浅色','切换工作台的明暗主题。'],
 ['approvals','shield','待审批','权限 确认','打开审批面板，逐项查看待处理请求。']
]
const nameOf=id=>id==='project'?'项目接力':nav.find(row=>row[0]===id)?.[2]||'工作室'
const rows=(items,section)=>items.map(([id,n,label,terms,detail,shortcut])=>({id,n,label,terms,detail,shortcut,section}))
const pages=rows(nav,'页面')
const actions=rows(commands,'操作')
const localTools=tools.items.map(item=>({id:'tool:'+item[0],n:item[2],label:item[1],terms:'工具台',section:'工具',detail:item[3],fallback:q=>tools.matches(item,q)}))
const blocking=()=>document.querySelector('dialog[open],.p6-approval-drawer,.p6-modal-backdrop,#p6-channel-popover,[role=dialog]:not([hidden])')
const composing=e=>e.isComposing||e.nativeEvent?.isComposing||e.keyCode===229
const track=(work,from,to)=>{
 if(!destinations.has(from)||!destinations.has(to)||from===to)return
 const stack=work.stack
 const desc=from==='cabin'?work.view.caption:''
 stack.push({id:from,name:nameOf(from)+(desc?' · '+desc:'')})
 if(stack.length>12)stack.shift()
}
module.exports=function createWorkspace(React,Icon){
 const {useState,useEffect,useLayoutEffect,useRef}=React
 const {useRelayRecords}=createRelayHooks(React)
 function Palette({work,onRun,close,route,disabled,pAvailable}){
  const ref=useRef(),input=useRef()
  const [q,change]=useState(''),[index,select]=useState(0),[preview,inspect]=useState(false)
  const records=useRelayRecords(work)
  const [full,all]=useState(false)
  useEffect(()=>{
   let idle=requestIdleCallback(()=>all(true),{timeout:135})
   return ()=>cancelIdleCallback(idle)
  },[])
  useLayoutEffect(()=>{
   const el=ref.current,prior=document.activeElement
   el.showModal()
   if(document.activeElement!==input.current)input.current.focus({preventScroll:true})
   return ()=>{el.close();if(prior?.isConnected&&document.activeElement!==prior)prior.focus({preventScroll:true})}
  },[])
  const local=actions.filter(x=>(!(x.id.startsWith('pocket:')||x.id==='project-relay')||route==='home'||route==='cockpit')&&(x.id!=='context'||route==='home')&&(x.id!=='handoff'||(pAvailable&&!disabled)))
  const optionList=[...pages,...local,...localTools]
  const recent=work.recent
  const found=ranked(optionList,q,recent)
  const grouped=[]
  // A new match arriving while the user is browsing must not move active options.
  const order=[...new Set(found.map(x=>x.section))]
  for(const section of order)grouped.push(...found.filter(x=>x.section===section))
  grouped.push(...ranked(records,q))
  const active=grouped[index]
  const run=item=>{
   if(!item||(disabled&&item.id==='folder'))return
   if(!item.id.startsWith('record:'))work.recent=remember(work.recent,item.id)
   close();onRun(item.id)
  }
  function choose(i){
   select(i);all(true)
    requestAnimationFrame(()=>ref.current?.querySelector('#wk-option-'+i)?.scrollIntoView({block:'nearest'}))
  }
  const key=e=>{
   if(composing(e))return
   if(e.key==='Escape'){e.stopPropagation();e.preventDefault();if(preview)inspect(false);else close();return}
   if(!grouped.length)return
   if(e.key==='ArrowUp'||e.key==='ArrowDown'){
    e.preventDefault();choose((index+grouped.length+(e.key==='ArrowUp'?-1:1))%grouped.length)
   }else if(e.key==='Enter'){
    e.preventDefault()
    if(e.repeat)return
    if(e.shiftKey)inspect(!preview);else run(active)
   }
  }
  return <dialog ref={ref} data-testid="sheet-command" aria-label="快速操作" className="wk-command" data-preview={!!preview&&!!active} onCancel={e=>{e.preventDefault();if(preview)inspect(false);else close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
   <div className="wk-command-grid"><section className="wk-command-list">
    <div className="wk-find"><Icon n="search"/><input ref={input} data-testid="command-search" role="combobox" aria-label="搜索操作" aria-expanded="true" aria-controls="wk-options" aria-autocomplete="list" aria-activedescendant={active?'wk-option-'+index:undefined}
     name="command" placeholder="搜索页面、操作、工具或输出记录" autoComplete="off" spellCheck={false} value={q} onKeyDown={key}
     onChange={e=>{change(e.target.value);select(0);inspect(false);ref.current.querySelector('#wk-options').scrollTop=0}}/>
     <button aria-label="关闭快速操作" onClick={close}><Icon n="close"/></button></div>
    <div id="wk-options" role="listbox" aria-label="可用操作">
     {(full||q?grouped:grouped.slice(0,13)).map((item,i)=><React.Fragment key={item.id}>
      {item.section!==grouped[i-1]?.section&&<div className="wk-kind" role="presentation">{item.section}</div>}
      <div role="option" id={'wk-option-'+i} data-cmd={item.id} aria-selected={i===index} aria-disabled={item.id==='folder'&&!!disabled}
       onMouseDown={e=>e.preventDefault()} onMouseMove={e=>{if(e.movementX||e.movementY)select(i)}} onClick={()=>run(item)}>
       <Icon n={item.n}/><div><strong>{item.label}</strong>{item.section==='本机记录'&&<small>{item.detail}</small>}</div>
       {item.shortcut&&<kbd>{item.shortcut}</kbd>}
      </div></React.Fragment>)}
     {!grouped.length&&<div className="wk-nothing" role="status">没有匹配的操作。试试页面名称或工具名。</div>}
    </div>
    <footer><span><kbd>↑↓</kbd> 选择</span><button aria-pressed={preview} disabled={!active} onClick={()=>{inspect(!preview);input.current.focus()}}><kbd>Shift ↵</kbd> 预览</button><span><kbd>↵</kbd> 打开</span></footer>
   </section>
   {preview&&active&&<section data-testid="command-preview" className="wk-inspect"><small>{active.section}</small><h2>{active.label}</h2><p>{active.detail}</p><button disabled={active.id==='folder'&&disabled} onClick={()=>run(active)}>打开 <Icon n="arrow"/></button></section>}
   </div>
  </dialog>
 }
 // Opening the palette must not render the active workspace again.
 function CommandLayer({launch,...options}){
  const [shown,toggle]=useState(false)
  useLayoutEffect(()=>{launch.current=()=>toggle(true);return ()=>{launch.current=null}},[launch])
  return shown?<Palette {...options} close={()=>toggle(false)}/>:null
 }
 function useWorkspace(p,route,enabled=true,openPocket){
  const fallback=useRef({})
  const work=routeMemory(p.workspaceSlot||fallback,p.repo,p.session)
  const launch=useRef()
  const [,redraw]=React.useReducer(x=>x+1,0)
  const open=()=>launch.current?.()
  const previous=work.stack.at(-1)
  const navigate=(id,back=false)=>{
   if(id==='project-relay'){p.openProjectRelay?.();return}
   if(id.startsWith('pocket:')){openPocket?.({tab:id.slice(7)});return}
   if(id==='handoff'){p.openHandoff?.();return}
   if(id==='theme'){p.toggleTheme();return}
   if(id==='folder'){p.pick();return}
   if(id==='templates'&&route==='cockpit'){
    const button=document.querySelector('[data-testid=br-templates]')
    if(button){button.click();return}
   }
   if(id==='history'){p.history();return}
   if(id==='approvals'){p.approvals();return}
   if(id==='usage'||id==='records'||id.startsWith('record:')){
    work.view.page=id==='usage'?'usage':'history'
    if(id.startsWith('record:')){work.view.recordId=id.slice(7);work.view.recordQuery='';work.view.modeHistory='all';work.view.historyScroll=0;work.view.focus='tx-body'}
    work.jump=(work.jump||0)+1
    if(route==='cabin')redraw()
    id='cabin'
   }
   if(back)work.stack.pop();else track(work,route,id)
   if(id==='home'){p.home();return}
   if(id==='cockpit'){p.cockpit();return}
   if(id==='settings'){p.navigate('ops',true);return}
   const page={board:'kanban',quota:'treasury',agents:'skills',fleet:'ops'}[id]
   if(page){p.navigate(page);return}
   p.sheet(id==='context'?'settings':id)
  }
  const goBack=()=>{if(previous)navigate(previous.id,true)}
  const api=useRef()
  api.current={goBack,previous}
  useEffect(()=>{
   if(!enabled)return
   const key=e=>{
    if(e.defaultPrevented||e.repeat||composing(e))return
    if(!((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='k')&&!(e.altKey&&e.key==='ArrowLeft'))return
    if(blocking())return
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='k'){e.preventDefault();open()}
    if(e.altKey&&e.key==='ArrowLeft'&&api.current.previous){e.preventDefault();api.current.goBack()}
   }
   window.addEventListener('keydown',key,true)
   return ()=>window.removeEventListener('keydown',key,true)
  },[enabled])
  const back=previous&&<button type="button" className="wk-back" data-testid="workspace-back" title={'返回 '+previous.name+' · Alt + ←'} aria-label={'返回 '+previous.name} onClick={goBack}><Icon n="undo"/><span>{previous.name}</span></button>
  const palette=enabled&&<CommandLayer launch={launch} pAvailable={!!p.openHandoff&&!!p.session} work={work} route={route} disabled={p.disabled} onRun={navigate}/>
  return {work,back,open,palette,track:id=>track(work,route,id)}
 }
 return useWorkspace
}
