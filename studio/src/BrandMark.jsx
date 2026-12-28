'use strict'
const {identity,assets}=require('./brand-map.cjs')
module.exports=function createMark(React){
 const {useState}=React
 return function BrandMark({size=24,state='',detail=false,...source}){
  const [key,letters]=identity(source),entry=assets[key]
  const [failed,broken]=useState('')
  const show=entry&&failed!==key&&(!entry.wide||detail)
  const file=info=>'./assets/marks/'+info.name
  const label=source['aria-label']
  return <span className="dt-mark" style={{'--mark':size+'px'}} data-brand={key||'text'} data-kind={show?entry.wide?'wide':'image':'type'} data-state={state} role={label?'img':undefined} aria-label={label} aria-hidden={label?undefined:'true'}>
   {show?<><img className={entry.night?'dt-day':''} alt="" draggable={false} onError={()=>broken(key)} src={file(entry.day)}/>
   {entry.night&&<img className="dt-night" alt="" draggable={false} onError={()=>broken(key)} src={file(entry.night)}/>}</>:letters}
  </span>
 }
}
