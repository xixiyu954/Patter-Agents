'use strict'
// A tray, not a second renderer. Only this 40px strip samples the resting
// photograph. The picture is decoded once, shared with the CSS background.
module.exports=function(React){
 const {useRef,useEffect}=React
 return function GlassStatus({children}){
  const ref=useRef(null),source=useRef(null)
  useEffect(()=>{
   const bar=ref.current,photo=source.current
   const shell=bar.closest('.p6-shell'),root=document.documentElement
   const media=matchMedia('(prefers-reduced-motion: reduce)')
   let optics,ticket=0,settle=0
   function release(){
    clearTimeout(settle)
    if(ticket)cancelIdleCallback(ticket)
    ticket=0;optics?.destroy();optics=null
   }
   function render(){
    release()
    if(root.dataset.studioWindow==='idle'||root.dataset.glass!=='on'||root.dataset.optics!=='full'||!root.dataset.seascape||shell?.dataset.reduced==='yes'||media.matches||!photo.naturalWidth||document.hidden||!document.hasFocus())return
    // Let the first paint and rapid keyboard navigation finish first.
    settle=setTimeout(()=>{ticket=requestIdleCallback(()=>{
     ticket=0
     if(!bar.isConnected)return
     try{
      require('./qyin/optics.js')
      require('./qyin/surface.js')
      optics=window.QyinGlass.surface(bar,{backdrop:photo,radius:22,glint:false,material:.52,refraction:1.16,
       shine:.82,ambient:true,theme:'dark',readZone:(w,h)=>[Math.max(.01,1-144/w),.21,.985,.79]})
     }catch{release()}
    },{timeout:600})},105)
   }
   function update(){
    const url=require('./scene.cjs').current()
    if(!url){release();photo.removeAttribute('src');return}
    const src=url
    if(photo.getAttribute('src')!==src){release();photo.src=src}else render()
   }
   const mo=new MutationObserver(update)
   mo.observe(shell,{attributes:true,attributeFilter:['data-reduced']})
   mo.observe(root,{attributes:true,attributeFilter:['data-seascape','data-glass','data-optics','data-studio-window']})
   photo.addEventListener('load',render)
   media.addEventListener('change',render)
   window.addEventListener('focus',render);window.addEventListener('blur',release)
   document.addEventListener('visibilitychange',render)
   update()
   return ()=>{
    release();mo.disconnect()
    media.removeEventListener('change',render)
    photo.removeEventListener('load',render)
    window.removeEventListener('focus',render);window.removeEventListener('blur',release)
    document.removeEventListener('visibilitychange',render)
   }
  },[])
  return <>
   <img aria-hidden="true" alt="" decoding="async" className="pt-scene-source" draggable="false" ref={source}/>
   <div ref={ref} className="meta" data-crystal="status">{children}</div>
  </>
 }
}
