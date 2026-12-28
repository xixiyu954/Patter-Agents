'use strict'
const scene=require('./scene.cjs')
module.exports=function(React){
 const Ocean=React.memo(function Ocean(){
  const film=React.useRef(null)
  React.useEffect(()=>scene.connect(film.current),[])
  return <div className="pt-ocean" aria-hidden="true">
   <video ref={film} poster={scene.current()} muted loop playsInline disablePictureInPicture preload="none"/>
  </div>
 })
 function Cover({children,className=''}){
  return <div className={'pt-cover '+className} data-photo="yes">{children}</div>
 }
 function Mist(){
  return <div className="sk-veil" aria-hidden="true"/>
 }
 return {Ocean,Cover,Mist}
}
