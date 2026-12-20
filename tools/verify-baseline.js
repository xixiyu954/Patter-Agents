// Phase 0 baseline verification (no Electron runtime needed):
//  1. node --check every reconstructed main/preload/shared JS file
//  2. require-graph integrity: load every non-entry module with 'electron' mocked,
//     assert no missing module and every destructured import resolves to a defined export
//  3. load the entry module with the same mock (app.whenReady never resolves, so no
//     window/DB/gateway side effects) to prove the full graph links
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const files = [
  ...walk(path.join(ROOT, 'out/main')),
  ...walk(path.join(ROOT, 'out/shared')),
  // Stage 1+2 (PR-6A): generated stage12 modules are a hard startup
  // dependency of the main process, so their absence is a failure.
  ...walk(path.join(ROOT, 'out/stage12')),
  path.join(ROOT, 'out/preload/index.js'),
].sort();

{
  const manifestPath = path.join(ROOT, '_integration/stage12-build-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const crypto = require('crypto');
  let manifestFail = 0;
  for (const m of manifest.modules) {
    const body = fs.readFileSync(path.join(ROOT, m.output), 'utf8');
    if (crypto.createHash('sha256').update(body).digest('hex') !== m.sha256) { manifestFail++; console.error('manifest hash FAIL', m.output); }
  }
  console.log(`stage12 manifest: ${manifest.modules.length - manifestFail}/${manifest.modules.length} hashes match`);
  if (manifestFail) process.exitCode = 1;
}
let checkFail = 0;
for (const f of files) {
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
  catch (e) { checkFail++; console.error('node --check FAIL', path.relative(ROOT, f), String(e.stderr)); }
}
console.log(`node --check: ${files.length - checkFail}/${files.length} passed`);

// --- electron mock ---
const noop = () => {};
const electronMock = new Proxy({
  app: {
    setName: noop, setPath: noop, on: noop, quit: noop, exit: noop,
    getPath: () => fs.mkdtempSync(path.join(require('os').tmpdir(), 'patter-verify-')),
    getAppPath: () => ROOT, getVersion: () => '5.0.0', isPackaged: false,
    requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}), // never resolves: no startup side effects
  },
  ipcMain: { handle: noop, on: noop, removeHandler: noop },
  ipcRenderer: { invoke: async () => null, on: noop, removeListener: noop, send: noop },
  contextBridge: { exposeInMainWorld: noop },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: s => Buffer.from(s), decryptString: b => b.toString() },
  session: { fromPartition: () => ({ cookies: { get: async () => [] }, clearStorageData: async () => {}, setProxy: async () => {} }), defaultSession: { setProxy: async () => {} } },
  shell: { openExternal: async () => {}, openPath: async () => '', showItemInFolder: noop },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showSaveDialog: async () => ({ canceled: true }) },
  BrowserWindow: class { static getAllWindows() { return []; } static getFocusedWindow() { return null; } },
  Tray: class { setToolTip() {} setContextMenu() {} on() {} destroy() {} },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu: noop },
  nativeImage: { createFromPath: () => ({ isEmpty: () => true, resize: () => ({}) }) },
  globalShortcut: { register: () => true, unregisterAll: noop, isRegistered: () => false },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 } }) },
  clipboard: { writeText: noop, readText: () => '' },
}, { get: (t, k) => (k in t ? t[k] : noop) });

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronMock;
  return origLoad.apply(this, arguments);
};

const entry = path.join(ROOT, 'out/main/index.js');
const preload = path.join(ROOT, 'out/preload/index.js');
let loadFail = 0, exportCount = 0, undefinedExports = [];
for (const f of files) {
  if (f === entry || f === preload) continue;
  try {
    const mod = require(f);
    const keys = Object.keys(mod);
    exportCount += keys.length;
    for (const k of keys) if (mod[k] === undefined) undefinedExports.push(`${path.relative(ROOT, f)}:${k}`);
  } catch (e) { loadFail++; console.error('require FAIL', path.relative(ROOT, f), e.message); }
}
console.log(`require graph: ${files.length - 2 - loadFail}/${files.length - 2} non-entry modules loaded, ${exportCount} exports, undefined exports: ${undefinedExports.length ? undefinedExports.join(', ') : 'none'}`);

try { require(preload); console.log('preload load (mocked electron): OK'); }
catch (e) { loadFail++; console.error('preload FAIL', e.message); }
try { require(entry); console.log('entry load (mocked electron, whenReady pending): OK'); }
catch (e) { loadFail++; console.error('entry FAIL', e.stack); }

if (checkFail || loadFail || undefinedExports.length) { console.error('VERIFY FAILED'); process.exit(1); }
console.log('VERIFY OK');
