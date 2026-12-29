'use strict'

// React and the existing desktop icons come from the host renderer.
module.exports=function fleetBranches(React,{Mark,HudIcon,tid}){
  const {useState}=React
  return function Branches({m,shape,onPick,openMail,fold,filtered,showing}){
    const data=m.data
    const [full,reveal]=useState(new Set())
    function toggle(id,button){
      const entry=button.closest('.ft-entry')
      if(!full.has(id))requestAnimationFrame(()=>{
       if(!entry?.isConnected)return
       const scroll=entry.closest('.bf-scroll')
       entry.scrollIntoView({block:scroll&&entry.offsetHeight>scroll.clientHeight?'start':'nearest',inline:'nearest'})
      })
      reveal(prev=>{const next=new Set(prev);if(!next.delete(id))next.add(id);return next})
    }
    function navigate(e,row){
     if(e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.nativeEvent.isComposing)return
     const i=shape.rows.indexOf(row)
     let next
     switch(e.key){
      case 'Home':next=0;break
      case 'End':next=shape.rows.length-1;break
      case 'ArrowDown':next=i+1;break
      case 'ArrowUp':next=i-1;break
      case 'ArrowLeft':
       if(!filtered&&row.size&&!row.closed)fold(row.node.Id)
       else next=shape.rows.findIndex(r=>r.node.Id===row.node.ParentId)
       break
      case 'ArrowRight':
       if(row.closed)fold(row.node.Id)
       else if(row.size)next=i+1
       break
      default:return
     }
     e.preventDefault();e.stopPropagation()
     if(next>=0)e.currentTarget.closest('.ft-tree').querySelectorAll('.ft-node')[next]?.focus()
    }
    return <div className="ft-tree" {...tid('branches')} aria-label="接力分支">
     {shape.rows.map(row=>{
      const {node:n,depth,onPath,lines,last}=row
      const selected=showing&&(m.page==='messages'&&m.mailScope==='origin'?m.origin:(m.page==='flow'&&m.selected)||data.active?.Id)===n.Id
      const {notes,progress}=row
      const expanded=full.has(n.Id),title=n.Title||'任务名未知'
      const lengthy=s=>s.length>54||s.split('\n').length>2
      const long=lengthy(title)||notes.some(item=>lengthy(item.text))
      const visible=s=>!expanded&&lengthy(s)?Array.from(s.replace(/\s+/g,' ')).slice(0,48).join('')+'…':s
      return <div key={n.Id} className="ft-leaf" data-tone={row.tone} data-route={onPath} data-active={row.active} data-selected={selected} data-match={row.match} data-children={!!row.size&&!row.closed}
       style={{'--depth':Math.min(depth,5)}}>
       <div className="ft-guide" aria-hidden="true">
        {depth>0&&lines.slice(-5).map((line,index,a)=><i key={index} data-join={index===a.length-1?last?'end':'tee':line?'line':'empty'}/>)}
       </div>
       {row.size>0&&!filtered?<button className="ft-twist" aria-label={(row.closed?'展开':'折叠')+n.Id+' 子分支'} {...tid('fold-'+n.Id)}
        aria-expanded={!row.closed} onClick={()=>fold(n.Id)}><HudIcon n="down"/></button>:<i className="ft-dot"/>}
       <div className="ft-entry">
        <button className="ft-node" type="button" data-testid={'relay-node-'+n.Id} aria-pressed={selected} data-pending={row.pending>0}
         onKeyDown={e=>navigate(e,row)} aria-current={row.active?'step':undefined} id={'branch-'+n.Id}
         title={[n.Id,title,n.ParentId?'上游 '+n.ParentId:''].filter(Boolean).join(' · ')} onClick={()=>onPick(n.Id)}>
         <span className="ft-meta"><Mark id={(n.Agent||'').toLowerCase().replace(' ','-')} name={n.Agent} size={17}/><b>{n.Agent||'执行者未知'}</b><em key={row.state}>{row.label}</em></span>
         <strong>{visible(title)}</strong>
         {notes.map(({label,text,alert})=><span key={label} className="ft-note" data-alert={alert}><span>{label}</span><span>{visible(text)}</span></span>)}
         <small>{n.Id}{row.active?' · 当前':''}
          {progress===null?<span>进度未知</span>:<>
           <span role="progressbar" aria-label={n.Id+' 进度'} aria-valuenow={progress} className="ft-meter"><i style={{transform:'scaleX('+progress/100+')'}}/></span>
           {progress}%</>}</small>
        {(row.missing||depth>5)&&<span className="ft-parent">上游 {n.ParentId}{row.missing?' · 未载入':''}</span>}
        {row.closed&&row.size>0&&<span className="ft-hidden">{row.hidesActive?'含当前 · ':''}另 {row.size} 项{row.hiddenPending?' · '+row.hiddenPending+' 条待办':''}</span>}
        </button>
        {long&&<button type="button" className="ft-more" {...tid('details-'+n.Id)} aria-controls={'branch-'+n.Id} aria-expanded={expanded}
         aria-label={n.Id+(expanded?' 收起全文':' 展开全文')} onClick={e=>toggle(n.Id,e.currentTarget)}>{expanded?'收起全文':'展开全文'}<HudIcon n="down"/></button>}
       {row.pending>0&&<button className="ft-incoming" {...tid('incoming-'+n.Id)} aria-label={n.Id+' 发给 '+data.active?.Agent+' 的待处理传话 '+row.pending+' 条'}
        title={'查看从 '+n.Id+' 发给 '+data.active?.Agent+' 的待处理传话'} onClick={()=>openMail(n.Id)}><HudIcon n="message"/>{row.pending>99?'99+':row.pending}</button>}
       </div>
      </div>
     })}
     {data.count>data.nodes.length&&<small title="选中任意已载入节点后点击「查完整历史」，可按类型分页查阅更早记录">仅显示最近 {data.nodes.length} / {data.count} 个节点 · 选中节点可查完整历史</small>}
    </div>
  }
}
