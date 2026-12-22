'use strict'
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {DatabaseSync} = require('node:sqlite')
const fs = require('node:fs')
const path = require('node:path')
const {tmpdir} = require('node:os')
const A = 'a'.repeat(32)
const B = 'b'.repeat(32)

function open(t, filename = ':memory:') {
  const db = new DatabaseSync(filename)
  t.after(() => {
    if (db.isOpen) db.close()
    if (filename !== ':memory:') {
      fs.unlinkSync(filename)
      fs.rmdirSync(path.dirname(filename))
    }
  })
  const ids = require('../runtime/out/main/db/p621Schema').applyP621Schemas(db)
  const dir = path.join(__dirname, '../extensions/out/main/db/p621Schema')
  for (const file of fs.readdirSync(dir).filter(f => /^\d.*\.js$/.test(f)).sort()) {
    const migration = require(path.join(dir, file))
    for (const sql of migration.sql) db.exec(sql)
    ids.push(migration.id)
  }
  assert.equal(new Set(ids).size, 24)
  const {createLibrary} = require('../src/library.cjs')
  return {db, run: createLibrary(db).run}
}

test('an explicit save survives a fresh SQLite connection without exposing other scopes', t => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'patter-memory-'))
  const file = path.join(dir, 'memory.db')
  const first = open(t, file)
  assert.deepEqual(first.run({action:'list', scope:A}), {items:[], total:0})
  const {items:[saved]} = first.run({action:'save', scope:A, text:'  项目甲\n本地复核  '})
  assert.equal(saved.text, '项目甲\n本地复核')
  assert.ok(saved.id && saved.updatedAt > 0)
  first.run({action:'save', scope:B, text:'项目乙'})
  first.run({action:'save', scope:'global', text:'共享准则'})
  first.db.close()
  first.db.open()
  const {run} = require('../src/library.cjs').createLibrary(first.db)
  assert.deepEqual(run({action:'list', scope:A}), {items:[saved], total:1})
  assert.deepEqual(run({action:'list', scope:'global'}).items.map(i=>i.text), ['共享准则'])
  assert.deepEqual(run({action:'list', scope:B}).items.map(i=>i.text), ['项目乙'])
})

test('invalid actions, scopes and unbounded inputs fail before writes', t => {
  const {run} = open(t)
  for (const scope of [undefined, '', 'a'.repeat(31), 'F'.repeat(32), ['global'], 'C:/actual/path']) {
    assert.throws(() => run({action:'save', scope, text:'禁止写入'}))
  }
  for (const text of [undefined, 77, {}, '  \r\n', 'x\0x', '\ud800', '长'.repeat(16385)]) {
    assert.throws(() => run({action:'save', scope:A, text}))
  }
  for (const query of [false, '长'.repeat(129), '\0']) {
    assert.throws(() => run({action:'save', scope:A, text:'无效查询', query}))
  }
  for (const id of [undefined, '', 'x'.repeat(129)]) {
    assert.throws(() => run({action:'remove', scope:A, id}))
  }
  assert.throws(() => run({action:'unknown', scope:A}))
  assert.equal(run({action:'list', scope:A}).total, 0)
})

test('only redacted text is stored in the note and every indexed chunk', t => {
  const {db, run} = open(t)
  const secret = 'sk-' + 'x'.repeat(30)
  const result = run({action:'save', scope:A, text:secret + ' 继续'})
  assert.equal(result.items[0].text, '[REDACTED_SECRET] 继续')
  const chunk = db.prepare('SELECT * FROM kb_chunks').get()
  assert.equal(chunk.text_content, '[REDACTED_SECRET] 继续')
  const note = db.prepare('SELECT * FROM agent_memories').get()
  assert.equal(JSON.stringify([note, chunk]).includes(secret), false)
})

