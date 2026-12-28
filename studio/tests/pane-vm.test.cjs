'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {createSessionState}=require('../src/features/session/state.cjs')
const {createPaneApi}=require('../src/features/session/pane-api.cjs')
const {createPaneVM}=require('../src/features/session/pane-vm.cjs')
const scope={repo:'D:\\A',parentId:'left',sourceId:'right'}
const ready={messages:[],stamp:'one',running:false}
function fixture(){
 const session=createSessionState(),slot=session.scope(scope.repo,scope.sourceId)
 const listeners=new Set(),frames=new Set(),timers=new Set(),reads=[],sends=[],stops=[]
 const schedule=set=>fn=>{set.add(fn);return ()=>set.delete(fn)}
 const clock={frame:schedule(frames),timer:schedule(timers),visible:()=>true}
 const api={
  read(){const next=Promise.withResolvers();reads.push(next);return next.promise},
  send(s,text,stamp){const next=Promise.withResolvers();sends.push({...next,s,text,stamp});return next.promise},
  subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},
  async stop(id){stops.push(id)}
 }
 const open=()=>{const vm=createPaneVM({scope,api,session,clock});vm.start();return vm}
 return {api,session,slot,open,reads,sends,stops,frames,timers,listeners,emit:e=>listeners.forEach(fn=>fn(e))}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve))
test('window state separates project, conversation, draft, editing, task and one-shot intent',()=>{
 const s=createSessionState(),a=s.scope(scope.repo,'a')
 a.setDraft('d');a.setEdit({goal:'g'});a.requestOpen();a.setTask({id:'t'})
 assert.equal(s.scope(scope.repo,'a'),a)
 for(const b of [s.scope('D:\\B','a'),s.scope(scope.repo,'b'),createSessionState().scope(scope.repo,'a')]){
  assert.equal(b.getDraft(),'');assert.equal(b.getEdit(),null);assert.equal(b.consumeOpen(),false);assert.equal(b.getTask(),null)
 }
 assert.equal(a.consumeOpen(),true);assert.equal(a.consumeOpen(),false)
 assert.equal(a.getDraft(),'d');assert.equal(a.getEdit().goal,'g');assert.equal(a.getTask().id,'t')
})
test('late reads cannot change the active snapshot, running poll is disposed',async()=>{
 const f=fixture(),vm=f.open()
 const newer=vm.refresh()
 f.reads[1].resolve({...ready,running:true});await newer
 f.reads[0].reject(Error('stale'));await tick()
 assert.equal(vm.state().snap.stamp,'one');assert.equal(vm.state().notice,'')
 assert.equal(f.timers.size,1);vm.dispose()
 assert.equal(f.timers.size+f.listeners.size,0)
})
test('IME composition, close and reopen, matching deltas, scroll frame cleanup and scoped abort',async()=>{
 const f=fixture(),vm=f.open()
 f.reads[0].resolve(ready);await tick()
 vm.input('正文');vm.compose(true);vm.send();assert.equal(f.sends.length,0)
 vm.compose(false);vm.send();vm.send()
 assert.equal(f.sends.length,1);assert.equal(f.slot.getDraft(),'')
 f.emit({conversationId:'left',kind:'delta',textDelta:'wrong'});assert.equal(f.frames.size,0)
 f.emit({conversationId:'right',kind:'delta',textDelta:'first'});assert.equal(f.frames.size,1)
 vm.dispose();assert.equal(f.frames.size+f.listeners.size,0)
 const second=f.open();assert.equal(second.state().busy,true);assert.equal(second.state().text,'')
 second.send();await second.stop();assert.deepEqual(f.stops,['right']);assert.equal(f.sends.length,1)
 f.sends[0].resolve({issue:'CANCELLED'});await tick()
 assert.equal(second.state().busy,true)
 f.reads.at(-1).resolve({...ready,stamp:'two'});await tick()
 f.reads[1].resolve(ready);await tick()
 assert.equal(second.state().busy,false);assert.equal(second.state().snap.stamp,'two')
 assert.equal(f.slot.getTask(),null);second.dispose()
})
test('failure restores only an untouched draft, including after the pane unmounts',async()=>{
 for(const edit of [undefined,'newer','']){
  const f=fixture(),vm=f.open()
  f.reads[0].resolve(ready);await tick();vm.input('original');vm.send();vm.dispose()
  if(edit!==undefined)f.slot.setDraft(edit)
  f.sends[0].reject(Error('offline'));await tick()
  assert.equal(f.slot.getDraft(),edit??'original');assert.equal(f.slot.getTask(),null)
  assert.equal(f.reads.length,1)
 }
})
test('pane adapter limits actions and forwards only the selected conversation',async()=>{
 const packets=[]
 const api=createPaneApi({studioDesk:async p=>{packets.push(p);return {ok:true,data:ready}}})
 await api.read({...scope,action:'execute',token:'x'})
 await api.send(scope,'body','stamp')
 assert.deepEqual(packets,[{...scope,domain:'handoff',action:'paneRead'},{...scope,domain:'handoff',action:'paneSend',text:'body',stamp:'stamp'}])
})

