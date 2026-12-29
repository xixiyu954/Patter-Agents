'use strict'
const {createToolCall}=require('./features/tools/api.cjs')
const groups=[
 ['创作与执行',[
 [24,'文档溯源','cite','按页查找段落或表格，把出处带回草稿','polish'],
 [10,'语音工作间','voice','离线听写、朗读与打断','media'],
 [17,'本地模型','chip','发现本机服务，选择模型并提问','media'],
 [7,'网页动作','browser','在独立窗口录制并回放操作','media'],
 [8,'工具与技能','plug','同步技能与 MCP、核对差异、备份和恢复','vault'],
 [4,'工作区工具','folder','为本次任务划定可操作的目录','vault']]],
 ['协作与交付',[
 [19,'协作黑板','group','记录进度并交给下一位协作者','relay'],
 [15,'协作审批','shield','发送请求，核对并处理共享工作项','relay'],
 [11,'加密同步','sync','在两端交换经过加密的工作资料','relay'],
 [14,'定时提醒','bell','设置本机提醒，管理错过的事项','relay'],
 [25,'合并副本','merge','比较两份离线资料，另存为新目录','polish'],
 [18,'工作区快照','snapshot','保存文件状态，核对差异后恢复','vault']]],
 ['质量与运行',[
 [30,'终端与进程','process','本机诊断、取消与恢复','jobs'],
 [9,'用量与预算','coins','核对近 24 小时用量、缓存命中与本月预算','insights'],
 [12,'结果对照','compare','文字逐项核对，或并排盲评两个本地视频','insights'],
 [23,'健康与恢复','health','检查上次退出、历史记录和本次内存变化','polish'],
 [16,'运行状态','pulse','查看本机服务与资料库的实际状态','insights'],
 [21,'内存趋势','chart','监看主进程并测试可控负载','insights'],
 [20,'插件与审计','shield','核验插件来源并导出操作记录','vault'],
 [26,'版本核验','shield','核对当前版本、迁移和发布条件','polish'],
 [22,'构建检查','check','在本机核对程序、数据与评测结果','insights']]]
]
const items=groups.flatMap(x=>x[1])
const tid=id=>({'data-testid':id})
const overview=[0,'工具总览','box',items.length+' 项工具 · 选择下方任一步开始，完成后可插入草稿','overview']
const routes=[
 ['从想法到初稿','说出想法，整理为文稿，再检查修改。',[10,17,4]],
 ['把任务交给同伴','先记录分工，再分享卡片，约定完成时间。',[19,11,14]],
 ['离线资料核对','检查启动记录，预览差异，把旧资料另存为新副本。',[23,25,24]],
 ['交付前复核','留存工作区，比较两版结果，核对本机构建。',[18,12,22]]
]
const aliases={30:'进程 终端 采样 恢复 取消 PID 资源 内存',4:'整理 去重 清理 文档',7:'html 浏览器 回放',8:'mcp skill 工具调用',9:'费用 账单 token',10:'录音 听写 麦克风 tts asr',11:'分享 文件夹',12:'评测 比较 评估 视频 盲评 A/B 运动 一致性',14:'闹钟 日程',15:'消息 复核',16:'诊断 健康',17:'ollama qwen openai 大模型 推理',18:'备份 恢复 还原',19:'看板 转交',20:'签名 扩展',21:'rss 压测 性能',22:'验收 版本 发布',23:'崩溃 重启 修复 健康 SQLite',24:'引用 证据 来源 页码 搜索 表格 TSV',25:'冲突 迁移 预检 升级 导出',26:'版本 签名 核验 更新 安装'}
exports.matches=(item,query)=>[String(item[0]).padStart(2,'0'),item[1],item[3],aliases[item[0]]].join(' ').toLowerCase().includes(query.trim().toLowerCase())
exports.items=items
exports.icons={
 process:'M3 4h18v16H3z M6 9l3 3-3 3 M12 15h5',
 health:'M20 11a8 8 0 1 1-4-7M20 3v6h-6M6 12h3l2-4 2 8 2-4h3',
 cite:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h4',
 merge:'M3 4h6v5H3zM15 4h6v5h-6zM6 9v3h12V9m-6 3v4m-4 0h8v5H8z',
 voice:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v4M9 22h6',
 browser:'M2 4h20v16H2zM2 9h20M5 6.5h.1M8 6.5h.1M10 12l7 3-3 1-1 3z',
 plug:'M8 2v5m8-5v5M5 7h14v3a7 7 0 0 1-14 0zM12 17v5',
 sync:'M20 11a8 8 0 0 0-14-4L3 10m0-5v5h5m-4 3a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
 bell:'M5 17h14l-1-3V9a6 6 0 1 0-12 0v5zM10 20a2 2 0 0 0 4 0M12 2v1',
 snapshot:'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
 compare:'M3 5h7v14H3zM14 5h7v14h-7zM5 9h3m8 0h3M5 13h2m9 0h3',
 chart:'M3 3v18h18M7 15v-4m5 4V5m5 10V8',
 pin:'M6 3h12l-1 3-1 5 3 3v1H5v-1l3-3-1-5zM12 15v7',
 box:'M3 7h18v13H3zM8 7V4h8v3M3 12h18m-10-1h2v3h-2z'
}
exports.createTools=function(React,Icon){
 const {useState,useRef,useEffect,useCallback}=React
 function Overview({go}){
  return <div className="lv-routes">
   {routes.map(([name,hint,steps],index)=><section key={name} className="lv-route">
    <div className="lv-route-caption"><span aria-hidden="true">0{index+1}</span>
     <div><h3>{name}</h3><p>{hint}</p></div>
    </div>
    <div className="lv-path">{steps.map(n=>{
     const [,title,icon,info]=items.find(item=>item[0]===n)
     return <button key={n} {...tid('route-'+n)} title={info} onClick={()=>go(n)}><Icon n={icon}/>{title}<Icon n="arrow"/></button>
    })}</div>
   </section>)}
   <p className="lv-guide"><Icon n="pin"/>打开工具后，点击右上角的图钉。最多可以固定四项。</p>
  </div>
 }
 const views={overview:Overview,jobs:require('./Jobs.jsx')(React,Icon),polish:require('./Polish.jsx')(React,Icon),
  insights:require('./Insights.jsx')(React),relay:require('./Relay.jsx')(React),
  media:require('./Media.jsx')(React),vault:require('./Vault.jsx')(React)
 }
 class Boundary extends React.Component{
  constructor(props){super(props);this.state={failed:false}}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed?<div className="lv-card"><p>这项工具暂时无法显示，请重新打开。</p><button onClick={()=>this.setState({failed:false})}>重试</button></div>:this.props.children}
 }
 function Content({round,repo,Panel,go,insert,body,...rest}){
  const [message,notify]=useState(''),live=useRef(true)
  const call=React.useMemo(()=>createToolCall(round,repo),[round,repo])
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  const notice=useCallback(msg=>{if(live.current)notify(String(msg||''))},[])
  const push=useCallback(text=>{
   if(!live.current)return
   if(!rest.canInsert)return notice('草稿暂时不可用，请等当前任务结束')
   if(typeof text!=='string'||!text.trim())return notice('没有可插入的正文')
   if(text.length>32000)return notice('内容较长，请复制需要的部分')
   insert(text)
  },[insert,rest.canInsert])
  return <>
   {message&&<div className="lv-notice lv-row" role="status" {...tid('live-notice')}><span className="lv-fill">{message}</span><button aria-label="收起提示" onClick={()=>notice('')}><Icon n="close"/></button></div>}
   <div className="lv-body" ref={body}><div className="live-pane" {...tid('live-panel-'+round)}>
    <Boundary><Panel {...rest} {...{round,repo,call,notice,go}} insert={push}/></Boundary>
   </div></div>
  </>
 }
 return function Tools({initial,select,changeSkin,night,close,cache,...rest}){
  const [q,search]=useState(''),nav=useRef(null),body=useRef(null)
  const current=items.find(x=>x[0]===initial)||overview
  const [id,title,icon,description,group]=current
  const [pin,pinned]=useState(()=>{
   try{
    const saved=JSON.parse(localStorage.getItem('studio.tools.pins')||'[]')
    return Array.isArray(saved)?[...new Set(saved)].filter(x=>items.some(i=>i[0]===x)).slice(0,4):[]
   }catch{return []}
  })
  const starred=pin.includes(id)
  const [pinNote,note]=useState('')
  const full=pin.length===4&&!starred
  useEffect(()=>note(''),[id])
  const toggle=()=>{
   if(full)return
   const next=starred?pin.filter(n=>n!==id):[id,...pin]
   pinned(next)
   try{localStorage.setItem('studio.tools.pins',JSON.stringify(next));note('')}catch{note('无法保存当前选择，仅在这次打开工具台时生效。')}
  }
  const go=n=>{search('');select(n)}
  useEffect(()=>{
   if(id===0&&nav.current)nav.current.scrollTop=0
   else nav.current?.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest'})
   if(body.current)body.current.scrollTop=0
  },[id])
  const matches=item=>exports.matches(item,q)
  const rank=([,n])=>n===q.trim()?0:n.includes(q.trim())?1:2
  const filtered=items.filter(matches).sort((a,b)=>rank(a)-rank(b))
  return <div className="lv-shell">
   <div className="lv-index-pane">
    <button className="lv-brand" {...tid('tool-home')} aria-label="工具总览" title="返回工具总览" aria-current={id===0?'page':undefined} onClick={()=>go(0)}><Icon n="box"/><b>工具台</b><Icon n="grid"/></button>
    <label className="lv-search"><Icon n="search"/><input type="search" aria-label="查找工具" {...tid('tool-search')} placeholder="查找工具" value={q} onChange={e=>search(e.target.value)} onKeyDown={e=>{
     if(e.nativeEvent?.isComposing)return
     if(e.key==='Enter'&&filtered.length){e.preventDefault();go(filtered[0][0])}
     if(e.key==='ArrowDown'){e.preventDefault();nav.current?.querySelector('[data-tool]')?.focus()}
    }}/></label>
    <nav ref={nav} aria-label="工具列表" onKeyDown={e=>{
     if(!['ArrowUp','ArrowDown'].includes(e.key))return
     const nodes=[...nav.current.querySelectorAll('button')];if(!nodes.length)return
     e.preventDefault();nodes[(nodes.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+nodes.length)%nodes.length].focus()
    }}>
     {!q&&pin.length>0&&<div className="lv-pins">{pin.map(x=>{
      const row=items.find(i=>i[0]===x)
      return <button title={row[1]} key={x} onClick={()=>go(x)} aria-label={'常用 · '+row[1]}><Icon n={row[2]}/></button>
     })}</div>}
     {(q.trim()?[['搜索结果 · '+filtered.length,filtered]]:groups).map(([label,rows])=>{
      const choices=rows.filter(matches)
      return !!choices.length&&<div key={label}><div className="lv-group">{label}</div>{choices.map(([n,name,symbol])=>
       <button key={n} {...tid('live-round-'+n)} data-tool={n} aria-current={id===n?'page':undefined} onClick={()=>go(n)}><Icon n={symbol}/>{name}{pin.includes(n)&&<span className="lv-dot"/>}</button>)}</div>
     })}
     {!filtered.length&&<div className="lv-empty">未找到工具<button onClick={()=>search('')}>清空搜索</button></div>}
    </nav>
   </div>
   <div className="lv-stage">
    <div className="lv-head"><div className="lv-emblem"><Icon n={icon}/></div><div><h2 id="ps-sheet-title">{title}</h2><p>{description}</p></div>
     <div className="spacer"/>
     {id!==0&&<span className="wk-pins" data-full={full} title={full?'打开任一常用工具，先取消固定即可更换。':undefined}>
      {full&&<span {...tid('tool-limit')} role="status">已固定 4 项，请先取消一项</span>}
      <button disabled={full} title={starred?'取消固定':full?'已固定 4 项，先取消其中一项':'固定为常用工具，最多四项'} aria-label={starred?'取消固定工具':full?'常用工具已满，先取消一项':'固定工具'} data-full={full} aria-pressed={starred} {...tid('tool-pin')} onClick={toggle}><Icon n="pin"/></button></span>}
     <button aria-label="切换工具台主题" onClick={changeSkin} {...tid('tool-theme')}><Icon n={night?'sun':'moon'}/></button>
     <button aria-label="关闭工具台" {...tid('tool-close')} onClick={close}><Icon n="close"/></button>
    </div>
    {pinNote&&<div role="status" {...tid('tool-pin-note')} className="lv-notice lv-row"><span className="lv-fill">{pinNote}</span><button onClick={()=>note('')} aria-label="关闭提示"><Icon n="close"/></button></div>}
    <Content key={JSON.stringify([id,rest.repo||''])} body={body} round={id} Panel={views[group]} go={go} cache={cache} {...rest}/>
   </div>
  </div>
 }
}
