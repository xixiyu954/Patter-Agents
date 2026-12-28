'use strict'
const {commands}=require('./workspace-r2.cjs')
const {forms}=require('./pocket-session.cjs')
module.exports=function(React,Icon){
 const {useRef,useState,useLayoutEffect}=React
 return function useShortcuts(field,p,identity,scope,open,blocked){
  const [state,show]=useState(null),box=useRef(null)
  const composing=useRef(false)
  const menu=!blocked&&!p.disabled&&state?.identity===identity&&state.text===p.draft?state:null
  const dismiss=()=>show(null)
  function read(el){
   if(blocked||composing.current||p.disabled||p.workspaceMismatch||el.selectionStart!==el.selectionEnd)return dismiss()
   const text=el.value,pos=el.selectionEnd
   if(!text.slice(Math.max(0,pos-52),pos).includes('/'))return dismiss()
   let custom=[]
   try{if(scope)custom=forms(scope)}catch{} // The editor presents any storage error.
   const entries=commands(text,pos,custom)
   show(entries.length?{entries,i:0,text,identity,pos}:null)
  }
  function choose(index){
   const el=field.current,item=menu?.entries[index]
   dismiss()
   if(!item||!el||el.value!==menu.text||el.selectionStart!==menu.pos||el.selectionEnd!==menu.pos)return
   open({tab:item.tab,form:item.id,range:item.range})
  }
  function move(index){
   show(s=>s&&({...s,i:(index+s.entries.length)%s.entries.length}))
  }
  function keys(e){
   if(!menu||e.nativeEvent.isComposing||e.keyCode===229||composing.current)return false
   if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey){
    if(e.key==='Tab'||e.key==='Enter')dismiss()
    return false
   }
   if(!['ArrowDown','ArrowUp','Enter','Escape','Tab'].includes(e.key)){
    if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))dismiss()
    return false
   }
   e.preventDefault();e.stopPropagation()
   if(e.key==='Escape')dismiss()
   else if(e.key==='ArrowDown'||e.key==='ArrowUp')move(menu.i+(e.key==='ArrowDown'?1:-1))
   else if(!e.repeat)choose(menu.i)
   return true
  }
  useLayoutEffect(()=>{
   const el=field.current,list=box.current
   if(!menu||!list||!el)return
   list.popover='manual'
   const layout=()=>{
    const rect=el.getBoundingClientRect()
    const width=Math.min(364,innerWidth-32)
    const above=rect.top>innerHeight-rect.bottom
    list.style.width=width+'px'
    list.style.maxHeight=Math.max(106,Math.min(315,(above?rect.top:innerHeight-rect.bottom)-22))+'px'
    list.style.left=Math.max(16,Math.min(rect.left+2,innerWidth-width-16))+'px'
    list.style.top=above?'auto':Math.round(rect.bottom+6)+'px'
    list.style.bottom=above?Math.round(innerHeight-rect.top+6)+'px':'auto'
   }
   function track(){if(el.selectionEnd!==menu.pos||el.selectionStart!==menu.pos)dismiss()}
   function outside(e){if(!list.contains(e.target)&&e.target!==el)dismiss()}
   layout();list.showPopover()
   el.addEventListener('select',track)
   window.addEventListener('resize',layout)
   window.addEventListener('pointerdown',outside,true)
   return ()=>{
    el.removeEventListener('select',track)
    window.removeEventListener('resize',layout)
    window.removeEventListener('pointerdown',outside,true)
    if(list.matches(':popover-open'))list.hidePopover()
   }
  },[!!menu])
  useLayoutEffect(()=>{
   if(menu)box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'})
  },[menu])
  useLayoutEffect(()=>{if(!menu&&state)dismiss()},[!!menu,identity])
  return {keys,
   bindings:{
    onCompositionStart(){composing.current=true;dismiss()},
    onCompositionEnd(e){composing.current=false;read(e.currentTarget)},
    onInput(e){if(!e.nativeEvent.isComposing)read(e.currentTarget)},
    onBlur:dismiss,onClick:dismiss,
    'aria-autocomplete':'list','aria-controls':menu?'pt-command-list':undefined,
    'aria-activedescendant':menu?'pt-command-'+menu.i:undefined
   },
   view:menu&&<div className="pp-commands" role="listbox" id="pt-command-list" aria-label="会话快捷指令" data-testid="pocket-commands" ref={box} onMouseDown={e=>e.preventDefault()}>
    <div className="pp-cmd-top" aria-hidden="true"><b>会话工具</b><span>↑ ↓ 选择　↵ 打开　Esc 收起</span></div>
    {menu.entries.map((item,i)=><div key={item.id||item.tab} role="option" id={'pt-command-'+i} aria-selected={menu.i===i}
     onPointerMove={e=>{if(e.pointerType==='mouse'&&menu.i!==i&&(e.movementX||e.movementY))move(i)}} onClick={()=>choose(i)}>
     <Icon n={item.icon}/><span>{item.label}</span><small>{item.id?(item.id.startsWith('u-')?'我的应用':'提示应用'):'当前会话'}</small>
    </div>)}
   </div>
  }
 }
}
