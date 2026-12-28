'use strict'
// One local preference, no additional renderer or polling. Native controls
// remain the owners of focus, accessibility, selection and all business events.
const key='patter63.glass'
function appearance({saved,forced,less,system,reduced}={}){
 const glass=saved!=='off'&&!forced&&!less
 return {glass,motion:glass&&!reduced&&!system}
}
function optionsFor(){
 return {items:'button[data-control=choice]',keyboard:true,tabMode:'original',tabAccent:false,
  tabMask:false,reflection:'soft',inset:3,release:.74,follow:1.12,stretch:.35,glint:true}
}
function enabled(){
 try{return localStorage.getItem(key)!=='off'}catch{return true}
}
const prefs=()=>({
 saved:enabled()?'on':'off',forced:matchMedia('(forced-colors: active)').matches,
 less:matchMedia('(prefers-reduced-transparency: reduce)').matches,
 system:matchMedia('(prefers-reduced-motion: reduce)').matches
})
function apply(){
 const root=document.documentElement
 root.dataset.glass=appearance(prefs()).glass?'on':'off'
}
function save(checked){
 try{localStorage.setItem(key,checked?'on':'off')}catch{return false}
 apply()
 document.dispatchEvent(new Event('patter-material'))
 return true
}
function start(){
 if(typeof window==='undefined'||typeof matchMedia!=='function')return
 apply()
 const change=()=>{apply();document.dispatchEvent(new Event('patter-material'))}
 for(const name of ['(forced-colors: active)','(prefers-reduced-transparency: reduce)','(prefers-reduced-motion: reduce)']){
  matchMedia(name).addEventListener('change',change)
 }
 window.addEventListener('storage',e=>{if(e.key===key||!e.key)change()})
}
function bind(node){
 const shell=node.closest('.p6-shell'),panel=node.closest('.br,.ps')
 let handle=null,was=false
 const redraw=()=>{
  const {motion}=appearance({...prefs(),reduced:!!node.closest('[data-reduced=yes]')})
  if(motion===was)return
  was=motion
  handle?.destroy();handle=null
  if(!motion)return
  try{
   const runtime=window.QyinGlass
   if(!runtime||runtime.version!=='3.0.0')return
   handle=runtime.tabs(node,{...optionsFor(),getSelected:()=>Array.from(node.querySelectorAll('button[data-control=choice]')).findIndex(btn=>btn.getAttribute('aria-pressed')==='true')})
  }catch{
   window.QyinGlass?.get?.(node)?.destroy()
  }
 }
 const observer=new MutationObserver(redraw)
 for(const el of [shell,panel])if(el)observer.observe(el,{attributes:true,attributeFilter:['data-reduced']})
 document.addEventListener('patter-material',redraw)
 redraw()
 return ()=>{
  observer.disconnect();document.removeEventListener('patter-material',redraw)
  handle?.destroy()
 }
}
function keyboard(e){
 if(e.defaultPrevented||e.currentTarget.classList.contains('qg-tabs')||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return
 const items=Array.from(e.currentTarget.querySelectorAll('button[data-control=choice]:enabled'))
 const n=items.length,i=items.indexOf(e.target)
 if(!n||i<0)return
 const target={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1}[e.key]
 if(!Number.isInteger(target))return
 e.preventDefault();items[target].focus()
 if(items[target].getAttribute('aria-pressed')!=='true')items[target].click()
}
module.exports={appearance,optionsFor,enabled,save,start,bind,keyboard}
