'use strict'
// The renderer owns the studio preference. Only the native first paint needs
// a mirror in the existing profile DB. Keep the legacy "theme" key independent.
const fs=require('node:fs'),path=require('node:path')
const tokens=require('./tokens.json')
function palette(skin){
 const {surface,ink,muted}=tokens[skin]
 return {bg:surface,muted,overlay:{color:'#00000000',symbolColor:ink,height:parseInt(tokens.common.toolbar)}}
}
function patchMain(source,once){
 const hook=(a,b)=>{source=once(source,a,b)}
 // Electron does not await a promise returned by before-quit. An explicit
 // quit must be claimed before the tray close handler runs. Keep the agent
 // drain path intact and only re-enter quit after the idle DB close.
 const drained='if (stage4QuitState === "drained") return;'
 hook(drained,drained+'\n\tif (quitCleanupStarted && stage4QuitState === "idle") { event?.preventDefault?.(); return; }')
 const idle='if (stage4Active.length === 0 && stage5Active.length === 0 && stage67Active.length === 0) {'
 hook(idle,idle+`
            const finishHere = desktopLifecycle?.getQuitReason() !== "update-install";
            if (finishHere) {
                event?.preventDefault?.();
                if (desktopLifecycle?.getQuitReason() === "none") desktopLifecycle.setQuitReason("system-shutdown");
            }`)
 const complete='\t\t\tstage4QuitState = "drained";\n\t\t\treturn;'
 hook(complete,'\t\t\tstage4QuitState = "drained";\n\t\t\tif (finishHere) electron.app.quit();\n\t\t\treturn;')
 const colors={day:palette('day'),night:palette('night')}
 const theme='function applyWindowTheme(theme) {'
 const {span}=require('./unified-shell.cjs')
 source=span(source,theme,'async function buildBootstrap(','const studioPalette = '+JSON.stringify(colors)+';\n'+String.raw`
let studioSkin, savedStudioSkin;
function readStudioSkin() {
    savedStudioSkin = db.getSetting("studio.chrome", "day") === "night" ? "night" : "day";
    return savedStudioSkin;
}
function setStudioChrome(skin) {
    if (skin !== "day" && skin !== "night") return false;
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    studioSkin = skin;
    const {bg, overlay} = studioPalette[skin];
    mainWindow.setBackgroundColor(bg);
    mainWindow.setTitleBarOverlay(overlay);
    if (savedStudioSkin !== skin) {
        db.setSetting("studio.chrome", skin);
        savedStudioSkin = skin;
    }
    return true;
}
`)
 hook('\t\tapplyWindowTheme(theme);','')
 source=span(source,'// Stage 5/6+7 route-d renderer:','var addSiteSchema =','function studioRendererEntryPath() {\n    return (0, node_path.join)(__dirname, "../renderer-v55/index.html");\n}\n')
 source=source.replaceAll('stage5RendererEntryPath()', 'studioRendererEntryPath()')
 // Chromium's page visibility can remain 'visible' for a minimized window on
 // Windows (also under focus emulation). Send only a boolean, with no renderer
 // permission to manipulate the window. Re-publish on reload and restore.
 const life='for (const [eventName, visible] of [["show", true], ["restore", true], ["hide", false], ["minimize", false]]) {'
 hook(life,`
    {
        const win=mainWindow;
        const signal=() => {
            if(win.isDestroyed() || win.webContents.isDestroyed())return;
            const live=win.isVisible() && !win.isMinimized() && win.isFocused();
            win.webContents.send("patter:studio:visibility",live);
        };
        for(const name of ["focus","blur","minimize","hide","show","restore"])win.on(name,signal);
        win.webContents.on("did-finish-load",signal);
    }
    `+life)
 const boot='handleIpc(IPC_CHANNELS.BOOTSTRAP, () => buildBootstrap());'
 hook(boot,`handleIpc("patter:studio:chrome", (event, skin) => {
        assertTrustedSender(event, p621SenderDeps, "patter:studio:chrome");
        return setStudioChrome(skin);
    });
    `+boot)
 hook('const initialTheme = db.getTheme();\n\tconst isDark = initialTheme === "dark";',
      'studioSkin = readStudioSkin();\n\tconst startupSkin = studioPalette[studioSkin];')
 hook(`backgroundColor: isDark ? "#0E191B" : initialTheme === "paper" ? "#F6F1E7" : "#F5F8F7",
		titleBarStyle: "hidden",
		titleBarOverlay: {
			color: isDark ? "#0B1517" : initialTheme === "paper" ? "#EFE8DB" : "#EDF3F1",
			symbolColor: isDark ? "#BDCECB" : initialTheme === "paper" ? "#514C42" : "#405551",
			height: 40
		},`,`backgroundColor: startupSkin.bg,
		titleBarStyle: "hidden",
		titleBarOverlay: startupSkin.overlay,`)
 // Only the non-interactive early boot document is a data URL. No IPC there.
 const loading=source.match(/const loadingHtml = "<!doctype html>[\s\S]*?<\/body><\/html>";/)[0]
 hook(loading,'const loadingHtml = `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>Patter · 淅语</title>'+
  '<body style="margin:0;display:grid;place-content:center;height:100vh;text-align:center;gap:8px;'+
  'background:${startupSkin.bg};color:${startupSkin.overlay.symbolColor};font:14px Segoe UI,Microsoft YaHei UI,sans-serif">'+
  '<div style="position:fixed;inset:0 0 auto;height:${startupSkin.overlay.height}px;-webkit-app-region:drag"></div>'+
  '<strong style="font-size:18px">Patter 淅语</strong><span role="status" style="color:${startupSkin.muted}">正在打开工作室…</span></body></html>`;')
 return source
}
function patchPreload(source,once){
 const anchor='electron.contextBridge.exposeInMainWorld("patter", {'
 return once(source,anchor,`electron.ipcRenderer.on("patter:studio:visibility", (_event, active) => {
    const root=document.documentElement;
    if(root && typeof active==="boolean")root.dataset.studioWindow=active?"visible":"idle";
});
`+anchor+'\n\tstudioChrome: (skin) => electron.ipcRenderer.invoke("patter:studio:chrome", skin),')
}
function patchRenderer(source,once){
 const anchor='const studioSurface=!bridgeRoute;'
 return once(source,anchor,anchor+`
        const nativeSkin = studioNight ? "night" : "day";
        React.useLayoutEffect(() => {
            window.patter.studioChrome(nativeSkin).catch(() => console.warn("窗口外观未能同步"));
        }, [nativeSkin]);`)
}
function install(stage,once){
 for(const [file,patch] of [['main/index.js',patchMain],['preload/index.js',patchPreload],['renderer-v55/assets/extension-v55.js',patchRenderer]]){
  const dest=path.join(stage,'out',file)
  fs.writeFileSync(dest,patch(fs.readFileSync(dest,'utf8'),once))
 }
}
module.exports={install,patchMain,patchPreload,patchRenderer}
