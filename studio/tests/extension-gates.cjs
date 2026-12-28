'use strict'
// Run from the Studio tree. No edits to the frozen runtime or a previously built application.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')

const root = fs.realpathSync(path.resolve(__dirname, '..'))
const build = path.join(root, 'build')
const portable = process.argv.includes('--portable')
const slot = process.env.PATTER_PORTABLE_SLOT || 'portable'
assert.match(slot,/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/)
const expected = {
  '630-650-sprint': 7, '660-workflow': 7, '700-convergence': 5,
  '710-browser-agent': 7, '720-mcp-skills': 7, '730-router-budget': 7,
  '740-voice-companion': 7, '750-e2ee-sync': 7, '760-eval-observability': 7,
  '770-local-graph-rag': 7, '780-proactive-daemon': 7, '790-im-bridge-hitl': 7,
  '800-convergence-preflight': 8, '810-local-cluster-hybrid': 7,
  '820-sandbox-snapshot': 4, '830-a2a-blackboard': 3, '840-plugin-audit': 3,
  '850-chaos-soak': 4, '860-release-freeze': 2,
  '870-real-hardware-soak': 8, '880-live-dispatch-guard': 8, '890-safe-migration': 7,
  '900-ga-release-gate': 7, '870-900-hardening': 8
}

function checkDirectory(dir) {
  assert.ok(path.isAbsolute(dir) && fs.lstatSync(dir).isDirectory(), 'Expected an ordinary directory')
  assert.equal(fs.realpathSync.native(dir), dir, 'Refusing redirected directory')
}

function cleanStage(stage) {
  checkDirectory(build)
  checkDirectory(stage)
  assert.equal(path.dirname(stage), build)
  assert.match(path.basename(stage), /^extension-gates-[a-zA-Z0-9]{6}$/)
  // Descend only after rejecting links, including directory junctions.
  const inspect = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      assert.ok(entry.isFile() || entry.isDirectory(), 'Unexpected link or special file in test directory')
      if (entry.isDirectory()) {
        const child = path.join(dir, entry.name)
        checkDirectory(child)
        inspect(child)
      }
    }
  }
  inspect(stage)
  fs.rmSync(stage, { recursive: true, maxRetries: 3 })
}

function runSuite(stage, name, count) {
  const file = 'verify-' + name
  const env = {
    SystemRoot: process.env.SystemRoot, TEMP: stage, TMP: stage, TMPDIR: stage,
    PATTER_STUDIO_ROOT: root, PATTER_PORTABLE_SLOT:slot, PATTER_PORTABLE: portable ? '1' : '0',
    NODE_PATH: process.env.NODE_PATH
  }
  const args = ['--permission', '--allow-fs-read=' + root, '--allow-fs-write=' + stage]
  if (portable) {
    const modules = path.resolve(require.resolve('@electron/asar'), '../../../..')
    assert.equal(path.basename(modules), 'node_modules')
    args.push('--allow-fs-read=' + modules)
  }
  args.push(path.join(stage, 'tools', file + '.js'))
  // Node's permission model disallows creating links in a restricted child.
  // Provide exactly one disposable junction without relaxing the child's filesystem sandbox.
  let link
  if (name === '890-safe-migration' || name === '870-900-hardening') {
    const hard = name === '870-900-hardening'
    const fixture = fs.mkdtempSync(path.join(stage, 'junction-'))
    const target = path.join(fixture, hard ? 'other' : 'Patter-Data')
    fs.mkdirSync(target)
    link = path.join(fixture, hard ? 'link' : 'appdata-patter-link')
    fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir')
    env.PATTER_LINK_FIXTURE = fixture
  }
  const child = spawnSync(process.execPath, args, {
    cwd: stage, env, timeout: 30000, windowsHide: true, encoding: 'utf8'
  })
  if (link && fs.existsSync(path.dirname(link)) && fs.lstatSync(link, {throwIfNoEntry:false})?.isSymbolicLink()) fs.unlinkSync(link)
  if (child.error) throw child.error
  assert.equal(child.status, 0, file + ' failed\n' + child.stderr + '\n' + child.stdout)
  const reports = child.stdout.trim().split(/\r?\n/).filter(line => line.startsWith('verify-'))
  assert.equal(reports.length, 1, file + ' requires one result')
  const result = /^([\w-]+): (?:ALL (\d+)\/(\d+) PASSED|(\d+) pass(?:ed)?, 0 fail(?:ed)?)$/.exec(reports[0])
  assert.ok(result && result[1] === file, 'Invalid test result for ' + file)
  const actual = Number(result[2] || result[4])
  assert.equal(actual, count, file + ' case count changed')
  if (result[3]) assert.equal(actual, Number(result[3]))
  console.log(child.stdout.trim())
  return actual
}