test('a rejected route preserves the unsent prompt but an uncertain result is not primed for resending',async()=>{
 for(const [issue,draft] of [['NO_MATCHING_MODEL','正在写'],['RESULT_UNKNOWN',''],['CANCELLED','']]){
  const f=fixture(),vm=f.open()
  f.reads[0].resolve(ready);await tick()
  vm.input('正在写')
  const task=vm.send()
  f.sends[0].resolve({issue});await tick()
  f.reads[1].resolve(ready);await task
  assert.equal(vm.state().text,draft)
  assert.equal(f.slot.getDraft(),draft)
  assert.equal(f.sends.length,1)
  vm.dispose()
 }
})

test('two fast replies do not share an outstanding paint callback',async()=>{
 const f=fixture(),vm=f.open()
 f.reads[0].resolve(ready);await tick();vm.input('1')
 const task=vm.send()
 f.emit({conversationId:scope.sourceId,kind:'delta',textDelta:'第一条回复'})
 assert.equal(f.frames.size,1)
 f.sends[0].resolve({});await tick()
 f.reads[1].resolve({...ready,stamp:'two'});await task
 assert.equal(f.frames.size,0)
 vm.input('2');vm.send()
 f.emit({conversationId:scope.sourceId,kind:'delta',textDelta:'第二条回复'})
 for(const fn of f.frames)fn()
 assert.equal(vm.state().partial,'第二条回复')
 vm.dispose()
})

test('refresh locks a stale send stamp but leaves the independent draft editable',async()=>{
 const f=fixture(),vm=f.open()
 f.reads[0].resolve(ready);await tick()
 vm.input('草稿')
 const refreshing=vm.refresh(true)
 vm.input('草稿还在编辑');vm.send()
 assert.equal(f.sends.length,0)
 assert.equal(f.slot.getDraft(),'草稿还在编辑')
 f.reads[1].resolve({...ready,stamp:'new'});await refreshing
 vm.send()
 assert.equal(f.sends.length,1)
 assert.equal(f.sends[0].stamp,'new')
 vm.dispose()
})

test('stop is single-flight across reopening the same pane, a failed stop allows retry',async()=>{
 const f=fixture(),vm=f.open(),ack=Promise.withResolvers()
 f.api.stop=id=>{f.stops.push(id);return ack.promise}
 f.reads[0].resolve(ready);await tick()
 vm.input('第一条');vm.send()
 const stopping=vm.stop()
 vm.stop();vm.dispose()
 const other=f.open()
 other.stop()
 assert.deepEqual(f.stops,['right'])
 assert.equal(other.state().stopping,true)
 ack.reject(Error('断开'));await stopping;await tick()
 assert.match(other.state().notice,/停止失败/)
 assert.equal(other.state().stopping,false)
 f.reads[1].resolve({...ready,running:true});await tick()
 assert.match(other.state().notice,/停止失败/)
 f.api.stop=async id=>{f.stops.push(id)}
 await other.stop()
 assert.equal(other.state().stopping,true)
 assert.equal(other.state().notice,'')
 assert.deepEqual(f.stops,['right','right'])
 other.dispose()
})

test('stop cannot target a finished run or publish an old stop failure into the next run',async()=>{
 const f=fixture(),vm=f.open(),ack=Promise.withResolvers()
 f.api.stop=id=>{f.stops.push(id);return ack.promise}
 f.reads[0].resolve(ready);await tick()
 vm.input('第一条');const first=vm.send()
 const stopping=vm.stop()
 f.sends[0].resolve({});await tick()
 vm.stop()
 assert.equal(f.stops.length,1)
 assert.equal(vm.state().finishing,true)
 assert.equal(vm.state().busy,true)
 f.reads[1].resolve({...ready,stamp:'two'});await first
 vm.input('第二条');vm.send()
 ack.reject(Error('旧请求'));await stopping
 assert.equal(vm.state().notice,'')
 assert.equal(vm.state().busy,true)
 vm.dispose()
})

test('a running history snapshot is rechecked on stop acknowledgement without waiting for the poll',async()=>{
 const f=fixture(),vm=f.open()
 f.reads[0].resolve({...ready,running:true});await tick()
 const stopping=vm.stop();vm.stop();await tick()
 assert.equal(f.reads.length,2)
 assert.deepEqual(f.stops,['right'])
 f.reads[1].resolve(ready);await stopping
 assert.equal(vm.state().snap.running,false)
 assert.equal(f.timers.size,0)
 vm.dispose()
})

