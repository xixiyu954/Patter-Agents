'use strict'
const fs = require('node:fs')
const path = require('node:path')
const asar = require('@electron/asar')
const assert = require('node:assert/strict')
const hash = '99ec7815b9ebc3d04f7665c961697a1b004d4e13cf6bcdc4d5b226418d678a8e'
const portable = process.argv.includes('--portable')
const formal = process.argv.includes('--formal')
if(formal)throw Error('This local evaluation build cannot be packaged for in-place updates')
const root = portable ? 'build/portable/Patter-Preview' : 'build/Patter-Preview'
const resources = root+'/resources'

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
 if(portable)assert.ok(!fs.existsSync(root),'Choose a fresh build directory. Never package an existing profile.')
 const stage=portable ? fs.mkdtempSync('build/pack-stage-') : resources+'/app'
 const runtime=path.dirname(require('electron'))
 const exe=root+(portable?'/Patter-Studio.exe':'/Patter-Preview.exe')
 if(!fs.existsSync(exe)){
   fs.cpSync(runtime,root,{recursive:true,filter:f=>!['default_app.asar','Preview-Data','electron.exe'].includes(path.basename(f))})
   if(!portable)fs.copyFileSync(require('electron'),exe,fs.constants.COPYFILE_EXCL)
 }
 if(portable)assert.ok(!fs.existsSync(resources+'/app'),'unexpected unpacked app')
 if(!fs.existsSync('build/pristine/package.json'))asar.extractAll(archive,'build/pristine')
 if(portable)asar.extractAll(archive,stage)
 else fs.cpSync('build/pristine',stage,{recursive:true})
 const meta=JSON.parse(fs.readFileSync(stage+'/package.json','utf8'))
 assert.equal(meta.version,'6.2.1-beta.2')
 fs.writeFileSync(stage+'/package.json',JSON.stringify({...meta,name:'patter-studio',productName:'Patter 淅语',version:'8.6.0-local.2',description:'Patter 淅语 · 创作工作室与智能体舰队',patterPreview:true}))
 for (const folder of ['brand','licenses','builtin-skills'])fs.cpSync(stage+'/resources/'+folder,resources+'/'+folder,{recursive:true})
 const renderer=stage+'/out/renderer-v55'
 const index=renderer+'/index.html'
 fs.writeFileSync(index,once(fs.readFileSync(index,'utf8').replace(/^ *<link rel="preload"[^>]*ma-shan-zheng-[^>]*>\r?\n/gm,''),'</head>','<link rel="modulepreload" crossorigin href="./assets/extension-v55.js">\n  '+'<link rel="stylesheet" href="./assets/home.css">\n  </head>'))
 fs.writeFileSync(renderer+'/assets/home.css',['home','plan','celadon','art/prototype','studio','desk','live'].map(k=>fs.readFileSync('src/'+k+'.css','utf8')).join('\n'))
 const assets=renderer+'/assets'
 const fontDir='node_modules/@fontsource-variable/noto-sans-sc'
 const fontCss=fs.readFileSync(fontDir+'/index.css','utf8').replaceAll('./files/','./studio-font/')
 fs.mkdirSync(assets+'/studio-font',{recursive:true})
 for(const [,f] of fontCss.matchAll(/studio-font\/([\w.-]+\.woff2)/g))fs.copyFileSync(fontDir+'/files/'+f,assets+'/studio-font/'+f)
 fs.copyFileSync(fontDir+'/LICENSE',assets+'/studio-font/OFL.txt')
 fs.appendFileSync(assets+'/home.css','\n'+fontCss)
 for(const f of ['lake-day.svg','lake-night.svg'])fs.copyFileSync('src/art/'+f,assets+'/'+f)
 const ui=renderer+'/assets/extension-v55.js'
 fs.writeFileSync(ui,require('./src/integrate.cjs')(fs.readFileSync(ui,'utf8'),once))
 require('./src/install.cjs').install(stage,once)
 const readiness=stage+'/out/main/services/agents/agentReadiness.js'
 fs.writeFileSync(readiness,require('./src/readiness-patch.cjs').patchReadiness(fs.readFileSync(readiness,'utf8'),once))
 const files={}
 const paths=['package.json','out/main/index.js','out/preload/index.js','out/main/services/agents/agentReadiness.js',
   'out/renderer-v55/index.html','out/renderer-v55/assets/home.css','out/renderer-v55/assets/extension-v55.js',
   ...Object.keys(require('./src/install.cjs').additions())]
 for(const name of paths)files[name]=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(stage,name))).digest('hex')
 fs.writeFileSync(path.join(stage,'studio-integrity.json'),JSON.stringify({version:'8.6.0-local.2',files}))
 if(portable){
   require('./src/brand.cjs')(exe,resources+'/brand/patter.ico')
   fs.copyFileSync('LICENSE',root+'/LICENSE-Patter.txt')
   await asar.createPackage(stage,resources+'/app.asar')
 }
 console.log(portable?'Portable:':'Preview:',path.resolve(exe))
}
build().catch(err=>{console.error(err);process.exitCode=1})
