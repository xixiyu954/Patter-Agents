'use strict'
// Folded sheet in object space (nose, wings, inner folds and keel).
// Axes are fore, starboard and up. Rotate and project the actual vertices,
// keeping all shared creases welded rather than animating a flat silhouette.
const points=[
 [143,0,0],[-89,-92,11],[-45,-7,1],[-78,0,-46],[-45,9,1],[-89,92,11],
 [-75,-66,8],[-75,66,8],[-49,-1,-9],[-49,1,-9],[-77,0,-44]
]
const {sin,cos}=Math
function mesh(t,bank=0){
 const pitch=.11+.032*sin(.94*t),yaw=-.5+.048*sin(.57*t)
 const roll=-.135+.086*sin(.82*t+.4)+bank*.21
 const light=.5+.5*sin(t*.82+.4),dx=8*sin(.61*t),dy=9*sin(1.03*t)+2*sin(1.55*t)
 const verts=points.map(([u,v,z])=>{
  const s=v*cos(roll)-z*sin(roll),h=v*sin(roll)+z*cos(roll)
  const f=u*cos(pitch)-h*sin(pitch),lift=u*sin(pitch)+h*cos(pitch)
  const x=f*cos(yaw)-s*sin(yaw),y=f*sin(yaw)+s*cos(yaw)
  const scale=610/(610-y*.68-lift*.73)
  return [158+dx+x*scale,112+dy+(y*.67-lift*.74)*scale]
 })
 return {verts,light}
}
function paint(ctx,t,bank){
 const {verts,light}=mesh(t,bank)
 ctx.clearRect(0,0,310,244)
 function panel(ids,colors,edge){
  const [x,y]=verts[ids[0]],to=verts[ids[1]]
  const shade=ctx.createLinearGradient(x,y,to[0],to[1])
  for(let i=0;i<colors.length;i++)shade.addColorStop(i/(colors.length-1),colors[i])
  ctx.beginPath();ctx.moveTo(x,y)
  for(const i of ids.slice(1))ctx.lineTo(...verts[i])
  ctx.closePath()
  ctx.fillStyle=shade;ctx.fill()
  ctx.strokeStyle=edge||shade;ctx.lineWidth=.78;ctx.lineJoin='round';ctx.stroke()
 }
 function crease(a,b,width,color){
  ctx.beginPath();ctx.moveTo(...verts[a]);ctx.lineTo(...verts[b])
  ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
 }
 // Folded undersides are in shadow even when the near wing catches the sun.
 panel([0,3,2],['#d8e3f7','#6c87b1','#aac0df'])
 panel([0,1,6,2],['#fffefa','#e7eff9','#ffffff'],'#f6fbff')
 panel([0,6,2],['#f9fbff','rgb('+Math.round(177+27*light)+', '+Math.round(201+21*light)+', 239)','#a5bedd'])
 panel([0,2,8,3],['#bbd1ea','#8aa4c4','#b7cde4'])
 panel([0,10,3,9,4],['#dfe9f6','#577096','#324c78'])
 panel([0,4,9],['#aabedb','#6e84ac','#9db6d5'])
 crease(3,0,1.05,'#d8e4fb')
 panel([0,5,7,4],['#fffefa','#fffdfa','#eff5ff'],'#fffdfa')
 panel([0,7,4],['#fffefa','#f1f5ff','#c8d7eb'])
 crease(7,0,.95,'rgba(182,198,220,'+(.32+.20*light)+')')
 crease(4,0,1.4,'#fff')
 crease(2,0,.95,'#fff')
 crease(6,0,.65,'#f8fcff')
 crease(4,5,1.4,'#d8e3ec')
}
module.exports={paint,mesh}
