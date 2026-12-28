'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {collectArtifacts,searchArtifacts,initialArtifact,exportName,staticTree,markdownBlocks}=require('../src/artifacts-model.cjs')
const msg=(id,content,sender='assistant')=>({id,sender,content})
const html=(id,body)=>msg(id,'```html title="index.html"\n'+body+'\n```')

test('named revisions remain chronological, history is searchable, message links resolve to the right version',()=>{
 const messages=[msg('a','帮我做一页','user'),html('b','<h1>第 1 版</h1>'),msg('c','```css\nbody {}\n```'),html('d','<h1>第 2 版</h1>')]
 const frozen=structuredClone(messages)
 const groups=collectArtifacts(messages)
 assert.equal(groups.length,2)
 assert.deepEqual(groups[0].versions.map(v=>[v.version,v.messageId,v.name]),[[1,'b','index.html.txt'],[2,'d','index-v2.html.txt']])
 assert.equal(initialArtifact(groups,'b'),groups[0].versions[0].id)
 assert.equal(initialArtifact(groups,'lost'),null)
 assert.equal(searchArtifacts(groups,'INDEX.HTML')[0].match.messageId,'d')
 assert.equal(searchArtifacts(groups,' 第 1 版 ')[0].match.messageId,'b')
 assert.equal(searchArtifacts(groups,'missing').length,0)
 assert.deepEqual(messages,frozen)
})

test('partial, streaming, tool and unmarked user messages are excluded; separate snippets remain separate',()=>{
 const groups=collectArtifacts([msg('x','系统信息','system'),msg('y','工具日志','tool'),msg('z','仅是问题','user'),
  {...html('s','<p>未完成</p>'),streaming:true},msg('q','```js\nconst a = 1;'),msg('b','```\nA\n```\n```\nB\n```','user')])
 assert.equal(groups.length,2)
 assert.equal(groups[0].versions[0].text,'B')
 assert.equal(initialArtifact(groups,'b'),groups[1].versions[0].id)
 assert.equal(groups[1].versions[0].sender,'user')
})

test('tilde, longer fences, mixed filename formats and natural document titles',()=>{
 const data=[msg('a','~~~javascript filename=app.js\r\nlet a;\r\n~~~'),msg('b','````js file="app.js"\n```\nconsole.log(a)\n````'),
 msg('c','# 记录\n\n- 项目 A'),msg('d','```markdown\n# 记录\n\n- 项目 B\n```'),msg('e','<svg viewBox="0 0 5 5"></svg>')]
 const groups=collectArtifacts(data)
 assert.deepEqual(groups.map(g=>g.versions.length),[1,2,2])
 assert.equal(groups[0].versions[0].lang,'svg')
 assert.equal(groups[1].versions[1].title,'记录')
 assert.equal(groups[2].versions[1].text,'```\nconsole.log(a)')
 assert.equal(groups[2].versions[1].name,'app-v2.js.txt')
})

test('export names are bounded, Windows-safe and active content saves as text',()=>{
 assert.equal(exportName('C:\\work\\..\\CON.html','html',1),'_CON.html.txt')
 assert.equal(exportName('../.\\aux.data.exe','txt',2),'_aux.data.exe-v2.txt')
 assert.equal(exportName('..\\mix\u202e.ps1','ps1',1),'mix.ps1.txt')
 assert.equal(exportName('..','svg',1),'成果.svg.txt')
 assert.ok(exportName('a'.repeat(300),'md',5).length<100)
})

test('Markdown supports common blocks; raw HTML and Markdown references remain inert text',()=>{
 const parts=markdownBlocks('# 示例\n\n> 引用\n\n1. 计划\n2. 复核\n\n|步骤|结果|\n|---|---|\n|1|完成|\n\n<img src="test"> ![图](x)\n\n---\n\n```js\n1\n```')
 assert.deepEqual(parts.map(p=>p.tag),['h1','blockquote','ol','table','p','hr','pre'])
 assert.deepEqual(parts[3].rows,[['步骤','结果'],['1','完成']])
 assert.equal(parts[4].text,'<img src="test"> ![图](x)')
 assert.equal(markdownBlocks('a'.repeat(160001)),null)
 assert.equal(markdownBlocks('\n'.repeat(3000)),null)
})

test('static preview admits only local, inert shapes and styles',()=>{
 const scene=staticTree('<!doctype html><html><head><style>bad()</style></head><body><main style="background:#fc0;color:navy;position:fixed;background-image:url(x);padding:8px" onclick="bad()"><h1>A &amp; B</h1><img src="x"/><script>bad()</script><svg viewBox="0 0 30 30"><foreignObject><p>bad()</p></foreignObject><use href="x"/><path onload="bad()" fill="url(x)" stroke="#999" d="M0 0L3 3"/></svg></main></body></html>')
 assert.equal(scene.length,1)
 assert.equal(scene[0].tag,'main')
 assert.deepEqual(scene[0].style,[['background-color','#fc0'],['color','navy'],['padding','8px']])
 assert.equal(scene[0].children[0].children[0],'A & B')
 const svg=scene[0].children[1]
 assert.deepEqual(svg.attrs,[['viewBox','0 0 30 30']])
 assert.deepEqual(svg.children[0].attrs,[['stroke','#999'],['d','M0 0L3 3']])
 assert.doesNotMatch(JSON.stringify(scene),/bad\(|href|onload|src|url\(|script/)
 assert.equal(staticTree('<script>bad()</script><img src="x">'),null)
})

test('heavy or malformed documents fall back to text',()=>{
 assert.equal(staticTree('<div>'.repeat(1000)),null)
 assert.equal(staticTree('<br>'.repeat(7000)),null)
 assert.equal(staticTree('x'.repeat(240001)),null)
 assert.equal(staticTree('<div style="unterminated>'),null)
})
