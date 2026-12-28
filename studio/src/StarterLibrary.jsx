'use strict'
const {categories,matching,session,fieldsFor,withExample,compose}=require('./starter-model.cjs')
const {routeMemory}=require('./workspace-model.cjs')
const tid=s=>({'data-testid':'starter-'+s})
const composing=e=>e.nativeEvent?.isComposing||e.isComposing||e.keyCode===229

module.exports=(React,Icon)=>{
 const {useState,useRef,useLayoutEffect}=React
 return function StarterLibrary({draft,range,memory,add,close,disabled}){
  const [state,change]=useState(()=>session(memory?.current))
  const [query,search]=useState(''),[preview,toggle]=useState(false),[category,filterBy]=useState('all')
  const filter=useRef(null),goalInput=useRef(null),list=useRef(null),mark=useRef(null)
  const applied=useRef(false)
  const rows=matching(query,category)
  const selected=rows.find(t=>t.id===state.active)||rows[0]
  const fields=selected&&fieldsFor(selected,state)
  const result=fields&&compose(fields,draft,range)
  const reviewing=preview&&result&&!result.issue
  const active=selected?.id

  function remember(next){
   if(memory)memory.current=next
   change(next)
  }
  function edit(values){
   remember(session(state,active,{...fields,...values}))
  }
  function select(id){
   if(!id)return
   remember(session(state,id))
   toggle(false)
  }
  function onQuery(value){
   search(value);toggle(false)
  }
  function pickCategory(next){
   filterBy(next);toggle(false)
   if(list.current)list.current.scrollTop=0
  }
  function navigate(e,fromList=false){
   if(composing(e)||!rows.length||e.metaKey||e.altKey||e.ctrlKey)return
   if(e.key==='Enter'){
    e.preventDefault()
    select(active)
    requestAnimationFrame(()=>goalInput.current?.focus())
    return
   }
   const index=rows.indexOf(selected)
   const target=e.key==='ArrowDown'?(index+1)%rows.length
    :e.key==='ArrowUp'?(index+rows.length-1)%rows.length
    :fromList&&e.key==='Home'?0:fromList&&e.key==='End'?rows.length-1:-1
   if(target===-1)return
   e.preventDefault();select(rows[target].id)
   const button=list.current?.querySelectorAll('button')[target]
   if(fromList)button?.focus({preventScroll:true})
   button?.scrollIntoView({block:'nearest'})
  }
  function apply(){
   if(disabled||!result||result.issue||applied.current)return
   applied.current=true
   if(add(result.text,selected.title,result)===false){applied.current=false;return}
   if(memory)memory.current=session(state,active,null)
  }
  useLayoutEffect(()=>{
   if(reviewing)mark.current?.scrollIntoView({block:'nearest'})
  },[reviewing,active])

  const notice=!result?'':disabled?'当前任务结束后可插入':result.issue||
    (result.replaced?'将替换选中的 '+result.replaced+' 字':draft?'将插入到光标处':'将写入空白草稿')+' · 可用 Ctrl + Z 撤销'

  return <div className="sl-library">
   <div className="sl-sidebar">
    <label className="sl-filter">
     <Icon n="search"/>
     <input ref={filter} {...tid('search')} type="search" name="template-filter" autoComplete="off"
       aria-label="搜索模板" aria-controls="sl-options" placeholder="搜索模板" value={query}
       onChange={e=>onQuery(e.target.value)} onKeyDown={e=>navigate(e)}/>
    </label>
    <div className="sl-categories" role="group" aria-label="模板分类">
     {categories.map(({id,label})=><button key={id} type="button" {...tid('group-'+id)} aria-pressed={category===id}
      aria-controls="sl-options" onClick={()=>pickCategory(id)}>{label}</button>)}
    </div>
    <div className="sl-options" ref={list} id="sl-options" role="group" aria-label="任务模板">
     {rows.map(t=><button key={t.id} type="button" className="sl-choice" {...tid(t.id)}
      aria-pressed={active===t.id} onClick={()=>select(t.id)} onKeyDown={e=>navigate(e,true)}>
      <Icon n={t.icon}/>
      <span><strong>{t.title}</strong><small>{t.subtitle}</small></span>
      {state.edits[t.id]&&<span className="sl-dot" aria-label="暂存了编辑" role="img" title="暂存了编辑"/>}
     </button>)}
    </div>
    <small className="sl-hint">仅在当前会话暂存填写内容。</small>
   </div>
   {selected?<div className="sl-stage">
    <div className="sl-top">
     <h3 aria-live="polite">{selected.title}</h3>
     <button type="button" {...tid('preview')} className="sl-text" disabled={!!result.issue}
      aria-pressed={!!reviewing} onClick={()=>toggle(!reviewing)}>
       <Icon n={reviewing?'pen':'eye'}/>{reviewing?'继续编辑':'预览草稿'}
     </button>
    </div>
    {reviewing?<div className="sl-review">
     <div className="sl-review-tip">高亮部分将插入草稿</div>
     <div className="sl-reading" {...tid('preview-text')} tabIndex={0} role="region" aria-label="插入后的草稿">{result.before}<mark ref={mark}>{result.text}</mark>{result.after}</div>
    </div>:<div className="sl-edit" key={active}>
     <div className="sl-field">
      <div className="sl-label">
       <label htmlFor="sl-goal">任务目标</label>
       {!fields.goal.trim()&&<button type="button" className="sl-text" {...tid('example')}
        onClick={()=>{edit(withExample(selected,fields));goalInput.current?.focus()}}>填入示例</button>}
      </div>
      <textarea id="sl-goal" ref={goalInput} {...tid('goal')} rows={2} name="template-goal" required autoComplete="off"
       placeholder={selected.prompt} value={fields.goal} onChange={e=>edit({goal:e.target.value})}/>
     </div>
     <div className="sl-field">
      <label htmlFor="sl-delivery">交付要求</label>
      <textarea id="sl-delivery" {...tid('delivery')} rows={2} name="template-delivery" required autoComplete="off"
       placeholder="需要哪些成果？如何核对？" value={fields.delivery} onChange={e=>edit({delivery:e.target.value})}/>
     </div>
     <div className="sl-field">
      <label htmlFor="sl-notes">补充条件 <small>选填</small></label>
      <textarea id="sl-notes" {...tid('notes')} rows={2} name="template-notes" autoComplete="off"
       placeholder={selected.notes} value={fields.notes} onChange={e=>edit({notes:e.target.value})}/>
     </div>
    </div>}
    <div className="sl-actions">
     <small id="sl-notice" role="status">{notice}</small>
     <button type="button" {...tid('cancel')} onClick={close}>取消</button>
     <button type="button" className="sl-apply" {...tid('apply')} aria-describedby="sl-notice"
      disabled={disabled||!!result.issue} onClick={apply}>{result.replaced?'替换选区':'插入草稿'}</button>
    </div>
   </div>:<div className="sl-empty" {...tid('empty')}>
    <Icon n="search"/>
    <h3 role="status">没有匹配的模板</h3>
    <button type="button" className="sl-text" {...tid('clear')} onClick={()=>{onQuery('');pickCategory('all');filter.current?.focus()}}>显示全部模板</button>
   </div>}
  </div>
 }
}

