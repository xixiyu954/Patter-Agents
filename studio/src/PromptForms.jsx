'use strict'
const model=require('./pocket-model.cjs')
const store=require('./pocket-session.cjs')
module.exports=function createForms(React,Icon,tid,locationName){
 const {useState,useLayoutEffect,useRef}=React
 return function Forms({scope,insert,p,scratch,write,placement}){
  const [rows,setRows]=useState([])
  const selected=scratch.selected||'brief',edit=scratch.edit
  const root=useRef(null)
  const [disarm,ask]=useState(false)
  const setEdit=edit=>write({...scratch,edit})
  const cancel=()=>{setEdit(null);ask(false);warn('')}
  useLayoutEffect(()=>{
   const el=root.current
   if(!el)return
   const input=el.querySelector('input:not([type=checkbox]),textarea')||el.querySelector('select')
   input?.focus({preventScroll:true})
  },[!!edit,selected,rows])

  const [error,warn]=useState(''),[deleting,confirm]=useState(false)
  useLayoutEffect(()=>{try{setRows(store.forms(scope))}catch(e){warn(e.message)}},[scope])
  const list=[...model.presets,...rows],form=list.find(r=>r.id===selected)||list[0]
  const custom=form.id.startsWith('u-')
  const entry=scratch.inputs?.[form.id]
  const values=entry?.body===form.body?entry.values:{}
  function nextInputs(data){
   const inputs={...scratch.inputs}
   if(data)inputs[form.id]={values:data,body:form.body}
   else delete inputs[form.id]
   return inputs
  }
  const setValues=values=>write({...scratch,selected:form.id,inputs:nextInputs(values)})
  const pick=(id,inputs=scratch.inputs)=>{write({selected:id,inputs,edit:null});warn('');confirm(false);ask(false)}
  const dirty=Object.keys(values).length>0
  const pending=id=>scratch.inputs?.[id]?'  ·  暂存':''
  const reset=()=>{
   const target=root.current?.querySelector('textarea,input,[data-testid=pocket-field]')
   target?.focus({preventScroll:true})
   pick(form.id,nextInputs(null))
  }
  const focusField=i=>root.current?.querySelectorAll('[data-testid=pocket-field]')[i]?.focus()
  useLayoutEffect(()=>{if(!dirty&&!edit&&document.activeElement===document.body)focusField(0)},[dirty])
  function preview(){
   if(output)return output
   const parts=[]
   let offset=0
   for(const match of form.body.matchAll(/\{\{([^{}\r\n]{1,220})\}\}/gu)){
    const name=match[1].split('|')[0].trim().replace(/:长文本$/u,'').trim()
    const index=fields.findIndex(x=>x.key===name)
    const value=Object.hasOwn(values,name)?values[name].trim():fields[index]?.choices[0]
    parts.push(form.body.slice(offset,match.index),value||<button className="pp-slot" key={match.index} onClick={()=>focusField(index)} title={'填写'+name}>{name}</button>)
    offset=match.index+match[0].length
   }
   return <>{parts}{form.body.slice(offset)}</>
  }
  function save(remove){
   try{
    const updated=store.writeForm(scope,remove?form:edit,remove)
    const inputs={...scratch.inputs}
    if(remove||inputs[edit.id]?.body!==edit.body)delete inputs[remove?form.id:edit.id]
    setRows(updated);pick(remove?'brief':edit.id,inputs)
   }catch(e){warn(e.message)}
  }
  const fields=model.fields(form.body)
  let output='',err=''
  try{output=model.fill(form.body,{...Object.fromEntries(fields.map(f=>[f.key,f.choices[0]||''])),...values})}catch(e){err=e.message}
  const apply=()=>{if(output&&!p.disabled&&!disarm&&!deleting&&insert(output))pick(form.id,nextInputs(null))}
  function keys(e){
   if(e.nativeEvent.isComposing||e.keyCode===229||!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey)return
   if(edit&&!disarm&&e.key.toLowerCase()==='s'){e.preventDefault();if(!e.repeat)save(false)}
   else if(!edit&&e.key==='Enter'){e.preventDefault();if(!e.repeat)apply()}
  }
  if(edit)return <div ref={root} className="pp-stack" onKeyDown={keys}>
   <label>名称<input {...tid('name')} value={edit.title} maxLength={48} placeholder="例如，会议纪要" onChange={e=>setEdit({...edit,title:e.target.value})}/></label>
   <label>提示词<textarea {...tid('body')} rows={6} maxLength={6000} placeholder="把本次会议的记录整理给{{读者}}。" value={edit.body} onChange={e=>setEdit({...edit,body:e.target.value})}/></label>
   <p>用 {'{{主题}}'} 添加输入框，{'{{内容:长文本}}'} 接收长文，{'{{语气|正式|简洁}}'} 提供选项。仅保存名称和提示词，请勿写入密钥。</p>
   {error&&<p role="alert">{error}</p>}
   <div className="pp-line pp-bottom">
    {disarm?<><p>放弃这次修改？</p><button onClick={()=>ask(false)}>继续编辑</button><button className="pp-warn" {...tid('discard-edit')} onClick={cancel}>放弃修改</button></>:<>
     <small>本窗口暂存 · Esc 收起</small>
     <button onClick={()=>edit.body||edit.title?ask(true):cancel()}>取消</button>
     <button className="pp-main" {...tid('save')} aria-keyshortcuts="Control+s" onClick={()=>save(false)}>保存到{locationName(p)}<kbd>Ctrl S</kbd></button>
    </>}
   </div>
  </div>
  return <div ref={root} className="pp-stack" onKeyDown={keys}>
   <div className="pp-line"><select aria-label="选择提示应用" {...tid('form')} value={form.id} onChange={e=>pick(e.target.value)}>
    <optgroup label="内置">{model.presets.map(f=><option value={f.id} key={f.id}>{f.title}{pending(f.id)}</option>)}</optgroup>
    {!!rows.length&&<optgroup label="我的应用">{rows.map(f=><option value={f.id} key={f.id}>{f.title}{pending(f.id)}</option>)}</optgroup>}
   </select>
   <button {...tid('create')} onClick={()=>{warn('');setEdit({title:'',body:'',id:'u-'+crypto.randomUUID()})}}><Icon n="plus"/>新建</button>
   <button onClick={()=>setEdit(custom?form:{...form,id:'u-'+crypto.randomUUID(),title:form.title+' 副本'})}>{custom?'编辑':'另存为'}</button>
   {custom&&<button onClick={()=>confirm(!deleting)}>删除</button>}</div>
   {deleting&&<div className="pp-line">移除此应用？<button onClick={()=>confirm(false)}>保留</button><button className="pp-warn" onClick={()=>save(true)}>确认删除</button></div>}
   {fields.map(f=>{
    const props={value:Object.hasOwn(values,f.key)?values[f.key]:f.choices[0]??'',onChange:e=>setValues({...values,[f.key]:e.target.value}),...tid('field')}
    return <label key={f.key}>{f.key}{f.type==='select'?<select {...props}>{f.choices.map(x=><option key={x}>{x}</option>)}</select>:f.type==='area'?<textarea {...props} rows={4} maxLength={8192} placeholder={'粘贴或输入'+f.key+'…'}/>:<input {...props} maxLength={8192}/>}</label>
   })}
   <div><h3>草稿预览</h3><div className="pp-preview" {...tid('preview')}>{preview()}</div></div>
   {error&&<p role="alert">{error}</p>}
   <div className="pp-line pp-bottom">
    <p>{err||placement}</p>
    {dirty&&<button {...tid('reset')} title="只清空这个应用的暂存内容" onClick={()=>ask(!disarm)}>{disarm?'保留':'清空'}</button>}
    {disarm?<button className="pp-warn" {...tid('discard')} onClick={reset}>确认清空</button>:<button className="pp-main" disabled={!output||!!p.disabled} {...tid('apply')} aria-keyshortcuts="Control+Enter" onClick={apply}>插入草稿<kbd>Ctrl ↵</kbd></button>}
   </div>
  </div>
 }
}
