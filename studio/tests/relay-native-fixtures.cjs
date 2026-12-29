'use strict'
// Explicit Windows UI regression only. These are offline WinForms stand-ins, never installed clients.
// From the studio directory run node tests/relay-native-fixtures.cjs --offline-fixtures <outside-repo-evidence> [--check-focus]
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn,execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto')
const {setTimeout:delay}=require('node:timers/promises')
const {bundle}=require('../tools/relay-pack.cjs')
const fixture=String.raw`
using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Runtime.InteropServices;
class Sample : Form {
 [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 protected override bool ShowWithoutActivation {get{return true;}}
 [STAThread] public static void Main(string[] args) {
  SetThreadDpiAwarenessContext(new IntPtr(-4));
  var f=new Sample { Text=args[0],StartPosition=FormStartPosition.Manual,ShowInTaskbar=false };
  if(args[1]=="tool")f.FormBorderStyle=FormBorderStyle.FixedToolWindow;
  var work=Screen.PrimaryScreen.WorkingArea;
  bool owner=args[1]=="owner";
  int minimum=owner?work.Width/2+16:(args[1]=="oversize"?work.Width/2+60:360);
  f.MinimumSize=new Size(minimum,250);
  f.Bounds=new Rectangle(work.Left+(owner?30:150),work.Top+(owner?55:125),Math.Max(minimum+20,480),360);
  f.Controls.Add(new Label{Dock=DockStyle.Fill,TextAlign=ContentAlignment.MiddleCenter,Text="Patter · 本地离线窗口测试夹具\n仅检查窗口边界和还原，无客户端连接。"});
  var timer=new Timer{Interval=50};
  string last="";
  timer.Tick+=(sender,e)=>{
    if(File.Exists(args[2]+".stop")){f.Close();return;}
    if(GetForegroundWindow()==f.Handle&&!File.Exists(args[2]+".active")) File.WriteAllText(args[2]+".active","yes");
    var r=f.Bounds;
    string s=String.Join(",",f.Handle.ToInt64(),r.Left,r.Top,r.Right,r.Bottom,f.Visible?1:0,work.Width,work.Right);
    if(s!=last){last=s;File.WriteAllText(args[2],s);}
  };
  timer.Start();Application.Run(f);
 }
}
`
async function main(){
 assert.equal(process.platform,'win32')
 assert.equal(process.argv[2],'--offline-fixtures')
 assert.ok(process.argv[3],'Specify a disposable test destination outside Git')
 const base=path.resolve('build/native-hud'),out=path.resolve(process.argv[3])
 for(const dir of [base,out]){
  fs.mkdirSync(dir,{recursive:true})
  assert.equal(fs.realpathSync.native(dir),dir)
 }
 const dir=fs.mkdtempSync(path.join(base,'fixtures-')),root=fs.mkdtempSync(path.join(out,'geometry-'))
 process.env.TMP=process.env.TEMP=dir
 const pins=bundle(dir)
 const report={fixtureOnly:true,officialClientsLaunched:false,network:false,relayHash:pins['RelayHost.exe'],cases:[]}
 const cmd=path.join(dir,'relay/RelayHost.exe')
 function invoke(input){
  const response=JSON.parse(execFileSync(cmd,[],{cwd:dir,input:JSON.stringify({...input,root}),windowsHide:true,encoding:'utf8',timeout:20000}))
  if(!response.ok)throw Error(response.error)
  return response.data
 }
 const {revision}=invoke({action:'init'})
 const source=path.join(dir,'Fixture.cs'),exe=path.join(dir,'OfflineFixture.exe')
 fs.writeFileSync(source,fixture)
 const fw=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319')
 execFileSync(path.join(fw,'csc.exe'),['/nologo','/platform:x64','/codepage:65001','/target:winexe','/out:'+exe,'/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll',source],{windowsHide:true,stdio:'inherit'})
 const children=[]
 async function start(relative,role){
  const file=path.join(dir,relative)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.copyFileSync(exe,file,fs.constants.COPYFILE_EXCL)
  const state=path.join(dir,randomUUID()),caption='Patter · 离线回归夹具 '+randomUUID()
  const child=spawn(file,[caption,role,state],{cwd:dir,stdio:'ignore'})
  const stop=async()=>{
   fs.writeFileSync(state+'.stop','')
   for(let n=0;n<30&&child.exitCode===null;n++)await delay(50)
   if(child.exitCode===null)child.kill()
  }
  children.push({child,stop,file})
  for(let n=0;n<100&&!fs.existsSync(state);n++)await delay(50)
  function read(){
   const [hwnd,left,top,right,bottom,visible,width,edge]=fs.readFileSync(state,'utf8').split(',').map(Number)
   assert.ok(hwnd&&width>=1100)
   return {hwnd,bounds:[left,top,right,bottom],visible,width,edge}
  }
  return {read,caption,stop,activated:()=>fs.existsSync(state+'.active')}
 }
 try{
  const owner=await start('owner/Fixture.exe','owner')
  for(const [agent,file,role] of [['Antigravity','Antigravity/Antigravity.exe','normal'],['Claude Code','Claude/app-1/Claude.exe','normal'],['Codex','WindowsApps/OpenAI.Codex_fixture/Codex.exe','normal'],
     ['Claude Code','AnthropicClaude/app/Claude.exe','normal'],['Claude Code','Claude/app-2/Claude.exe','oversize'],
     ['Claude Code','AnthropicClaude/palette/Claude.exe','tool']]){
   const sample=await start(file,role)
   const get=()=>[owner.read(),sample.read()].map(({bounds,visible})=>({bounds,visible}))
   const before=get()
   const args={agent,revision,client:sample.read().hwnd,caption:sample.caption,owner:owner.read().hwnd,minWidth:Math.floor(owner.read().width/2)}
   const matched=invoke({action:'windows',revision,agent}).windows.some(w=>w.client===args.client&&w.caption===args.caption)
   assert.equal(matched,role!=='tool')
   const row={fixturePath:file,role,before,matched}
   report.cases.push(row)
   assert.throws(()=>invoke({...args,caption:sample.caption+' stale',action:'focus'}),/窗口已变化/)
   if(role==='tool'){
    assert.throws(()=>invoke({...args,action:'dock'}),/窗口已变化/)
    row.rejected=true
   }else if(role==='oversize'){
    assert.throws(()=>invoke({...args,action:'dock'}),/无法在当前屏幕内并排/)
    row.rejected=true
   }else{
    if(process.argv.includes('--check-focus')){
     // Never force foreground activation if Windows rejects the normal request.
     const already=sample.activated()
     try {
      invoke({...args,action:'focus'})
      for(let i=0;i<12&&!sample.activated();i++)await delay(50)
      row.focus=already?'already active':sample.activated()?'observed':'not observed'
     } catch(e) {
      if(!/系统未切换窗口/.test(e.message))throw e
      row.focus='not permitted'
     }
    }
    const {placement}=invoke({...args,action:'dock'})
    await delay(180)
    row.dock=get()
    assert.equal(row.dock[0].bounds[2],row.dock[1].bounds[0])
    assert.equal(row.dock[1].bounds[2],owner.read().edge)
    assert.ok(row.dock.every(w=>w.visible))
    invoke({...args,action:'restore',placement})
   }
   await delay(180)
   row.restored=get()
   assert.deepEqual(row.restored,before)
   row.passed=true
   await sample.stop()
  }
  report.passed=true
 } finally {
  for(const item of children)if(item.child.exitCode===null)await item.stop()
  for(const {file,child} of children){
   if(child.exitCode!==null&&fs.realpathSync.native(file)===file&&fs.readFileSync(file).equals(fs.readFileSync(exe)))fs.unlinkSync(file)
  }
  fs.writeFileSync(path.join(root,'offline-fixtures.json'),JSON.stringify(report,null,2))
  console.log(root,JSON.stringify(report))
 }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1})
