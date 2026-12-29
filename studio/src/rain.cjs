'use strict'
const pref='patter63.rain'
const enabled=()=>{try{return localStorage.getItem(pref)!=='off'}catch{return false}}
function save(on){
 try{localStorage.setItem(pref,on?'on':'off')}catch{return false}
 document.dispatchEvent(new Event('patter-material'));return true
}
// Share the same pane across navigation. Resize and re-parent the canvas,
// never transfer a DOM node twice. Only a downsampled atlas of the bundled film is decoded.
let pane=null,retire=0
function create(){
 const {atlas,atlasSize}=require('./scene.cjs')
 const canvas=document.createElement('canvas')
 const output=canvas.transferControlToOffscreen()
 const worker=new Worker(new URL('./assets/condensation.js',document.baseURI))
 // The 16:9 atlas tiles and the movie share an aspect ratio. Send this
 // before the asynchronous image decode so movie ticks can never drift.
 const source=[atlasSize.width,atlasSize.height]
 try{worker.postMessage({canvas:output,atlasSize,source},[output])}catch(error){worker.terminate();throw error}
 worker.onmessage=e=>{canvas.rainStats=e.data}
 worker.onerror=()=>{canvas.dataset.state='fallback';worker.terminate()}
 const slot={canvas,worker,signature:''}
 environment(slot,atlas,atlasSize)
 return slot
}
async function environment(slot,url,{width,height,columns,rows}){
 const image=new Image()
 image.src=url
 try{
  await image.decode()
  if(slot!==pane)return
  if(image.naturalWidth!==width*columns||image.naturalHeight!==height*rows){
   slot.canvas.dataset.optics='still';return
  }
  const atlas=await createImageBitmap(image)
  if(slot===pane)slot.worker.postMessage({atlas},[atlas])
  else atlas.close()
 }catch{slot.canvas.dataset.optics='still'}
}
// Read text extents only on resize, never on animation frames. Some spans
// fill the whole row, so protect the actual text range rather than the box.
function quietZones(node,box){
 const zones=[]
 const range=document.createRange()
 for(const el of node.parentElement.querySelectorAll('button span,button svg,.br-brand,.dt-category,.br-led')){
  const text=el.matches('button span,.dt-category')
  if(text)range.selectNodeContents(el)
  const r=(text?range:el).getBoundingClientRect()
  if(r.width&&r.height)zones.push([r.left-box.left-4,r.top-box.top-3,r.right-box.left+4,r.bottom-box.top+3])
 }
 return zones
}
function attach(node){
 if(!node||!window.Worker||!HTMLCanvasElement.prototype.transferControlToOffscreen)return
 const root=document.documentElement,shell=node.closest('.p6-shell')
 const motion=matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)')
 let active=true,current=null,paused,layout='',frame=0
 function detach(){
  if(frame){cancelAnimationFrame(frame);frame=0}
  if(!current)return
  current.worker.postMessage({play:false});current.canvas.remove()
  current=null;paused=undefined;layout=''
  clearTimeout(retire)
  retire=setTimeout(()=>{pane?.worker.terminate();pane=null},1000)
 }
 const sync=event=>{
  if(!active)return
  if(root.dataset.seascape!=='ocean'||root.dataset.glass!=='on'||!enabled()){detach();return}
  if(!current){
   clearTimeout(retire)
   try{current=pane||(pane=create())}catch{return}
  }
  const w=node.clientWidth,h=node.clientHeight
  const folded=node.parentElement?.dataset.folded||'false'
  const signature=[w,h,devicePixelRatio].join('/')
  // The film is cropped to the whole viewport. A wider window can
  // move the surf behind the glass without changing the glass itself.
  const next=[signature,folded,innerWidth,innerHeight].join('/')
  if(w&&h&&layout!==next){
   layout=next
   const box=node.getBoundingClientRect()
   const film=shell?.querySelector('.pt-ocean video')?.getBoundingClientRect()
   const frameRect=film?.width&&film?.height?film:{width:innerWidth,height:innerHeight,left:0,top:0}
   const viewport=[frameRect.width,frameRect.height,box.left-frameRect.left,box.top-frameRect.top,
    box.width,box.height,node.parentElement.getBoundingClientRect().right-frameRect.left]
   const quietKey=[w,h,folded,innerWidth,innerHeight].join('/')
   const quiet=current.quietKey===quietKey&&current.quiet?current.quiet:(current.quietKey=quietKey,current.quiet=quietZones(node,box))
   const message={viewport,quiet}
   if(current.signature!==signature){
    current.signature=signature
    const ratio=Math.min(2,devicePixelRatio*1.75,Math.sqrt(780000/(w*h)))
    Object.assign(message,{width:w,height:h,ratio})
   }
   current.worker.postMessage(message)
  }
  if(current.canvas.parentNode!==node)node.append(current.canvas)
  const night=shell?.dataset.studioSkin==='night'
  if(current.night!==night){
   current.night=night
   current.worker.postMessage({night})
  }
  const stop=root.dataset.studioWindow==='idle'||root.dataset.seaMotion==='paused'||event?.type==='blur'||
    motion.matches||root.dataset.optics!=='full'||shell?.dataset.reduced==='yes'||
    shell?.dataset.studio!=='active'||document.hidden||!document.hasFocus()||!w||!h
  if(paused!==stop){
   paused=stop
   current.canvas.dataset.state=stop?'still':'live'
   current.worker.postMessage({play:!stop})
  }
 }
 const touch=e=>{
  if(!current||paused||e.button!==0)return
  const r=node.getBoundingClientRect()
  if(e.clientX>r.left+r.width*.64)current.worker.postMessage({touch:[e.clientX-r.left,e.clientY-r.top]})
 }
 const breaker=e=>{
  if(current&&!paused)current.worker.postMessage({cell:e.detail})
 }
 document.addEventListener('patter:breaker',breaker)
 const rail=node.parentElement
 const ro=new ResizeObserver(sync),mo=new MutationObserver(sync)
 ro.observe(node)
 mo.observe(root,{attributes:true,attributeFilter:['data-seascape','data-glass','data-optics','data-studio-window','data-sea-motion']})
 if(shell)mo.observe(shell,{attributes:true,attributeFilter:['data-reduced','data-studio-skin','data-studio']})
 if(rail)mo.observe(rail,{attributes:true,attributeFilter:['data-folded']})
 const events=[[window,'focus'],[window,'blur'],[window,'resize'],[document,'visibilitychange'],[document,'patter-material'],[motion,'change']]
 for(const [target,name] of events)target.addEventListener(name,sync)
 if(pane&&root.dataset.seascape==='ocean'&&root.dataset.glass==='on'&&enabled()){
  clearTimeout(retire)
  current=pane
  if(current.canvas.parentNode!==node)node.append(current.canvas)
 }
 frame=requestAnimationFrame(()=>{frame=0;sync()})
 rail.addEventListener('pointerdown',touch,{passive:true})
 return ()=>{
  active=false;ro.disconnect();mo.disconnect();detach()
  document.removeEventListener('patter:breaker',breaker)
  for(const [target,name] of events)target.removeEventListener(name,sync)
  rail.removeEventListener('pointerdown',touch)
 }
}
module.exports={attach,enabled,save}
