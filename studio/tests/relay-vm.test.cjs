'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createRelayApi}=require('../src/features/relay/api.cjs')
const {createRelayController,watchVisible,subscribePeek}=require('../src/features/relay/use-relay.cjs')
const {selectRequestRow,requestRows,clientEditor,clientPayload}=require('../src/features/relay/client-state.cjs')

function requests(){
 const calls=[]
 const api=createRelayApi({studioDesk(packet){
  const {promise,resolve,reject}=Promise.withResolvers()
  calls.push({packet,reply:data=>resolve({ok:true,data}),fail:error=>resolve({ok:false,error}),reject})
  return promise
 }})
 return {api,calls}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve))

test('rail and palette share only pending peeks for the same window and workspace snapshot',async()=>{
 const {api,calls}=requests(),other=requests(),work={repo:'project',session:'one'}
 const rail=[],palette=[]
 const leave=subscribePeek(api,work,data=>rail.push(data))
 subscribePeek(api,work,data=>palette.push(data))
 leave()
 assert.equal(calls.length,1)
 assert.deepEqual(calls[0].packet,{domain:'live',round:28,action:'peek'})
 const elsewhere=api.peek({...work,session:'two'}),anotherWindow=other.api.peek(work)
 assert.equal(calls.length,2)
 assert.equal(other.calls.length,1)
 calls[0].reply('records');calls[1].reply('other');other.calls[0].reply('new window')
 await Promise.all([elsewhere,anotherWindow]);await tick()
 assert.deepEqual(rail,[])
 assert.deepEqual(palette,['records'])
 const failure=api.peek(work)
 calls[2].fail('service busy')
 await assert.rejects(failure,/service busy/)
 const fresh=api.peek(work)
 calls[3].reply('new records')
 assert.equal(await fresh,'new records')
})

test('state, detail and named writes are independent even when identical, and never retried',async()=>{
 const {api,calls}=requests()
 const reads=[api.state(),api.state(),api.state(true),api.read('a'),api.read('a')]
 const writes=[api.clientRotate('id'),api.clientRotate('id')]
 assert.deepEqual(calls.map(c=>c.packet.action),['state','state','state','read','read','clientRotate','clientRotate'])
 assert.deepEqual(calls.slice(0,3).map(c=>c.packet.force),[false,false,true])
 assert.deepEqual(calls[5].packet,{domain:'live',round:28,action:'clientRotate',id:'id'})
 for(const req of calls.slice(0,5))req.reply({})
 calls[5].reject(Error('unconfirmed'));calls[6].reply(true)
 await Promise.all(reads);await assert.rejects(writes[0],/unconfirmed/);await writes[1]
 assert.equal(calls.length,7)
})

function cabin(){
 const {api,calls}=requests(),view={page:'history'},state={}
 const vm=createRelayController(api,view,patch=>Object.assign(state,patch))
 return {vm,calls,view,state}
}
const row=(id,updated=1)=>({id,updated,state:'stream',chars:updated})
const snapshot=(updated,...items)=>({items,prefs:{},updated})

test('a late list, detail or failure cannot overwrite the latest selection or a forced refresh',async()=>{
 const {vm,calls,state,view}=cabin()
 const first=vm.update(),newer=vm.update(true)
 calls[1].reply(snapshot(2,row('a'),row('b')));await newer
 calls[0].reply(snapshot(1));await first
 assert.equal(state.data.updated,2)
 const a=vm.load('a'),b=vm.load('b')
 calls[3].reply({...row('b'),text:'latest'});await b
 calls[2].reply({...row('a'),text:'late'});await a
 assert.equal(state.record.text,'latest')
 assert.equal(view.recordId,'b')
 const before=vm.update()
 calls[4].reply(snapshot(3,row('b',3)));await tick()
 const forced=vm.update(true)
 calls[6].reply(snapshot(4,row('b',4)));await tick()
 calls[7].reply({...row('b',4),text:'forced'});await forced
 calls[5].fail('late detail failure');await before
 assert.equal(state.record.text,'forced')
 assert.ok(!state.error)
 const removed=vm.update()
 calls[8].reply(snapshot(5));await removed
 assert.equal(state.record,null);assert.equal(view.recordId,'')
})

