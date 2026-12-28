'use strict'
const {insertion,locate}=require('../../attachments.cjs')

// A slot is the existing, stable sessionState.scope(repo, id) object. It is
// different even for identical names in two windows. Never retain a File,
// preview, or path. Returning to a view can only offer to undo visible text.
const accepted=new WeakMap()
function inspect(slot,draft){
 const applied=accepted.get(slot)
 return {applied,index:applied?locate(draft,applied.block):-1}
}
function accept(slot,draft,item,position,previous){
 // HTML textarea values use LF even when a selected Windows file has CRLF.
 // Match that representation before computing caret and undo offsets.
 const text=item.text.replace(/\r\n?/g,'\n')
 const {next,start,block}=insertion(draft,{name:item.name,text},position)
 accepted.set(slot,{name:item.name,block,previous})
 return {draft:next,at:start+block.length}
}
function forget(slot,applied){
 if(applied&&accepted.get(slot)===applied)accepted.delete(slot)
}
module.exports={inspect,accept,forget}
