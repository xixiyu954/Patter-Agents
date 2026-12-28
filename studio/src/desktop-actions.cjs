'use strict'
// The Windows tray and keyboard shortcuts dispatch the same intents as the
// visible page. They must not create conversations in a hidden second app.
exports.useDesktopActions=function useDesktopActions(React,host){
 const current=React.useRef(host)
 React.useLayoutEffect(()=>{current.current=host})
 React.useEffect(()=>{
  const bridge=window.patter
  let disposed=false,frame=null,checking=false
  const blocked=()=>!!document.querySelector('dialog[open],[aria-modal="true"]:not([hidden])')
  const deliver=kind=>{
   const selector=kind==='new-task'?'[data-testid="studio-new"],[data-testid="br-new"]':'#goal,.br-composer textarea.p6-composer-textarea'
   const item=Array.from(document.querySelectorAll(selector)).find(el=>el.getClientRects().length&&!el.closest('[inert]'))
   if(!item)return false
   if(item.disabled)current.current.notice('当前操作尚未结束，请稍后再试')
   else if(kind==='new-task')item.click()
   else item.focus({preventScroll:true})
   return true
  }
  const receive=async action=>{
   const kind=action?.type
   if(!['focus-composer','new-task','open-settings','check-update'].includes(kind)||disposed)return
   if(blocked()){current.current.notice('请先处理当前弹窗');return}
   if(frame!==null){cancelAnimationFrame(frame);frame=null}
   if(kind==='focus-composer'||kind==='new-task'){
    if(deliver(kind))return
    const home=document.querySelector('[data-destination="home"]')
    if(home)home.click()
    else current.current.home()
    frame=requestAnimationFrame(()=>{
     frame=null
     if(!disposed&&!blocked()&&!deliver(kind))current.current.notice('请返回工作室后重试')
    })
    return
   }
   current.current.settings(kind==='check-update'?'about':'general')
   if(kind!=='check-update'||checking)return
   checking=true
   try{
    const state=await bridge.updater?.checkForUpdates?.()
    if(!disposed)current.current.notice(state?.message||'此版本未启用自动更新')
   }catch{if(!disposed)current.current.notice('未能检查更新，请稍后重试')}
   finally{checking=false}
  }
  const off=bridge?.onDesktopAction?.(receive)
  return ()=>{disposed=true;if(frame!==null)cancelAnimationFrame(frame);off?.()}
 },[])
}
