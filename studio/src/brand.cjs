'use strict'
// Windows resources only. This beta does not carry an Authenticode signature.
module.exports=function brand(file,icon,exeName='Patter-Studio.exe'){
 const fs=require('node:fs'),R=require('resedit')
 const exe=R.NtExecutable.from(fs.readFileSync(require('electron')),{ignoreCert:true})
 const resources=R.NtExecutableResource.from(exe)
 const data=R.Data.IconFile.from(fs.readFileSync(icon))
 R.Resource.IconGroupEntry.replaceIconsForResource(resources.entries,1,1033,data.icons.map(i=>i.data))
 const vi=R.Resource.VersionInfo.fromEntries(resources.entries)[0]
 vi.setFileVersion(8,6,0,2,1033)
 vi.setProductVersion(8,6,0,2,1033)
 vi.setStringValues({lang:1033,codepage:1200},{
  CompanyName:'Patter',FileDescription:'Patter 淅语 · 工作室',ProductName:'Patter 淅语',
  ProductVersion:'8.6.0-local.2',FileVersion:'8.6.0.2',OriginalFilename:exeName,InternalName:exeName
 })
 vi.outputToResourceEntries(resources.entries)
 resources.outputResource(exe)
 fs.writeFileSync(file,Buffer.from(exe.generate()),{flag:'wx'})
}
