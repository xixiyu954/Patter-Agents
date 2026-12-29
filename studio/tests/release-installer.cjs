'use strict'
// node tests/release-installer.cjs <slot> <version> [<prior-slot> <prior-version>]
// Uses the actual setup offline. Isolated mode redirects both
// shell links into the test folder and bypasses the user's uninstall registry.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {spawn,spawnSync,execFileSync}=require('node:child_process')
const {locations,sha,files}=require('../tools/release-installer.cjs')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function verify(slot,version,priorSlot,priorVersion){
  const {dest,setup,source,name}=locations(slot,version)
  assert.equal(fs.realpathSync.native(dest),dest)
  const digest=sha(fs.readFileSync(setup))
  assert.equal(fs.readFileSync(setup+'.sha256','utf8').trim(),digest+'  '+name)
  const test=fs.mkdtempSync(path.join(dest,'check-'))
  const home=path.join(test,'淅语 Test')
  const exe=path.join(home,'Patter-Studio.exe'),un=path.join(home,'Uninstall.exe')
  const marker=path.join(home,'.xiyu-install'),profile=path.join(home,'Preview-Data')
  const env={...process.env,TEMP:test,TMP:test,PATTER_SETUP_TEST_ROOT:home}
  const report={setup,digest,version,slot,test,home,isolated:true,registry:false}
  const options={env,cwd:test,windowsHide:true,timeout:120000}
  function install(buildSlot=slot,buildVersion=version){
    const pack=locations(buildSlot,buildVersion)
    assert.equal(fs.realpathSync.native(pack.dest),pack.dest)
    assert.equal(fs.readFileSync(pack.setup+'.sha256','utf8').trim(),sha(fs.readFileSync(pack.setup))+'  '+pack.name)
    const result=spawnSync(pack.setup,['/S','/ISOLATED','/D='+home],{...options,windowsVerbatimArguments:true})
    if(result.error)throw result.error
    assert.equal(result.status,0,'Setup failed: '+result.status)
    const record=fs.readFileSync(marker,'utf8').split(/\r?\n/)
    assert.deepEqual(record.slice(0,4),['PatterStudio.Xiyu.x64',home,'isolated',buildVersion])
    const list=files(pack.source)
    for(const name of list)assert.equal(sha(fs.readFileSync(path.join(home,name))),sha(fs.readFileSync(path.join(pack.source,name))),name)
    assert.ok(fs.statSync(un).size>0)
    const links=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $ws = New-Object -ComObject WScript.Shell; foreach ($f in 'Desktop.lnk','StartMenu.lnk') { $ws.CreateShortcut((Join-Path $env:PATTER_SETUP_TEST_ROOT $f)).TargetPath }"
    ],{...options,encoding:'utf8'}).trim().split(/\r?\n/)
    assert.deepEqual(links,[exe,exe])
    report.shortcuts=links
    report.filesIdentical=list.length
    console.log('PASS install',buildVersion,list.length,'files identical, links resolved')
  }
  function refused(command){
    const result=spawnSync(path.join(dest,'Deploy.exe'),[command,home,command==='install'?'isolated':'auto'],options)
    assert.equal(result.status,3)
  }
  fs.mkdirSync(home)
  const foreign=path.join(home,'existing.txt')
  fs.writeFileSync(foreign,'retain')
  refused('install')
  assert.equal(fs.readFileSync(foreign,'utf8'),'retain')
  fs.unlinkSync(foreign)
  report.foreignDirectoryRefused=true
  if (priorSlot || priorVersion) assert.ok(priorSlot && priorVersion,'Specify both previous slot and version')
  install(priorSlot,priorVersion)
  assert.equal(fs.existsSync(profile),false)
  if(priorSlot){
    fs.mkdirSync(profile)
    const seed=path.join(profile,'既有资料.txt')
    fs.writeFileSync(seed,'已有资料不应被安装器覆盖')
    // Hold the existing test executable for the beginning of a real upgrade.
    // The installer must wait for exclusive access, without removing the live-app guard.
    const reader=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "$f=[IO.File]::Open((Join-Path $env:PATTER_SETUP_TEST_ROOT 'Patter-Studio.exe'),'Open','Read','Read'); try { if(!$f){exit 1}; [Console]::WriteLine('locked'); Start-Sleep -Seconds 12 } finally { if($f){$f.Dispose()} }"
    ],{env,cwd:test,windowsHide:true,stdio:['ignore','pipe','ignore']})
    const ended=new Promise((resolve,reject)=>{reader.once('error',reject);reader.once('close',resolve)})
    const ready=await Promise.race([new Promise(resolve=>reader.stdout.once('data',b=>resolve(b.toString().trim()))),ended])
    assert.equal(ready,'locked')
    install()
    assert.equal(await ended,0)
    report.transientReaderReleased=true
    assert.equal(fs.readFileSync(seed,'utf8'),'已有资料不应被安装器覆盖')
    report.upgradedFrom={priorSlot,priorVersion,preserved:true}
    console.log('PASS cross-version upgrade',priorVersion,'->',version)
  }
  const app=await require('playwright')._electron.launch({executablePath:exe,env,timeout:60000})
  try{
    const page=await app.firstWindow({timeout:50000})
    await page.locator('.ps-ready[data-ready=yes]').waitFor({timeout:55000})
    report.runtime=await app.evaluate(({app})=>[process.execPath,app.getPath('userData'),app.getVersion()])
    assert.deepEqual(report.runtime,[exe,profile,version])
    refused('remove')
    assert.ok(fs.existsSync(exe))
    report.runningAppProtected=true
    console.log('PASS installed launch, isolated user data, busy uninstall refused')
  }finally{
    await app.close()
  }
  const data=path.join(profile,'保存测试.txt')
  fs.writeFileSync(data,'保留会话和设置')
  fs.writeFileSync(foreign,'retain')
  const unrelated=path.join(home,'resources','outside-manifest.txt')
  fs.writeFileSync(unrelated,'keep')
  const checkUserFiles=()=>{
    assert.equal(fs.readFileSync(data,'utf8'),'保留会话和设置')
    assert.equal(fs.readFileSync(foreign,'utf8'),'retain')
    assert.equal(fs.readFileSync(unrelated,'utf8'),'keep')
  }
  const preserved=files(profile).map(f=>[f,sha(fs.readFileSync(path.join(profile,f)))])
  const checkProfile=()=>{
    checkUserFiles()
    assert.deepEqual(files(profile).map(f=>[f,sha(fs.readFileSync(path.join(profile,f)))]),preserved)
  }
  const directory=path.join(home,'locales'),copy=path.join(test,'locales')
  fs.renameSync(directory,copy)
  try {
    fs.symlinkSync(copy,directory,'junction')
    try {refused('remove');assert.ok(fs.existsSync(exe))}
    finally {fs.unlinkSync(directory)}
  }finally {fs.renameSync(copy,directory)}
  report.junctionRefused=true
  const license=path.join(home,'LICENSE-Patter.txt'),original=fs.readFileSync(license)
  fs.appendFileSync(license,'\nmodified')
  try {refused('remove');assert.ok(fs.existsSync(exe))}
  finally {fs.writeFileSync(license,original)}
  report.modifiedFileRefused=true
  install()
  checkProfile()
  report.reinstallPreserved=true
  const remove=spawnSync(un,['/S'],options)
  assert.equal(remove.status,0)
  for(let n=0;n<300;n++){
    const done=fs.existsSync(marker) && fs.readFileSync(marker,'utf8').split(/\r?\n/)[3]==='removed'
    if(done&&!fs.readdirSync(home).some(f=>f.startsWith('.xiyu-')&&f!=='.xiyu-install')&&!fs.existsSync(path.join(home,'Desktop.lnk')))break
    await sleep(100)
  }
  assert.equal(fs.readFileSync(marker,'utf8').split(/\r?\n/)[3],'removed')
  for(const name of [...files(source),'Uninstall.exe','Desktop.lnk','StartMenu.lnk'])
    assert.ok(!fs.existsSync(path.join(home,name)),'left over: '+name)
  checkProfile()
  report.uninstallPreserved=true
  report.unchangedProfileFiles=preserved.length
  const evidence=path.resolve(__dirname,'../../../evidence/relay-r11/installer')
  fs.mkdirSync(evidence,{recursive:true})
  assert.equal(fs.realpathSync.native(evidence),evidence)
  const out=path.join(evidence,slot+'-'+version+'-'+path.basename(test)+'.json')
  fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  console.log('PASS reinstall, uninstall and profile comparison',out)
}
verify(...process.argv.slice(2)).then(()=>process.exit(0),err=>{console.error(err);process.exit(1)})
