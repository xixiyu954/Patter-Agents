'use strict'
// Exercise the production JSX handlers with in-memory hooks and a fake host.
// No Electron, external process, account, clipboard or network is used.
const test=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {createRequire}=require('node:module')
const {transformSync}=require('esbuild')
const api=require('../src/features/session/access-api.cjs')
const path="C:\\Program Files\\Cockpit Tools\\cockpit-cli-bundled.exe"
const ready={installed:true,version:'1.6.9',path}
const probe={version:'2025-06-18',tools:['list_accounts','show.status','list_accounts']}
const tick=()=>new Promise(resolve=>setImmediate(resolve))

test('read-only CLI configuration, quoted PowerShell paths and exact login acknowledgements',async()=>{
 const sent=[]
 const fakeHost={studioDesk:async packet=>{
  sent.push(packet)
  return {ok:true,data:packet.action==='status'?{...ready,extra:'private'}:probe}
 }}
 const invoke=action=>api.call(action,{},fakeHost)
 assert.deepEqual(await api.readCli(invoke),ready)
 assert.deepEqual(await api.probeMcp(invoke),{...probe,tools:['list_accounts','show.status']})
 assert.deepEqual(sent,[{domain:'cockpit',action:'status'},{domain:'cockpit',action:'probe'}])
 assert.deepEqual(JSON.parse(api.mcpJSON(path)),{mcpServers:{'cockpit-tools':{command:path,args:['mcp']}}})
 assert.equal(api.doctorCommand(path.replace('Program Files',"A's $Dir")),"& 'C:\\A''s $Dir\\Cockpit Tools\\cockpit-cli-bundled.exe' doctor --json")
 assert.deepEqual(await api.readCli(async()=>({...ready,installed:false})),{installed:false})
 for(const value of [undefined,false,{}, {opened:false}]){
  await assert.rejects(api.login('site',{sites:{openLoginWindow:async()=>value}}))
 }
 await api.login('site',{sites:{openLoginWindow:async id=>({opened:id==='site'})}})
})
test('malformed CLI and MCP replies never become executable configuration or a successful probe',async()=>{
 for(const name of [null,'cockpit-cli.exe','C:\\other.exe',path+'\n','C:\\..\\cockpit-cli.exe','C:\\folder\rname\\cockpit-cli.exe']){
  assert.throws(()=>api.mcpJSON(name))
  assert.throws(()=>api.doctorCommand(name))
  await assert.rejects(api.readCli(async()=>({...ready,path:name})))
 }
 for(const reply of [null,{}, {installed:1,path}])await assert.rejects(api.readCli(async()=>reply))
 for(const reply of [null,{}, {...probe,version:'2025-99-45'}, {...probe,tools:['a\nb']},
   {...probe,tools:[{}]}, {...probe,tools:Array(401).fill('tool')}]){
  await assert.rejects(api.probeMcp(async()=>reply))
 }
})

function jsx(name,stubs,document){
 const file=require.resolve('../src/'+name+'.jsx'),load=createRequire(file),mod={exports:{}}
 const {code}=transformSync(readFileSync(file,'utf8'),{loader:'jsx',target:'chrome130'})
 const storage={getItem:()=>null,setItem:()=>{}}
 new Function('module','require','requestAnimationFrame','document','localStorage',code)(mod,id=>stubs[id]??load(id),()=>{},document,storage)
 return mod.exports
}
function hooks(){
 let i=0
 const state=[],refs=[],effects=[],inert=()=>{}
 const React={
  createElement:(type,props,...children)=>({type,props:props||{},children}),
  useMemo:fn=>fn(),useLayoutEffect:inert,
  useState(initial){
   const n=i++
   if(!(n in state))state[n]=typeof initial==='function'?initial():initial
   return [state[n],v=>{state[n]=typeof v==='function'?v(state[n]):v}]
  },
  useRef:initial=>refs[i++]||={current:initial},
  useEffect(run,deps){
   const n=i++,prev=effects[n]
   if(prev&&deps.every((v,j)=>Object.is(prev.deps[j],v)))return
   prev?.dispose?.()
   effects[n]={deps,dispose:run()}
  }
 }
 return {React,render(fn,...args){i=0;return fn(...args)},dispose(){for(const effect of effects)effect?.dispose?.()}}
}
function nodes(tree){
 if(Array.isArray(tree))return tree.flatMap(nodes)
 if(!tree?.props)return []
 return [tree,...nodes(tree.children)]
}
const by=(tree,id)=>nodes(tree).find(x=>x.props['data-testid']===id)?.props
const text=tree=>Array.isArray(tree)?tree.map(text).join(''):tree?.props?text(tree.children):typeof tree==='string'?tree:''
test('a mounted account card expires only the due windows, without issuing another read',async t=>{
 const now=1800000000000
 t.mock.timers.enable({apis:['setTimeout','Date'],now})
 const root=hooks(),calls=[],icon=()=>null
 const replies={
  status:{installed:true},doctor:{connected:true,capabilities:['codex']},platforms:{platforms:['codex']},
  accounts:{accounts:[{id:'fixture',label:'账号 一'}]},
  quota:{status:'available',updatedAt:now,windows:[
   {label:'短周期',remaining:100,resetAt:now+2000},{label:'周额度',remaining:0}]}
 }
 let renders=0
 root.React.useLayoutEffect=root.React.useEffect
 root.React.useReducer=()=>[0,()=>{renders++}]
 const view=jsx('CockpitAccounts',{'./BrandMark.jsx':()=>icon},{})(root.React,icon)
 const call=async action=>{calls.push(action);return replies[action]}
 function render(){
  let tree=root.render(view,{call})
  for(const name of ['Accounts','AccountCard','Quota']){
   const child=nodes(tree).find(node=>node.type?.name===name)
   if(!child)break
   tree=child.type(child.props)
  }
  return tree
 }
 render()
 await tick()
 const click=id=>nodes(render()).find(node=>node.props.id===id).props.onClick()
 await click('load')
 await click('quota')
 const percentages=()=>nodes(render()).filter(node=>node.type?.name==='Window').map(node=>node.props.row.remaining)
 assert.deepEqual(percentages(),[100,0])
 t.mock.timers.tick(2001)
 assert.equal(renders,1)
 assert.deepEqual(percentages(),[0])
 t.mock.timers.tick(1798000)
 assert.equal(renders,2)
 assert.deepEqual(percentages(),[])
 assert.match(text(render()),/已过期/)
 assert.deepEqual(calls,['status','doctor','platforms','accounts','quota'])
 root.dispose()
})

