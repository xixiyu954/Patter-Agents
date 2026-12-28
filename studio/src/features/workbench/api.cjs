'use strict'
async function call(action,project,params={}){
 const reply=await window.patter.studioDesk({...params,domain:'workbench',action,key:project?.key,revision:project?.revision})
 if(!reply?.ok)throw Error(reply?.error||'读取失败，请重试。')
 return reply.data
}
const favoritesKey='patter.workbench.bookmarks.v1'
function favorites(){
 try{
  const paths=JSON.parse(localStorage.getItem(favoritesKey)||'[]')
  if(Array.isArray(paths))return paths.filter(p=>typeof p==='string'&&p.length<=1024&&/^[a-z]:[\\/].+/i.test(p)).slice(0,6)
 }catch{}
 return []
}
function storeFavorites(paths){localStorage.setItem(favoritesKey,JSON.stringify(paths))}
module.exports={call,favorites,storeFavorites,copy:text=>navigator.clipboard.writeText(text)}
