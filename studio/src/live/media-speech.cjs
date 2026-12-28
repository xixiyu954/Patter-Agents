'use strict'
const {spawn}=require('node:child_process')
const path=require('node:path')

// The command never contains user data. Send and receive only length-limited
// JSON over pipes. No device input, temporary files or network speech API.
const script=String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
try {
 Add-Type -AssemblyName System.Speech
 $p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
 $fmt=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,16,1)
 $recognizers=@([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers())
 if($p.action -eq 'info' -or $p.action -eq 'synthesize'){
   $speaker=[System.Speech.Synthesis.SpeechSynthesizer]::new()
   $voices=@(foreach($v in $speaker.GetInstalledVoices()){
    if($v.Enabled){@{name=$v.VoiceInfo.Name;culture=$v.VoiceInfo.Culture.Name}}
   })
   if($p.action -eq 'info'){
     $out=@{voices=$voices;languages=@(foreach($r in $recognizers){$r.Culture.Name})}
   }else{
     $voice=$voices | Where-Object { $_.culture -eq $p.language } | Select-Object -First 1
     if(!$voice){exit 12}
     $speaker.SelectVoice($voice.name)
     $stream=[IO.MemoryStream]::new()
     $speaker.SetOutputToAudioStream($stream,$fmt)
     $speaker.Speak([string]$p.text)
     $speaker.SetOutputToNull()
     $out=@{pcm=[Convert]::ToBase64String($stream.ToArray())}
   }
 }elseif($p.action -eq 'transcribe'){
   $ri=$recognizers | Where-Object {$_.Culture.Name -eq $p.language} | Select-Object -First 1
   if(!$ri){exit 13}
   $recognizer=[System.Speech.Recognition.SpeechRecognitionEngine]::new($ri)
   $recognizer.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
   $stream=[IO.MemoryStream]::new([Convert]::FromBase64String($p.pcm))
   $recognizer.SetInputToAudioStream($stream,$fmt)
   $parts=@(for($i=0;$i -lt 60;$i++){
     try{$r=$recognizer.Recognize([TimeSpan]::FromSeconds(8))}
     catch [System.InvalidOperationException] {
       # System.Speech detaches an exhausted input stream after its last result.
       if($i -gt 0 -and $stream.Position -eq $stream.Length){break}
       throw
     }
     if($null -eq $r){break}
     $r.Text
   })
   $out=@{text=($parts -join ' ')}
 }
 [Console]::Write(($out|ConvertTo-Json -Depth 4 -Compress))
}catch{ exit 11 }
finally {
 if($speaker){$speaker.Dispose()}
 if($recognizer){$recognizer.Dispose()}
 if($stream){$stream.Dispose()}
}
`
function createSpeech(ctx){
 let active
 function dispose(){active?.stop()}
 function invoke(data){
  if(process.platform!=='win32')throw Error('离线语音需要安装视窗系统的语音包')
  if(active)throw Error('语音处理中，请稍候或打断')
  const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  return new Promise((resolve,reject)=>{
   const child=spawn(exe,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
    windowsHide:true,stdio:['pipe','pipe','ignore']
   })
   const op={stop:()=>fail('已停止语音处理')}
   active=op
   const timer=setTimeout(()=>fail('本机语音处理超时，请缩短内容后重试'),45000)
   function finish(){
    if(active!==op)return false
    clearTimeout(timer)
    active=null
    return true
   }
   function fail(reason){
    if(!finish())return
    child.kill()
    reject(Error(reason))
   }
   const unavailable='本机离线语音不可用，请在系统设置中安装语音包后重试'
   let raw=''
   child.stdout.setEncoding('utf8')
   child.stdout.on('data',part=>{
    raw+=part
    if(raw.length>8*1024*1024)fail('音频过长，请缩短朗读内容')
   })
   child.stdin.on('error',()=>fail(unavailable))
   child.on('error',()=>fail(unavailable))
   child.on('close',code=>{
    if(!finish())return
    if(code===12)return reject(Error('缺少这个语言的离线音色，请安装语音包'))
    if(code===13)return reject(Error('缺少这个语言的本地识别器，请安装语音包'))
    try{if(!code)return resolve(JSON.parse(raw))}catch{}
    reject(Error(unavailable))
   })
   child.stdin.end(Buffer.from(JSON.stringify(data),'utf8').toString('base64'))
  })
 }
 async function run({action,language='zh-CN',text,pcm,enabled}){
  const win=ctx.window()
  const protection=()=>!!win&&!win.isDestroyed()&&win.isContentProtected?.()===true
  if(action==='protect'){
   if(typeof enabled!=='boolean'||!win||win.isDestroyed()||!win.setContentProtection)throw Error('窗口保护暂不可用')
   win.setContentProtection(enabled)
   if(protection()!==enabled)throw Error('系统未应用窗口保护，请检查版本与权限')
   return {protected:protection()}
  }
  if(action==='state')return {protected:protection()}
  if(action==='interrupt'){dispose();return {stopped:true}}
  if(action==='info'){
   const info=await invoke({action})
   return {...info,languages:[...new Set(info.languages)],protected:protection()}
  }
  if(typeof language!=='string'||!/^[\w-]{2,24}$/.test(language))throw Error('请选择系统已安装的语言')
  if(action==='synthesize'){
   if(typeof text!=='string'||!text.trim()||text.length>300)throw Error('请输入一到三百字朗读文字')
   const out=await invoke({action,language,text})
   if(!out.pcm)throw Error('未生成音频，请尝试其他内容')
   return out
  }
  if(action==='transcribe'){
   if(typeof pcm!=='string'||pcm.length>1280000||pcm.length<8000||pcm.length%4||!/^[a-zA-Z0-9+/]+={0,2}$/.test(pcm))
    throw Error('请提供三十秒以内的有效录音')
   const bytes=Buffer.from(pcm,'base64')
   if(bytes.length%2||bytes.length>960000)throw Error('录音格式有误，请重新录制')
   const out=await invoke({action,language,pcm})
   if(!out.text?.trim())throw Error('未听清有效内容，请检查录音或切换识别语言后重试')
   return {text:out.text.trim()}
  }
  throw Error('无效的语音操作')
 }
 return {run,dispose}
}
module.exports={createSpeech}