test('failed indexing rolls back the entire save and preserves an outer transaction', t => {
  const {db, run} = open(t)
  db.exec("CREATE TRIGGER stop_insert BEFORE INSERT ON kb_chunks WHEN NEW.chunk_index=1 BEGIN SELECT RAISE(ABORT, 'blocked'); END")
  db.exec('BEGIN')
  assert.throws(() => run({action:'save', scope:A, text:'重复'.repeat(512)}), /blocked/)
  assert.equal(run({action:'list', scope:A}).total, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM kb_chunks').get().n, 0)
  assert.equal(db.prepare('SELECT count(*) n FROM kb_collections').get().n, 0)
  db.exec('COMMIT')
})

test('mid-word, Unicode and literal punctuation searches return exact scoped evidence', t => {
  const {db, run} = open(t)
  const phrase = '短片复核 🪷 SQLite_%'
  const text = '甲'.repeat(511) + '🌊' + '乙'.repeat(376) + phrase + '尾'.repeat(15000)
  const id = run({action:'save', scope:A, text}).items[0].id
  run({action:'save', scope:A, text:'孤立词 SQLite_A'})
  run({action:'save', scope:B, text:phrase})
  run({action:'save', scope:'global', text:phrase})
  for (const query of [phrase, '复核', 'lite_%', '🪷']) {
    const result = run({action:'list', scope:A, query})
    assert.equal(result.total, 1)
    const [item] = result.items
    assert.equal(item.id, id)
    assert.equal(item.text, text)
    assert.ok(item.excerpt.toLowerCase().includes(query.toLowerCase()))
    assert.ok(item.excerpt.length < 300 && text.includes(item.excerpt))
    const chunk = db.prepare('SELECT text_content FROM kb_chunks WHERE chunk_id=?').get(item.chunkId)
    assert.ok(chunk.text_content.includes(item.excerpt))
  }
  assert.deepEqual(run({action:'list', scope:A, query:"' OR 1=1 --"}), {items:[], total:0})
  assert.equal(db.prepare('SELECT count(*) n FROM kb_chunks WHERE instr(text_content, ?)').get('�').n, 0)
})

test('incremental chunks stay well-formed without losing or repeating a split surrogate pair', () => {
  const {chunkDocumentIncremental} = require('../extensions/out/main/p621/localGraphIndex770.js')
  const doc = {sourcePath:'note', text:'a🌊b🌊c'}
  for (const chunkSize of [1, 2, 5]) {
    const {allChunks} = chunkDocumentIncremental(doc, {chunkSize, chunkOverlap:0})
    assert.ok(allChunks.every(c => c.text && c.text.isWellFormed()))
    assert.equal(allChunks.map(c => c.text).join(''), doc.text)
  }
})

test('repeated passages produce one citation per source and a stale chunk cannot supply a quote', t => {
  const {run, db} = open(t)
  const text = '重复段落🌱\n'.repeat(500)
  run({action:'save', scope:A, text})
  const result = run({action:'list', scope:A, query:'重复段落'})
  assert.equal(result.items.length, 1)
  assert.equal(result.total, 1)
  const [source] = result.items
  db.prepare('UPDATE kb_chunks SET text_content=? WHERE chunk_id=?').run('已删除的旧片段', source.chunkId)
  assert.throws(() => run({action:'list', scope:A, query:'旧片段'}), /摘录/)
})

test('strong repeated lexical evidence outranks a recent incidental mention', t => {
  const {run} = open(t)
  const relevant = run({action:'save', scope:A, text:'Studio Studio Studio'}).items[0]
  run({action:'save', scope:A, text:'Studio ' + 'other words '.repeat(14)})
  run({action:'save', scope:A, text:'Studio ' + 'other words '.repeat(18)})
  const {items} = run({action:'list', scope:A, query:'Studio'})
  assert.equal(items[0].id, relevant.id)
})

test('removal cannot cross scopes and clears every matching chunk even after reopening', t => {
  const file = path.join(fs.mkdtempSync(path.join(tmpdir(), 'patter-memory-')), 'memory.db')
  const {db, run} = open(t, file)
  const text = 'same needle'.repeat(130)
  const id = run({action:'save', scope:A, text}).items[0].id
  const before = db.prepare('SELECT count(*) n FROM kb_chunks').get().n
  assert.ok(before > 1)
  run({action:'save', scope:B, text})
  run({action:'remove', scope:B, id})
  assert.equal(run({action:'list', scope:A, query:'needle'}).total, 1)
  assert.equal(run({action:'remove', scope:A, id}).total, 0)
  db.close()
  db.open()
  const reopened = require('../src/library.cjs').createLibrary(db)
  assert.deepEqual(reopened.run({action:'list', scope:A, query:'needle'}), {items:[], total:0})
  assert.equal(reopened.run({action:'list', scope:B, query:'needle'}).total, 1)
  assert.equal(db.prepare('SELECT count(*) n FROM kb_chunks').get().n, before)
})

test('results are bounded, newest first, with older notes searchable beyond the list limit', t => {
  const {run} = open(t)
  for (let i = 0; i < 55; i++) run({action:'save', scope:A, text:'note '+i+' end'})
  const recent = run({action:'list', scope:A})
  assert.equal(recent.items.length, 50)
  assert.equal(recent.total, 55)
  assert.equal(recent.items[0].text, 'note 54 end')
  assert.equal(run({action:'list', scope:A, query:'note 0 end'}).total, 1)
  assert.equal(run({action:'list', scope:A, query:'note'}).items.length, 50)
})
