'use strict'
const {dimensions,choose,report}=require('./video-compare.cjs')
const blank=()=>dimensions.map(()=>[0,0])
const clock=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+(t%60).toFixed(1).padStart(4,'0')
module.exports=React=>{
 const {useRef,useState,useEffect}=React
 function Trial({pair,reset}){
  const players=useRef([]),ticket=useRef(0),progress=useRef(null)
  const [durations,setDurations]=useState([0,0]),[time,setTime]=useState(0),[playing,play]=useState(false)
  const [scores,mark]=useState(blank),[memo,note]=useState(''),[result,reveal]=useState(null)
  const [error,warn]=useState(''),[clearing,ask]=useState(false)
  const limit=Math.min(...durations)
  function pause(){
   ticket.current++
   players.current.forEach(p=>p?.pause())
   const [first,second]=players.current
   const position=first?.currentTime
   const end=Math.min(first?.duration,second?.duration)
   if(Number.isFinite(position)&&Number.isFinite(end)&&end>0){
    const actual=Math.min(position,end)
    setTime(actual)
    if(Math.abs(second.currentTime-actual)>.01)second.currentTime=actual
   }
   play(false)
  }
  function seek(value){
   const t=Math.max(0,Math.min(limit,value))
   for(const media of players.current)if(media)media.currentTime=t
   setTime(t)
  }
  function metadata(media,i){
   if(media.duration===Infinity){
    if(!media.dataset.scanned){media.dataset.scanned='1';media.currentTime=1e10}
    return
   }
   if(!Number.isFinite(media.duration)||media.duration<=0||!media.videoWidth)return
   if(media.dataset.scanned==='1'){media.dataset.scanned='2';media.currentTime=0}
   setDurations(old=>old.map((v,k)=>k===i?media.duration:v))
  }
  async function start(){
   if(!limit)return
   warn('')
   if(time>=limit-.03)seek(0)
   else seek(time)
   const seq=++ticket.current
   play(true)
   try{await Promise.all(players.current.map(p=>p.play()))}
   catch{if(seq===ticket.current){pause();warn('无法同步播放。请重试或使用其他编码的视频。')}}
  }
  function tick(){
   const [a,b]=players.current
   if(!playing||!a||!b)return
   if(a.currentTime>=limit){pause();seek(limit);return}
   if(!b.seeking&&!a.seeking&&Math.abs(a.currentTime-b.currentTime)>.12)b.currentTime=a.currentTime
   setTime(a.currentTime)
  }
  useEffect(()=>{
   const hide=()=>{if(document.hidden)pause()}
   const video=players.current.slice()
   document.addEventListener('visibilitychange',hide)
   return ()=>{
    ++ticket.current
    document.removeEventListener('visibilitychange',hide)
    video.forEach(p=>{p?.pause();p?.removeAttribute('src');p?.load()})
    pair.forEach(f=>URL.revokeObjectURL(f.url))
   }
  },[])
  useEffect(()=>{
   if(limit)return
   const id=setTimeout(()=>warn('未读到完整视频时长。请检查格式或换用其他文件。'),15000)
   return ()=>clearTimeout(id)
  },[limit])
  function record(i,j,value){
   mark(old=>old.map((row,k)=>k===i?row.map((n,l)=>l===j?value:n):row))
  }
  function download(){
   const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}))
   const a=document.createElement('a')
   a.href=url;a.download='Patter-Video-AB-'+Date.now()+'.json';a.click()
   setTimeout(()=>URL.revokeObjectURL(url),10000)
  }
  const done=scores.flat().every(Boolean)&&limit>0
  return <section className="lv-stack vc-trial">
   <div className="lv-row">
    <strong className="lv-fill">{result?'已揭晓 · 本次结果已锁定':'随机顺序 · 揭晓前隐藏文件名'}</strong>
    {clearing?<><span>确定清空评分？</span><button onClick={()=>ask(false)}>取消</button><button className="lv-danger" onClick={reset}>确认清空</button></>:
     <button data-testid="video-reset" onClick={()=>{pause();if(memo||scores.flat().some(Boolean))ask(true);else reset()}}>重新选择</button>}
   </div>
   <div className="lv-grid">{pair.map((file,i)=><figure key={i}>
    <video src={file.url} ref={node=>{players.current[i]=node}} muted playsInline disablePictureInPicture disableRemotePlayback
     aria-label={'视频 '+'AB'[i]} preload="auto" onContextMenu={e=>e.preventDefault()}
     onLoadedMetadata={e=>metadata(e.currentTarget,i)} onDurationChange={e=>metadata(e.currentTarget,i)}
     onEnded={()=>{if(playing){pause();seek(limit)}}} onTimeUpdate={i?undefined:tick}
     onError={()=>{pause();warn('视频 '+'AB'[i]+' 无法解码，请重新选择。');setDurations(old=>old.map((v,k)=>k===i?0:v))}}/>
    <figcaption>{'AB'[i]}　{result?file.name:'样片'} <small>{durations[i]?clock(durations[i]):'读取中'}</small></figcaption>
   </figure>)}</div>
   <div className="lv-row">
    <button className="lv-primary" data-testid="video-play" disabled={!limit} onClick={playing?pause:start}>{playing?'同步暂停':'同步播放'}</button>
    <button disabled={!limit} onClick={()=>{pause();seek(0)}}>回到开头</button>
    <input aria-label="同步进度" type="range" disabled={!limit} ref={progress} min="0" max={limit} step=".01" value={time}
      onChange={e=>{pause();seek(Number(e.target.value))}}/>
    <span>{clock(time)} / {clock(limit)}</span>
   </div>
   {error&&<p role="alert">{error}</p>}
   <small>静音对照，播放至较短视频的末尾。1 分为差，5 分为好。请结合相同的参考素材评分。</small>
   <div className="vc-scores">
    {dimensions.map(([title,help],i)=><div className="vc-line" key={title}>
     <div><strong>{title}</strong><small>{help}</small></div>
     {scores[i].map((n,j)=><label key={j}>{'AB'[j]}
      <select aria-label={'AB'[j]+' · '+title} data-testid={'video-score-'+i+'-'+j} disabled={!limit||!!result} value={n} onChange={e=>record(i,j,+e.target.value)}>
       <option value="0">待评</option>{[1,2,3,4,5].map(v=><option key={v} value={v}>{v} 分</option>)}
      </select>
     </label>)}
     {result&&<strong>{scores[i][0]===scores[i][1]?'持平':(scores[i][0]>scores[i][1]?'A +':'B +')+Math.abs(scores[i][0]-scores[i][1])}</strong>}
    </div>)}
   </div>
   <label>观察记录<textarea readOnly={!!result} maxLength={2000} rows={2} value={memo} placeholder="选填，例如第 4 秒的道具形状发生变化" onChange={e=>note(e.target.value)}/></label>
   <div className="lv-row">
    <small className="lv-fill">{result?'导出包含文件名、评分和备注，不含路径和视频。':'离开本页会清空评分。全部评分后可揭晓并导出。'}</small>
    {result?<button className="lv-primary" data-testid="video-export" onClick={download}>导出 JSON</button>:
     <button className="lv-primary" data-testid="video-reveal" disabled={!done} onClick={()=>{pause();reveal(report(pair,scores,memo))}}>锁定评分并揭晓</button>}
   </div>
   {result&&<details><summary>查看并复制评测记录</summary><pre>{JSON.stringify(result,null,2)}</pre></details>}
  </section>
 }
 return function CompareMode({children}){
  const [video,show]=useState(false),[pair,setPair]=useState(null),[error,warn]=useState('')
  const input=useRef(null)
  function open(e){
   const links=[]
   try{
    const files=choose(Array.from(e.target.files),crypto.getRandomValues(new Uint8Array(1))[0]&1)
    for(const f of files)links.push({name:f.name,url:URL.createObjectURL(f)})
    warn('');setPair(links)
   }catch(err){links.forEach(f=>URL.revokeObjectURL(f.url));warn(err.message)}
   e.target.value=''
  }
  return <div className="lv-stack">
   <div className="lv-row vc-modes" role="group" aria-label="对照方式">
    <button aria-pressed={!video} disabled={!!pair} onClick={()=>show(false)}>文字对照</button>
    <button aria-pressed={video} data-testid="video-mode" onClick={()=>show(true)}>视频盲评</button>
    {!!pair&&<small>清空样片后可切换</small>}
   </div>
   {!video?children:pair?<Trial pair={pair} reset={()=>setPair(null)}/>:<section className="lv-card lv-stack">
    <h3>并排对照两个本地视频</h3>
    <p>按住 Ctrl 选择两份样片。随机分配 A 和 B，分别评价运动、参考一致性和画面稳定性。视频留在本机。</p>
    <input type="file" multiple hidden style={{display:'none'}} data-testid="video-files" ref={input}
      accept=".mp4,.m4v,.webm,.mov,.ogv" onChange={open}/>
    <div className="lv-row"><button className="lv-primary" data-testid="video-choose" onClick={()=>input.current.click()}>选择两个视频</button><small>推荐 MP4 或 WebM</small></div>
    {error&&<p role="alert">{error}</p>}
   </section>}
  </div>
 }
}
