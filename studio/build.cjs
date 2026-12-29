'use strict'
const fs = require('node:fs')
const path = require('node:path')
const asar = require('@electron/asar')
const assert = require('node:assert/strict')
const hash = '99ec7815b9ebc3d04f7665c961697a1b004d4e13cf6bcdc4d5b226418d678a8e'
const portable = process.argv.includes('--portable')
const formal = process.argv.includes('--formal')
if(formal)throw Error('This local evaluation build cannot be packaged for in-place updates')
const slot=process.env.PATTER_PORTABLE_SLOT||'portable'
assert.match(slot,/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/)
const executable=portable?'Patter-Studio.exe':'Patter-Preview.exe'

const archive = 'base/app.asar'
function once(text, needle, replacement){
 const at=text.indexOf(needle)
 assert.ok(at>=0 && text.lastIndexOf(needle)===at,'Missing or ambiguous hook '+needle)
 return text.slice(0,at)+replacement+text.slice(at+needle.length)
}
async function build(){
 await require('./src/baseline.cjs')(archive,hash)
 assert.equal(require('electron/package.json').version,'45.8.2')
 fs.mkdirSync('build',{recursive:true})
 const root=portable?await require('./tools/portable-build.cjs').packagePortable('build',slot,assemble):'build/Patter-Preview'
 if(!portable)await assemble(root,root+'/resources/app')
 console.log(portable?'Portable:':'Preview:',path.resolve(root,executable))
}
async function assemble(root,stage){
 const resources=root+'/resources'
 const runtime=path.dirname(require('electron'))
 const exe=path.join(root,executable)
 if(!fs.existsSync(exe)){
   fs.cpSync(runtime,root,{recursive:true,filter:f=>{
    if(['default_app.asar','Preview-Data','electron.exe'].includes(path.basename(f)))return false
    if(portable)assert.ok(!fs.lstatSync(f).isSymbolicLink(),'Unexpected redirected runtime file: '+f)
    return true
   }})
   if(!portable)fs.copyFileSync(require('electron'),exe,fs.constants.COPYFILE_EXCL)
 }
 if(portable)assert.ok(!fs.existsSync(resources+'/app'),'unexpected unpacked app')
 if(!fs.existsSync('build/pristine/package.json')){
  if(portable)fs.mkdirSync('build/pristine')
  asar.extractAll(archive,'build/pristine')
 }
 if(portable)asar.extractAll(archive,stage)
 else fs.cpSync('build/pristine',stage,{recursive:true})
 const meta=JSON.parse(fs.readFileSync(stage+'/package.json','utf8'))
 assert.equal(meta.version,'6.2.1-beta.2')
 fs.writeFileSync(stage+'/package.json',JSON.stringify({...meta,name:'patter-studio',productName:'Patter 淅语',version:require('./package.json').version,description:'Patter 淅语 · 创作工作室与智能体舰队',patterPreview:true}))
 for (const folder of ['brand','licenses','builtin-skills'])fs.cpSync(stage+'/resources/'+folder,resources+'/'+folder,{recursive:true})
 const renderer=stage+'/out/renderer-v55'
 const index=renderer+'/index.html'
 fs.writeFileSync(index,once(fs.readFileSync(index,'utf8').replace(/^ *<link rel="preload"[^>]*ma-shan-zheng-[^>]*>\r?\n/gm,''),'</head>','<link rel="modulepreload" crossorigin href="./assets/extension-v55.js">\n  '+'<link rel="stylesheet" href="./assets/home.css">\n  </head>'))
 fs.writeFileSync(index,once(fs.readFileSync(index,'utf8'),"img-src 'self' data:","img-src 'self' data:; media-src 'self' blob:"))
 const palette=require('./src/tokens.json')
 const theme=Object.entries({day:palette.day,night:palette.night}).map(([key,set])=>{
  const props=Object.entries({...palette.common,...set}).map(([id,v])=>'--'+id+':'+v).join(';')
  return '.p6-shell[data-studio=active][data-studio-skin='+key+'],.p6-shell[data-studio=active] :is(.br,.ps).'+key+'{'+props+'}'
 }).join('\n')
  fs.writeFileSync(renderer+'/assets/home.css',theme+'\n'+['workbench-base','studio-base','studio','desk','live','bridge','fleet','preferences','surfaces','board','catalog','treasury','operations','polish','hub','apple','cabin','starters','workspace','desktop','manuscript','inspector','routing','brands','applications','qyin/glass','material','handoff','video-compare','parallel','appearance','channel-status','composer','attachments','tidal','weather','alma-branch','alma-artifacts','pocket','workspace-r2','connections','cockpit-accounts','access','agent-hud','workbench','shoreline','planning','upgrade942','usage24','sync942','jobs942'].map(k=>fs.readFileSync('src/'+k+'.css','utf8')).join('\n'))
 const assets=renderer+'/assets'
 if(!portable)for(const retired of ['sky.png','sky-worker.js','ocean-waves-real.webm','ocean-waves.webm','shore.webm','rain.png','tide.jpg','ridge.jpg','city.jpg','snow.jpg','lake-day.svg','lake-night.svg','credits.json']){
  fs.rmSync(path.join(assets,retired),{force:true})
 }
 fs.copyFileSync('src/condensation.js',assets+'/condensation.js')
 const scenes=['shore.jpg','shore.mp4','foam.jpg','SHORE-LICENSE.txt']
 for(const f of scenes)fs.copyFileSync('src/art/scenes/'+f,assets+'/'+f)
 const fontDir='node_modules/@fontsource-variable/noto-sans-sc'
 const fontCss=fs.readFileSync(fontDir+'/index.css','utf8').replaceAll('./files/','./studio-font/')
 fs.copyFileSync('src/qyin/LICENSE-MIT',assets+'/Qyin-LICENSE-MIT.txt')
 fs.cpSync('src/marks',assets+'/marks',{recursive:true})
 fs.mkdirSync(assets+'/studio-font',{recursive:true})
 for(const [,f] of fontCss.matchAll(/studio-font\/([\w.-]+\.woff2)/g))fs.copyFileSync(fontDir+'/files/'+f,assets+'/studio-font/'+f)
 fs.copyFileSync(fontDir+'/LICENSE',assets+'/studio-font/OFL.txt')
 fs.appendFileSync(assets+'/home.css','\n'+fontCss)
 const ui=renderer+'/assets/extension-v55.js'
 fs.writeFileSync(ui,require('./src/integrate.cjs')(fs.readFileSync(ui,'utf8'),once))
 const relayPins=require('./tools/relay-pack.cjs').bundle(resources)
 require('./src/install.cjs').install(stage,once,relayPins)
 require('./src/branch-hooks.cjs').install(stage,once)
 require('./src/chrome-patch.cjs').install(stage,once)
 require('./src/workbench-package.cjs').install(stage)
 const sessions=stage+'/out/main/db/database.js'
 fs.writeFileSync(sessions,require('./src/initial-session.cjs').blankConversation(fs.readFileSync(sessions,'utf8'),once))
 const readiness=stage+'/out/main/services/agents/agentReadiness.js'
 fs.writeFileSync(readiness,require('./src/readiness-patch.cjs').patchReadiness(fs.readFileSync(readiness,'utf8'),once))
 const transfer=require('./src/network-patch.cjs')
 for(const name of transfer.files){const dest=path.join(stage,name);fs.writeFileSync(dest,transfer.patch(name,fs.readFileSync(dest,'utf8'),once))}
 const files={}
 const paths=['package.json','out/main/db/database.js','out/main/index.js','out/preload/index.js','out/main/services/agents/agentReadiness.js',
   'out/renderer-v55/index.html','out/renderer-v55/assets/index-v55.js','out/renderer-v55/assets/home.css','out/renderer-v55/assets/extension-v55.js',
   ...['condensation.js',...scenes].map(file=>'out/renderer-v55/assets/'+file),
   ...transfer.files,...Object.keys(require('./src/install.cjs').additions())]
 for(const name of paths)files[name]=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(stage,name))).digest('hex')
 fs.writeFileSync(path.join(stage,'studio-integrity.json'),JSON.stringify({version:require('./package.json').version,files}))
 if(portable){
   require('./src/brand.cjs')(exe,resources+'/brand/patter.ico')
   fs.copyFileSync('LICENSE',root+'/LICENSE-Patter.txt')
   const pack=resources+'/app.asar'
   // ASAR 3 returns the output stream before its last pending writes have closed.
   const output=await asar.createPackage(stage,pack)
   await require('node:stream/promises').finished(output)
   assert.ok(asar.extractFile(pack,'studio-integrity.json').equals(fs.readFileSync(path.join(stage,'studio-integrity.json'))),'Incomplete portable archive')
 }
}
build().catch(err=>{console.error(err);process.exitCode=1})
