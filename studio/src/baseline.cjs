'use strict'
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const asar=require('@electron/asar'),assert=require('node:assert/strict')
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex')
const pin='c5173fdcfc6e8545883f03d9358b32bf6940205d1b73c9331580fcd349cd51b3'
module.exports=async function baseline(archive,hash){
 if(fs.existsSync(archive)&&sha(fs.readFileSync(archive))===hash)return
 const data=fs.readFileSync('runtime/files.json')
 assert.equal(sha(data),pin,'Incorrect baseline manifest')
 const files=JSON.parse(data)
 if(!fs.existsSync(archive)){
  fs.mkdirSync('base',{recursive:true})
  const stage=fs.mkdtempSync('base/source-')
  for(const [file,digest] of Object.entries(files)){
   const pkg=/^node_modules\/([^/]+)\/package\.json$/.exec(file)
   const src=file==='package.json'?'runtime/app.json':
    pkg?'runtime/manifests/'+pkg[1]+'.json':
    file.startsWith('resources/')?'../'+file:'runtime/'+file
   const bytes=fs.readFileSync(src)
   assert.equal(sha(bytes),digest,'Baseline mismatch for '+file)
   const dest=path.join(stage,file)
   fs.mkdirSync(path.dirname(dest),{recursive:true})
   fs.writeFileSync(dest,bytes)
  }
  await asar.createPackage(stage,archive)
 }
 // Packaging tools can use different header ordering. Verify every path
 // and unpacked byte against the pinned installed release in that case.
 const names=asar.listPackage(archive).map(f=>f.slice(1)).filter(f=>!asar.statFile(archive,f).files)
 assert.deepEqual(names.map(n=>n.split(path.sep).join('/')).sort(),Object.keys(files).sort())
 for(const [f,digest] of Object.entries(files))assert.equal(sha(asar.extractFile(archive,path.normalize(f))),digest,f)
 console.log('Verified baseline files:',names.length)
}
