'use strict'
// node tests/bridge-bench.cjs old1 <old preview directory>
// node tests/bridge-bench.cjs new1 <new preview directory>
// node tests/bridge-bench.cjs surfaces1 <new preview directory>
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { _electron } = require('playwright')
const { extractFile } = require('@electron/asar')

const [, , label, source] = process.argv
assert.ok(label && /^[a-z0-9_-]+$/i.test(label) && source, 'Expected a label and a preview directory')
const build = path.resolve(__dirname, '../build')
const output = path.join(build, 'bench-' + label)
const viewport = [1440, 900]
const args = ['--disable-gpu', '--force-device-scale-factor=1']
const idleMs = 10000 // span the 2.5, 4.5, 5 and 8 second refresh timers
const rounds = 5
const secondary = /^surfaces/i.test(label)
const routes = secondary ? [
  ['catalog', 'studio-agents', 'surface-catalog'],
  ['board', 'studio-board', 'surface-board'],
  ['treasury', 'studio-quota', 'surface-treasury']
] : [
  ['cockpit', 'studio-classic', 'pt-home-lingshu'],
  ['fleet', 'studio-fleet', 'p6-orca-fleet-page'],
  ['settings', 'studio-config', 'pt-settings-page']
]

function copyPreview(dir) {
  fs.cpSync(path.resolve(source), dir, { recursive: true, filter(file) {
    if (/^(Preview-Data|patter-data\.json)$/i.test(path.basename(file))) return false
    assert.ok(!fs.lstatSync(file).isSymbolicLink(), 'Unexpected link inside preview')
    return true
  } })
  assert.ok(!fs.existsSync(path.join(dir, 'Preview-Data')))
  const packed = path.join(dir, 'resources/app.asar')
  const meta = JSON.parse(fs.existsSync(packed)
    ? extractFile(packed, 'package.json') : fs.readFileSync(path.join(dir, 'resources/app/package.json')))
  assert.equal(meta.patterPreview, true, 'Refusing to launch a non-preview application')
  const exe = fs.readdirSync(dir).find(file => /^Patter-(Studio|Preview)\.exe$/i.test(file))
  assert.ok(exe, 'Missing preview executable')
  return path.join(dir, exe)
}

// Use a real pointer click, but time from its capture in the renderer. Exclude
// Playwright actionability checks and transport latency from both timestamps.
async function navigate(page, button, targets) {
  const from = page.getByTestId(button)
  await from.evaluate((el, ids) => {
    window.__bridgeTiming = new Promise(resolve => {
      el.addEventListener('click', () => {
        const start = performance.now()
        const elapsed = () => +(performance.now() - start).toFixed(1)
        const sample = () => {
          if (elapsed() > 15000) return resolve(null)
          for (const id of ids) {
            const node = document.querySelector('[data-testid="' + id + '"]')
            if (!node?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
            const box = node.getBoundingClientRect()
            if (!box.width || !box.height || box.right <= 0 || box.bottom <= 0 ||
                box.left >= innerWidth || box.top >= innerHeight) continue
            const visibleMs = elapsed()
            requestAnimationFrame(() => requestAnimationFrame(() =>
              resolve({ id, visibleMs, visiblePlus2FramesMs: elapsed() })))
            return
          }
          requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      }, { capture: true, once: true })
    })
  }, targets)
  await from.click()
  const result = await page.evaluate(() => window.__bridgeTiming)
  assert.ok(result, 'No visible destination for ' + button)
  await page.getByTestId(result.id).waitFor({ state: 'visible' })
  return result
}

async function measureIdle(page, cdp, name) {
  await page.mouse.move(6, 6)
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(2000)
  const ui = await page.evaluate(() => {
    const dock = document.querySelector('[data-testid="pt-dock"]')
    const loops = document.getAnimations().filter(a =>
      a.playState === 'running' && a.effect?.getTiming().iterations === Infinity)
    const counts = {}
    for (const animation of loops) {
      const key = animation.animationName || 'web-animation'
      counts[key] = (counts[key] || 0) + 1
    }
    return {
      viewport: [innerWidth, innerHeight], dpr: devicePixelRatio,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      nodes: document.querySelectorAll('*').length,
      canvases: document.querySelectorAll('canvas').length,
      loops: loops.length, loopNames: counts,
      dock: dock && {
        width: dock.getBoundingClientRect().width,
        nodes: 1 + dock.querySelectorAll('*').length,
        loops: loops.filter(a => dock.contains(a.effect.target)).length
      }
    }
  })
  assert.deepEqual(ui.viewport, viewport)
  assert.equal(ui.dpr, 1)
  // The observer does not run its own animation loop while measuring idle time.
  await page.evaluate(() => {
    if (document.hidden) throw Error('Hidden benchmark window')
    const frames = []
    const observer = new PerformanceObserver(list => frames.push(...list.getEntries()))
    observer.observe({ type: 'long-animation-frame' })
    let hidden = false
    const changed = () => { hidden ||= document.hidden }
    document.addEventListener('visibilitychange', changed)
    window.__bridgeFrames = () => {
      document.removeEventListener('visibilitychange', changed)
      if (hidden || document.hidden) throw Error('Window hidden during idle sample')
      frames.push(...observer.takeRecords())
      observer.disconnect()
      return { count: frames.length, maxMs: +Math.max(0, ...frames.map(f => f.duration)).toFixed(2),
        blockingMs: +frames.reduce((total, frame) => total + frame.blockingDuration, 0).toFixed(2) }
    }
  })
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]))
  const start = await metrics()
  await page.waitForTimeout(idleMs)
  const end = await metrics()
  const longFrames = await page.evaluate(() => window.__bridgeFrames())
  const seconds = end.Timestamp - start.Timestamp
  const idle = { seconds: +seconds.toFixed(3), longFrames }
  for (const key of ['TaskDuration', 'ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration', 'LayoutCount', 'RecalcStyleCount']) {
    const rate = (end[key] - start[key]) / seconds
    assert.ok(Number.isFinite(rate), 'Missing performance metric ' + key)
    idle[key] = +(rate * (key.endsWith('Count') ? 1 : 1000)).toFixed(2)
  }
  await page.screenshot({ path: output + '-' + name + '.png', timeout: 45000 })
  return { ui, idle }
}

