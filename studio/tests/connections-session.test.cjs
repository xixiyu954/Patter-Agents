'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {connections,filterRows,chooseRoute,present,display}=require('../src/features/session/connections-model.cjs')
const localRoute=(agent,model)=>['antigravity','codex'].includes(agent.id)?{
 id:agent.id+(model||''),local:true,agentId:agent.id,workerKind:agent.id,
 model:model||'host-default',callable:agent.installed&&agent.enabled!==false
}:null
const api=(id,opts={})=>({id,siteId:'S',siteName:'A',groupName:'图像 2x',multiplier:2,workerKind:'api',model:'x-'+id,local:false,callable:true,keyId:'Key',...opts})
function host(){
 return {
  repo:'D:/test',session:'alpha',draft:'preserved',localRoute,choose(){throw Error('no implicit actions')},
  channels:[api('needs-key',{keyId:null}),api('ready'),api('offline',{callable:false}),api('missing',{siteId:'gone'})],
  channel:api('ready'),sites:[{id:'S',name:'站点一',hasLoginSession:true},{id:'B',name:'站点二',balanceUsd:0}],
  agents:[{id:'other',name:'Another',installed:true},{id:'antigravity',name:'Antigravity',installed:true},
   {id:'codex',name:'Codex',installed:true,enabled:false},{id:'Z',name:'待安装',installed:false}]
 }
}
test('only host-approved local routes can be selected, CLI availability does not imply login',()=>{
 const p=host(),{local}=connections(p)
 assert.equal(local.length,4)
 assert.deepEqual(local.filter(r=>r.ready).map(r=>r.id),['antigravity'])
 assert.match(local.find(r=>r.id==='other').state,/仅管理/)
 assert.match(local.find(r=>r.id==='codex').state,/停用/)
 assert.match(local.find(r=>r.id==='Z').state,/未安装/)
 assert.deepEqual(filterRows(local,'aNtIGRAVIty 直连').map(r=>r.id),['antigravity'])
 assert.equal(filterRows(local,'',true).length,1)
 p.agentScan='failed'
 assert.equal(connections(p).local.some(r=>r.ready),false)
})
test('site balances are never silently combined or inferred, search applies to the same route',()=>{
 const p=host(),{pool}=connections(p),site=pool[0]
 assert.deepEqual(pool.map(s=>s.id),['S','B'])
 assert.equal(site.ready,true);assert.equal(site.balance,null);assert.equal(site.login,'已有登录会话')
 assert.equal(pool[1].balance,0);assert.equal(pool[1].ready,false)
 assert.equal(site.routes.length,3)
 assert.equal(site.routes[0].id,'ready')
 assert.equal(filterRows(pool,'站点一  图像  2× x-ready')[0].routes.length,1)
 assert.equal(filterRows(pool,'x-offline',true).length,0)
 assert.equal(filterRows(pool,'x-offline')[0].routes[0].ready,false)
 assert.equal(filterRows(pool,'站点二').length,1)
 p.sites[0].balanceUsd=0
 assert.equal(connections(p).pool[0].ready,false)
 p.sites[0].balanceUsd=4
 p.analytics={pools:[{siteId:'S',health:'cooldown',enabledKeyCount:6,balanceRatio:0}]}
 const s=connections(p).pool[0]
 assert.equal(s.ready,false);assert.equal(s.ratio,0);assert.equal(s.enabled,6)
})
test('current route and credentials are exact, including execution method and preview restrictions',()=>{
 const p=host()
 const row=()=>connections(p).pool[0].routes.find(r=>r.id==='ready')
 assert.equal(row().active,true)
 for(const override of [{workerKind:'codex'},{previewOnly:true},{groupId:'X'},{keyId:'new'},{agentId:'local'}]){
  p.channel=api('ready',override)
  assert.equal(row().active,false)
 }
 p.channels=[api('inactive',{health:'offline'}),api('preview',{previewOnly:true}),api('oops',{keyId:''})]
 assert.equal(connections(p).pool[0].ready,false)
})
test('switches require an explicit matching preview and live availability, leave the draft untouched',()=>{
 const p=host(),loc=connections(p).local[0]
 let used=0
 p.choose=r=>{used++;assert.equal(r.agentId,'antigravity');return true}
 const snap=present(p,loc)
 assert.equal(used,0)
 for(const change of [{session:'other'},{repo:'D:/other'},{disabled:true},{streaming:true},{agentScan:'pending'},{channels:[],agents:[]},{channel:api('different')},{ready:false}]){
  assert.throws(()=>chooseRoute({...p,...change},snap))
 }
 assert.throws(()=>chooseRoute(p,null))
 assert.throws(()=>chooseRoute(p,present(p,connections(p).pool[0].routes[0])))
 assert.equal(used,0)
 chooseRoute(p,snap)
 assert.equal(used,1);assert.equal(p.draft,'preserved')
})
test('stale or reconfigured keys, sites, local agents and invalid local model cannot be selected',()=>{
 const p=host()
 p.channel=localRoute(p.agents[1],'')
 let chosen
 p.choose=r=>{chosen=r;return true}
 const snap=present(p,connections(p).pool[0].routes[0])
 assert.throws(()=>chooseRoute({...p,channels:[api('ready',{keyId:'rotated'})]},snap))
 assert.throws(()=>chooseRoute({...p,channels:[api('ready',{multiplier:5})]},snap))
 assert.throws(()=>chooseRoute({...p,channels:[api('ready',{protocol:'new'})]},snap))
 assert.throws(()=>chooseRoute({...p,sites:[]},snap))
 assert.throws(()=>chooseRoute({...p,sites:[{id:'S',balanceUsd:0}]},snap))
 p.agents[2].enabled=true
 const pick=connections(p).local.find(a=>a.id==='codex')
 for(const value of ['--help','sk-'+'x'.repeat(32),'foo bar','a\nb',''])assert.throws(()=>present(p,pick,value))
 assert.equal(chosen,undefined)
 chooseRoute(p,snap)
 assert.equal(chosen,p.channels[1])
 chooseRoute(p,present(p,pick,'my/model-1.3'))
 assert.equal(chosen.model,'my/model-1.3')
 assert.equal(chosen.local,true)
})
test('a newly connected Codex gateway invalidates confirmation, including when a cached route still claims to be callable',()=>{
 const p=host()
 p.agents[2].enabled=true
 const codex=()=>connections(p).local.find(a=>a.id==='codex')
 const snap=present(p,codex())
 p.agents[2].gatewayConnected=true
 assert.equal(codex().ready,false)
 assert.match(codex().state,/网关/)
 assert.throws(()=>chooseRoute(p,snap),/不可用/)
 p.agents[2].gatewayConnected=false
 for(const value of ['_invalid','a'.repeat(121)])assert.throws(()=>present(p,codex(),value),/模型名/)
 assert.equal(present(p,codex(),'model+variant').model,'model+variant')
})
test('route labels redact URLs, credentials, bidi controls and mailbox strings',()=>{
 for(const s of ['api_key: abc','https://unknown','sk-'+'x'.repeat(12),'mail@example.org','D:/Users/work','token=oops','ghp_'+'X'.repeat(30)])assert.equal(display(s),'信息已隐藏')
 assert.equal(display('示例\u202e\n内容'),'示例内容')
})
