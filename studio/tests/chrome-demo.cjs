'use strict'
// node tests/chrome-demo.cjs [portable-or-preview-folder] [before|after] [output]
// Only PrintWindow from the verified process and HWND. There is deliberately
// no desktop capture, even when the application is covered by another window.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {_electron}=require('playwright')
const asar=require('@electron/asar')
const tokens=require('../src/tokens.json')
const [root='build/Patter-Preview',label='after',output='../../evidence']=process.argv.slice(2)
const source=path.resolve(root),out=path.resolve(output),build=path.resolve('build')
assert.match(label,/^[a-zA-Z0-9.-]+$/)
assert.equal(process.platform,'win32')
fs.mkdirSync(build,{recursive:true})
fs.mkdirSync(out,{recursive:true})
const temp=fs.mkdtempSync(path.join(build,'chrome-')),dir=path.join(temp,'bin')
const shots=[],errors=[]
const script=String.raw`
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public class PatterWindow {
 [StructLayout(LayoutKind.Sequential)] struct Box { public int L,T,R,B; }
 [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out Box rect);
 [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd,out Box rect);
 [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd,ref Point pt);
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
 [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hwnd, IntPtr dc, uint options);
 [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr hwnd,uint message,IntPtr wp,IntPtr lp,uint flags,uint timeout,out IntPtr result);
 static int Send(IntPtr hwnd,uint msg,int wp,int x,int y) {
    IntPtr result;
    if(SendMessageTimeout(hwnd,msg,(IntPtr)wp,(IntPtr)((x&65535)|(y<<16)),2,1800,out result)==IntPtr.Zero)
      throw new Exception("Window message timed out");
    return result.ToInt32();
 }
 public static string[] Capture(long handle,uint pid,int width,string file) {
    SetThreadDpiAwarenessContext((IntPtr)(-4));
    IntPtr hwnd=(IntPtr)handle;
    uint actual;
    Box bounds,client;
    Point origin=new Point(0,0);
    if(hwnd==IntPtr.Zero || GetWindowThreadProcessId(hwnd,out actual)==0 || actual!=pid ||
       !GetWindowRect(hwnd,out bounds) || !GetClientRect(hwnd,out client) || !ClientToScreen(hwnd,ref origin))
       throw new Exception("Missing isolated app window");
    double scale=(double)client.R/width;
    int y=(int)(scale*22);
    int dragX=-1;
    for(int x=width/2;x<width-164;x+=16)
     if(Send(hwnd,0x84,0,origin.X+(int)(x*scale),origin.Y+y)==2){dragX=x;break;}
    if(file=="dblclick"){
      if(dragX<0)throw new Exception("No HTCAPTION in toolbar");
      // Exercise the OS non-client double-click path, never global input.
      Send(hwnd,0xA3,2,origin.X+(int)(dragX*scale),origin.Y+y);
      return new string[]{dragX.ToString()};
    }
    int w=client.R,h=(int)Math.Ceiling(scale*72);
    using(Bitmap bitmap=new Bitmap(bounds.R-bounds.L,bounds.B-bounds.T,PixelFormat.Format32bppRgb)){
      using(Graphics g=Graphics.FromImage(bitmap)){
        IntPtr dc=g.GetHdc();
        try{if(!PrintWindow(hwnd,dc,2))throw new Exception("PrintWindow failed");}
        finally{g.ReleaseHdc(dc);}
      }
      using(Bitmap title=bitmap.Clone(new Rectangle(origin.X-bounds.L,origin.Y-bounds.T,w,h),PixelFormat.Format32bppRgb)){
        string[] result=new string[9];
        result[0]=dragX.ToString();
        result[1]=w.ToString();
        result[2]=h.ToString();
        result[3]="#"+(title.GetPixel(w-(int)(scale*153),y).ToArgb()&0xffffff).ToString("x6");
        result[4]="#"+(title.GetPixel(w-(int)(scale*12),y).ToArgb()&0xffffff).ToString("x6");
        for(int i=0;i<3;i++){
           int x=w-(int)((23+46*i)*scale);
           result[5+i]=Send(hwnd,0x84,0,origin.X+x,origin.Y+y).ToString();
        }
        int ink=0;
        for(int x=w-(int)(138*scale);x<w-(int)(5*scale);x++)
         for(int t=(int)(10*scale);t<(int)(36*scale);t++)
          if(Math.Abs(title.GetPixel(x,t).GetBrightness()-title.GetPixel(w-(int)(scale*12),y).GetBrightness())>.2)ink++;
        result[8]=ink.ToString();
        title.Save(file,ImageFormat.Png);
        return result;
      }
    }
 }
}
'@
[PatterWindow]::Capture([long]$env:PT_HANDLE,[uint32]$env:PT_PROCESS,[int]$env:PT_WIDTH,$env:PT_FILE)
`
function native(target,width,file){
 const cmd=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const stdout=execFileSync(cmd,['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
  windowsHide:true,encoding:'utf8',timeout:15000,env:{...process.env,PT_HANDLE:target.handle,PT_PROCESS:String(target.pid),PT_WIDTH:String(width),PT_FILE:file}
 })
 return stdout.trim().split(/\r?\n/)
}
async function launch(executablePath,restart=false){
 const home=path.join(temp,'home')
 fs.mkdirSync(home,{recursive:true})
 const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(path|pathext|systemroot|windir|comspec|programfiles.*|programdata|temp|tmp|number_of_processors|systemdrive|processor_architecture)$/i.test(key)))
 Object.assign(env,{USERPROFILE:home,HOME:home,APPDATA:home,LOCALAPPDATA:home,XDG_CONFIG_HOME:home})
 const app=await _electron.launch({executablePath,env,timeout:60000})
 try{
  const page=await app.firstWindow({timeout:50000})
  page.setDefaultTimeout(12000)
  page.on('pageerror',e=>errors.push(String(e)))
  const target=await app.evaluate(({app,BrowserWindow,ipcMain})=>{
    for(const k of ['chat:send','ecosystem:fleetLaunch'])ipcMain._invokeHandlers.set('patter:'+k,()=>{throw Error('test forbids dispatch')})
    const b=BrowserWindow.getAllWindows()[0]
    return {profile:app.getPath('userData'),exe:process.execPath,version:app.getVersion(),pid:process.pid,handle:b.getNativeWindowHandle().readBigUInt64LE().toString()}
  })
  assert.equal(target.profile,path.join(dir,'Preview-Data'))
  assert.equal(target.exe.toLowerCase(),executablePath.toLowerCase())
  // Playwright's launcher PID can be the Windows wrapper, not Electron.
  const image=execFileSync('powershell.exe',['-NoProfile','-Command','(Get-Process -Id '+target.pid+').Path'],{encoding:'utf8',windowsHide:true}).trim()
  assert.equal(image.toLowerCase(),executablePath.toLowerCase())
  await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:60000})
  await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.unmaximize();w.setContentSize(1440,900);w.show();w.focus()})
  await page.locator('[data-catalog-scan=ready]').first().waitFor({state:'attached',timeout:90000})
  const go=id=>page.getByTestId(id).click()
  const snap=async (name,skin,maximized=false)=>{
    await page.locator('[data-studio-skin='+skin+']').first().waitFor()
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForTimeout(450)
    const state=await app.evaluate(({BrowserWindow})=>{
     const w=BrowserWindow.getAllWindows()[0]
     return {maximized:w.isMaximized(),bg:w.getBackgroundColor().toLowerCase(),resizable:w.isResizable(),maximizable:w.isMaximizable()}
    })
    const {size,overlay}=await page.evaluate(()=>({size:[innerWidth,innerHeight],overlay:navigator.windowControlsOverlay?.getTitlebarAreaRect().toJSON()}))
    assert.equal(state.maximized,maximized)
    if(!maximized)assert.deepEqual(size,[1440,900])
    const file=label+'-chrome-'+name+'.png'
    const [dragX,w,h,adjacent,controls,close,max,min,ink]=native(target,size[0],path.join(out,file))
    const item={file,skin,...state,size,overlay,dragX:+dragX,pixels:[+w,+h],adjacent,controls,hits:[+close,+max,+min],ink:+ink}
    shots.push(item)
    console.log(file,JSON.stringify(item))
    assert.ok(item.ink>5,'No system glyphs in PrintWindow output, refusing a blank capture')
  }
  const dblclick=async()=>{
   native(target,await page.evaluate(()=>innerWidth),'dblclick')
   await page.waitForTimeout(480)
  }
  if(restart){await snap('restart','night');return}
  await snap('day','day')
  await go('studio-theme');await snap('night','night')
  await dblclick();await snap('maximized','night',true)
  await dblclick();await snap('restored','night')
  await go('studio-classic');await page.locator('.br-composer').waitFor()
  await snap('cockpit-night','night')
  await go('br-theme');await snap('cockpit-day','day')
  await go('studio-return');await go('studio-cabin');await page.getByTestId('tx-search').waitFor()
  await snap('cabin-day','day')
  await go('tx-theme');await snap('cabin-night','night')
  await go('studio-home');await go('studio-help');await page.getByTestId('sheet-help').waitFor()
  await page.keyboard.press('Escape');await page.getByTestId('sheet-help').waitFor({state:'hidden'})
  await snap('back','night')
  return target.version
 }finally{
  await app.evaluate(({app})=>app.quit()).catch(()=>{})
  await app.close().catch(()=>{})
 }
}
async function run(){
 const archived=fs.existsSync(path.join(source,'resources','app.asar'))
 const meta=JSON.parse(archived?asar.extractFile(path.join(source,'resources','app.asar'),'package.json'):fs.readFileSync(path.join(source,'resources','app','package.json')))
 assert.equal(meta.patterPreview,true,'Only preview profiles may be tested')
 fs.cpSync(source,dir,{recursive:true,filter:f=>!/^Preview-Data$/i.test(path.basename(f))})
 const executablePath=path.join(dir,archived?'Patter-Studio.exe':'Patter-Preview.exe')
 const version=await launch(executablePath)
 await launch(executablePath,true)
 fs.writeFileSync(path.join(out,label+'-chrome.json'),JSON.stringify({version,method:'PrintWindow(PW_RENDERFULLCONTENT) + WM_NCHITTEST + WM_NCLBUTTONDBLCLK',shots,errors},null,2))
 assert.deepEqual(errors,[])
 if(version.startsWith('9.3.'))for(const s of shots){
   assert.ok(s.dragX>=0&&s.resizable&&s.maximizable,s.file)
   assert.deepEqual(s.hits,[20,9,8],s.file+" native window buttons")
   assert.equal(s.bg,tokens[s.skin].surface,s.file)
   // The translucent bar follows the photograph. Compare luminance contrast and tonal continuity.
   const rgb=color=>color.slice(1).match(/../g).map(n=>parseInt(n,16))
   const delta=Math.max(...rgb(s.controls).map((n,i)=>Math.abs(n-rgb(s.adjacent)[i])))
   const luminance=color=>rgb(color).reduce((sum,x,i)=>sum+[.2126,.7152,.0722][i]*(x<=10?x/3294.6:((x/255+.055)/1.055)**2.4),0)
   const ink=luminance(tokens[s.skin].ink),background=luminance(s.controls)
   assert.ok(delta<40,s.file+' adjacent drift '+delta)
   assert.ok((Math.max(ink,background)+.05)/(Math.min(ink,background)+.05)>4.5,s.file+' low contrast')
 }
}
run().catch(e=>{console.error(e.message,e.stack?.split('\n').slice(-3));process.exitCode=1}).finally(()=>{
 if(path.dirname(temp)===build&&path.basename(temp).startsWith('chrome-'))fs.rmSync(temp,{recursive:true,force:true,maxRetries:5})
})
