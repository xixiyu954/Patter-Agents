'use strict'
// Capture just the isolated Electron content. Resample unchanged frames by CDP time.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn}=require('node:child_process'),{once}=require('node:events')
module.exports=async function capture(page,out,ffmpeg,name='Patter-9.3.2-handoff.webm'){
 const cdp=await page.context().newCDPSession(page),frames=[]
 cdp.on('Page.screencastFrame',ev=>{
  cdp.send('Page.screencastFrameAck',{sessionId:ev.sessionId}).catch(()=>{})
  const time=ev.metadata.timestamp??Date.now()/1000
  if(name.endsWith('.mp4')&&frames.length&&time-frames.at(-1).time<.028)return
  frames.push({time,buf:Buffer.from(ev.data,'base64')})
 })
 await cdp.send('Page.startScreencast',{format:'jpeg',quality:93,everyNthFrame:1})
 return async()=>{
  await cdp.send('Page.stopScreencast')
  assert.ok(frames.length>12)
  const video=path.join(out,name)
  const t0=frames[0].time, duration=frames.at(-1).time-t0+(video.endsWith('.mp4') ? .04 : 1.1)
  const codec=video.endsWith('.mp4')?['-c:v','libx264','-crf','17','-threads','5','-preset','veryfast','-movflags','+faststart']:['-c:v','libvpx','-b:v','3800k','-deadline','realtime','-cpu-used','4']
  const args=['-loglevel','error','-y','-f','image2pipe','-c:v','mjpeg','-r','25','-i','pipe:0','-an',...codec,'-pix_fmt','yuv420p',video]
  const proc=spawn(ffmpeg,args,{windowsHide:true,stdio:['pipe','ignore','inherit']})
  const done=once(proc,'close');let i=0
  for(let n=0;n<duration*25;n++){
   while(i+1<frames.length&&frames[i+1].time-t0<=n/25)i++
   if(!proc.stdin.write(frames[i].buf))await once(proc.stdin,'drain')
  }
  proc.stdin.end();assert.equal((await done)[0],0)
  console.log('capture',frames.length,'CDP frames',duration,'seconds',fs.statSync(video).size,'bytes')
 }
}