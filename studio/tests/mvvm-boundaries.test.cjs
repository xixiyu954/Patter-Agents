'use strict'
// An architectural regression check for first-party JSX, not an IPC permission check.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {isBuiltin} = require('node:module')
const esbuild = require('esbuild')
const src = path.resolve(__dirname, '../src')

// Follow the actual package manifest as services are added. plan.js contains
// shared pure analysis and may also run in the renderer.
const mainModules = new Set(Object.entries(require('../src/install.cjs').additions())
  .filter(([dest, file]) => dest.startsWith('out/main/') && file.startsWith('src/') && file !== 'src/plan.js')
  .map(([, file]) => file.slice('src/'.length)))

// Only two shared pure computations remain. IPC and service calls have no allowance.
const sharedComputations = {
  'Hub.jsx': ['import:live/hub-core.cjs'],
  'Media.jsx': ['import:../extensions/out/main/p621/liveSpeechVad870.js'],
}

// Parse JSX with the compiler already pinned by studio. Scoped replacements
// distinguish the local fetch() in decisions-view.jsx from network access.
// ES imports and CommonJS edges are metadata only. No view code is evaluated.
const globals = ['ipcRenderer','fetch','WebSocket','XMLHttpRequest','EventSource']
const define = Object.fromEntries(['window.','globalThis.','self.',''].flatMap(prefix =>
  ['patter', ...globals].map(name=>[prefix+name,'__mvvm_'+name])
))
function scan(file, contents) {
  const result = esbuild.buildSync({
    stdin:{contents,loader:'jsx',sourcefile:file}, bundle:true, external:['*'],
    format:'esm', write:false, treeShaking:false, metafile:true, define
  })
  const effects = []
  for (const {imports} of Object.values(result.metafile.inputs)) {
    for (const edge of imports) {
      const target = edge.path.startsWith('.') ? path.posix.join(path.posix.dirname(file),edge.path) : edge.path
      if (isBuiltin(target) || mainModules.has(target) || /^(?:electron(?:\/|$)|live\/|chat932\/|main\/)|(?:^|\/)out\/main\/|-store\.cjs$/.test(target)) {
        effects.push('import:'+target)
      }
    }
  }
  const code = result.outputFiles[0].text.replaceAll('?.','.')
  for (const match of code.matchAll(/\b__mvvm_(\w+)((?:\.\w+)*)/g)) {
    effects.push(match[1] === 'patter' ? match[2].slice(1)||'bridge' : match[1])
  }
  return effects
}

test('new views cannot directly use IPC, a main process service or a forwarding transport', () => {
  for (const [snippet,expected] of [
    ['window.patter.studioDesk({domain:"live"})','studioDesk'],
    ['window["patter"]?.chat.abort("id")','chat.abort'],
    ['const bridge = globalThis.patter; bridge.studioDesk({})','bridge'],
    ['ipcRenderer.invoke("x")','ipcRenderer'],
    ['import {ipcRenderer} from "electron"; ipcRenderer.send("x")','import:electron'],
    ['require("../../handoff-store.cjs")','import:handoff-store.cjs'],
    ['require("../../live/loopback.cjs")','import:live/loopback.cjs'],
    ['require("../../flows.cjs")','import:flows.cjs'],
    ['require("../../library.cjs")','import:library.cjs'],
    ['require("../../lab.cjs")','import:lab.cjs'],
    ['import("node:http")','import:node:http'],
    ['fetch("/proxy")','fetch'],
    ['new WebSocket("ws://localhost")','WebSocket']
  ]) {
    assert.ok(scan('features/example/View.jsx', snippet).includes(expected), snippet)
  }
})

test('comments, visible copy, injected callbacks and locally scoped helpers do not count', () => {
  const view = '/* window.patter.studioDesk() */ function fetch(id){return id}; export const View=({stop})=><button onClick={stop}>{fetch("window.patter")}</button>'
  assert.deepEqual(scan('View.jsx',view),[])
  assert.deepEqual(scan('View.jsx', 'const {analyze}=require("./plan.js")'),[])
})

test('views may only share two pure calculations with the main bundle', () => {
  const actual = {}
  for (const file of fs.readdirSync(src, {recursive:true}).filter(name=>name.endsWith('.jsx'))) {
    const effects = scan(file.split(path.sep).join('/'), fs.readFileSync(path.join(src,file),'utf8'))
    if (effects.length) actual[file.split(path.sep).join('/')] = effects.sort()
  }
  const expected = Object.fromEntries(Object.entries(sharedComputations).map(([key,items])=>[key,[...items].sort()]))
  assert.deepEqual(actual, expected, 'New views get no IPC or service allowance. Drop stale exceptions when migrating.')
})
