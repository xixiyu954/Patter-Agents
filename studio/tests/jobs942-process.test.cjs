'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const path=require('node:path')
const home=process.env.PATTER_TEST_REPORT
const isolated=process.platform==='win32'&&process.env.PATTER_TEST_PORTABLE==='1'&&home&&process.env.USERNAME==='PatterFixture'
test('独立 Electron 实测 · 主从进程归属、取消、续测、自动完成和退出回收',{
 skip:isolated?false:'需 Windows 便携隔离测试环境'
},()=>{
 const exe=require('electron')
 const userData=path.join(home,'jobs-electron')
 const result=spawnSync(exe,['--user-data-dir='+userData,'--disable-gpu',path.join(__dirname,'jobs942-process.cjs')],{
  cwd:__dirname,windowsHide:true,encoding:'utf8',timeout:30000
 })
 console.log(result.stdout)
 assert.equal(result.status,0,String(result.error||'')+'\n'+result.stderr)
 assert.match(result.stdout,/disposed \d+/)
})
