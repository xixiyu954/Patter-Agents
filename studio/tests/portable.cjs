'use strict'
const fs=require('node:fs')
const assert=require('node:assert/strict')
const path=require('node:path')
const asar=require('@electron/asar')
const root='build/portable/Patter-Preview'
const pack=root+'/resources/app.asar'
assert.ok(fs.existsSync(pack),'portable archive required')
const files=fs.readdirSync(root,{recursive:true})
assert.ok(files.includes('Patter-Studio.exe'))
assert.ok(!files.some(f=>/(^|[\\/])(Preview-Data|app-update.yml|patter.db|auto-code.xml|app.asar.unpacked|default_app.asar)([\\/]|$)/i.test(f)))
const extract=(archive,f)=>asar.extractFile(archive,path.normalize(f))
const meta=JSON.parse(extract(pack,'package.json'))
assert.equal(meta.patterPreview,true)
assert.equal(meta.version,'8.6.0-local.2')
assert.ok(!fs.existsSync(root+'/resources/app'))
const getFiles=archive=>asar.listPackage(archive).map(f=>f.slice(1)).filter(f=>!asar.statFile(archive,f).files)
// Real workstation migrations must remain operational alongside new plans.
const input=getFiles('base/app.asar')
const output=getFiles(pack)
const css=path.normalize('out/renderer-v55/assets/home.css')
const added=[css,'studio-integrity.json']
const manifest=JSON.parse(extract(pack,'studio-integrity.json'))
assert.equal(manifest.version,meta.version)
for(const [name,digest] of Object.entries(manifest.files))assert.equal(require('node:crypto').createHash('sha256').update(extract(pack,name)).digest('hex'),digest,name)
for(const core of ['vault','media','relay','index','insights','monitor'])assert.ok(manifest.files['out/main/p621/live/'+core+'.cjs'])
assert.ok(!extract(pack,'out/main/index.js').toString().includes('__ptTestFleet'))
assert.match(extract(pack,'out/main/index.js').toString(),/attachAudio\(mainWindow,electron/)
for(const [name,file] of Object.entries(require('../src/install.cjs').additions())){
 assert.ok(extract(pack,name).equals(fs.readFileSync(file)),name)
 added.push(path.normalize(name))
}
const fonts='node_modules/@fontsource-variable/noto-sans-sc'
const asset=(file,src)=>{
 const name=path.normalize('out/renderer-v55/assets/'+file)
 assert.ok(extract(pack,name).equals(fs.readFileSync(src)),file+' missing or modified')
 added.push(name)
}
for (const f of ['lake-day.svg','lake-night.svg'])asset(f,'src/art/'+f)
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

const changed=input.filter(f=>!extract(pack,f).equals(extract('base/app.asar',f))).sort()
const readiness='out/main/services/agents/agentReadiness.js'
assert.deepEqual(changed,['out/main/index.js','out/preload/index.js','package.json','out/renderer-v55/index.html','out/renderer-v55/assets/extension-v55.js',readiness].map(f=>path.normalize(f)).sort())
const once=(s,a,b)=>{assert.equal(s.split(a).length,2);return s.replace(a,()=>b)}
assert.equal(extract(pack,readiness).toString(),require('../src/readiness-patch.cjs').patchReadiness(extract('base/app.asar',readiness).toString(),once))
assert.match(extract(pack,'out/main/index.js').toString(),/assertTrustedSender\(event,p621SenderDeps,"patter:studio:desk"\)/)
assert.ok(extract(pack,css).length>1000)
console.log('PASS portable, compared',input.length,'original files. Changed:',changed,'added resources:',added.length)
