'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const read=f=>fs.readFileSync(f,'utf8')
const assets='runtime/out/renderer-v55/assets/'
const once=(text,a,b)=>{assert.equal(text.split(a).length,2,a);return text.replace(a,()=>b)}

test('工作室、设置和帮助均不提供旧布局选项',()=>{
 for(const name of ['Studio.jsx','studio-hooks.cjs','Preferences.jsx','preferences-model.cjs','AgentHud.jsx'])
  assert.doesNotMatch(read('src/'+name),/br-legacy|打开旧版布局|经典界面偏好|studioEnabled|\.legacy\b|ui_memory_nebula|ui_agent_presence/,name)
})
test('只装载工作室，停止挂载隐藏的工作台和旧功能面板',()=>{
 const {entry,renderer}=require('../src/unified-shell.cjs')
 const html=entry(read(assets+'index-v55.js'))
 assert.doesNotMatch(html,/createStage5Panel|__patterAccept|function App\(|window\.patter\.bootstrap/)
 assert.equal(html.match(/\.createRoot\(document\.getElementById/g)?.length,1)
 const integrated=require('../src/integrate.cjs')(read(assets+'extension-v55.js'),once)
 const branched=require('../src/branch-hooks.cjs').patchRenderer(integrated,once)
 const js=renderer(require('../src/chrome-patch.cjs').patchRenderer(branched,once))
 assert.doesNotMatch(js,/pt-nav-classic|pt-footer-garden|p6-dock-wrap|p6-tier-box|classicMode|classicFleet|P621Sky|P621Rain|onExitToClassic|useP6CardCaustic|ui_memory_nebula|p6-orca-root/)
 for(const token of ['p6-page p6-kanban-page','pt-settings-stack','P6RollingNumber','pt-quota-view'])assert.equal(js.includes(token),false,token)
 assert.match(js,/onDesktopAction/)
 assert.match(js,/studioChrome/)
 assert.match(js,/createStudio/)
 assert.throws(()=>entry(html))
 assert.throws(()=>renderer(js))
})
test('主进程只使用工作室入口，旧页面不会因文件缺失重现',()=>{
 const main=require('../src/chrome-patch.cjs').patchMain(read('runtime/out/main/index.js'),once)
 assert.doesNotMatch(main,/\.\.\/renderer\/index\.html|applyWindowTheme|stage5RendererEntryPath/)
 assert.match(main,/\.\.\/renderer-v55\/index\.html/)
})

test('工作台仅引用当前编辑器、海浪与流程样式',()=>{
 const build=read('build.cjs')
 assert.match(build,/'studio-base'/)
 assert.match(build,/'planning'/)
 assert.doesNotMatch(build,/'art\/prototype'|'celadon'|'home','plan'/)
 const css=['studio-base','studio','planning','polish'].map(k=>read('src/'+k+'.css')).join('\n')
 assert.doesNotMatch(css,/\.sk-plane\b|#ideas\b|\.scene \.sunlit|\.scene \.moonlit/)
})
