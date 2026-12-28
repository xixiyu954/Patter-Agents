'use strict'
// Windows x64. Run from the studio root after building a fresh portable slot.
// node tools/release-installer.cjs <slot> <exact-package-version>
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const {execFileSync} = require('node:child_process')
const asar = require('@electron/asar')
const root = path.resolve(__dirname, '..')
const sha = data => crypto.createHash('sha256').update(data).digest('hex')
function locations(slot, version) {
  assert.match(slot || '', /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/)
  assert.match(version || '', /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[a-zA-Z0-9.-]+)?$/)
  const source = path.join(root,'build',slot,'Patter-Preview')
  const dest = path.join(root,'build','install-r11',slot+'-'+version)
  const name = 'Patter-Studio-'+version+'-Setup-x64.exe'
  return {source,dest,name,setup:path.join(dest,name)}
}
function files(dir) {
  assert.equal(fs.realpathSync.native(dir), dir)
  return fs.readdirSync(dir,{recursive:true,withFileTypes:true}).flatMap(e => {
    assert.ok(e.isFile() || e.isDirectory(), 'Refusing link or special file '+e.name)
    return e.isFile() ? [path.relative(dir,path.join(e.parentPath,e.name))] : []
  }).sort()
}
function compiler() {
  if(process.env.MAKENSIS) return path.resolve(process.env.MAKENSIS)
  const cache = path.join(process.env.LOCALAPPDATA,'electron-builder','Cache','nsis-3.0.4.1')
  if(fs.existsSync(cache)) for(const id of fs.readdirSync(cache)){
    const file=path.join(cache,id,'Bin','makensis.exe')
    if(fs.existsSync(file)) return file
  }
  return 'makensis.exe'
}
function build(slot,version) {
  assert.equal(process.platform,'win32')
  const {source,dest,name,setup}=locations(slot,version)
  const pkg=path.join(source,'resources','app.asar')
  const get=f=>asar.extractFile(pkg,path.normalize(f))
  // Exclude data, extra files and anything added after portable assembly.
  const expected=files(path.dirname(require('electron'))).filter(f=>!['electron.exe','resources\\default_app.asar'].includes(f))
  expected.push('Patter-Studio.exe','LICENSE-Patter.txt','resources\\app.asar')
  for(const group of ['brand','licenses','builtin-skills']){
    const prefix='resources\\'+group+'\\'
    expected.push(...asar.listPackage(path.join(root,'base','app.asar')).map(f=>f.slice(1))
      .filter(f=>f.startsWith(prefix) && !asar.statFile(path.join(root,'base','app.asar'),f).files))
  }
  for(const f of ['RelayHost.exe','LibGit2Sharp.dll','git2-5853918.dll','licenses\\libgit2-LICENSE.txt','licenses\\LibGit2Sharp-LICENSE.md'])
    expected.push('resources\\relay\\'+f)
  const list=files(source)
  assert.deepEqual(list,expected.sort(),'Unexpected portable contents. Use a fresh slot, never a user installation.')
  const meta=JSON.parse(get('package.json')), integrity=JSON.parse(get('studio-integrity.json'))
  assert.equal(meta.version,version)
  assert.equal(meta.patterPreview,true)
  assert.equal(integrity.version,version)
  for(const [file,hash] of Object.entries(integrity.files))assert.equal(sha(get(file)),hash,file)
  assert.match(get('out/main/index.js').toString(), /node_path\.dirname\(electron\.app\.getPath\("exe"\)\), "Preview-Data"/)
  const image=fs.readFileSync(path.join(source,'Patter-Studio.exe'))
  assert.equal(image.readUInt16LE(image.readUInt32LE(60)+4),0x8664)
  const pe=require('resedit')
  const resources=pe.NtExecutableResource.from(pe.NtExecutable.from(image))
  const info=pe.Resource.VersionInfo.fromEntries(resources.entries)[0].getStringValues({lang:1033,codepage:1200})
  assert.equal(info.ProductVersion,version)
  assert.equal(info.OriginalFilename,'Patter-Studio.exe')
  const parent=path.dirname(dest)
  fs.mkdirSync(parent,{recursive:true})
  assert.equal(fs.realpathSync.native(parent),parent)
  fs.mkdirSync(dest) // Never overwrite existing evidence.
  const env={...process.env,TEMP:dest,TMP:dest}
  const opts={cwd:dest,env,windowsHide:true,stdio:'inherit'}
  const index=list.map(f=>{
    assert.match(f,/^[a-zA-Z0-9_. \\\-]+$/)
    return sha(fs.readFileSync(path.join(source,f)))+'  '+f
  }).join('\n')
  fs.writeFileSync(path.join(dest,'payload.sha256'),index+'\n')
  fs.writeFileSync(path.join(dest,'version.txt'),version)
  const framework=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319')
  execFileSync(path.join(framework,'csc.exe'),['/nologo','/warnaserror+','/codepage:65001','/platform:x64','/optimize+',
    '/target:winexe','/out:Deploy.exe','/resource:payload.sha256,payload','/resource:version.txt,version',
    path.join(__dirname,'release-installer.cs')],opts)
  // Explicit paths also prevent a late-created temporary profile entering the setup.
  let dir,includes=''
  for(const f of list){
    const folder=path.dirname(f)
    if(folder!==dir)includes+='SetOutPath "$PLUGINSDIR\\payload'+(folder==='.'?'':'\\'+folder)+'"\n'
    dir=folder
    includes+='File "'+path.join(source,f).replaceAll('$','$$$$')+'"\n'
  }
  fs.writeFileSync(path.join(dest,'payload.nsh'),'\ufeff'+includes)
  fs.copyFileSync(path.join(source,'resources','brand','patter.ico'),path.join(dest,'patter.ico'))
  fs.copyFileSync(path.join(__dirname,'release-installer.nsi'),path.join(dest,'setup.nsi'))
  execFileSync(compiler(),['/V2','/WX','/INPUTCHARSET','UTF8','/DNAME='+name,'/DVERSION='+version,
    '/DPEVERSION='+version.split('-')[0]+'.0','setup.nsi'],opts)
  const report={slot,version,setup,bytes:fs.statSync(setup).size,sha256:sha(fs.readFileSync(setup)),files:list.length}
  fs.writeFileSync(setup+'.sha256',report.sha256+'  '+name+'\n')
  console.log(JSON.stringify(report,null,2))
}
module.exports={locations,sha,files}
if(require.main===module) {
  try { build(...process.argv.slice(2)) }
  catch(error) { console.error(error); process.exit(1) }
  process.exit(0)
}