test('history read failure after an uncertain result keeps both warnings and never stages a repeat',async()=>{
 const f=fixture(),vm=f.open()
 f.reads[0].resolve(ready);await tick()
 vm.input('操作只执行一次');const first=vm.send()
 f.sends[0].resolve({issue:'RESULT_UNKNOWN'});await tick()
 f.reads[1].reject(Error('历史记录不可用'));await first
 assert.match(vm.state().notice,/结果待核对/)
 assert.match(vm.state().notice,/历史记录不可用/)
 assert.equal(vm.state().snap,null)
 assert.equal(vm.state().busy,false)
 assert.equal(vm.state().text,'')
 const refreshing=vm.refresh(true)
 f.reads[2].resolve(ready);await refreshing
 assert.equal(vm.state().notice,'')
 assert.equal(f.sends.length,1)
 vm.dispose()
})

test('an ambiguous desk transport result cannot be mistaken for an explicitly rejected send',async()=>{
 for(const bridge of [{studioDesk:async()=>{throw Error('连接丢失')}},{studioDesk:async()=>null},{studioDesk:async()=>({ok:true})}]){
  assert.deepEqual(await createPaneApi(bridge).send(scope,'一次','v1'),{issue:'RESULT_UNKNOWN'})
 }
 await assert.rejects(createPaneApi({studioDesk:async()=>({ok:false,error:'会话已变化'})}).send(scope,'一次','v1'),/会话已变化/)
})

test('pending prompt remains visible only until its new user record appears, even on a repeated question',async()=>{
 const f=fixture(),vm=f.open()
 const prior={id:'m1',sender:'user',content:'重复提问'}
 f.reads[0].resolve({...ready,messages:[prior],count:1});await tick()
 vm.input('重复提问');vm.send()
 assert.equal(vm.state().pendingPrompt,'重复提问')
 assert.equal(vm.state().text,'')
 vm.dispose()
 const other=f.open()
 f.reads[1].resolve({...ready,running:true,messages:[prior,{...prior,id:'m2'}],count:2});await tick()
 assert.equal(other.state().pendingPrompt,'')
 other.dispose()
})

test('reopening reconciles the saved assistant checkpoint with the matching stream exactly once',async()=>{
 const f=fixture(),vm=f.open()
 f.reads[0].resolve({...ready,count:0});await tick()
 vm.input('提问');vm.send()
 const delta=(messageId,textDelta)=>f.emit({kind:'delta',conversationId:'right',messageId,textDelta})
 delta('incoming','第一段')
 vm.dispose()
 const other=f.open()
 const old={id:'earlier',sender:'assistant',content:'旧内容'}
 const prompt={id:'user',sender:'user',content:'提问'}
 const reply={id:'incoming',sender:'assistant',content:'第一段与第二段'}
 f.reads[1].resolve({...ready,count:3,running:true,messages:[old,prompt,reply]});await tick()
 assert.equal(other.state().partial,reply.content)
 assert.deepEqual(other.state().snap.messages,[old,prompt])
 delta('earlier','迟到的上一轮')
 delta('incoming','与第三段')
 for(const fn of f.frames)fn()
 assert.equal(other.state().partial,'第一段与第二段与第三段')
 f.sends[0].resolve({issue:null});await tick()
 f.reads[2].resolve({...ready,count:3,messages:[old,prompt,{...reply,content:'完整内容'}]});await tick()
 assert.equal(other.state().partial,'')
 assert.equal(other.state().snap.messages.at(-1).content,'完整内容')
 other.dispose()
})

test('split resize honors usable width for both panels and narrows safely as the third picker opens',()=>{
 const {paneLayout}=require('../src/features/session/pane-layout.cjs')
 const two=paneLayout([1,1,1],2,1200,false)
 const left=two.resize(0,-Infinity),right=two.resize(0,Infinity)
 assert.deepEqual(left,[.6,1.4,1])
 assert.deepEqual(right,[1.4,.6,1])
 assert.ok(Math.abs((two.resize(0,64)[0]-1)*two.unit-64)<.01)
 for(const [count,width,adding] of [[2,741,false],[2,1100,true],[3,1100,false],[3,1366,false]]){
  const lay=paneLayout(right,count,width,adding)
  for(const i of count===2?[0]:[0,1]){
   assert.ok(lay.ratios.slice(0,count).every(r=>r*lay.unit>=319.99))
   const {min,max,now}=lay.bounds(i)
   assert.ok(min<=now&&now<=max)
   for(const dx of [-1000,-12,12,1000]){
    const after=lay.resize(i,dx).slice(0,count)
    assert.ok(after.every(r=>r*lay.unit>=319.99))
    assert.ok(Math.abs(after.reduce((a,b)=>a+b,0)-count)<1e-6)
   }
  }
 }
})