test('HUD identifies the observed local account and opens management from overview and usage',()=>{
 const root=hooks(),icon=()=>null,actions=[]
 const p={channel:{local:true},session:'a',repo:'D:/A'}
 const status={source:'Codex',windows:[],cockpitLabel:'账号 二'}
 const HUD=jsx('AgentHud',{
  './use-channel-status.cjs':()=>()=>status,'./Desktop.jsx':{glyphs:()=>icon},'./CockpitQuotaActions.jsx':()=>icon
 },{})(root.React,icon,icon)
 function render(){
  const hud=root.render(HUD,{p,open:true,close:()=>actions.push('close'),openQuota:()=>actions.push('accounts')})
  return hud.type(hud.props)
 }
 for(const tab of ['overview','usage']){
  nodes(render()).find(x=>x.props['data-tab']===tab).props.onClick()
  assert.match(text(render()),/账号 二/)
  const panel=nodes(render()).find(x=>x.props['data-testid']==='agent-hud-quota-actions')
  nodes(panel).find(x=>x.props.status===status).props.openQuota()
 }
 assert.deepEqual(actions,['close','accounts','close','accounts'])
})

test('refresh confirmation binds the local quota selection and cancels on account change',()=>{
 const root=hooks(),calls=[]
 const Actions=jsx('CockpitQuotaActions',{},{})(root.React,()=>null)
 const status={cockpitPlatform:'codex',cockpitOptions:[],cockpitLabel:'账号 一',cockpit:{},loadCockpit:options=>calls.push(options)}
 const render=()=>root.render(Actions,{status})
 const press=()=>by(render(),'cockpit-quota-refresh').onClick()
 press()
 assert.match(text(render()),/确认联网/)
 status.cockpit={}
 status.cockpitLabel='账号 二'
 assert.doesNotMatch(text(render()),/确认联网|账号 一/)
 press()
 assert.equal(calls.length,0)
 assert.match(text(render()),/账号 二/)
 press()
 assert.equal(calls[0].expected,status.cockpit)
 assert.equal(calls[0].refresh,true)
 by(render(),'cockpit-quota-reread').onClick()
 assert.deepEqual(calls,[{refresh:true,expected:status.cockpit},undefined])
 press()
 const actions=nodes(render()).find(n=>n.props.onKeyDown&&n.props.className==='cs-cockpit-actions')
 actions.props.onKeyDown({key:'Escape',preventDefault(){},stopPropagation(){}})
 assert.doesNotMatch(text(render()),/确认联网/)
 assert.equal(calls.length,2)
})

