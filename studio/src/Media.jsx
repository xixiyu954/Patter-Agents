'use strict'
const {profileRecording,analyzePcmFrame}=require('../extensions/out/main/p621/liveSpeechVad870.js')
const preset='http://127.0.0.1:18937'
const defaultSites={ollama:'http://127.0.0.1:11434',openai:'http://127.0.0.1:8080'}
function encodePCM(samples){
 const bytes=new Uint8Array(samples.buffer,samples.byteOffset,samples.byteLength)
 let binary=''
 for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
 return btoa(binary)
}
function decodePCM(pcm){return new Int16Array(Uint8Array.from(atob(pcm),c=>c.charCodeAt(0)).buffer)}

module.exports=React=>{
 const {useState,useRef,useEffect}=React
 function Warning({error}){return error?<div className="lv-warn" data-testid="media-error" role="alert">{error}</div>:null}
 function Steps({steps}){
  return <ol style={{margin:0,maxHeight:175,overflowY:'auto'}}>{steps.map((label,i)=><li key={i}>{label}</li>)}</ol>
 }
 function Browser({call}){
  const [state,set]=useState({mode:'idle',items:[]}),[busy,lock]=useState(''),[name,rename]=useState('')
  const [error,warn]=useState(''),[preview,show]=useState(null),[remove,ask]=useState(null)
  const generation=useRef(0)
  const {mode,count,blocked,steps,message,items}=state
  const live=mode==='recording'||mode==='playing'||mode==='loading'
  useEffect(()=>{
   const id=++generation.current
   call('state').then(r=>{if(id===generation.current)set(r)}).catch(e=>warn(e.message))
   return ()=>{generation.current++;call('close').catch(()=>{})}
  },[])
  useEffect(()=>{
   if(!live&&!['record','replay'].includes(busy))return
   let gone=false,inflight=false
   const timer=setInterval(async()=>{
    if(inflight)return
    inflight=true
    try{
     const r=await call('poll')
     if(!gone)set(prev=>({...prev,...r}))
    }catch(e){if(!gone)warn(e.message)}finally{inflight=false}
   },350)
   return ()=>{gone=true;clearInterval(timer)}
  },[live,busy])
  async function act(action,params={}){
   const id=++generation.current
   warn('');lock(action)
   if(action!=='preview')show(null)
   ask(null)
   try{
    const r=await call(action,params)
    if(id!==generation.current)return
    if(action==='preview')show(r)
    else{
     set(r)
     if(['save','discard'].includes(action))rename('')
    }
   }catch(e){
    if(id===generation.current){
     warn(e.message)
     const r=await call('state').catch(()=>null)
     if(r&&id===generation.current)set(r)
    }
   }finally{if(id===generation.current)lock('')}
  }
  return <div className="lv-stack">
   <div className="lv-card lv-stack">
    <div className="lv-row"><h3 className="lv-fill">{mode==='draft'?'检查本次录制':live?'独立网页窗口':mode==='result'?'回放结果':'录制网页动作'}</h3><span className="lv-badge">离线 · 临时窗口</span></div>
    {mode==='idle'&&<>
     <p>选择可信的静态 HTML，或打开交付清单。可记录页面滚动位置，以及折叠项、勾选框、单选项与普通按钮的点击。每次最多 40 步、2 分钟。</p>
     <div className="lv-row">
      <button className="lv-primary" data-testid="media-file" disabled={!!busy} onClick={()=>act('record',{source:'file'})}>选择本地网页并录制</button>
      <button data-testid="media-board" disabled={!!busy} onClick={()=>act('record',{source:'board'})}>打开交付清单</button>
     </div>
     <small>不读取已有浏览器。网页脚本、联网、填表与下载均已关闭。只保存控件序号、类型与文件校验值，回放时需重新选择相同文件。</small>
    </>}
    {live&&<>
     <div className="lv-row"><b role="status">{mode==='recording'?'正在录制':mode==='playing'?'正在回放':'正在打开'} · {count} 步</b>
      {mode==='recording'&&<button className="lv-primary" data-testid="media-stop" onClick={()=>act('stop')}>停止并检查</button>}
      <button className="lv-danger" onClick={()=>act('close')}>{mode==='recording'?'放弃录制':'停止回放'}</button>
     </div>
     {mode==='recording'&&<progress value={count} max={40}/>}
    </>}
    {!!blocked&&<small>已忽略 {blocked} 次受限或超出上限的操作</small>}
    {mode==='draft'&&<>
     <Steps steps={steps}/>
     <div className="lv-row"><label>录制名称<input data-testid="media-name" value={name} maxLength={50} onChange={e=>rename(e.target.value)} placeholder="例如，核对交付清单"/></label>
      <button className="lv-primary" data-testid="media-save" disabled={!!busy} onClick={()=>act('save',{name})}>保存 {steps.length} 步</button>
      <button onClick={()=>act('discard')} disabled={!!busy}>丢弃</button></div>
    </>}
    {mode==='result'&&<button data-testid="media-close" onClick={()=>act('close')}>关闭结果窗口</button>}
    {message&&!error&&<span role="status">{message}</span>}
    <Warning error={error}/>
   </div>
   {preview&&<div className="lv-card lv-stack">
    <h3>确认回放「{preview.name}」</h3>
    <Steps steps={preview.steps}/>
    <p>将在新的离线窗口依次回放以上步骤。{preview.source==='file'?'请重新选择录制时的原始网页。':''}关闭窗口即可停止。</p>
    <div className="lv-row"><button className="lv-primary" data-testid="media-confirm" onClick={()=>act('replay',{id:preview.id,token:preview.token,confirm:true})}>确认本次回放</button>
    <button onClick={()=>{show(null);call('close').catch(()=>{})}}>取消</button></div>
   </div>}
   <div className="lv-row"><h3>已保存</h3><span className="lv-muted">{items.length} 条</span></div>
   {!items.length&&<p>录制并检查步骤后，可以在这里再次打开。</p>}
   <div className="lv-list">{items.map(item=><div className="lv-card lv-row" key={item.id}>
    <div className="lv-fill"><b>{item.name}</b><p>{item.source==='board'?'交付清单':'本地网页'} · {item.count} 步 · 已回放 {item.successes} 次</p></div>
    {remove===item.id?<><b>移除这条录制？</b><button className="lv-danger" data-testid="media-delete" onClick={()=>act('remove',{id:item.id,confirm:true})}>确认移除</button><button onClick={()=>ask(null)}>取消</button></>:
     <><button data-testid="media-preview" disabled={!!busy||mode!=='idle'} onClick={()=>act('preview',{id:item.id})}>预览步骤</button>
      <button data-testid="media-remove" disabled={!!busy||mode!=='idle'} onClick={()=>{show(null);ask(item.id)}}>移除</button></>}
   </div>)}</div>
  </div>
 }
 function Models({call,insert,draft,go}){
  const [settings,configure]=useState({protocol:'ollama',endpoint:defaultSites.ollama,model:''})
  const [models,list]=useState([]),[chosen,choose]=useState(''),[question,input]=useState('')
  const [answer,report]=useState(null),[busy,lock]=useState('state'),[error,warn]=useState('')
  const [message,status]=useState(''),[onBattery,battery]=useState(false)
  const active=useRef(false)
  useEffect(()=>{
   active.current=true
   run('state')
   return ()=>{active.current=false;call('cancel').catch(()=>{})}
  },[])
  function edit(protocol,endpoint){
   configure({protocol,endpoint,model:''})
   list([]);choose('');warn('');report(null);status('')
  }
  async function run(action){
   lock(action);warn('');status('')
   if(!['state','choose'].includes(action))report(null)
   if(action==='probe'){list([]);choose('')}
   try{
    const r=await call(action,action==='infer'?{...settings,prompt:question}:settings)
    if(!active.current)return
    if(action==='infer')report(r)
    else{
     configure({protocol:r.protocol,endpoint:r.endpoint,model:r.model||r.models[0]||''})
     list(r.models);choose(r.chosen?r.model:'');battery(r.onBattery)
     if(action==='probe')status('发现 '+r.models.length+' 个模型 · '+r.ms+' 毫秒')
     if(action==='choose')status('已将当前选择保存在本机')
     if(action==='forget')status('已清除保存的模型选择')
    }
   }catch(e){if(active.current)warn(e.message)}
   finally{if(active.current)lock('')}
  }
  const {protocol,endpoint,model}=settings
  return <div className="lv-stack">
   <div className="lv-card lv-stack">
    <div className="lv-row"><h3 className="lv-fill">连接本机服务</h3><span className="lv-badge">仅环回地址</span>{onBattery&&<span className="lv-muted">正在使用电池，建议选择小模型</span>}</div>
    <div className="lv-row">
     <label>服务协议<select data-testid="media-protocol" value={protocol} disabled={!!busy} onChange={e=>edit(e.target.value,defaultSites[e.target.value])}>
      <option value="ollama">Ollama</option><option value="openai">OpenAI 兼容</option>
     </select></label>
     <label style={{flexGrow:2}}>本机地址<input data-testid="media-endpoint" value={endpoint} disabled={!!busy} onChange={e=>edit(protocol,e.target.value)} maxLength={128}/></label>
     <button className="lv-primary" data-testid="media-probe" disabled={!!busy} onClick={()=>run('probe')}>{busy==='probe'?'探测中…':'探测模型'}</button>
    </div>
    <div className="lv-row">
     <button data-testid="media-preset" disabled={!!busy} onClick={()=>edit('openai',preset)}>本机验收模型</button>
     <small className="lv-fill">{endpoint===preset?'先启动随附的本机模型服务，再点击探测。':'只填入随附服务的地址。也可以使用自己启动的本地服务。'}</small>
    </div>
    {!!models.length?<div className="lv-row">
     <label>可用模型<select data-testid="media-picker" value={model} disabled={!!busy} onChange={e=>{configure({...settings,model:e.target.value});report(null);status('')}}>
      {models.map(m=><option key={m}>{m}</option>)}</select></label>
     <button data-testid="media-choose" disabled={!!busy} onClick={()=>run('choose')}>{chosen===model?'已选择':'使用此模型'}</button>
    </div>:model&&<p>上次选择了 {model}，请重新探测以确认可用性。</p>}
    <div className="lv-row">
     <span role="status" className="lv-fill lv-muted">{message||'本工具不会连接云端。请确认本机服务已禁用云端转发。'}</span>
     {(model||chosen)&&<button disabled={!!busy} onClick={()=>run('forget')}>清除选择</button>}
    </div>
    {busy==='probe'&&<button onClick={()=>call('cancel').catch(e=>warn(e.message))}>取消探测</button>}
    <Warning error={error}/>
   </div>
   <div className="lv-card lv-stack">
    <div className="lv-row"><h3 className="lv-fill">本机提问</h3>{draft&&<button disabled={!!busy} onClick={()=>input(draft.slice(0,8000))}>带入草稿</button>}</div>
    <textarea data-testid="media-prompt" rows={3} disabled={!!busy} placeholder="只会发送这段文字，最多 8000 字" aria-label="提问内容" maxLength={8000} value={question} onChange={e=>input(e.target.value)}/>
    <div className="lv-row">
     {busy==='infer'?<button className="lv-danger" onClick={()=>call('cancel').catch(e=>warn(e.message))}>停止生成</button>:<button className="lv-primary" data-testid="media-infer" disabled={!!busy||!chosen||model!==chosen} onClick={()=>run('infer')}>发送到本机模型</button>}
     <small>{busy==='infer'?'正在生成，首次加载可能较慢':chosen&&chosen===model?'使用 '+chosen:'请先探测并选择模型'}</small>
    </div>
    {answer&&<>
     <pre data-testid="media-answer">{answer.text}</pre>
     <div className="lv-row"><small className="lv-fill">{answer.model} · {(answer.ms/1000).toFixed(2)} 秒{answer.tokens!==null?' · '+answer.tokens+' 个输出 Token':''}</small>
      <button onClick={()=>go(9)}>查看用量</button><button onClick={()=>insert(answer.text)}>放入首页草稿</button>
     </div>
    </>}
    <small>工作室保存模型选择、调用次数、用量与耗时。提示词和回答只在当前页面显示，本机服务可能另有日志。</small>
   </div>
  </div>
 }
 function Wave({samples}){
  const report=React.useMemo(()=>profileRecording(samples),[samples])
  const label=report.peak<.015?'音量很低，请检查输入设备':report.clipping?'输入音量偏高，建议稍远离麦克风':report.voiceSeconds<.05?'未检测到持续语音，可回放核对':'疑似语音约 '+report.voiceSeconds.toFixed(1)+' 秒'
  return <div className="pv-sound" data-testid="media-wave">
   <div><b>录音波形</b><small>{label}</small></div>
   <svg viewBox="0 0 560 60" preserveAspectRatio="none" role="img" aria-label={'录音时长 '+(samples.length/16000).toFixed(1)+' 秒，'+label}>
    {report.bars.map((v,i)=>{
     const h=1+Math.sqrt(v)*28
     return <rect key={i} x={i*7} y={30-h} width="4" height={h*2} rx="2" fill="currentColor" opacity={v<.01?.27:.82}/>
    })}
   </svg>
   <div><small>0 秒</small><small>{(samples.length/16000).toFixed(1)} 秒</small></div>
  </div>
 }
 function Meter({level}){
  return <div className="pv-meter" data-testid="media-level"><small>输入电平</small>
   <div role="meter" aria-label="麦克风音量" aria-valuemin="0" aria-valuemax="24" aria-valuenow={level}>
    {Array.from({length:24},(_,i)=><i key={i} data-lit={i<level}/>)}
   </div>
  </div>
 }
function Speech({call,insert,draft,getReply}){
  const [level,meter]=useState(null)
  const [info,describe]=useState(null),[language,languageOf]=useState('zh-CN'),[voice,voiceOf]=useState('zh-CN')
  const [secure,protect]=useState(false),[error,warn]=useState(''),[deviceError,deviceWarn]=useState('')
  const [text,edit]=useState(''),[samples,save]=useState(null),[status,update]=useState('待录音'),[seconds,tick]=useState(0)
  const active=useRef(null),mounted=useRef(true)
  useEffect(()=>()=>{samples?.fill(0)},[samples])
  const recording=status==='正在录音',playing=['正在朗读','正在回放','正在合成','正在识别'].includes(status)
  const busy=playing||recording||status==='等待麦克风授权'||status==='正在处理录音'
  async function load(){
   deviceWarn('')
   try{
    const data=await call('info')
    if(!mounted.current)return
    describe(data);protect(data.protected)
    languageOf(data.languages.includes('zh-CN')?'zh-CN':data.languages[0]||'')
    voiceOf(data.voices.some(v=>v.culture==='zh-CN')?'zh-CN':data.voices[0]?.culture||'')
   }catch(e){deviceWarn(e.message)}
  }
  function release(){
   const op=active.current
   active.current=null
   if(!op)return
   clearTimeout(op.timeout)
   clearInterval(op.clock)
   if(op.recorder?.state==='recording')op.recorder.stop()
   op.stream?.getTracks().forEach(t=>t.stop())
   try{op.player?.stop()}catch{}
   if(op.ctx)op.ctx.close().catch(()=>{})
   if(op.pending)call('interrupt').catch(()=>{})
  }
  useEffect(()=>{
   mounted.current=true
   call('state').then(r=>protect(r.protected)).catch(e=>warn(e.message))
   load()
   const hide=()=>{
    if(document.hidden&&active.current){release();update('已停止')}
   }
   document.addEventListener('visibilitychange',hide)
   return ()=>{mounted.current=false;document.removeEventListener('visibilitychange',hide);release()}
  },[])
  function start(status){
   release()
   warn('')
   update(status)
   return active.current={}
  }
  function failed(op,reason){
   if(active.current!==op)return
   release()
   update('已停止')
   warn(reason)
  }
  async function record(){
   const op=start('等待麦克风授权')
   try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false})
    if(active.current!==op||document.hidden){
     stream.getTracks().forEach(t=>t.stop())
     if(active.current===op)failed(op,'窗口已隐藏，请返回后重新开始录音')
     return
    }
    op.stream=stream
    const rec=op.recorder=new MediaRecorder(stream)
    const parts=[]
    rec.ondataavailable=e=>{if(e.data.size)parts.push(e.data)}
    rec.onerror=()=>failed(op,'录音中断，请检查麦克风连接')
    rec.onstop=async()=>{
     if(active.current!==op)return
     clearTimeout(op.timeout);clearInterval(op.clock)
     stream.getTracks().forEach(t=>t.stop())
     update('正在处理录音')
     try{
      const decoder=new OfflineAudioContext(1,1,16000)
      const data=await decoder.decodeAudioData(await new Blob(parts,{type:rec.mimeType}).arrayBuffer())
      if(active.current!==op)return
      const pcm=Int16Array.from(data.getChannelData(0).subarray(0,480000),v=>Math.min(32767,Math.max(-32768,Math.round(v*32768))))
      if(pcm.length<4000)throw Error()
      save(pcm)
      release();update('录音已就绪')
     }catch{failed(op,'录音太短或无法读取，请重新录制')}
    }
    for(const track of stream.getAudioTracks())track.onended=()=>failed(op,'麦克风已断开，请重新连接')
    meter(null)
    try{
     op.ctx=new AudioContext()
     const tap=op.ctx.createMediaStreamSource(stream),analyser=op.ctx.createAnalyser()
     analyser.fftSize=1024
     tap.connect(analyser)
     op.tap=tap;op.analyser=analyser;op.frame=new Float32Array(analyser.fftSize)
     op.ctx.resume().catch(()=>{})
    }catch{/* The level meter is optional. Keep recording when it is unavailable. */}
    rec.start()
    tick(0);update('正在录音')
    const began=Date.now()
    op.clock=setInterval(()=>{
     if(active.current!==op)return
     tick(Math.min(30,(Date.now()-began)/1000))
     if(op.analyser){
      op.analyser.getFloatTimeDomainData(op.frame)
      const {rms}=analyzePcmFrame(op.frame)
      meter(Math.round(Math.min(1,Math.sqrt(rms)*1.8)*24))
     }
    },150)
    op.timeout=setTimeout(()=>finish(op),30000)
   }catch(e){
    failed(op,e.name==='NotAllowedError'?'麦克风权限被拒绝。可以重试授权，或直接输入文字。':
     e.name==='NotFoundError'?'未找到麦克风设备。请连接麦克风，或直接输入文字。':'无法使用麦克风，请检查设备、权限与占用情况')
   }
  }
  function finish(op){
   if(active.current!==op||op?.recorder?.state!=='recording')return
   clearTimeout(op.timeout);clearInterval(op.clock)
   op.recorder.stop()
   op.stream.getTracks().forEach(t=>t.stop())
   update('正在处理录音')
  }
  async function play(speak){
   const op=start(speak?'正在合成':'正在回放')
   try{
    op.ctx=new AudioContext()
    await op.ctx.resume()
    if(active.current!==op)return
    let pcm=samples
    if(speak){
     op.pending=true
     const out=await call('synthesize',{text,language:voice})
     op.pending=false
     if(active.current!==op)return
     pcm=decodePCM(out.pcm)
    }
    const content=op.ctx.createBuffer(1,pcm.length,16000)
    content.copyToChannel(Float32Array.from(pcm,value=>value/32768),0)
    const player=op.player=op.ctx.createBufferSource()
    player.buffer=content
    player.connect(op.ctx.destination)
    player.onended=()=>{
     if(active.current!==op)return
     release();update(speak?'朗读完成':'回放完成')
    }
    player.start()
    update(speak?'正在朗读':'正在回放')
   }catch(e){failed(op,op.pending?e.message:'无法播放声音，请检查输出设备后重试')}
  }
  async function transcribe(){
   const op=start('正在识别')
   op.pending=true
   try{
    const out=await call('transcribe',{language,pcm:encodePCM(samples)})
    op.pending=false
    if(active.current!==op)return
    edit(prev=>prev?prev+'\n'+out.text:out.text)
    release();update('识别完成，请检查文字')
   }catch(e){failed(op,e.message)}
  }
  async function toggle(){
   try{protect((await call('protect',{enabled:!secure})).protected)}
   catch(e){warn(e.message)}
  }
  function bring(value){if(typeof value==='string'&&value.trim())edit(value);else warn('暂无可带入的内容')}
  return <div className="lv-stack">
   <div className="lv-card lv-stack">
    <div className="lv-row"><h3 className="lv-fill">本机听写</h3><span role="status" className="lv-badge">{status}</span>
     {playing&&<button data-testid="media-interrupt" className="lv-danger" onClick={()=>{release();update('已打断')}}>立即打断</button>}
    </div>
    <p>每次录音最长 30 秒，确认授权后才会开启麦克风。录音保留在本页内存，离开时清除。</p>
    {recording&&level!==null&&<Meter level={level}/>}
    {samples&&<Wave samples={samples}/>}
    <div className="lv-row">
     {recording?<><button data-testid="media-finish" className="lv-primary" onClick={()=>finish(active.current)}>停止录音</button><b>{seconds.toFixed(1)} 秒</b></>:
      <button data-testid="media-record" className="lv-primary" disabled={busy||!!samples} onClick={record}>开始录音</button>}
     {samples&&<>
      <span className="lv-muted">{(samples.length/16000).toFixed(1)} 秒</span>
      <button data-testid="media-play" disabled={busy} onClick={()=>play(false)}>回放</button>
      <button data-testid="media-erase" className="lv-danger" disabled={busy} onClick={()=>{samples.fill(0);save(null);update('待录音');warn('')}}>清除录音</button>
     </>}
     {!!info?.languages.length&&<select value={language} disabled={busy} aria-label="识别语言" onChange={e=>languageOf(e.target.value)}>
      {info.languages.map(lang=><option key={lang} value={lang}>识别 · {lang}</option>)}
     </select>}
     {samples&&<button data-testid="media-transcribe" disabled={busy||!info?.languages.length} onClick={transcribe}>转为文字</button>}
    </div>
    {recording&&<progress value={seconds} max={30}/>}
    <Warning error={error}/>
    {!info&&!deviceError&&<p>正在读取本机离线语音包…</p>}
    {(deviceError||info&&(!info.languages.length||!info.voices.length))&&<div className="lv-row">
     <span className="lv-fill lv-warn">{deviceError||'缺少'+(!info.languages.length?'本机识别器':'朗读音色')+'，请到系统设置安装语音包。仍可录音回放和手动输入。'}</span>
     <button disabled={busy} onClick={load}>重新检查</button>
    </div>}
   </div>
   <div className="lv-card lv-stack">
    <div className="lv-row"><h3 className="lv-fill">文字与朗读</h3>
     {draft&&<button disabled={busy} onClick={()=>bring(draft)}>带入草稿</button>}
     {getReply&&<button disabled={busy} onClick={()=>bring(getReply())}>带入最近回复</button>}
    </div>
    <textarea data-testid="media-text" value={text} rows={4} aria-label="朗读与识别文字" placeholder="输入文字或先将录音转为文字。识别内容会追加到这里。" onChange={e=>edit(e.target.value)}/>
    <div className="lv-row">
     {!!info?.voices.length&&<select aria-label="朗读语言" value={voice} disabled={busy} onChange={e=>voiceOf(e.target.value)}>
      {[...new Set(info.voices.map(v=>v.culture))].map(lang=><option value={lang} key={lang}>朗读 · {lang}</option>)}
     </select>}
     <button data-testid="media-say" disabled={busy||!info?.voices.length||!text.trim()||text.length>300} onClick={()=>play(true)}>离线朗读</button>
     <button className="lv-primary" disabled={!text.trim()||busy} onClick={()=>insert(text)}>放入首页草稿</button>
    </div>
    {text.length>300&&<small>每次最多朗读 300 字。可以截取一段再播放，完整文字仍能送回草稿。</small>}
   </div>
   <div className="lv-row lv-card">
    <div className="lv-fill"><b>屏幕隐私</b><p>此工具不截屏。开启后，Windows 将尝试阻止其他程序捕获工作室主窗口，直到手动关闭保护或退出程序。部分录屏方式可能不受限制。</p></div>
    <button data-testid="media-protect" aria-pressed={secure} onClick={toggle}>{secure?'关闭窗口保护':'开启窗口保护'}</button>
   </div>
  </div>
 }
 return function Media(props){
  if(props.round===7)return <Browser {...props}/>
  if(props.round===10)return <Speech {...props}/>
  return <Models {...props}/>
 }
}