// The cockpit reuses the studio's form and workspace-scoped memory. A modal
// edit has no side effects until the user applies it to the original draft.
module.exports.forComposer=function forComposer(React,Icon){
 const {useState,useLayoutEffect,useRef}=React
 const Library=module.exports(React,Icon)
 function Sheet({draft,memory,range,add,close,disabled}){
  const ref=useRef(null)
  useLayoutEffect(()=>{
   const node=ref.current,prior=document.activeElement
   node.showModal()
   node.querySelector('input[type=search]')?.focus({preventScroll:true})
   return ()=>{
    node.close()
    if(prior?.isConnected&&prior!==document.activeElement)prior.focus({preventScroll:true})
   }
  },[])
  return <dialog ref={ref} className="sl-sheet" data-testid="br-sheet-templates" aria-labelledby="sl-sheet-title"
   onKeyDown={e=>{
    if(e.key!=='Escape'||composing(e))return
    e.preventDefault();e.stopPropagation();close()
   }} onCancel={e=>{e.preventDefault();close()}}
   onClick={e=>{if(e.target===e.currentTarget)close()}}>
   <div className="sl-sheet-heading">
    <h2 id="sl-sheet-title">从模板起稿</h2>
    <button type="button" aria-label="关闭模板" onClick={close}><Icon n="close"/></button>
   </div>
   <div className="sl-sheet-body">
    <Library {...{draft,memory,range,add,close,disabled}}/>
   </div>
  </dialog>
 }
 return function TemplateButton({p,field}){
  const {draft,setDraft,repo,session,disabled}=p
  const fallback=useRef({}),pending=useRef(null)
  const memory=routeMemory(p.workspaceSlot||fallback,repo,session).starters
  const [edit,change]=useState(null),[undo,remember]=useState(null)
  const valid=edit&&edit.memory===memory&&edit.draft===draft
  const close=()=>change(null)
  function open(){
   const el=field.current
   if(disabled||!el||el.value!==draft)return
   change({memory,draft,range:[el.selectionStart,el.selectionEnd]})
  }
  function insert(_text,_title,result){
   const el=field.current
   if(!valid||disabled||!el||el.value!==draft)return false
   const next=result.before+result.text+result.after,caret=result.before.length+result.text.length
   pending.current={memory,value:next,start:caret,end:caret}
   remember({...edit,next,prior:p.plan});setDraft(next);p.setPlan?.(null);close()
  }
  // Focus and selection must be restored after the controlled field has
  // committed. Never move focus to a different conversation on a late update.
  useLayoutEffect(()=>{
   if(edit&&!valid)close()
   const move=pending.current,el=field.current
   if(!move)return
   pending.current=null
   if(el&&move.memory===memory&&el.value===move.value){
    el.focus({preventScroll:true});el.setSelectionRange(move.start,move.end)
   }
  },[draft,memory,edit,undo])
  useLayoutEffect(()=>{
   const el=field.current
   if(!undo)return
   if(undo.memory!==memory||undo.next!==draft||!el){remember(null);return}
   // Honor the same immediate Ctrl+Z as studio. Leave the browser's native
   // editing shortcuts alone once any subsequent typing has changed the draft.
   const revert=e=>{
    if(e.defaultPrevented||e.repeat||composing(e)||disabled||e.altKey||e.shiftKey||
      !(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z'||el.value!==undo.next)return
    e.preventDefault();e.stopPropagation()
    pending.current={memory,value:undo.draft,start:undo.range[0],end:undo.range[1]}
    remember(null);setDraft(undo.draft)
    if(undo.prior?.session===session&&undo.prior?.repo===repo)p.setPlan?.(undo.prior)
   }
   el.addEventListener('keydown',revert)
   return ()=>el.removeEventListener('keydown',revert)
  },[draft,memory,undo,disabled,setDraft,p.setPlan])
  return <>
   <button type="button" data-testid="br-templates" aria-label="从模板起稿" title="从模板起稿"
    aria-haspopup="dialog" disabled={disabled} onClick={open}><Icon n="notes"/><span>模板</span></button>
   {valid&&<Sheet {...{draft,memory,disabled,close}} range={edit.range} add={insert}/>}
  </>
 }
}
