'use strict'
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const shell=require('./unified-shell.cjs')
const retired=[
 'out/renderer/index.html',
 ...['index-B-I931l_.css','index-CugCbnOX.js','drag-measure-DraJg_55.js','measure-DgMROozu.js','layout-fetched-C2c8PolH.js'].flatMap(f=>['out/renderer/assets/'+f,'out/renderer-v55/assets/'+f]),
 'out/renderer/assets/rolldown-runtime-C78Zp_UF.js',
 ...['stage5-contract.css','suzhou-contract.css','suzhou-cockpit.css','p621-integration.css','p621-quota.css','p621-shell.css'].map(f=>'out/renderer-v55/assets/'+f)
]
function install(stage){
 const root=fs.realpathSync.native(stage)
 assert.ok(root.startsWith(fs.realpathSync.native('build')+path.sep))
 const assets=path.join(root,'out/renderer-v55/assets')
 const read=f=>fs.readFileSync(path.join(assets,f),'utf8')
 const update=(f,patch)=>fs.writeFileSync(path.join(assets,f),patch(read(f)))
 update('index-v55.js',shell.entry)
 update('extension-v55.js',shell.renderer)
 const styles=read('suzhou-cockpit.css')
 const part=(start,end)=>{
  const a=styles.indexOf(start),b=styles.indexOf(end,a)
  assert.ok(a>=0&&b>a,start)
  return styles.slice(a,b)
 }
 const review=part('.p6-diff-reviewer {','/* Fleet Launcher Modal */')+part('.p6-harness-track {','/* === GPT-6.3')
 update('home.css',css=>review+'\n'+css)
 update('../index.html',s=>s.split('\n').filter(l=>!retired.some(f=>l.includes('./assets/'+path.basename(f)+'"'))).join('\n'))
 // Only remove the fixed list of pinned input files from this build stage.
 for(const name of retired){
  const file=path.join(root,name)
  assert.equal(fs.realpathSync.native(file),file)
  assert.ok(fs.lstatSync(file).isFile())
  fs.unlinkSync(file)
 }
}
module.exports={install,retired}