test('polling clears recovered read errors without masking failed writes',async()=>{
 const {vm,calls,state}=cabin()
 let update=vm.update()
 calls[0].fail('list unavailable');await update
 assert.equal(state.error,'list unavailable')
 update=vm.update()
 calls[1].reply(snapshot(1,row('a')));await update
 assert.ok(!state.error)
 const detail=vm.load('a')
 calls[2].fail('detail unavailable');await detail
 assert.equal(state.error,'detail unavailable')
 update=vm.update()
 calls[3].reply(snapshot(2,row('a')));await tick()
 assert.equal(state.error,'detail unavailable')
 calls[4].reply(row('a'));await update
 assert.ok(!state.error)
 await vm.perform('write',async()=>{throw Error('write failed')})
 update=vm.update()
 calls[5].reply(snapshot(3,row('a',2)));await tick()
 calls[6].reply(row('a',2));await update
 assert.equal(state.error,'write failed')
})

test('switching panels or disposing drops pending results and a rejected write does not replay',async()=>{
 const {vm,calls,state}=cabin()
 const a=vm.load('a')
 vm.setPage('routes')
 calls[0].reply(row('a'));await a
 assert.ok(!state.record)
 let writes=0
 const job=Promise.withResolvers()
 const write=()=>{writes++;return job.promise}
 const first=vm.perform('start',write)
 await vm.perform('start',write)
 job.reject(Error('check first'));await first
 assert.equal(writes,1);assert.equal(state.error,'check first');assert.equal(state.busy,'')
 const pending=vm.update()
 vm.dispose()
 calls[1].reply(snapshot(1))
 await pending
 assert.ok(!state.data)
})

test('polling pauses while hidden, refreshes when shown, and cleans up both event and timer',()=>{
 const doc=new EventTarget()
 let timer,reads=0
 const clock={setInterval(fn,ms){assert.equal(ms,1100);timer=fn;return 42},clearInterval(id){assert.equal(id,42);timer=null}}
 doc.hidden=true
 const leave=watchVisible(()=>reads++,1100,doc,clock)
 timer()
 doc.dispatchEvent(new Event('visibilitychange'))
 assert.equal(reads,0)
 doc.hidden=false
 doc.dispatchEvent(new Event('visibilitychange'));timer()
 assert.equal(reads,2)
 leave();doc.dispatchEvent(new Event('visibilitychange'))
 assert.equal(reads,2);assert.equal(timer,null)
})

const primary={model:'demo',keyId:'key-1111',siteId:'a',callable:true}
const spare={model:'demo',keyId:'key-2222',siteId:'b',callable:true}
const sites=[{id:'a',name:'主站'},{id:'b',name:'备用站'}]
test('a primary 429, a fallback success, then a local 429 display only the two visited routes',()=>{
 const records=[
  {...primary,id:'one',reason:'upstream',code:429},
  {...spare,id:'two',reason:'ok',code:200,backup:true},
  {...spare,id:'three',reason:'daily',code:429,backup:true}
 ]
 const rows=requestRows(records,sites,'')
 assert.deepEqual(rows.map(x=>x.destination),['主站','后备 · 备用站','本机已拦截'])
 assert.deepEqual(rows.map(x=>x.detail),['凭据编号末四位 1111','凭据编号末四位 2222','未访问上游'])
 assert.deepEqual(requestRows(records,sites,'备用站').map(x=>x.id),['two'])
 assert.deepEqual(requestRows(records,sites,'未访问上游').map(x=>x.id),['three'])
 for(const reason of ['daily','tokens','rpm','concurrency']){
  const local=selectRequestRow({...records[2],reason},sites)
  assert.equal(local.destination,'本机已拦截')
  assert.doesNotMatch(JSON.stringify(local),/2222|备用站|后备/)
 }
})