test('HUD renders only real percentage bars, keeps input after interruption and appends safely on retry',()=>{
 const root=hooks(),icon=()=>null
 const p={session:'a',repo:'D:/A',sessionState:require('../src/features/session/state.cjs').createSessionState(),
  conversations:['a','b'].map(id=>({id,workspacePath:'D:/A'})),draft:'main',setDraft:()=>assert.fail('wrong destination')}
 let parallel=true
 const status={windows:[{id:'short',amount:0},{id:'week',amount:null},{id:'cockpit-1',amount:null,text:'余额 200'}]}
 const HUD=jsx('AgentHud',{
  './use-channel-status.cjs':()=>()=>status,'./Desktop.jsx':{glyphs:()=>icon},'./CockpitQuotaActions.jsx':()=>icon
 },{querySelector:()=>parallel})(root.React,icon,icon)
 function render(){
  const hud=root.render(HUD,{p,open:true})
  return hud.type(hud.props)
 }
 const quota=nodes(render()).find(x=>x.type?.name==='QuotaRows')
 const card=quota.type(quota.props)
 assert.deepEqual(nodes(card).filter(x=>x.type==='progress').map(x=>x.props.value),[0])
 assert.match(text(card),/未提供/)
 assert.match(text(card),/余额 200/)
 nodes(render()).find(x=>x.props['data-tab']==='requests').props.onClick()
 const field=name=>by(render(),'agent-hud-'+name)
 const append=()=>nodes(render()).find(x=>x.props.id==='append').props
 field('target').onChange({target:{value:'b'}})
 field('message').onChange({target:{value:'待追加'}})
 append().onClick()
 assert.match(text(render()),/退出分屏/)
 parallel=false
 p.conversations[1].status='running'
 assert.equal(append().disabled,true)
 assert.equal(field('message').value,'待追加')
 p.conversations[1].status='completed'
 const destination=p.sessionState.scope(p.repo,'b')
 destination.setDraft('目标草稿')
 assert.equal(append().disabled,false)
 append().onClick()
 assert.equal(destination.getDraft(),'目标草稿\n\n待追加')
 assert.equal(field('message').value,'')
 assert.match(text(render()),/尚未发送/)
 root.dispose()
})
function mcpPage(invoke){
 const root=hooks()
 const access=jsx('Access',{
  './Connections.jsx':()=>()=>null,'./CockpitAccounts.jsx':()=>()=>null,
  './features/session/access-api.cjs':{...api,readCli:()=>api.readCli(invoke),probeMcp:()=>api.probeMcp(invoke)}
 })(root.React,()=>null)
 const open=()=>root.render(access,{})
 open().open()
 by(open().panel,'access-mcp').onClick()
 function render(){
  const panel=nodes(open().panel).find(x=>x.type?.name==='MCP')
  return panel.type(panel.props)
 }
 return {render,dispose:root.dispose}
}
test('MCP tab supports status and probe retries, rejects double clicks and clears stale results',async()=>{
 const calls=[],wait=Promise.withResolvers()
 const replies=[()=>Promise.reject(Error('private')),()=>ready,()=>wait.promise,()=>probe,()=>Promise.reject(null),()=>({installed:false})]
 const page=mcpPage(action=>{calls.push(action);return replies.shift()()})
 assert.equal(by(page.render(),'ac-probe').disabled,true)
 await tick()
 assert.match(text(page.render()),/读取失败/)
 by(page.render(),'ac-recheck').onClick()
 page.render()
 await tick()
 assert.equal(by(page.render(),'ac-probe').disabled,false)
 const click=by(page.render(),'ac-probe').onClick
 const first=click()
 await click()
 assert.equal(by(page.render(),'ac-recheck').disabled,true)
 wait.reject(Error('private'))
 await first
 assert.doesNotMatch(text(page.render()),/private/)
 await by(page.render(),'ac-probe').onClick()
 assert.match(text(page.render()),/已连接/)
 await by(page.render(),'ac-probe').onClick()
 assert.doesNotMatch(text(page.render()),/已连接|list_accounts/)
 assert.match(text(page.render()),/重试/)
 by(page.render(),'ac-recheck').onClick()
 page.render()
 await tick()
 assert.match(text(page.render()),/未检测到 CLI/)
 assert.equal(by(page.render(),'ac-config'),undefined)
 assert.equal(by(page.render(),'ac-probe').disabled,true)
 assert.deepEqual(calls,['status','status','probe','probe','probe','status'])
 page.dispose()
})
test('an interrupted IPC read unlocks retry and late replies cannot overwrite it',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const status=Promise.withResolvers(),old=Promise.withResolvers()
 const replies=[status.promise,ready,old.promise,probe]
 const page=mcpPage(()=>replies.shift())
 page.render()
 t.mock.timers.tick(20000)
 await tick()
 assert.equal(by(page.render(),'ac-recheck').disabled,false)
 by(page.render(),'ac-recheck').onClick()
 page.render()
 await tick()
 status.resolve({installed:false})
 await tick()
 assert.equal(by(page.render(),'ac-probe').disabled,false)
 const first=by(page.render(),'ac-probe').onClick()
 t.mock.timers.tick(20000)
 await first
 assert.equal(by(page.render(),'ac-probe').disabled,false)
 await by(page.render(),'ac-probe').onClick()
 old.resolve({...probe,tools:['old_tool']})
 await tick()
 assert.match(text(page.render()),/list_accounts/)
 assert.doesNotMatch(text(page.render()),/old_tool/)
 page.dispose()
})
