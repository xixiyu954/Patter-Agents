'use strict'

// This model only sees the messages in the mounted conversation. The message
// body, including an unfinished response, is never changed or persisted here.
const aliases = new Map(Object.entries({
  markdown:'md',mdown:'md',htm:'html',plaintext:'txt',plain:'txt',text:'txt',
  javascript:'js',typescript:'ts',python:'py',ruby:'rb',rust:'rs','c++':'cpp','c#':'cs',
  powershell:'ps1',shell:'sh',bash:'sh',yaml:'yml'
}))
const labels = new Map(Object.entries({
  md:'Markdown',txt:'文本',html:'HTML',svg:'SVG',js:'JavaScript',ts:'TypeScript',
  py:'Python',rs:'Rust',cpp:'C++',cs:'C#',rb:'Ruby',sh:'Shell',ps1:'PowerShell',
  go:'Go',java:'Java',yml:'YAML',swift:'Swift'
}))
const language = s => aliases.get(s.toLowerCase()) || s.toLowerCase()
const clean = s => s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,'').trim()
const heading = s => /^ {0,3}#{1,6}\s+(.+)/.exec(s)?.[1]?.trim()
const fileLike = s => /^[^\s"<>|?*]+[.][a-z0-9]{1,10}$/i.test(s)
const safeType = /^(?:txt|md|json|css|xml|ts|tsx|jsx|py|go|java|rs|rb|yml|swift|cpp|cs|c|h|sql)$/

function exportName(title,lang,version) {
  // Never accept a filesystem path, a reserved device name, or a user-defined
  // extension. In particular, save active web and Windows script sources as text.
  let stem = clean(title.split(/[\\/]/).pop()).replace(/[<>:"|?*]/g,'-').slice(0,80)
  if (language(stem.split('.').pop())===lang && stem.includes('.')) stem=stem.slice(0,stem.lastIndexOf('.'))
  stem=stem.replace(/^[. ]+|[. ]+$/g,'') || '成果'
  if (/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*(?:\.|$)/i.test(stem)) stem='_'+stem
  const ext=safeType.test(lang)?lang:/^[a-z0-9]{1,12}$/.test(lang)?lang+'.txt':'txt'
  return stem+(version>1?'-v'+version:'')+'.'+ext
}

function opening(line) {
  const match=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
  if (!match || (match[1][0]==='`' && match[2].includes('`'))) return null
  return {mark:match[1],info:match[2].trim().slice(0,512)}
}
function closing(line,mark) {
  const end=/^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
  return !!end && end[1][0]===mark[0] && end[1].length>=mark.length
}

function describe(text,info,context,document) {
  const previous = context.trim().replace(/^#{1,6}\s+/,'').replace(/^[`*]+|[`*：:]+$/g,'').trim()
  const word = info.split(/\s+/,1)[0]
  const named = /(?:^|\s)(?:title|file|filename|path)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s]+))/i.exec(info)
  const file = named?.slice(1).find(Boolean) || info.split(/\s+/).find(fileLike) || (fileLike(previous)?previous:'')
  const ext=fileLike(file)?file.split('.').pop():''
  let lang=language(/^[\w+#.-]{1,20}$/.test(word)&&!fileLike(word)?word:ext)
  const start=text.trimStart().slice(0,512)
  if (!lang || lang==='xml') {
    if (/^(?:<\?xml[^>]*>\s*)?<svg(?:\s|>)/i.test(start)) lang='svg'
    else if (/^<(?:!doctype\s+html|html|body|div|section|article|h[1-6]|main|p)(?:\s|>)/i.test(start)) lang='html'
  }
  if (!lang) lang=document?'md':'txt'
  const first=start.split(/\r?\n/,1)[0]
  const explicit = clean(file || (lang==='md'&&heading(first)) || heading(context) || '')
  const label = labels.get(lang) || lang.toUpperCase()
  const brief = (lang==='md'||lang==='txt')?first.replace(/^[>*`# _-]+|[*`_]+$/g,''):''
  const title = (explicit || clean(brief) || label+' 片段').slice(0,100)
  return {title,label,lang,text,identity:explicit?lang+'\n'+explicit.toLowerCase():null}
}

function extract(message) {
  const text=message.content
  if (typeof text!=='string'||!text.trim()||message.streaming||!['assistant','user'].includes(message.sender)) return []
  const lines=text.split(/\r\n?|\n/)
  const out=[]
  let context='',fenced=false
  for(let i=0;i<lines.length;i++){
    const start=opening(lines[i])
    if(!start) {
      if(lines[i].trim()) context=lines[i].slice(0,256)
      continue
    }
    fenced=true
    const from=++i
    while(i<lines.length && !closing(lines[i],start.mark)) i++
    if(i===lines.length) break
    const body=lines.slice(from,i).join('\n')
    if(body.trim()) out.push(describe(body,start.info,context,false))
    context=''
  }
  // A user prompt is not itself an artifact. Only take explicitly delimited
  // snippets from it. A standalone answer is a document in its own right.
  if(!fenced && message.sender==='assistant') out.push(describe(text,'','',true))
  return out
}

function collectArtifacts(messages=[]) {
  const groups=new Map()
  for(const [index,message] of messages.entries()){
    if(!message) continue
    const messageId=String(message.id??index)
    for(const [part,item] of extract(message).entries()){
      const id=JSON.stringify([messageId,part])
      const key=item.identity || id
      const group=groups.get(key) || {key,versions:[]}
      const version=group.versions.length+1
      group.versions.push({...item,id,messageId,part,version,sender:message.sender,
        name:exportName(item.title,item.lang,version),lines:item.text.split(/\r\n?|\n/).length})
      // Most recently updated first. Named revisions retain chronological IDs.
      groups.delete(key)
      groups.set(key,group)
    }
  }
  return [...groups.values()].reverse()
}
function searchArtifacts(groups,query='') {
  const needle=query.trim().toLowerCase()
  const result=[]
  for(const group of groups) {
    const match=needle?group.versions.findLast(v=>[v.title,v.label,v.lang,v.text].some(s=>s.toLowerCase().includes(needle))):group.versions.at(-1)
    if(match) result.push({...group,match})
  }
  return result
}
function initialArtifact(groups,messageId) {
  if(messageId==null) return null
  let first=null
  for(const group of groups) {
    for(const item of group.versions) {
      if(item.messageId===String(messageId)&&(!first||item.part<first.part)) first=item
    }
  }
  return first?.id??null
}

// Common Markdown blocks only. All inline content stays text, including raw
// HTML, links and images. Large outputs fall back to selectable source.
const bullet=/^\s*(?:[-*+]|\d+[.)])\s+(.+)/
function markdownBlocks(text) {
  if(text.length>160000) return null
  const lines=text.split(/\r\n?|\n/)
  if(lines.length>2500) return null
  const blocks=[]
  for(let i=0;i<lines.length;i++){
    const line=lines[i]
    if(!line.trim()) continue
    const start=opening(line)
    const h=heading(line),list=bullet.exec(line)
    if(start) {
      const from=++i
      while(i<lines.length&&!closing(lines[i],start.mark)) i++
      blocks.push({tag:'pre',text:lines.slice(from,i).join('\n')})
    } else if(h) blocks.push({tag:'h'+line.trimStart().match(/^#+/)[0].length,text:h})
    else if(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) blocks.push({tag:'hr'})
    else if(list) {
      const tag=/^\s*\d/.test(line)?'ol':'ul'
      if(blocks.at(-1)?.tag!==tag) blocks.push({tag,items:[]})
      blocks.at(-1).items.push(list[1])
    } else if(/^\s*>\s?/.test(line)) blocks.push({tag:'blockquote',text:line.replace(/^\s*>\s?/,'')})
    else if(line.includes('|')&&/^\s*\|?\s*:?-{3,}:?\s*\|[\s|:-]+$/.test(lines[i+1]||'')) {
      const cells=s=>s.trim().replace(/^\||\|$/g,'').split('|').map(v=>v.trim())
      const rows=[cells(line)]
      i++
      while(lines[i+1]?.includes('|')) rows.push(cells(lines[++i]))
      if(rows.some(row=>row.length>32)||rows.length>300) return null
      blocks.push({tag:'table',rows})
    } else if(lines[i-1]?.trim()&&blocks.at(-1)?.tag==='p') blocks.at(-1).text+='\n'+line
    else blocks.push({tag:'p',text:line})
  }
  return blocks
}

// The preview is a bounded, positive-list scene description. No browser ever
// parses the input as HTML (even detached HTML parsers may request resources).
const words=s=>new Set(s.split(' '))
const html=words('article section main header footer nav div span h1 h2 h3 h4 h5 h6 p strong b i em u s small sub sup mark ol ul li blockquote pre code hr br table thead tbody tfoot tr th td figure figcaption dl dt dd')
const shapes=words('svg g path circle ellipse rect polygon polyline line text tspan')
const skip=words('head title script style iframe object embed template textarea foreignobject math noscript audio video')
const lengths=words('x y width height cx cy rx ry r x1 y1 x2 y2 stroke-width font-size stroke-opacity fill-opacity opacity')
const size=/^-?(?:\d{1,5}(?:\.\d{1,6})?|\.\d{1,6})(?:px|%)?$/
const paint=/^(?:#[a-f\d]{3,8}|[a-z]{1,24}|(?:rgb|hsl)a?\([\d .,/%+-]{1,48}\))$/i
function drawingAttribute(k,v) {
  if(lengths.has(k)&&size.test(v)) return k
  if((k==='fill'||k==='stroke')&&paint.test(v)) return k
  if(k==='viewbox'&&/^[\d., +\-eE]{1,80}$/.test(v)) return 'viewBox'
  if(k==='d'&&/^[aAcChHlLmMqQsStTvVzZ\d., +\-eE\r\n]{1,20000}$/.test(v)) return k
  if(k==='points'&&/^[\d., +\-eE\r\n]{1,12000}$/.test(v)) return k
  if(k==='transform'&&/^(?:(?:matrix|scale|translate|rotate|skewX|skewY)\([\d., +\-eE]{1,100}\)\s*){1,6}$/.test(v)) return k
  if(k==='text-anchor'&&/^(?:start|middle|end)$/.test(v)) return k
  if((k==='stroke-linejoin'||k==='stroke-linecap')&&/^(?:round|bevel|miter|butt|square)$/.test(v)) return k
}
function inlineStyle(input) {
  const style=[]
  for(const pair of input.slice(0,1024).split(';')){
    const [k,v]=pair.split(':').map(p=>p.trim().toLowerCase())
    if(!v) continue
    if(['color','background','background-color'].includes(k)&&paint.test(v)) style.push([k==='color'?k:'background-color',v])
    if(['border-radius','padding','gap','font-size'].includes(k)&&/^\d{1,2}px$/.test(v)) style.push([k,v])
    if(k==='text-align'&&/^(left|right|center|start|end)$/.test(v)) style.push([k,v])
    if(k==='font-weight'&&/^(normal|bold|[1-9]00)$/.test(v)) style.push([k,v])
  }
  return style
}
const entities=new Map([['amp','&'],['lt','<'],['gt','>'],['quot','"'],['apos',"'"],['nbsp','\u00a0'],['#39',"'"]])
const decode=s=>s.replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g,(_,key)=>entities.get(key))
function staticTree(source) {
  if(!source || source.length>240000) return null
  const root={children:[]}
  const stack=[root]
  let i=0,count=0,skipping=null
  while(i<source.length) {
    if(++count>6000||stack.length>48) return null
    const parent=stack.at(-1)
    if(source[i]!=='<'){
      let next=source.indexOf('<',i)
      if(next<0) next=source.length
      if(!skipping) parent.children.push(decode(source.slice(i,next)))
      i=next
      continue
    }
    if(source.startsWith('<!--',i)){
      const end=source.indexOf('-->',i+4)
      if(end<0) break
      i=end+3
      continue
    }
    let j=i+1,quote=''
    for(;j<source.length;j++){
      const c=source[j]
      if(quote){if(c===quote) quote=''}
      else if(c==='"'||c==="'") quote=c
      else if(c==='>') break
    }
    if(j>=source.length) break
    const token=source.slice(i+1,j)
    i=j+1
    const match=/^(\/?)([a-z][a-z0-9-]*)(?=[\s/]|$)/i.exec(token)
    if(!match) continue
    const tag=match[2].toLowerCase()
    if(skipping) {
      if(match[1]&&tag===skipping) skipping=null
      continue
    }
    if(match[1]){
      for(let p=stack.length-1;p>0;p--) {
        if(stack[p].tag===tag){stack.length=p;break}
      }
      continue
    }
    const single=token.endsWith('/')||tag==='br'||tag==='hr'||tag==='embed'
    if(skip.has(tag)){if(!single) skipping=tag;continue}
    const svg=!!parent.svg||tag==='svg'
    if(!(svg?shapes:html).has(tag)) continue
    const node={tag,svg,attrs:[],style:[],children:[]}
    const attribute=/([a-zA-Z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`=]+))/gy
    let pos=match[0].length
    for(let n=0;n<48&&pos<token.length;n++){
      while(/\s/.test(token[pos])) pos++
      attribute.lastIndex=pos
      const next=attribute.exec(token)
      if(!next) break
      pos=attribute.lastIndex
      const k=next[1].toLowerCase(),v=(next[2]??next[3]??next[4]).trim()
      if(svg){
        const name=drawingAttribute(k,v)
        if(name) node.attrs.push([name,v])
      } else if(k==='style') node.style=inlineStyle(v)
    }
    parent.children.push(node)
    if(!single) stack.push(node)
  }
  return root.children.some(x=>typeof x!=='string'||x.trim())?root.children:null
}

module.exports={collectArtifacts,searchArtifacts,initialArtifact,exportName,markdownBlocks,staticTree}