test('refreshing or reordering routes preserves the draft and cannot silently substitute a missing route',()=>{
 const gw={...primary,running:true}
 const form=Object.freeze({name:'新客户端',route:primary,fallback:spare,daily:'3',rpm:'5',concurrency:'1',dailyTokens:'0'})
 const changed=clientEditor({...gw,clients:[]},[spare,primary,spare],form)
 assert.equal(changed.choices.length,2);assert.equal(changed.backup,1)
 assert.equal(changed.canSubmit,true)
 assert.equal(clientEditor(gw,[primary],form).canSubmit,false)
 assert.equal(clientEditor({...gw,needsRebind:true},[spare,primary],form).canSubmit,false)
 assert.deepEqual(clientPayload(form),{name:'新客户端',route:{model:'demo',keyId:'key-1111',siteId:'a'},fallback:{model:'demo',keyId:'key-2222',siteId:'b'},daily:3,rpm:5,concurrency:1,dailyTokens:0})
 const edit={...form,id:'client'}
 assert.deepEqual(clientPayload(edit),{id:'client',daily:3,rpm:5,concurrency:1,dailyTokens:0})
 assert.equal(clientEditor({...gw,clients:[]},[primary,spare],edit).canSubmit,false)
})

test('a peek during a pending write cannot be reused by a reader after completion',async()=>{
 const {api,calls}=requests(),work={}
 const start=api.start({...primary,action:'read',round:999,domain:'other'})
 assert.deepEqual(calls[0].packet,{domain:'live',round:28,action:'start',model:'demo',siteId:'a',keyId:'key-1111'})
 const during=api.peek(work)
 calls[0].reply(true)
 await start
 const after=api.peek(work)
 assert.equal(calls.length,3)
 calls[1].reply({gateway:false});await during
 assert.equal(api.peek(work),after)
 calls[2].reply({gateway:true})
 assert.equal((await after).gateway,true)
})

test('entering history while the first detail is pending neither duplicates nor erases the selection',async()=>{
 const {vm,calls,view,state}=cabin()
 vm.setPage('routes');vm.setPage('history')
 const pending=vm.load('a')
 const list=vm.update()
 calls[1].reply(snapshot(1,row('a')))
 await list
 assert.equal(calls.length,2)
 calls[0].reply(row('a'));await pending
 const oldList=vm.update()
 const second=vm.load('b')
 calls[3].reply(row('b'));await second
 calls[2].reply(snapshot(2,row('a')));await oldList
 assert.equal(view.recordId,'b')
 assert.equal(state.record.id,'b')
})

test('typing through a refresh, filtering, tab changes or an uncertain save leaves the draft intact',async()=>{
 const {createUseClients}=require('../src/features/relay/client-state.cjs')
 const {api,calls}=requests()
 const vm=createRelayController(api,{},()=>{})
 // Run just the injected hook with state slots. No renderer, clock or network.
 const slots=[]
 let index
 const useClients=createUseClients({
  useState(initial){
   const slot=index++
   if(!(slot in slots))slots[slot]=initial
   return [slots[slot],next=>{slots[slot]=typeof next==='function'?next(slots[slot]):next}]
  },
  useMemo:compute=>compute()
 },api)
 function render(){
  index=0
  return useClients({gw:{...primary,running:true,clients:[],requests:[]},channels:[primary,spare],
    sites,perform:vm.perform,update:vm.update})
 }
 render().init()
 render().write({name:'进行中的编辑',fallback:spare})
 const refresh=render().refresh()
 render().write({daily:'19'})
 calls[0].reply(snapshot(1));await refresh
 render().change('logs')
 render().search('test')
 render().change('keys')
 assert.equal(calls.length,1)
 const draft=render().form
 assert.equal(draft.name,'进行中的编辑');assert.equal(draft.daily,'19')
 assert.equal(draft.fallback.siteId,'b')
 const submit=render().submit()
 await render().submit()
 assert.equal(calls.length,2)
 assert.equal(calls[1].packet.daily,19)
 assert.equal(calls[1].packet.action,'clientAdd')
 calls[1].reject(Error('unknown'))
 await submit
 assert.equal(render().form,draft)
 assert.equal(calls.length,2)
})
