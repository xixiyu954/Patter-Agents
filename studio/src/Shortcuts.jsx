'use strict'
// Only catalog identifiers are saved. A return from key setup stays in this window's memory.
const storageKey='studio.starred.v1'
function load(){
 try{
  const ids=JSON.parse(localStorage.getItem(storageKey)||'[]')
  return new Set(ids.filter(x=>typeof x==='string'&&/^(cloud|local|skill):.{1,250}$/.test(x)))
 }catch{return new Set()}
}
function useShortcuts(React){
 const [ids,set]=React.useState(load)
 const toggle=id=>{
  if(!id)return
  const next=new Set(ids)
  if(next.has(id))next.delete(id);else next.add(id)
  set(next)
  try{localStorage.setItem(storageKey,JSON.stringify([...next]))}catch{}
 }
 return [ids,toggle]
}
function createStar(React){
 return function Star({active,onClick,test,label}){
  const name=(active?'移出常用 · ':'加入常用 · ')+label
  return <button type="button" className="pz-star" title={name} aria-label={name} aria-pressed={active} data-testid={test} onClick={onClick}>
   <svg viewBox="0 0 24 24" width="18" height="18" fill={active?'currentColor':'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="m12 3 2.95 5.96 6.58.96-4.77 4.64 1.13 6.55L12 18.02l-5.89 3.09 1.13-6.55-4.77-4.64 6.58-.96z"/>
   </svg>
  </button>
 }
}
module.exports={useShortcuts,createStar}
