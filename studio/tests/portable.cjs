'use strict'
const fs=require('node:fs')
const assert=require('node:assert/strict')
const path=require('node:path')
const asar=require('@electron/asar')
const root=process.argv[2]||path.join('build',process.env.PATTER_PORTABLE_SLOT||'portable','Patter-Preview')
const pack=root+'/resources/app.asar'
assert.ok(fs.existsSync(pack),'portable archive required')
const files=fs.readdirSync(root,{recursive:true})
assert.ok(files.includes('Patter-Studio.exe'))
assert.ok(!files.some(f=>/(^|[\\/])(Preview-Data|app-update.yml|patter.db|auto-code.xml|app.asar.unpacked|default_app.asar)([\\/]|$)/i.test(f)))
const extract=(archive,f)=>asar.extractFile(archive,path.normalize(f))
const meta=JSON.parse(extract(pack,'package.json'))
const engine=path.join(root,'resources','relay')
assert.ok(!fs.existsSync(path.join(engine,'RelayWorkbench.exe')))
const mainEntry=extract(pack,'out/main/index.js').toString()
for(const f of ['RelayHost.exe','LibGit2Sharp.dll','git2-5853918.dll']){
 const pin=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(engine,f))).digest('hex')
 assert.ok(mainEntry.toLowerCase().includes(JSON.stringify(f.toLowerCase())+':'+JSON.stringify(pin)),f)
}
assert.equal(meta.patterPreview,true)
assert.equal(meta.version,'9.4.0')
assert.ok(!fs.existsSync(root+'/resources/app'))
const getFiles=archive=>asar.listPackage(archive).map(f=>f.slice(1)).filter(f=>!asar.statFile(archive,f).files)
// Real workstation migrations must remain operational alongside new plans.
const sourceFiles=getFiles('base/app.asar')
const retired=require('../src/workbench-package.cjs').retired.map(f=>path.normalize(f))
const input=sourceFiles.filter(f=>!retired.includes(f))
const output=getFiles(pack)
assert.equal(sourceFiles.length-input.length,retired.length)
assert.equal(output.some(f=>f.startsWith('out'+path.sep+'renderer'+path.sep)),false)
const appFile=f=>extract(pack,'out/renderer-v55/assets/'+f).toString()
assert.doesNotMatch(appFile('index-v55.js'),/createStage5Panel|__patterAccept|function App\(/)
assert.doesNotMatch(appFile('extension-v55.js'),/p6-dock-wrap|classicMode|pt-nav-classic|ui_memory_nebula|p6-tier-box|P621Sky|P621Rain|p6-orca-root/)
assert.doesNotMatch(extract(pack,'out/main/index.js').toString(),/\.\.\/renderer\/index\.html|stage5RendererEntryPath/)
for(const f of extract(pack,'out/renderer-v55/index.html').toString().matchAll(/(?:src|href)="\.\/assets\/([^"]+)"/g))assert.ok(output.includes(path.normalize('out/renderer-v55/assets/'+f[1])),f[1])
const css=path.normalize('out/renderer-v55/assets/home.css')
const added=[css,'studio-integrity.json']
const manifest=JSON.parse(extract(pack,'studio-integrity.json'))
assert.equal(manifest.version,meta.version)
for(const [name,digest] of Object.entries(manifest.files))assert.equal(require('node:crypto').createHash('sha256').update(extract(pack,name)).digest('hex'),digest,name)
for(const core of ['vault','media','relay','index','insights','monitor','polish','polish-worker','hub','hub-core','cabin','loopback','transcript'])assert.ok(manifest.files['out/main/p621/live/'+core+'.cjs'])
assert.ok(!extract(pack,'out/main/index.js').toString().includes('__ptTestFleet'))
assert.match(extract(pack,'out/main/index.js').toString(),/attachAudio\(mainWindow,electron/)
for(const [name,file] of Object.entries(require('../src/install.cjs').additions())){
 assert.ok(extract(pack,name).equals(fs.readFileSync(file)),name)
 if(!input.includes(path.normalize(name)))added.push(path.normalize(name))
}
const fonts='node_modules/@fontsource-variable/noto-sans-sc'
const asset=(file,src)=>{
 const name=path.normalize('out/renderer-v55/assets/'+file)
 assert.ok(extract(pack,name).equals(fs.readFileSync(src)),file+' missing or modified')
 added.push(name)
}
asset('Qyin-LICENSE-MIT.txt','src/qyin/LICENSE-MIT')
asset('condensation.js','src/condensation.js')
for(const f of ['shore.jpg','shore.mp4','foam.jpg','SHORE-LICENSE.txt'])asset(f,'src/art/scenes/'+f)
for(const f of ['sky.png','sky-worker.js','ocean-waves-real.webm','ocean-waves.webm','rain.png','tide.jpg','ridge.jpg','city.jpg','snow.jpg','lake-day.svg','lake-night.svg','credits.json'])assert.ok(!output.includes(path.normalize('out/renderer-v55/assets/'+f)),f)
for(const f of fs.readdirSync('src/marks'))asset('marks/'+f,'src/marks/'+f)
asset('studio-font/OFL.txt',fonts+'/LICENSE')
const fontNames=new Set(Array.from(fs.readFileSync(fonts+'/index.css','utf8').matchAll(/files\/([\w.-]+\.woff2)/g),m=>m[1]))
assert.ok(fontNames.size>=100)
for(const f of fontNames)asset('studio-font/'+f,fonts+'/files/'+f)
assert.deepEqual(output.sort(),[...input,...added].sort())
const R=require('resedit')
const r=R.NtExecutableResource.from(R.NtExecutable.from(fs.readFileSync(root+'/Patter-Studio.exe')))
const vi=R.Resource.VersionInfo.fromEntries(r.entries)[0].getStringValues({lang:1033,codepage:1200})
assert.equal(vi.ProductVersion,meta.version)
assert.equal(vi.ProductName,meta.productName)
assert.equal(vi.OriginalFilename,'Patter-Studio.exe')

const transfer=require('../src/network-patch.cjs')
const changed=input.filter(f=>!extract(pack,f).equals(extract('base/app.asar',f))).sort()
const readiness='out/main/services/agents/agentReadiness.js'
const sessions='out/main/db/database.js'
assert.deepEqual(changed,[sessions,'out/main/services/chatService.js','out/main/index.js','out/preload/index.js','package.json','out/renderer-v55/index.html','out/renderer-v55/assets/index-v55.js','out/renderer-v55/assets/extension-v55.js',readiness,...transfer.files].map(f=>path.normalize(f)).sort())
const once=(s,a,b)=>{assert.equal(s.split(a).length,2);return s.replace(a,()=>b)}
assert.equal(extract(pack,sessions).toString(),require('../src/initial-session.cjs').blankConversation(extract('base/app.asar',sessions).toString(),once))
assert.doesNotMatch(extract(pack,sessions).toString(),/合奏与比价演示|三角色合奏示例/)
assert.ok(manifest.files[sessions])
for(const name of transfer.files){
 assert.equal(extract(pack,name).toString(),transfer.patch(name,extract('base/app.asar',name).toString(),once))
 assert.ok(manifest.files[name])
}
assert.equal(extract(pack,readiness).toString(),require('../src/readiness-patch.cjs').patchReadiness(extract('base/app.asar',readiness).toString(),once))
assert.match(extract(pack,'out/main/index.js').toString(),/assertTrustedSender\(event,p621SenderDeps,"patter:studio:desk"\)/)
assert.ok(extract(pack,css).length>1000)
console.log('PASS portable, compared',input.length,'original files. Changed:',changed,'added resources:',added.length)
