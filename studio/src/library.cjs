'use strict'
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

// The packaged main process places these modules beside this adapter.
const modules = fs.existsSync(path.join(__dirname, 'memoryService640.js'))
  ? __dirname : path.join(__dirname, '../extensions/out/main/p621')
const {redactSecrets} = require(path.join(modules, 'memoryService640.js'))
const {chunkDocumentIncremental, DEFAULT_CHUNK_SIZE} = require(path.join(modules, 'localGraphIndex770.js'))
const {bm25ScoreChunks, reciprocalRankFusion, verifyCitationsStrict} = require(path.join(modules, 'hybridRrfCitation770.js'))

const MAX_QUERY = 128
const MAX_TEXT = 16384
const LIMIT = 50

function checkedText(value, max) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0') || !value.isWellFormed()) {
    throw new TypeError('请输入有效文本，最多 ' + max + ' 个字符')
  }
  return value.trim()
}

function rank(rows, query) {
  // The SQL filter requires a literal match. Fuse freshness and BM25 only
  // within the selected scope, using one piece of evidence per note.
  const chunks = rows.map(r => ({chunkId:r.chunkId, text:r.passage}))
  const ranked = reciprocalRankFusion([chunks, bm25ScoreChunks(chunks, query)], {weights:[1, 2]})
  const byChunk = new Map(rows.map(r => [r.chunkId, r]))
  const length = Array.from(query).length
  const items = ranked.map(({chunkId}) => {
    const {id, text, updatedAt, passage, pos} = byChunk.get(chunkId)
    // SQLite instr() counts Unicode code points, not UTF-16 code units.
    const start = pos - 1
    const excerpt = Array.from(passage).slice(Math.max(0, start - 30), start + length + 30).join('')
    return {id, text, updatedAt, excerpt, chunkId}
  })
  const claims = items.map(i => ({claimId:i.id, verbatimQuote:i.excerpt, citedChunkIds:[i.chunkId]}))
  // Verify against the authoritative note, independent of the indexed copy.
  if (!verifyCitationsStrict(claims, rows).allGrounded) throw Error('无法验证记忆摘录')
  return {items, total:rows[0]?.total ?? 0}
}

function createLibrary(db) {
  // Store the full note in summary. The source is a logical ID, never a file.
  const insert = db.prepare(`
    INSERT INTO agent_memories (id, namespace, scope_agent, title, summary, markdown_relpath, created_at, updated_at)
    VALUES (?, ?, 'studio', ?, ?, ?, ?, ?)`)
  const collection = db.prepare(`
    INSERT INTO kb_collections (collection_id, name, embedding_model, embedding_dim,
      chunk_size, chunk_overlap, created_at, updated_at)
    VALUES (?, '工作室记忆', 'none', 0, ?, ?, ?, ?)
    ON CONFLICT(collection_id) DO UPDATE SET updated_at=excluded.updated_at`)
  const chunk = db.prepare(`
    INSERT INTO kb_chunks (chunk_id, collection_id, source_path, chunk_index, content_hash, text_content, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
  const remove = db.prepare("DELETE FROM agent_memories WHERE namespace=? AND scope_agent='studio' AND id=?")
  const unindex = db.prepare("DELETE FROM kb_chunks WHERE collection_id=? AND source_path=?")
  const unlink = db.prepare("DELETE FROM memory_links WHERE source_id=? OR target_id=?")
  const clean = db.prepare(`
    DELETE FROM kb_collections WHERE collection_id=?
      AND NOT EXISTS (SELECT 1 FROM kb_chunks WHERE collection_id=?)`)
  const count = db.prepare("SELECT count(*) AS total FROM agent_memories WHERE namespace=? AND scope_agent='studio'")
  const list = db.prepare(`
    SELECT id, summary AS text, updated_at AS updatedAt FROM agent_memories
    WHERE namespace=? AND scope_agent='studio' ORDER BY updated_at DESC, rowid DESC LIMIT ?`)
  const search = db.prepare(`
    WITH hits AS (
      SELECT source_path, chunk_id, row_number() OVER (PARTITION BY source_path ORDER BY chunk_index) AS n
      FROM kb_chunks WHERE collection_id=? AND instr(lower(text_content), lower(?))>0
    )
    SELECT m.id, m.summary AS text, m.updated_at AS updatedAt, c.chunk_id AS chunkId,
           c.text_content AS passage, instr(lower(c.text_content), lower(?)) AS pos, count(*) OVER () AS total
    FROM hits h JOIN agent_memories m ON m.id=h.source_path JOIN kb_chunks c ON c.chunk_id=h.chunk_id
    WHERE h.n=1 AND m.namespace=? AND m.scope_agent='studio'
    ORDER BY m.updated_at DESC, m.rowid DESC LIMIT ?`)

  function save(scope, collectionId, body, prior) {
    const id = prior?.id ?? randomUUID()
    const now = Math.max(Date.now(), (prior?.updatedAt ?? 0) + 1)
    const title = Array.from(body.split('\n', 1)[0]).slice(0, 80).join('')
    if (prior) {
      const changed=db.prepare("UPDATE agent_memories SET title=?,summary=?,updated_at=? WHERE id=? AND namespace=? AND scope_agent='studio' AND updated_at=?").run(title,body,now,id,scope,prior.updatedAt)
      if (!changed.changes) throw Error('记忆已更改或移除，请刷新后重试')
      unindex.run(collectionId,id)
    } else insert.run(id, scope, title, body, 'memory:' + id, now, now)
    // Overlap covers a whole query, including a match across two chunks.
    collection.run(collectionId, DEFAULT_CHUNK_SIZE, MAX_QUERY, now, now)
    const {allChunks} = chunkDocumentIncremental({sourcePath:id, text:body}, {chunkOverlap:MAX_QUERY})
    for (const c of allChunks) {
      chunk.run(c.chunkId, collectionId, id, c.chunkIndex, c.contentHash, c.text, now)
    }
  }

  function run({action, scope, query = '', text, id, updatedAt}) {
    if (typeof scope !== 'string' || !/^(?:global|[a-f0-9]{32})$/.test(scope)) throw new TypeError('无效的记忆范围')
    if (!['list', 'save', 'edit', 'remove'].includes(action)) throw new TypeError('无效的记忆操作')
    query = checkedText(query, MAX_QUERY)
    if (action==='edit' && !Number.isSafeInteger(updatedAt)) throw Error('请先重新打开记忆')
    if (action === 'save' || action === 'edit') {
      text = redactSecrets(checkedText(text, MAX_TEXT))
      if (!text) throw new TypeError('记忆内容不能为空')
    }
    if (['remove','edit'].includes(action) && (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))) {
      throw new TypeError('无效的记忆编号')
    }
    const collectionId = 'studio-memory:' + scope
    const current = () => query
      ? rank(search.all(collectionId, query, query, scope, LIMIT), query)
      : {items:list.all(scope, LIMIT).map(row => ({...row})), total:count.get(scope).total}
    if (action === 'list') return current()
    db.exec('SAVEPOINT studio_library')
    try {
      if (action === 'save' || action === 'edit') save(scope, collectionId, text,action==='edit'?{id,updatedAt}:null)
      else if (remove.run(scope, id).changes) {
        unindex.run(collectionId, id)
        unlink.run(id, id)
        clean.run(collectionId, collectionId)
      }
      const result = current()
      db.exec('RELEASE studio_library')
      return result
    } catch (error) {
      db.exec('ROLLBACK TO studio_library; RELEASE studio_library')
      throw error
    }
  }

  return {run}
}

module.exports = {createLibrary}
