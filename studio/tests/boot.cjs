// Delay only the initial profile reply, then check the user's early selections.
module.exports=async function verifyFirstLoad(app,page,input){
 await app.evaluate(({ipcMain})=>{
  const original=ipcMain._invokeHandlers.get('patter:bootstrap')
  const gate=new Promise(resolve=>{globalThis.__unblock=resolve})
  ipcMain._invokeHandlers.set('patter:bootstrap',async(...args)=>{
   const data=await original(...args)
   await gate
   if (!data.conversations?.length) throw Error('expected fixture conversation')
   data.conversations[0]={...data.conversations[0],reasoningEffort:'high',contextBudgetK:128}
   globalThis.__bootCompleted=true
   return data
  })
 })
 await page.reload()
 await input.waitFor({state:'attached',timeout:45000})
 const tiers=page.locator('.p6-tier-box')
 const first=tiers.first().getByText('关闭',{exact:true})
 const cap=tiers.last().getByText('32K',{exact:true})
 await first.click()
 await cap.click()
 await app.evaluate(()=>globalThis.__unblock())
 await page.waitForFunction(()=>document.querySelector('.p6-stage-top')?.innerText.includes('玉简对话')&&document.querySelector('.p6-stage-top')?.innerText.match(/\([1-9]/),null,{timeout:45000})
 const assert=require('node:assert/strict')
 assert.equal(await app.evaluate(()=>globalThis.__bootCompleted),true)
 assert.equal(await first.getAttribute('aria-pressed'),'true','late conversation must not overwrite effort')
 assert.equal(await cap.getAttribute('aria-pressed'),'true','late conversation must not overwrite context')
 console.log('PASS delayed bootstrap')
}