async function regressions(stage) {
  const load = name => require(path.join(stage, 'out/main/p621', name))
  const { auditSchemas } = load('l3Acceptance700')
  const { runWindowsReleasePreflight } = load('l4ReleasePreflight800')
  const { runL5ReleaseFreezeGate } = load('v8FinalConvergence860')
  const report = auditSchemas()
  assert.equal(report.tableCount, 67)
  assert.equal(report.indexCount, 49)
  assert.equal(report.journalMode, 'memory')
  console.log('SQLite:', report.applied.length, 'migrations twice,', report.tableCount, 'tables,',
    report.indexCount, 'explicit indexes, integrity', report.integrity)

  // Introduce faults in disposable module state only. Real DDL errors and no-op migrations must fail.
  const schema = require(path.join(stage, 'out/main/db/p621Schema/99l-release-freeze.js'))
  const sql = schema.sql
  try {
    schema.sql = ['CREATE TABLE invalid(']
    assert.throws(auditSchemas, /incomplete input/)
    schema.sql = ['SELECT 1']
    assert.throws(auditSchemas)
  } finally {
    schema.sql = sql
  }

  const options = { repoRoot: root }
  const missing = runWindowsReleasePreflight({ ...options, appOutDir: path.join(stage, 'absent') })
  assert.equal(missing.ok, false)
  assert.ok(missing.issues.some(issue => issue.includes('app.asar')))
  const approved = await runL5ReleaseFreezeGate(options)
  assert.ok(approved.ok, JSON.stringify(approved))
  const moduleFile = path.join(stage, 'out/main/p621/voiceSession740.js')
  const saved = fs.readFileSync(moduleFile)
  try {
    fs.appendFileSync(moduleFile, '\n// isolated byte mismatch\n')
    const changed = await runL5ReleaseFreezeGate(options)
    assert.equal(changed.ok, false)
    assert.notEqual(changed.bundleSha256, approved.bundleSha256)
  } finally {
    fs.writeFileSync(moduleFile, saved)
  }
  const voice = load('voiceSession740')
  const original = voice.sliceAudioFrames
  try {
    voice.sliceAudioFrames = () => []
    assert.equal((await runL5ReleaseFreezeGate(options)).ok, false)
  } finally {
    voice.sliceAudioFrames = original
  }
  const heater = load('memorySoakWatchdog850')
  const createWatchdog = heater.createMemorySoakWatchdog
  try {
    heater.createMemorySoakWatchdog = () => { throw new Error('deliberate test failure') }
    const rejected = await runL5ReleaseFreezeGate(options)
    assert.equal(rejected.ok, false)
    assert.deepEqual(rejected.failedModules, ['memorySoakWatchdog850'])
  } finally {
    heater.createMemorySoakWatchdog = createWatchdog
  }
  console.log('PASS negative regressions: malformed SQL, no-op migration, missing portable, altered module, inert export, failed module')
}

async function main() {
  assert.ok(process.argv.slice(2).every(arg => arg === '--portable'), 'Expected only --portable')
  assert.ok(process.allowedNodeEnvironmentFlags.has('--permission'), 'Node with --permission and node:sqlite required')
  fs.mkdirSync(build, { recursive: true })
  checkDirectory(build)
  const stage = fs.mkdtempSync(path.join(build, 'extension-gates-'))
  try {
    checkDirectory(stage)
    for (const src of ['runtime/out', 'extensions/out', 'extensions/tools', 'extensions/renderer-extension']) {
      fs.cpSync(path.join(root, src), path.join(stage, path.basename(src)), {
        recursive: true, force: false,
        filter(file, destination) {
          const stat = fs.lstatSync(file)
          assert.ok(stat.isFile() || stat.isDirectory(), 'Unexpected link in source')
          if (stat.isFile()) assert.ok(!fs.existsSync(destination), 'Extension overwrote baseline ' + file)
          return true
        }
      })
    }
    const tools = fs.readdirSync(path.join(stage, 'tools')).filter(f => f.startsWith('verify-') && f.endsWith('.js'))
    assert.deepEqual(tools.sort(), Object.keys(expected).map(name => 'verify-' + name + '.js').sort())
    const failed = []
    let passed = 0
    for (const [name, count] of Object.entries(expected)) {
      try {
        passed += runSuite(stage, name, count)
      } catch (error) {
        failed.push(name)
        console.error(error.message)
      }
    }
    console.log('Extension suites:', tools.length - failed.length, '/', tools.length, 'cases:', passed,
      '/', Object.values(expected).reduce((sum, n) => sum + n), portable ? '(portable required)' : '(source only)')
    assert.deepEqual(failed, [], 'Failed suites: ' + failed.join(', '))
    await regressions(stage)
  } finally {
    cleanStage(stage)
  }
}

main().catch(err => { console.error(err); process.exitCode = 1 })
