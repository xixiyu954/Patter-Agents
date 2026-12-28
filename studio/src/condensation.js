'use strict'
// Vertical glass, in CSS pixels. The advancing edge breaks free first. The
// pinned contact line stretches and snaps back as the drop crosses dry spots.
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
function pane(width,height,rng=Math.random,coastal=false){
 const water=[],trace=[],slim=width<100
 const max=coastal?Math.round(clamp(width*height/2050,22,89)):89
 const spread=(lo,hi)=>lo+(hi-lo)*rng()
 const margin=slim?5:10
 const inPane=x=>clamp(x,margin,width-margin)
 const lane=()=>inPane(width*(slim?(rng()<.42?spread(.04,.21):spread(.79,.98)):spread(.607,.968)))
 let joins=0,slips=0,breakers=0,impacts=0,shed=0,next=.35,storm=2.6
 const quota=Math.round(clamp(width*height/2450,22,82))
 function bead(x,y,r,growth=0){
  if(water.length>=max)return
  const a={x:inPane(x),y:clamp(y,2,height-2),r,growth,limit:spread(5.7,7.4),vx:0,vy:0,
   bend:spread(-.24,.24),tilt:spread(-.24,.24),flat:spread(.82,1.19),
   pulse:0,speed:0,lift:0,pin:0,kick:0,grip:1,turn:0,drift:0,release:spread(8,32)}
  water.push(a)
  return a
 }
 function reserve(n){
  while(water.length>max-n){
   const i=water.findIndex(a=>!a.vy&&a.r<2)
   const victim=i<0?water.findIndex(a=>!a.vy):i
   if(victim<0)return
   water.splice(victim,1)
  }
 }
 function hit(x,y,r,heavy){
  reserve(4)
  const a=bead(x,y,r,spread(.03,.18))
  if(!a)return
  impacts++
  a.pulse=-.32;a.speed=6;a.lift=1
  // Uneven spray. One lobe hangs close enough to join after the impact.
  if(heavy){
   a.growth=.94;a.limit=r+.39
   const angle=spread(.65,2.6),d=r*1.7
   const lobe=bead(x+d*Math.cos(angle),y+d*Math.sin(angle),r*.55,.39)
   if(lobe)lobe.lift=1
  }
  for(let j=0;j<(heavy?2:1);j++){
   const t=spread(-3.14,3.14),d=r*spread(1.7,3.3)
   const b=bead(x+Math.cos(t)*d,y+Math.sin(t)*d,spread(.58,1.82))
   if(b){b.vx=32*Math.cos(t);b.lift=1}
  }
  return a
 }
 // The film opens on a few pinpricks of moisture. All fresh spray and
 // runners come from actual edge contact or a tap on the wet glass.
 for(let i=0;i<quota*(coastal?.36:.72);i++){
  const x=slim||rng()<.69?lane():spread(margin,width-margin)
  const y=spread(12,height-10)
  const r=.72+(coastal?1.75:4.65)*rng()**2.16
  bead(x,y,r,coastal?0:spread(.018,.077))
  if(r>3.4&&rng()<.6)bead(x+spread(-10,10),y+spread(5,15),spread(.6,1.6))
 }
 const large=!coastal&&bead(lane(),height*spread(.13,.39),5.55,.63)
 if(large){
  large.limit=6.26
  bead(large.x+spread(-3,3),large.y+9.67,3.47,.49)
 }
 function step(dt){
  next-=dt;storm-=dt
  if(!coastal&&storm<=0&&water.filter(a=>a.vy).length<3){
   hit(lane(),height*spread(.07,.6),spread(5.1,6.55),true)
   storm=spread(3.4,6.5)
  }
  if(!coastal&&next<=0){
   if(water.length<quota)hit(lane(),spread(16,height-25),spread(1.55,4.62),false)
   next=spread(.40,1.61)
  }
  for(let i=trace.length-1;i>=0;i--)if((trace[i].life-=dt)<=0)trace.splice(i,1)
  for(let i=water.length-1;i>=0;i--){
   const a=water[i]
   a.r+=a.growth*dt
   if(coastal)a.growth*=Math.exp(-(a.growth>.3?1.3:4)*dt)
   a.pin=Math.max(0,a.pin-dt)
   a.lift=Math.max(0,a.lift-dt*4)
   // Damped shape response, independent of the falling centre of mass.
   a.speed=(a.speed-440*a.pulse*dt)*Math.exp(-dt*12)
   a.pulse=clamp(a.pulse+a.speed*dt,-.36,.46)
   if(!a.vy&&(a.vx||a.kick)){
    const drag=Math.exp(-dt*13),travel=(1-drag)/13
    a.x=inPane(a.x+a.vx*travel);a.y=clamp(a.y+a.kick*travel,2,height-2)
    a.vx*=drag;a.kick*=drag
   }
   for(let j=water.length-1;j>i;j--){
    const b=water[j],dy=b.y-a.y,dx=b.x-a.x,s=a.r+b.r
    if(Math.abs(dy)>s*1.2||Math.abs(dx)>s*1.2)continue
    const dist=Math.sqrt(dx*dx+dy*dy)
    if(dist>s*1.15)continue
    const v=a.r**3+b.r**3,f=b.r**3/v
    if(dist>s*.91){
     // The meniscus connects before the contact lines fully collapse.
     const k=Math.min(.25,dt*2.6)
     a.x+=dx*k*f;a.y+=dy*k*f
     b.x-=dx*k*(1-f);b.y-=dy*k*(1-f)
     continue
    }
    a.x+=dx*f;a.y+=dy*f;a.r=Math.min(9.5,Math.cbrt(v))
    if(!a.vy&&!b.vy){
     a.vx+=(b.vx-a.vx)*f;a.kick+=(b.kick-a.kick)*f
     a.pin=Math.max(a.pin,b.pin)
    }
    if(b.vy>a.vy){a.vy=b.vy;a.vx=b.vx;a.drift=b.drift;a.turn=b.turn;a.grip=b.grip;a.release=b.release}
    a.limit=Math.min(a.limit,b.limit)
    a.growth=Math.max(a.growth,b.growth)
    a.pulse+=Math.min(f,1-f)*.67*(Math.abs(dx)<Math.abs(dy)?1:-1)
    a.speed=0
    water.splice(j,1);joins++
   }
   if(!a.vy&&!a.pin&&a.r>=a.limit){
    a.vy=5;a.growth=0;a.pulse=.22;slips++
   }
   if(!a.vy)continue
   const x=a.x,y=a.y
   if(a.turn<=0){
    a.drift=spread(-.39,.39)
    a.turn=spread(8,36)
    a.grip=rng()<.23?spread(.12,.46):spread(.75,1.15)
   }
   const terminal=clamp(39*(a.r-2.7),32,252)*a.grip
   a.vy+=(terminal-a.vy)*(1-Math.exp(-dt*6.5))
   a.vx+=(a.drift*a.vy-a.vx)*(1-Math.exp(-dt*11))
   const dy=a.vy*dt
   a.x=inPane(x+a.vx*dt);a.y+=dy;a.turn-=dy;a.release-=dy
   if(a.x<=margin||a.x>=width-margin)a.turn=0
   a.r-=dy*.0065;a.growth=0
   if(trace.length>=240)trace.shift()
   trace.push({x,y,u:a.x,v:a.y,r:a.r*spread(.15,.242),life:1.32})
   // Neck breakup deposits a stationary bead in the drying track.
   if(a.release<=0){
    const r=spread(.75,1.94)
    const b=bead(x+spread(-1.15,1.15),y-a.r*1.72,r)
    if(b){a.r=Math.cbrt(a.r**3-r**3);shed++}
    a.release=spread(13,56)
   }
   if(a.r<3.23){a.vy=0;a.vx=0;a.pulse=-.16;a.growth=.034}
   if(a.y>height+(a.vy?18:0))water.splice(i,1)
  }
 }
 return {water,trace,step,splash(v,intensity){
  const y=clamp(v*height,20,height-20)
  const x=width-margin-spread(0,2)
  reserve(9)
  const force=clamp(intensity,0,1),heavy=force>.24&&water.filter(a=>a.vy).length<3
  const head=hit(x,y,heavy?spread(5.5,7.5):spread(2.4,4.7),heavy)
  if(!head)return
  head.pin=spread(.2,.42)
  head.vx=-Math.min(width*1.8,95+force*114)
  head.kick=spread(-32,42)
  // Water spreads from the impact point in a short fan. Contact friction
  // arrests the fine spray while the large, heavier lobe breaks free.
  for(let k=0;k<(heavy?5:3);k++){
   const angle=(k%2?-1:1)*spread(.32,1.24)
   const travel=spread(.12,.32)*Math.min(width,180)*(.64+.55*force)
   const a=bead(x-spread(1,6),y+Math.sin(angle)*spread(6,12),spread(.75,2.35),spread(.02,.09))
   if(a){a.vx=-13*travel*Math.cos(angle);a.kick=8*travel*Math.sin(angle);a.lift=1}
  }
  breakers++
 },touch(x,y){
  hit(inPane(x),clamp(y,10,height-16),spread(5.92,7.45),true)
 },stats:()=>({joins,slips,count:water.length,trails:trace.length,impacts,shed,breakers})}
}
// Match background-position:center / background-size:cover in viewport CSS
// pixels. The optional final coordinate is the outer glass edge, a few
// pixels beyond the inset canvas that carries the drops.
function skyCrop(viewport,source){
 if(!viewport||!source)return {u:0,v:0,du:1,dv:1}
 const [vw,vh,x,y,w,h]=viewport,[iw,ih]=source
 const scale=Math.max(vw/iw,vh/ih),cw=iw*scale,ch=ih*scale
 const crop={u:(x+(cw-vw)*.5)/cw,v:(y+(ch-vh)*.5)/ch,du:w/cw,dv:h/ch}
 if(Number.isFinite(viewport[6]))crop.edge=(viewport[6]+(cw-vw)*.5)/cw
 return crop
}
// Reflected rays outside the photograph keep varying at the pane edges.
// Clamping them would paint the same border texel over entire menisci.
function mirrorUV(t){
 if(t>=0&&t<=1)return t
 return 1-Math.abs(1-Math.abs(t%2))
}
// One shared height field lets contacting caps form a neck. Only wet pixels
// enter the optical pass. No blur, GPU readback, DOM capture or page texture.
function surface(ctx,w,h,scale){
 const W=Math.ceil(w*scale),H=Math.ceil(h*scale)
 ctx.canvas.width=W;ctx.canvas.height=H
 const pixels=ctx.createImageData(W,H),rgba=pixels.data
 const depth=new Float32Array(W*H),wet=new Int32Array(W*H)
 const mask=new Uint8Array(W*H)
 let size=0
 function protect(rects){
  mask.fill(255)
  for(const [x,y,b,r] of rects){
   const x0=Math.max(0,Math.floor((x-5)*scale)),x1=Math.min(W,(b+5)*scale)
   for(let j=Math.max(0,Math.floor((y-5)*scale));j<Math.min(H,(r+5)*scale);j++){
    const edge=Math.max(y-j/scale,j/scale-r)
    for(let k=x0;k<x1;k++){
     const d=Math.max(edge,x-k/scale,k/scale-b,0)
     mask[j*W+k]=Math.min(mask[j*W+k],51*d)
    }
   }
  }
 }
 protect([])
 function put(i,z){
  if(!depth[i])wet[size++]=i
  depth[i]=Math.max(z,depth[i])+.11*Math.min(z,depth[i])
 }
 function cap(a){
  const r=a.r*scale,fall=Math.min(1,a.vy/170)
  const stretch=a.flat*(1+a.pulse+.54*fall),ry=r*stretch,rx=r/Math.sqrt(stretch)
  const x=a.x*scale,y=a.y*scale-fall*r*.24
  const tilt=a.tilt+clamp(.62*a.vx/(a.vy+64),-.38,.38)
  const top=Math.max(1,Math.floor(y-ry*1.26)),end=Math.min(H-1,y+ry*1.12)
  for(let j=top;j<end;j++){
   let t=(j+.5-y)/ry
   t/=1+Math.max(0,-t)*fall*.16
   if(Math.abs(t)>=1)continue
   // Unequal advancing and retreating angles, with a curved, pinned tail.
   const radius=rx*(1+t*(.067+.26*fall)+a.bend*(t*t-.35))
   const mid=x+rx*t*(tilt+a.bend*t)
   const lo=Math.max(1,Math.floor(mid-radius)),hi=Math.min(W-1,mid+radius)
   for(let k=lo;k<hi;k++){
    const s=(k+.5-mid)/radius
    const q=1-s*s-t*t+a.tilt*.78*s*t*t-a.bend*t*s*s
    if(q>0)put(j*W+k,r*q*(.78-.2*a.lift))
   }
  }
 }
 function film(t){
  const x=t.x*scale,y=t.y*scale,dx=t.u*scale-x,dy=t.v*scale-y
  const rr=t.r*scale*(.33+.5*t.life)
  const top=Math.max(1,Math.floor(y-rr)),end=Math.min(H-1,y+dy+rr)
  const a=Math.max(1,Math.floor(Math.min(x,x+dx)-rr)),b=Math.min(W-1,Math.max(x,x+dx)+rr)
  for(let j=top;j<end;j++){
   for(let k=a;k<b;k++){
    const u=k+.5-x,v=j+.5-y
    const f=clamp((u*dx+v*dy)/(dx*dx+dy*dy+.001),0,1)
    const q=1-((u-dx*f)**2+(v-dy*f)**2)/(rr*rr)
    if(q>0)put(j*W+k,q*rr*t.life*.18)
   }
  }
 }
 function draw(stage,sky,night,crop=skyCrop()){
  for(let n=0;n<size;n++){
   const i=wet[n]
   depth[i]=0;rgba[i*4+3]=0
  }
  size=0
  for(const t of stage.trace)film(t)
  for(const a of stage.water)cap(a)
  const dim=night?.69:1
  const du=crop.du/W,dv=crop.dv/H
  const aspect=sky?sky.width/sky.height:1
  const spanX=Math.min(1,1/aspect),spanY=Math.min(1,aspect)
  for(let n=0;n<size;n++){
   const i=wet[n]
   if(!mask[i])continue
   const gx=(depth[i-1]-depth[i+1])*.5,gy=(depth[i-W]-depth[i+W])*.5
   const slope=gx*gx+gy*gy,inv=1/Math.sqrt(1+slope)
   const nx=gx*inv,ny=gy*inv
   // A curved water/air interface focuses the distant sky upside down.
   // Steep sides bend rays more strongly and reflect the dark frame.
   // Bound the refraction at grazing angles and keep its projected radius
   // equal in both axes, even for a very wide source photograph.
   const bend=.34+.105*(1-inv*inv)
   const u=mirrorUV(crop.u+((i%W)+.5)*du-nx*bend*spanX)
   const v=mirrorUV(crop.v+(Math.floor(i/W)+.5)*dv-ny*bend*spanY)
   const fresnel=clamp((slope-.36)*.82,0,1)
   const gain=(1.04-.64*fresnel)*dim
   // The small off-axis glint and the lower caustic follow the actual normal.
   const glint=Math.max(0,1-23*(nx-.31)**2-45*(ny+.56)**2)
   const focus=Math.max(0,1-26*(ny-.605)**2-3.9*(nx+.21)**2)
   const spec=glint*glint*231+focus*113*dim
   const p=i*4
   if(sky){
    // A drop can span the entire breaker in only a few screen pixels.
    // Filter the four adjacent samples inside this tile, never its neighbour.
    const {width,height,data}=sky
    const x=clamp(u*width-.5,0,width-1),y=clamp(v*height-.5,0,height-1)
    const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy
    const a=4*(iy*width+ix),b=a+(ix+1<width?4:0),dy=iy+1<height?4*width:0
    for(let c=0;c<3;c++){
     const upper=(1-fx)*data[a+c]+fx*data[b+c],lower=(1-fx)*data[a+dy+c]+fx*data[b+dy+c]
     rgba[p+c]=((1-fy)*upper+fy*lower)*gain+spec+c*4.5
    }
   }else{
    rgba[p]=105*gain+spec;rgba[p+1]=183*gain+spec+5;rgba[p+2]=242*gain+spec+9
   }
   rgba[p+3]=mask[i]/255*Math.min(1,depth[i]*1.05)*Math.min(240,130+fresnel*85+glint*153+focus*105)
  }
  ctx.putImageData(pixels,0,0)
 }
 return {draw,protect}
}
// Compare foam entering the actual right edge of the glass. The atlas is
// sampled in movie time, so scrubbing, a paused window or a slow GPU cannot
// leave a separate impact animation running on its own clock.
function detector({columns=12,rows=12,fps=12}={}){
 const count=columns*rows
 let previous=null,last=-1,cooldown=0
 return (image,crop,cell)=>{
  const {width,height,data}=image
  const x=clamp(Math.floor((crop.edge??(crop.u+crop.du))*width),1,width-2)
  const dt=(cell-last+count)%count
  if(last===cell)return null
  // Keep the contact column distinct from the two sides. A 24px crest
  // occupies just one atlas texel. A square average both hides it and
  // can trigger early when the wave is still outside the rail.
  const band=new Float32Array(height*3)
  for(let y=0;y<height;y++)for(let k=-1;k<=1;k++){
   const p=(y*width+x+k)*4
   // Whitewater lifts all channels. Reject the saturated blue-green
   // reflections of open water even when the highlights are bright.
   const low=Math.min(data[p],data[p+1],data[p+2])
   const chroma=Math.max(data[p],data[p+1],data[p+2])-low
   band[3*y+1+k]=clamp((low-.35*chroma-90)/122,0,1)
  }
  let best=.1,index=-1
  cooldown=Math.max(0,cooldown-dt)
  if(previous&&dt>0&&dt<=Math.ceil(fps/4)&&!cooldown){
   for(let y=1;y<height-1;y++){
    const v=((y+.5)/height-crop.v)/crop.dv
    if(v<.04||v>.96)continue
    const i=3*y+1
    if(band[i]<.23||previous[i-1]>previous[i+1]+.25)continue
    const rise=(band[i]-previous[i])*.6+(band[i-3]+band[i+3]-previous[i-3]-previous[i+3])*.2
    if(rise>best){best=rise;index=v}
   }
  }
  previous=band;last=cell
  if(index<0)return null
  cooldown=Math.ceil(fps*(best>.24?.62:.39))
  return [index,best]
 }
}
if(typeof module!=='undefined')module.exports={pane,surface,skyCrop,mirrorUV,detector}
else{
 let viewport,source,crop=skyCrop(),detect=detector()
 let ctx,stage,view,last=0,report=0,timer=0,active=false,night=false,frame=0
 let atlas,grid,cell=0,texture,lastHit
 function sample(hit){
  if(!atlas||!grid)return
  // The worker samples a single baked thumbnail, never the movie.
  const {width,height,columns}=grid
  texture=atlas.getImageData((cell%columns)*width,Math.floor(cell/columns)*height,width,height)
  if(stage&&active){
   const splash=detect(texture,crop,cell)
   if(hit&&splash){
    stage.splash(...splash)
    lastHit={cell,v:splash[0],power:splash[1]}
    report=0
    if(!timer)last=0
   }
  }
 }
 function tick(){
  timer=0
  const at=performance.now()
  const dt=last?Math.min((at-last)/1000,.065):0
  last=at
  if(dt>0)stage.step(dt)
  view.draw(stage,texture,night,crop);frame++
  if(at-report>600||!report||!active){
   postMessage({...stage.stats(),frame,film:!!texture,cell,lastHit,drawMs:performance.now()-at})
   report=at
  }
  if(active){
   // Spend the frame budget on moving water. A pinned drop only needs
   // a new reflection at the much slower cadence of the foam atlas.
   const moving=stage.trace.length||stage.water.some(a=>a.vy||a.pin||a.lift||Math.abs(a.speed)>.05)
   if(moving){
    const cost=performance.now()-at
    timer=setTimeout(tick,Math.max(1,1000/(cost>12?30:60)-cost))
   }
  }
 }
 self.onmessage=({data:m})=>{
  if(m.canvas)ctx=m.canvas.getContext('2d',{alpha:true,willReadFrequently:true})
  if(m.atlasSize)grid=m.atlasSize
  if(m.viewport||m.source){
   viewport=m.viewport||viewport;source=m.source||source
   crop=skyCrop(viewport,source);detect=detector(grid)
  }
  if(m.atlas){
   try{
    atlas=new OffscreenCanvas(m.atlas.width,m.atlas.height).getContext('2d',{willReadFrequently:true})
    atlas.drawImage(m.atlas,0,0);sample(false)
   }finally{m.atlas.close()}
  }
  if(Number.isInteger(m.cell)&&m.cell>=0&&grid&&m.cell<grid.columns*grid.rows){
   if(active&&cell!==m.cell){
    cell=m.cell;sample(true)
    if(stage&&!timer)tick()
   }
   return
  }
  if(m.width&&m.height){
   stage=pane(m.width,m.height,Math.random,true)
   lastHit=undefined
   view=surface(ctx,m.width,m.height,m.ratio)
  }
  if(m.quiet&&view)view.protect(m.quiet)
  if(m.night!==undefined)night=m.night
  if(m.touch&&active&&stage){
   stage.touch(...m.touch)
   if(!timer){last=0;tick()}
   return
  }
  if(typeof m.play==='boolean'){
   active=m.play
   if(!active)detect=detector(grid)
  }
  if(stage){clearTimeout(timer);last=0;tick()}
 }
}