async function measure(executablePath) {
  const app = await _electron.launch({ executablePath, args, timeout: 45000 })
  try {
    const errors = []
    const page = await app.firstWindow({ timeout: 45000 })
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(20000)
    const profile = path.join(path.dirname(executablePath), 'Preview-Data')
    const paths = await app.evaluate(({ app }) => ['userData', 'sessionData'].map(key => app.getPath(key)))
    assert.deepEqual(paths, [profile, profile])
    await page.route(/^https?:/, route => route.abort())
    await page.locator('.ps-ready[data-ready=yes]').waitFor({ timeout: 45000 })
    const version = await app.evaluate(({ app, BrowserWindow, ipcMain }, size) => {
      globalThis.__bridgeBlocked = []
      for (const name of ['patter:chat:send', 'patter:ecosystem:fleetLaunch', 'patter:decompose:preview',
        'patter:decompose:commit', 'patter:tasks:dispatch', 'patter:runs:start', 'patter:attachment:stage',
        'patter:approvals:decide', 'patter:artifacts:requestExport', 'patter:datadir:migrate']) {
        if (!ipcMain._invokeHandlers.has(name)) throw Error('Missing IPC ' + name)
        ipcMain._invokeHandlers.set(name, () => {
          globalThis.__bridgeBlocked.push(name)
          throw Error('Unexpected action in benchmark')
        })
      }
      const win = BrowserWindow.getAllWindows()[0]
      win.unmaximize()
      win.setContentSize(...size)
      return app.getVersion()
    }, viewport)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(2000)
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Performance.enable')
    const report = { label, version, args, rounds, idleMs, units: 'durations in ms/s, counts per second, long frames over whole idle interval', pages: {} }
    for (let round = 0; round < rounds; round++) {
      for (const [name, entry, legacy] of routes) {
        const data = report.pages[name] ??= { enter: [], back: [] }
        const bridge = (secondary ? 'surface-' : 'bridge-') + name
        const sample = await navigate(page, entry, [bridge, legacy])
        if (secondary || /^new/i.test(label)) assert.equal(sample.id, bridge)
        if (round) assert.equal(sample.id, data.enter[0].id)
        data.enter.push(sample)
        if (round === 0) {
          Object.assign(data, await measureIdle(page, cdp, name))
          console.log(name, JSON.stringify(data))
        } else await page.waitForTimeout(350)
        data.back.push(await navigate(page, 'studio-return', [entry]))
        await page.getByTestId(sample.id).waitFor({ state: 'hidden' })
        await page.waitForTimeout(350)
      }
    }
    for (const data of Object.values(report.pages)) {
      const median = (list, key) => list.map(s => s[key]).sort((a, b) => a - b)[Math.floor(list.length / 2)]
      data.median = { visibleMs: median(data.enter, 'visibleMs'), visiblePlus2FramesMs: median(data.enter, 'visiblePlus2FramesMs'),
        backPlus2FramesMs: median(data.back, 'visiblePlus2FramesMs') }
    }
    report.blocked = await app.evaluate(() => globalThis.__bridgeBlocked)
    assert.deepEqual(report.blocked, [])
    assert.deepEqual(errors, [])
    fs.writeFileSync(output + '.json', JSON.stringify(report, null, 2) + '\n')
    console.log(output + '.json')
  } finally {
    await app.evaluate(({ app }) => app.quit()).catch(() => {})
    await app.close().catch(() => {})
  }
}

async function run() {
  fs.mkdirSync(build, { recursive: true })
  const dir = fs.mkdtempSync(path.join(build, 'isolated-bridge-bench-'))
  try {
    await measure(copyPreview(dir))
  } finally {
    assert.equal(path.dirname(fs.realpathSync(dir)), fs.realpathSync(build))
    assert.match(path.basename(dir), /^isolated-bridge-bench-[A-Za-z0-9]{6}$/)
    assert.ok(!fs.lstatSync(dir).isSymbolicLink())
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 })
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
