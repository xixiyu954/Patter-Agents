'use strict'
function clampPane(n,{min,max,defaultSize}) {
 return Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):defaultSize
}
function stepPane(key,current,opts){
 const delta=opts.end?-16:16
 const target={ArrowLeft:current-delta,ArrowRight:current+delta,Home:opts.min,End:opts.max,Enter:opts.defaultSize}[key]
 return target==null?null:clampPane(target,opts)
}
function motionAllowed({ready,system=false,app=false}){
 return !!ready&&!system&&!app
}
module.exports={clampPane,stepPane,motionAllowed}
