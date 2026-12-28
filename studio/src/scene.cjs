'use strict'
const poster='./assets/shore.jpg'
const movie='./assets/shore.mp4'
const atlas='./assets/foam.jpg'
// One indexed sample every five 60 Hz movie frames. mediaTime can be rounded
// to whole microseconds, so tolerate sub-microsecond error on a boundary.
const atlasSize=Object.freeze({width:160,height:90,columns:12,rows:12,fps:12})
const cells=atlasSize.columns*atlasSize.rows
const cellAt=seconds=>Number.isFinite(seconds)?Math.floor(Math.max(0,seconds)*atlasSize.fps+1e-5)%cells:0
function materialLevel({cores,memory,saveData,canFilter}){
 return !canFilter||saveData||(cores>0&&cores<=4)||(memory>0&&memory<=4)?'light':'full'
}
function mount(){
 const root=document.documentElement
 root.dataset.optics=materialLevel({cores:navigator.hardwareConcurrency,memory:navigator.deviceMemory,saveData:navigator.connection?.saveData,canFilter:CSS.supports('backdrop-filter','blur(1px)')})
 root.style.setProperty('--sea-image','url("'+new URL(poster,document.baseURI).href+'")')
 root.dataset.seascape='ocean'
}
function shouldPlay({hidden,focus,reduce,forced,optics,appReduce,active}){
 return active&&focus&&!hidden&&!reduce&&!forced&&!appReduce&&optics==='full'
}
// One clock for the backdrop and the local glass. No pixel reads from the GPU.
function connect(video){
 const root=document.documentElement,shell=video.closest('.p6-shell')
 const reduce=matchMedia('(prefers-reduced-motion: reduce)'),forced=matchMedia('(forced-colors: active)')
 let last=-1,request=0,running=false,ended=false,ticket=0
 function frame(at,meta){
  if(!running)return
  const cell=cellAt(meta?.mediaTime??video.currentTime)
  if(cell!==last){
   last=cell
   document.dispatchEvent(new CustomEvent('patter:breaker',{detail:cell}))
  }
  request=video.requestVideoFrameCallback?.(frame)||0
 }
 function stop(){
  running=false;ticket++
  if(request)video.cancelVideoFrameCallback?.(request)
  request=0
  video.pause()
  root.dataset.seaMotion='paused'
 }
 function sync(){
  const moving=shouldPlay({hidden:document.hidden||root.dataset.studioWindow==='idle',focus:document.hasFocus(),reduce:reduce.matches,
   forced:forced.matches,optics:root.dataset.optics,appReduce:shell?.dataset.reduced==='yes',
   active:shell?.dataset.studio==='active'})
  if(ended||!moving){stop();return}
  if(running)return
  running=true
  video.muted=true
  if(!video.hasAttribute('src'))video.src=movie
  const id=++ticket
  video.play().then(()=>{
   if(!running||ended||id!==ticket)return
   root.dataset.seaMotion='playing'
   if(!request)frame()
  }).catch(error=>{if(running&&id===ticket)stop()})
 }
 const observer=new MutationObserver(sync)
 observer.observe(root,{attributes:true,attributeFilter:['data-optics','data-studio-window']})
 if(shell)observer.observe(shell,{attributes:true,attributeFilter:['data-reduced','data-studio']})
 const listeners=[[window,'focus',sync],[window,'blur',stop],[document,'visibilitychange',sync],
  [reduce,'change',sync],[forced,'change',sync],[video,'error',stop]]
 if(!video.requestVideoFrameCallback)listeners.push([video,'timeupdate',frame])
 for(const [target,event,fn] of listeners)target.addEventListener(event,fn)
 sync()
 return ()=>{
  ended=true;observer.disconnect()
  for(const [target,event,fn] of listeners)target.removeEventListener(event,fn)
  stop();video.removeAttribute('src');video.load()
 }
}
module.exports={current:()=>poster,movie,atlas,atlasSize,mount,materialLevel,shouldPlay,cellAt,connect}
