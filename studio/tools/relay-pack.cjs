'use strict'
// Package only verified local components. Never read a user's project when building.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {execFileSync}=require('node:child_process')
const sum=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
function compile(resources,testing){
 const source=path.join(__dirname,'../relay')
 const dest=path.join(resources,'relay')
 fs.mkdirSync(dest,{recursive:true})
 const manifest=fs.readFileSync(path.join(source,'SHA256SUMS.txt'),'utf8').trim().split(/\r?\n/)
 const names=['LibGit2Sharp.dll','git2-5853918.dll']
 for(const name of [...names,'licenses/libgit2-LICENSE.txt','licenses/LibGit2Sharp-LICENSE.md']){
  const src=path.join(source,name),file=path.join(dest,name)
  if(!manifest.includes(sum(src)+'  '+name))throw Error('Unexpected Relay component '+name)
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.copyFileSync(src,file)
 }
 const framework=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319')
 const entries=testing?['TestRunner','DecisionTests','ProjectTests','WorkflowTests','DesktopTests','SnapshotTests','RegressionTests']
  .map(name=>path.join(source,'tests',name+'.cs')):[path.join(__dirname,'RelayHost.cs')]
 const output=path.join(dest,testing?'RelayTests.exe':'RelayHost.exe')
 execFileSync(path.join(framework,'csc.exe'),['/nologo','/warnaserror+','/codepage:65001','/platform:x64','/optimize+','/target:exe',
  '/reference:'+path.join(framework,'System.Web.Extensions.dll'),'/reference:'+path.join(dest,names[0]),
  '/out:'+output,...entries,
  ...['Project','Workflow','Snapshot','Desktop','RelayContext'].map(name=>path.join(source,'src',name+'.cs'))],{stdio:'inherit',windowsHide:true})
 if(testing)return output
 return Object.fromEntries([...names,'RelayHost.exe'].map(n=>[n,sum(path.join(dest,n))]))
}
module.exports={bundle:resources=>compile(resources,false),buildTests:resources=>compile(resources,true)}
