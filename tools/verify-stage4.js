// Stage 4 behaviour verification (PR-22A workstation DB/repository +
// PR-17A native runtime skeleton). No Electron runtime, no real
// network, no real user data: electron is mocked, fixtures live in a
// temp dir, the model is a local fake, approvals are decided through
// the real ApprovalService. Windows/NSIS/real-machine checks are NOT
// covered here and are reported as partial in STAGE4-REPORT.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
let passed = 0;
let failed = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`PASS ${name}`); }
  else { failed++; failures.push(name); console.error(`FAIL ${name} ${detail}`); }
}
async function checkAsync(name, fn) {
  try { check(name, await fn()); }
  catch (err) { check(name, false, err instanceof Error ? err.message : String(err)); }
}
function throwsWith(fn, fragment) {
  try { fn(); return false; }
  catch (err) { return String(err && err.message).includes(fragment); }
}
async function rejectsWith(fn, fragment) {
  try { await fn(); return false; }
  catch (err) { return String(err && err.message).includes(fragment); }
}

const electronMock = new Proxy({
  app: {
    setName() {}, setPath() {}, on() {}, quit() {}, exit() {},
    getPath: () => fs.mkdtempSync(path.join(os.tmpdir(), 'patter-stage4-')),
    getAppPath: () => ROOT, getVersion: () => '5.0.0', isPackaged: false,
    requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}),
  },
  ipcMain: { handle() {}, on() {}, removeHandler() {} },
  ipcRenderer: { invoke: async () => null, on() {}, removeListener() {}, send() {} },
  contextBridge: { exposeInMainWorld() {} },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(`enc:${s}`, 'utf8'),
    decryptString: (b) => {
      const text = b.toString('utf8');
      if (!text.startsWith('enc:')) throw new Error('bad ciphertext');
      return text.slice(4);
    },
    getSelectedStorageBackend: () => 'mock-keychain',
  },
  session: {
    fromPartition: () => ({ cookies: { get: async () => [] }, clearStorageData: async () => {}, setProxy: async () => {}, setPermissionRequestHandler() {} }),
    defaultSession: { setProxy: async () => {}, setPermissionRequestHandler() {} },
  },
  shell: { openExternal: async () => {}, openPath: async () => '', showItemInFolder() {} },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showSaveDialog: async () => ({ canceled: true }) },
  BrowserWindow: class { static getAllWindows() { return []; } static getFocusedWindow() { return null; } },
  Tray: class { setToolTip() {} setContextMenu() {} on() {} destroy() {} },
  Menu: { buildFromTemplate: () => ({}), setApplicationMenu() {} },
  nativeImage: {
    createFromPath: () => ({ isEmpty: () => true, resize: () => ({}) }),
    createFromBuffer: () => ({ isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }) }),
  },
  globalShortcut: { register: () => true, unregisterAll() {}, isRegistered: () => false },
  screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 } }), getAllDisplays: () => [] },
  clipboard: { writeText() {}, readText: () => '' },
  Notification: class { static isSupported() { return false; } show() {} },
}, { get: (t, k) => (k in t ? t[k] : () => {}) });
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronMock;
  return origLoad.apply(this, arguments);
};

const stage12 = (rel) => require(path.join(ROOT, 'out/stage12', rel));
const main = (rel) => require(path.join(ROOT, 'out/main', rel));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'patter-stage4-verify-'));
const fakeFlags = (enabled) => ({
  isEnabled: (name) => enabled.includes(name),
  values: () => ({}),
  testMode: false,
  testDataDir: null,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitPending(approvalService, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const pending = approvalService.listToolApprovals({ status: 'pending' });
    if (pending.length > 0) return pending[0];
    await sleep(10);
  }
  throw new Error('no pending approval appeared');
}
const nowIso = () => new Date().toISOString();
function makeWorkflow(id, workspaceRoot, overrides = {}) {
  const now = nowIso();
  return {
    id, name: `wf-${id}`, description: '', enabled: true,
    workspaceRoot, outputSubdir: 'patter-output',
    enabledSkills: [], enabledMcpServers: [],
    defaultModelTier: 'reasoning', trustMode: 'default_approval',
    triggers: [{ type: 'manual' }],
    nodes: [{ id: 'n1', title: 'goal', type: 'agent_goal', config: { prompt: 'do it' } }],
    createdAt: now, updatedAt: now,
    ...overrides,
  };
}
const { PatterDatabase } = main('db/database.js');
const { SecretVault } = main('security/vault.js');
function openDb(name, settings = {}) {
  const dataDir = path.join(tmp, name, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  let db = new PatterDatabase(dataDir, new SecretVault());
  for (const [k, v] of Object.entries(settings)) db.setSetting(k, v);
  db.close();
  db = new PatterDatabase(dataDir, new SecretVault());
  return { db, dataDir };
}

async function run() {
  const keepAlive = setInterval(() => {}, 1000);
  try { await runInner(); } finally { clearInterval(keepAlive); }
}

async function runInner() {
  // ---------- G01: flags / identity / manifest / static boundaries ----------
  const flagsMod = stage12('main/featureFlags.js');
  const off = flagsMod.loadFeatureFlags({ getSetting: () => '', isPackaged: true });
  const flagNames = Object.keys(off.values());
  check('51 feature flags total (39 through stage4 + 6 stage5 + 6 stage67)', flagNames.length === 51, `got ${flagNames.length}`);
  check('stage4 flags present and default off',
    ['workstationDb', 'nativeAgentRuntime'].every((f) => flagNames.includes(f) && off.isEnabled(f) === false));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  check('appId frozen', pkg.build.appId === 'com.patter.desktop');
  check('electron frozen 45.8.2', pkg.devDependencies.electron === '45.8.2');
  const { IPC_CHANNELS } = require(path.join(ROOT, 'out/shared/ipcChannels.js'));
  check('IPC channels exactly 180 (143 + 18 stage5 + 19 stage67)', Object.keys(IPC_CHANNELS).length === 180,
    `got ${Object.keys(IPC_CHANNELS).length}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, '_integration/stage12-build-manifest.json'), 'utf8'));
  check('manifest 41 modules (29 through stage4 + 5 stage5 + 7 stage67)', manifest.modules.length === 41, `got ${manifest.modules.length}`);
  let manifestOk = true;
  for (const entry of manifest.modules) {
    const content = fs.readFileSync(path.join(ROOT, entry.output));
    if (crypto.createHash('sha256').update(content).digest('hex') !== entry.sha256) manifestOk = false;
  }
  check('manifest hashes match', manifestOk);
  const runtimeSrc = fs.readFileSync(path.join(ROOT, 'src/main/workstation/nativeAgentRuntime.ts'), 'utf8');
  check('runtime has no registerTool/autoApprove/execute registry',
    !/registerTool|autoApprove/.test(runtimeSrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
  const facadeSrc = fs.readFileSync(path.join(ROOT, 'out/main/services/stage4Services.js'), 'utf8');
  check('facade never references externalAgentManager install/gateway entry',
    !/launchInstallInTerminal|applyGatewayForAgent|ExternalAgentManager/.test(
      facadeSrc.replace(/\/\/.*$/gm, '')));
  check('facade model fail-closed marker present', facadeSrc.includes('NATIVE_MODEL_NOT_WIRED'));

  // ---------- G02: migration lifecycle ----------
  const wsDir = path.join(tmp, 'workspace');
  fs.mkdirSync(wsDir, { recursive: true });
  fs.writeFileSync(path.join(wsDir, 'hello.txt'), 'hello workstation\n');
  {
    // default off: no tables, no ledger stage4 row, v5 behaviour
    const { db } = openDb('db-off');
    const tables = db.db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('workflows','workflow_runs','workflow_step_logs','gui_audit_events')"
    ).all();
    check('workstationDb off creates no tables', tables.length === 0);
    check('stage4 status not-run + repo null',
      db.getStage4Status().migrationStatus === 'not-run' && db.getWorkstationRepository() === null);
    check('schema_version still 5 (off)', db.getSchemaVersion() === 5);
    db.close();
  }
  {
    // workstationDb alone (no sqliteHardening): independent migration
    const { db, dataDir } = openDb('db-ws-only', { 'feature.workstationDb': 'true' });
    const status = db.getStage4Status();
    check('workstation-only migration applied + repo ready',
      status.migrationStatus === 'applied' && status.repositoryReady === true && status.schemaHealthy === true,
      JSON.stringify(status));
    check('workstation-only backup generated', Boolean(status.backupPath) && fs.existsSync(status.backupPath));
    check('stage12 hardening stayed off', db.getStage12Status().hardeningEnabled === false);
    const fk = db.db.prepare('PRAGMA foreign_keys').get();
    check('foreign_keys ON on connection', Number(Object.values(fk)[0]) === 1);
    const repo = db.getWorkstationRepository();
    repo.upsertWorkflow(makeWorkflow('wf-a', wsDir));
    check('repo usable after workstation-only migration', repo.getWorkflowById('wf-a').name === 'wf-wf-a');
    check('schema_version still 5 (on)', db.getSchemaVersion() === 5);
    db.close();
    // idempotent reopen, historical backup path retained
    const db2 = new PatterDatabase(dataDir, new SecretVault());
    const status2 = db2.getStage4Status();
    check('reopen already-applied + healthy + repo ready',
      status2.migrationStatus === 'already-applied' && status2.schemaHealthy && status2.repositoryReady,
      JSON.stringify(status2));
    check('historical backupPath from ledger', status2.backupPath === status.backupPath);
    db2.close();
    // flag off again: tables retained, no recovery, no capability
    const db3 = new PatterDatabase(dataDir, new SecretVault());
    db3.setSetting('feature.workstationDb', 'false');
    db3.close();
    const db4 = new PatterDatabase(dataDir, new SecretVault());
    const kept = db4.db.prepare("SELECT COUNT(*) AS c FROM workflows").get();
    check('flag off retains tables+data, repo unavailable',
      Number(kept.c) === 1 && db4.getWorkstationRepository() === null &&
      db4.getStage4Status().recoveryStatus === 'not-run');
    db4.close();
  }
  {
    // both migrations pending: single shared backup
    const { db } = openDb('db-both', {
      'feature.workstationDb': 'true', 'feature.sqliteHardening': 'true',
    });
    const s12 = db.getStage12Status();
    const s4 = db.getStage4Status();
    check('both migrations applied', s12.migrationStatus === 'applied' && s4.migrationStatus === 'applied',
      JSON.stringify({ s12, s4 }));
    check('shared single backup path', Boolean(s12.backupPath) && s12.backupPath === s4.backupPath);
    db.close();
  }
  {
    // heterogeneous pre-existing table: migration fails, app starts, no DROP
    const dataDir = path.join(tmp, 'db-hetero', 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    let db = new PatterDatabase(dataDir, new SecretVault());
    db.db.exec(`CREATE TABLE workflows (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1, workspace_root TEXT NOT NULL,
      output_subdir TEXT NOT NULL DEFAULT 'patter-output',
      default_model_tier TEXT NOT NULL DEFAULT 'reasoning',
      trust_mode TEXT NOT NULL DEFAULT 'default_approval',
      definition_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    db.setSetting('feature.workstationDb', 'true');
    db.close();
    db = new PatterDatabase(dataDir, new SecretVault());
    const status = db.getStage4Status();
    check('same-column heterogeneous table (missing CHECK) fails migration',
      status.migrationStatus === 'failed' && status.repositoryReady === false, JSON.stringify(status));
    check('app still starts on v5 path after migration failure', db.getSchemaVersion() === 5);
    const stillThere = db.db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='workflows'").get();
    check('heterogeneous table not dropped', Boolean(stillThere));
    const ledger = db.db.prepare(
      "SELECT status FROM patter_migrations WHERE id='stage4-workstation-v1'").get();
    check('ledger records failed', ledger && ledger.status === 'failed');
    db.close();
  }
  {
    // applied then schema drift: unhealthy, capability closed, ledger untouched
    const { db, dataDir } = openDb('db-drift', { 'feature.workstationDb': 'true' });
    db.db.exec('DROP INDEX idx_workflow_runs_status');
    db.close();
    const db2 = new PatterDatabase(dataDir, new SecretVault());
    const status = db2.getStage4Status();
    check('schema drift after applied -> unhealthy + repo closed',
      status.migrationStatus === 'unhealthy' && status.repositoryReady === false &&
      status.schemaErrors.length > 0, JSON.stringify(status));
    const ledger = db2.db.prepare(
      "SELECT status FROM patter_migrations WHERE id='stage4-workstation-v1'").get();
    check('drift does not rewrite applied ledger', ledger.status === 'applied');
    db2.close();
  }

  // ---------- G03: repository CRUD / guards / redaction / recovery ----------
  {
    const { db } = openDb('db-repo', { 'feature.workstationDb': 'true' });
    const repo = db.getWorkstationRepository();
    const wf = makeWorkflow('wf-1', wsDir);
    repo.upsertWorkflow(wf);
    check('upsert+get roundtrip', repo.getWorkflowById('wf-1').workspaceRoot === wsDir);
    check('listEnabled contains workflow', repo.listEnabledWorkflows().some((w) => w.id === 'wf-1'));
    // validation rejections
    check('invalid trustMode rejected',
      throwsWith(() => repo.upsertWorkflow(makeWorkflow('wf-x', wsDir, { trustMode: 'yolo' })), 'WORKSTATION_VALIDATION'));
    check('outputSubdir traversal rejected',
      throwsWith(() => repo.upsertWorkflow(makeWorkflow('wf-x', wsDir, { outputSubdir: '../escape' })), 'WORKSTATION_VALIDATION'));
    check('cyclic node deps rejected', throwsWith(() => repo.upsertWorkflow(makeWorkflow('wf-x', wsDir, {
      nodes: [
        { id: 'a', title: 'a', type: 'agent_goal', dependsOn: ['b'], config: {} },
        { id: 'b', title: 'b', type: 'agent_goal', dependsOn: ['a'], config: {} },
      ],
    })), 'cycle'));
    check('non-canonical timestamp rejected',
      throwsWith(() => repo.upsertWorkflow(makeWorkflow('wf-x', wsDir, { updatedAt: '2026-01-01' })), 'canonical'));
    // CAS updates
    const later = new Date(Date.parse(wf.updatedAt) + 1000).toISOString();
    check('update without expectedUpdatedAt rejected (stale)',
      throwsWith(() => repo.upsertWorkflow({ ...wf, name: 'renamed', updatedAt: later }), 'WORKSTATION_STALE_WRITE'));
    check('equal-timestamp update rejected',
      throwsWith(() => repo.upsertWorkflow(
        { ...wf, name: 'renamed', updatedAt: wf.updatedAt },
        { expectedUpdatedAt: wf.updatedAt }), 'WORKSTATION_STALE_WRITE'));
    const renamed = repo.upsertWorkflow(
      { ...wf, name: 'renamed', createdAt: later, updatedAt: later },
      { expectedUpdatedAt: wf.updatedAt });
    check('CAS update preserves createdAt', renamed.createdAt === wf.createdAt && renamed.name === 'renamed');
    const disabled = repo.setWorkflowEnabled('wf-1', false, later);
    check('setWorkflowEnabled CAS + JSON sync',
      disabled.enabled === false && repo.getWorkflowById('wf-1').enabled === false &&
      !repo.listEnabledWorkflows().some((w) => w.id === 'wf-1'));
    repo.setWorkflowEnabled('wf-1', true, disabled.updatedAt);
    // corrupt JSON fails closed
    repo.upsertWorkflow(makeWorkflow('wf-corrupt', wsDir));
    db.db.prepare("UPDATE workflows SET definition_json = '{bad json' WHERE id = 'wf-corrupt'").run();
    check('corrupt definition_json fails closed',
      throwsWith(() => repo.getWorkflowById('wf-corrupt'), 'WORKSTATION_DATA_CORRUPT'));
    db.db.prepare("DELETE FROM workflows WHERE id = 'wf-corrupt'").run();
    repo.upsertWorkflow(makeWorkflow('wf-diverge', wsDir));
    db.db.prepare("UPDATE workflows SET name = 'diverged' WHERE id = 'wf-diverge'").run();
    check('column/JSON divergence fails closed',
      throwsWith(() => repo.getWorkflowById('wf-diverge'), 'WORKSTATION_DATA_CORRUPT'));
    db.db.prepare("DELETE FROM workflows WHERE id = 'wf-diverge'").run();

    // run lifecycle
    const t0 = nowIso();
    check('new run must start queued', throwsWith(() => repo.saveRun({
      runId: 'run-bad', workflowId: 'wf-1', triggerSource: 'manual',
      status: 'running', startedAt: t0, artifacts: [],
    }), 'queued'));
    repo.saveRun({ runId: 'run-1', workflowId: 'wf-1', triggerSource: 'manual', status: 'queued', startedAt: t0, artifacts: [] });
    check('claim queued->running', repo.claimRun('run-1', 'wf-1').status === 'running');
    check('second claim rejected', throwsWith(() => repo.claimRun('run-1', 'wf-1'), 'WORKSTATION_RUN_STATE'));
    check('delete workflow with active run refused',
      throwsWith(() => repo.deleteWorkflow('wf-1'), 'WORKSTATION_ACTIVE_RUNS'));
    check('identity mutation rejected', throwsWith(() => repo.saveRun({
      runId: 'run-1', workflowId: 'wf-1', triggerSource: 'cron',
      status: 'running', startedAt: t0, artifacts: [],
    }), 'WORKSTATION_RUN_IDENTITY'));
    // duplicate non-terminal snapshot allowed
    repo.saveRun({ runId: 'run-1', workflowId: 'wf-1', triggerSource: 'manual', status: 'running', startedAt: t0, artifacts: [] });
    repo.saveRun({ runId: 'run-1', workflowId: 'wf-1', triggerSource: 'manual', status: 'awaiting_approval', startedAt: t0, artifacts: [] });
    check('awaiting_approval -> completed directly rejected', throwsWith(() => repo.saveRun({
      runId: 'run-1', workflowId: 'wf-1', triggerSource: 'manual',
      status: 'completed', startedAt: t0, artifacts: [],
    }), 'WORKSTATION_RUN_STATE'));
    repo.saveRun({ runId: 'run-1', workflowId: 'wf-1', triggerSource: 'manual', status: 'running', startedAt: t0, artifacts: [] });
    const done = repo.saveRun({
      runId: 'run-1', workflowId: 'wf-1', triggerSource: 'manual',
      status: 'completed', startedAt: t0, summary: 'ok sk-abcdefgh12345678', artifacts: [],
    });
    check('completed with finishedAt + summary redacted',
      Boolean(done.finishedAt) && !done.summary.includes('sk-abcdefgh'));
    check('terminal content mutation rejected', throwsWith(() => repo.saveRun({
      runId: 'run-1', workflowId: 'wf-1', triggerSource: 'manual',
      status: 'completed', startedAt: t0, finishedAt: done.finishedAt, summary: 'tampered', artifacts: [],
    }), 'immutable'));
    const doneAgain = repo.saveRun({
      runId: 'run-1', workflowId: 'wf-1', triggerSource: 'manual',
      status: 'completed', startedAt: t0, finishedAt: done.finishedAt,
      summary: 'ok sk-abcdefgh12345678', artifacts: [],
    });
    check('terminal identical re-save idempotent', doneAgain.status === 'completed');

    // step logs + gui audit: FK, redaction, valid JSON
    check('orphan step log FK rejected', throwsWith(() => repo.appendStepLog({
      runId: 'run-missing', nodeId: 'n', nodeType: 'tool', status: 'ok', output: 'x', durationMs: 1,
    }), 'FOREIGN KEY'));
    repo.appendStepLog({
      runId: 'run-1', nodeId: 'step-1-1', nodeType: 'tool', status: 'ok',
      output: 'token=supersecretvalue Bearer abcdefgh12345678', durationMs: 12,
    });
    const logs = repo.listStepLogs('run-1');
    check('step log redacted', logs.length === 1 && !logs[0].output.includes('supersecretvalue') &&
      !logs[0].output.includes('abcdefgh12345678'));
    repo.logGuiEvent({
      runId: 'run-1', mode: 'uia', processName: 'notepad.exe', windowTitle: 'doc',
      actionJson: JSON.stringify({ type: 'type_text', text: 'my password is hunter2', apiKey: 'sk-abcdefgh12345678' }),
      outcome: 'ok', detail: 'password=hunter2',
    });
    const gui = repo.listGuiEvents('run-1');
    let guiParsed = null;
    try { guiParsed = JSON.parse(gui[0].action_json); } catch { guiParsed = null; }
    check('gui audit structured redaction, JSON stays valid',
      guiParsed && guiParsed.text === '[REDACTED]' && guiParsed.apiKey === '[REDACTED]' &&
      !gui[0].detail.includes('hunter2'));
    check('gui invalid JSON rejected', throwsWith(() => repo.logGuiEvent({
      runId: 'run-1', mode: 'uia', processName: 'x', windowTitle: '',
      actionJson: '{nope', outcome: 'ok',
    }), 'WORKSTATION_VALIDATION'));

    // interrupted recovery: non-terminal aborted, terminal untouched
    repo.saveRun({ runId: 'run-2', workflowId: 'wf-1', triggerSource: 'manual', status: 'queued', startedAt: nowIso(), artifacts: [] });
    repo.claimRun('run-2', 'wf-1');
    const recovered = repo.recoverInterruptedWorkflowRuns(nowIso());
    check('recovery aborts running, never completes',
      recovered === 1 && repo.getRun('run-2').status === 'aborted' &&
      repo.getRun('run-1').status === 'completed');
    check('recovery idempotent', repo.recoverInterruptedWorkflowRuns(nowIso()) === 0);
    // cascade delete after terminal
    check('delete workflow cascades runs/logs',
      repo.deleteWorkflow('wf-1') === true && repo.getRun('run-1') === null &&
      repo.listStepLogs('run-1').length === 0);
    check('gui audit retained after workflow delete', repo.listGuiEvents('run-1').length === 1);
    db.close();
  }

  // ---------- G04: downgrade roundtrip with frozen v5.0.0 ----------
  {
    const { db, dataDir } = openDb('db-downgrade', { 'feature.workstationDb': 'true' });
    const enc = db.vault.encrypt('stage4-secret');
    db.setSetting('test.secret', enc);
    const repo = db.getWorkstationRepository();
    repo.upsertWorkflow(makeWorkflow('wf-down', wsDir));
    db.close();
    const reconstructed = path.join(ROOT, '..', 'reconstructed');
    if (fs.existsSync(path.join(reconstructed, 'out/main/db/database.js'))) {
      delete require.cache[require.resolve(path.join(reconstructed, 'out/main/db/database.js'))];
      const OldDb = require(path.join(reconstructed, 'out/main/db/database.js')).PatterDatabase;
      const OldVault = require(path.join(reconstructed, 'out/main/security/vault.js')).SecretVault;
      const oldDb = new OldDb(dataDir, new OldVault());
      check('frozen v5 opens stage4 DB, schema 5', oldDb.getSchemaVersion() === 5);
      check('frozen v5 decrypts secret', oldDb.vault.decrypt(oldDb.getSetting('test.secret', '')) === 'stage4-secret');
      oldDb.setSetting('test.downgrade-write', 'from-v5');
      oldDb.close();
      const db2 = new PatterDatabase(dataDir, new SecretVault());
      check('re-upgrade reopens, data intact',
        db2.getSetting('test.downgrade-write', '') === 'from-v5' &&
        db2.getWorkstationRepository().getWorkflowById('wf-down').id === 'wf-down' &&
        db2.getStage4Status().repositoryReady === true);
      db2.close();
    } else {
      console.log('SKIP frozen v5 downgrade check: reconstructed/ baseline not present (public clone)');
    }
  }

  // ---------- G05: facade interlocks + native runtime ----------
  const { ToolRegistry } = main('services/agent/toolRegistry.js');
  const { ApprovalService } = main('services/agent/approvalService.js');
  const { Stage4Services } = main('services/stage4Services.js');
  const { NativeAgentRuntime } = stage12('main/workstation/nativeAgentRuntime.js');
  const stubArtifacts = { create: (input) => ({ id: 'art-1', kind: input.kind, title: input.title, version: 1 }) };
  const stubExporter = { requestExport: () => ({ approval: { id: 'exp-1', targetDisplay: 'out.md' } }) };

  function scriptedModel(turns, planText) {
    const state = { planningCalls: 0, executionCalls: 0 };
    const callModel = async (req) => {
      if (!req.tools || req.tools.length === 0) {
        state.planningCalls += 1;
        return { text: planText ?? '[{"title":"do step","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
      }
      const turn = turns[Math.min(state.executionCalls, turns.length - 1)];
      state.executionCalls += 1;
      return typeof turn === 'function' ? turn(req) : turn;
    };
    return { callModel, state };
  }
  async function driveApprovals(promise, approvals, decision = 'approve') {
    let settled = false;
    promise.then(() => { settled = true; }, () => { settled = true; });
    while (!settled) {
      const pending = approvals.listToolApprovals({ status: 'pending' });
      for (const card of pending) approvals.decideApproval({ approvalId: card.id, decision });
      await sleep(10);
    }
    return promise;
  }
  function makeStage4(name, enabled, callModel) {
    const { db, dataDir } = openDb(name, { 'feature.workstationDb': 'true' });
    const approvals = new ApprovalService({ v2: {} }, stubArtifacts, () => {});
    const registry = new ToolRegistry(stubArtifacts, stubExporter, { db, dataDir });
    registry.setApprovalService(approvals);
    registry.setFeatureFlags(fakeFlags(enabled));
    const stage4 = new Stage4Services({
      db, flags: fakeFlags(enabled), approvalService: approvals,
      toolRegistry: registry, dataDir, callModel,
    });
    return { db, dataDir, approvals, registry, stage4 };
  }
  const ALL4 = ['workstationDb', 'nativeAgentRuntime', 'unifiedApproval', 'engineeringTools'];

  {
    // interlock matrix
    const model = scriptedModel([{ text: 'done', toolCalls: [], finishReason: 'stop' }]);
    for (const [label, enabled, fragment] of [
      ['native alone', ['nativeAgentRuntime'], 'STAGE4_CAPABILITY_DISABLED'],
      ['native+ws, no unified', ['nativeAgentRuntime', 'workstationDb'], 'unifiedApproval'],
      ['ws+unified, no native', ['workstationDb', 'unifiedApproval'], 'nativeAgentRuntime'],
    ]) {
      const { db, stage4 } = makeStage4(`db-lock-${label.replace(/[^a-z]+/gi, '-')}`, enabled, model.callModel);
      check(`interlock: ${label} refuses runGoal`,
        await rejectsWith(() => stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), fragment));
      db.close();
    }
    const noModel = makeStage4('db-nomodel', ALL4, null);
    check('production model not wired fails closed before approval',
      await rejectsWith(() => noModel.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), 'NATIVE_MODEL_NOT_WIRED') &&
      noModel.approvals.listToolApprovals({ status: 'pending' }).length === 0);
    check('status reports modelWired false', noModel.stage4.status().modelWired === false);
    noModel.db.close();
  }
  {
    // happy path: plan approval -> read-only builtin tool -> stop
    const model = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'tool_calls' },
      { text: 'all done', toolCalls: [], finishReason: 'stop' },
    ]);
    const { db, approvals, stage4 } = makeStage4('db-happy', ALL4, model.callModel);
    const snapshot = await driveApprovals(
      stage4.runGoal({ goal: 'list files', workspaceRoot: wsDir }), approvals);
    check('happy path DELIVERED after plan approval + tool',
      snapshot.state === 'DELIVERED' && snapshot.toolCallCount === 1 && snapshot.finalText === 'all done',
      JSON.stringify(snapshot));
    check('planComplete not fabricated', snapshot.planComplete === false);
    check('artifacts empty (unverified stage4)', snapshot.artifacts.length === 0);
    const planCards = approvals.listToolApprovals({}).filter((a) => a.payload.toolName === 'native.plan');
    check('plan approval single-use consumed', planCards.length === 1 && planCards[0].status === 'consumed');
    db.close();
  }
  {
    // plan reject: zero execution turns, zero tools
    const model = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'tool_calls' },
    ]);
    const { db, approvals, stage4 } = makeStage4('db-planreject', ALL4, model.callModel);
    const snapshot = await driveApprovals(
      stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), approvals, 'reject');
    check('plan reject ABORTED with zero tool execution',
      snapshot.state === 'ABORTED' && snapshot.toolCallCount === 0 && model.state.executionCalls === 0);
    db.close();
  }
  {
    // empty plan still requires approval (fallback step)
    const model = scriptedModel(
      [{ text: 'done', toolCalls: [], finishReason: 'stop' }], '[]');
    const { db, approvals, stage4 } = makeStage4('db-emptyplan', ALL4, model.callModel);
    const snapshot = await driveApprovals(
      stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), approvals);
    const planCards = approvals.listToolApprovals({}).filter((a) => a.payload.toolName === 'native.plan');
    check('empty plan falls back + still approved',
      snapshot.state === 'DELIVERED' && snapshot.plan.length === 1 && planCards.length === 1);
    db.close();
  }
  {
    // side-effect tool: reject -> zero execution + unresolved failure;
    // approve -> executes exactly once
    const marker = path.join(wsDir, 'native-marker.txt');
    try { fs.unlinkSync(marker); } catch {}
    const script = `require('fs').writeFileSync(${JSON.stringify(marker)},'ran')`;
    const turns = [
      { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.runCommand', args: { command: 'node', args: ['-e', script] } }], finishReason: 'tool_calls' },
      { text: 'done', toolCalls: [], finishReason: 'stop' },
    ];
    const rejectModel = scriptedModel(turns);
    const rej = makeStage4('db-cmdreject', ALL4, rejectModel.callModel);
    // approve plan, reject tool: drive manually
    const runPromise = rej.stage4.runGoal({ goal: 'run cmd', workspaceRoot: wsDir });
    const planCard = await waitPending(rej.approvals);
    rej.approvals.decideApproval({ approvalId: planCard.id, decision: 'approve' });
    const toolCard = await waitPending(rej.approvals);
    check('tool approval is separate card (plan grants nothing)',
      toolCard.payload.toolName === 'workspace.runCommand');
    rej.approvals.decideApproval({ approvalId: toolCard.id, decision: 'reject' });
    const rejSnapshot = await runPromise;
    check('tool reject: zero execution, run FAILED unresolved',
      !fs.existsSync(marker) && rejSnapshot.state === 'FAILED' &&
      String(rejSnapshot.error).includes('TOOL_FAILURE_UNRESOLVED'));
    rej.db.close();

    const approveModel = scriptedModel(turns);
    const app = makeStage4('db-cmdapprove', ALL4, approveModel.callModel);
    const appSnapshot = await driveApprovals(
      app.stage4.runGoal({ goal: 'run cmd', workspaceRoot: wsDir }), app.approvals);
    check('tool approve: executed once, DELIVERED',
      fs.existsSync(marker) && appSnapshot.state === 'DELIVERED' && appSnapshot.toolCallCount === 1);
    app.db.close();
  }
  {
    // unknown tool + finishReason semantics + iteration cap
    const unknownModel = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'evil.tool', args: {} }], finishReason: 'tool_calls' },
      { text: 'done', toolCalls: [], finishReason: 'stop' },
    ]);
    const unk = makeStage4('db-unknown', ALL4, unknownModel.callModel);
    const unkSnap = await driveApprovals(unk.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), unk.approvals);
    check('catalog-external tool never executes, run FAILED',
      unkSnap.state === 'FAILED' && unkSnap.toolFailureCount === 1);
    unk.db.close();

    for (const reason of ['error', 'length', 'tool_calls']) {
      const m = scriptedModel([{ text: 'x', toolCalls: [], finishReason: reason }]);
      const env = makeStage4(`db-finish-${reason}`, ALL4, m.callModel);
      const snap = await driveApprovals(env.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), env.approvals);
      check(`finishReason=${reason} without tools is not success`, snap.state === 'FAILED');
      env.db.close();
    }
    const stopTools = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'stop' },
      { text: 'done', toolCalls: [], finishReason: 'stop' },
    ]);
    const st = makeStage4('db-stoptools', ALL4, stopTools.callModel);
    const stSnap = await driveApprovals(st.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), st.approvals);
    check('stop+toolCalls executes calls, not dropped',
      stSnap.state === 'DELIVERED' && stSnap.toolCallCount === 1);
    st.db.close();

    let flip = false;
    const loopModel = scriptedModel([() => {
      flip = !flip;
      return { text: '', toolCalls: [{ id: `c-${Math.random()}`, toolName: 'workspace.list', args: flip ? {} : { relativePath: '.' } }], finishReason: 'tool_calls' };
    }]);
    const loop = makeStage4('db-maxiter', ALL4, loopModel.callModel);
    const loopSnap = await driveApprovals(
      loop.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir, maxIterations: 2 }), loop.approvals);
    check('maxIterations exhaustion FAILED, never DELIVERED',
      loopSnap.state === 'FAILED' && String(loopSnap.error).includes('MAX_ITERATIONS'));
    loop.db.close();
  }

  // ---------- G06: cancellation / concurrency / drain ----------
  {
    // pre-aborted signal: no model, no tool
    const model = scriptedModel([{ text: 'done', toolCalls: [], finishReason: 'stop' }]);
    const env = makeStage4('db-preabort', ALL4, model.callModel);
    const controller = new AbortController();
    controller.abort();
    const snap = await env.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir, signal: controller.signal });
    check('pre-aborted signal ABORTED with zero model calls',
      snap.state === 'ABORTED' && model.state.planningCalls === 0);
    env.db.close();
  }
  {
    // cancel during approval wait: zero execution
    const model = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'tool_calls' },
    ]);
    const env = makeStage4('db-cancelapproval', ALL4, model.callModel);
    const runPromise = env.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir, runId: 'cancel-approval-1' });
    await waitPending(env.approvals);
    const cancel = await env.stage4.cancelRun('cancel-approval-1');
    const snap = await runPromise;
    check('cancel during plan approval settles ABORTED, zero tools',
      cancel.settled === true && snap.state === 'ABORTED' && snap.toolCallCount === 0);
    env.db.close();
  }
  {
    // signal-ignoring model: cancelRun must not fake settlement
    let executionStarted = false;
    const callModel = async (req) => {
      if (!req.tools.length) {
        return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
      }
      executionStarted = true;
      await sleep(400); // ignores req.signal entirely
      return { text: 'late done', toolCalls: [], finishReason: 'stop' };
    };
    const env = makeStage4('db-cancelignore', ALL4, callModel);
    const runPromise = env.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir, runId: 'cancel-ignore-1' });
    const card = await waitPending(env.approvals);
    env.approvals.decideApproval({ approvalId: card.id, decision: 'approve' });
    while (!executionStarted) await sleep(10);
    let cancelSettled = false;
    const cancelPromise = env.stage4.cancelRun('cancel-ignore-1')
      .then((r) => { cancelSettled = true; return r; });
    await sleep(120);
    check('cancelRun does not fake settle while model ignores signal', cancelSettled === false);
    const cancel = await cancelPromise;
    const snap = await runPromise;
    check('cancelRun settles after real return, snapshot ABORTED',
      cancel.settled === true && snap.state === 'ABORTED');
    env.db.close();
  }
  {
    // workspace mutex incl. symlink alias + global cap
    const hangModel = async (req) => {
      await new Promise((resolve, reject) => {
        if (req.signal.aborted) return reject(new Error('aborted'));
        req.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
      return { text: '[]', toolCalls: [], finishReason: 'stop' };
    };
    const env = makeStage4('db-mutex', ALL4, hangModel);
    const first = env.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir, runId: 'mutex-1' });
    first.catch(() => {});
    await sleep(30);
    check('same workspace second run rejected busy',
      await rejectsWith(() => env.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir, runId: 'mutex-2' }),
        'NATIVE_WORKSPACE_BUSY'));
    const alias = path.join(tmp, 'workspace-alias');
    try { fs.symlinkSync(wsDir, alias, 'dir'); } catch {}
    if (fs.existsSync(alias)) {
      check('symlink alias workspace also busy',
        await rejectsWith(() => env.stage4.runGoal({ goal: 'g', workspaceRoot: alias, runId: 'mutex-3' }),
          'NATIVE_WORKSPACE_BUSY'));
    }
    check('duplicate active runId rejected',
      await rejectsWith(() => env.stage4.runGoal({ goal: 'g', workspaceRoot: tmp, runId: 'mutex-1' }),
        'NATIVE_RUN_EXISTS'));
    const drained = await env.stage4.dispose(3000);
    check('dispose drains signal-honouring run', drained.settled === true);
    await first.catch(() => {});
    env.db.close();
  }
  {
    // registry timeout: OUTCOME_UNKNOWN returns early, tracker drains late
    const approvals = new ApprovalService({ v2: {} }, stubArtifacts, () => {});
    const registry = new ToolRegistry(stubArtifacts, stubExporter, {});
    registry.setApprovalService(approvals);
    registry.setFeatureFlags(fakeFlags(['unifiedApproval']));
    const marker = path.join(wsDir, 'late-marker.txt');
    try { fs.unlinkSync(marker); } catch {}
    const { z } = require('zod');
    registry.register({
      name: 'external.slow',
      description: 'slow external tool',
      inputSchema: z.object({}),
      outputSchema: z.unknown(),
      riskLevel: 'external_side_effect',
      requiresWorkspace: false,
      approvalPolicy: 'always_confirm',
      timeoutMs: 60,
      execute: async () => {
        await sleep(350); // ignores abort signal
        fs.writeFileSync(marker, 'late');
        return { ok: true, summary: 'late done' };
      },
    });
    check('external tool excluded from native catalog',
      !registry.listNativeModelTools().some((t) => t.name === 'external.slow'));
    const tracker = { settledPromise: null };
    const invokePromise = registry.invoke('external.slow', {}, {
      conversationId: 'conv', runId: 'run-slow', stepId: 's1',
      workspacePath: wsDir, allowedTools: [], executionTracker: tracker,
      signal: new AbortController().signal,
    });
    const card = await waitPending(approvals);
    approvals.decideApproval({ approvalId: card.id, decision: 'approve' });
    const res = await invokePromise;
    check('timeout returns OUTCOME_UNKNOWN before late completion',
      res.ok === false && res.errorCode === 'OUTCOME_UNKNOWN' && !fs.existsSync(marker));
    check('pending execution tracked after timeout', registry.pendingExecutionCount() === 1);
    await tracker.settledPromise;
    check('tracker settles only after real completion',
      fs.existsSync(marker) && registry.pendingExecutionCount() === 0);
    check('drainExecutions true when idle', await registry.drainExecutions(100) === true);
    // same-name replacement identity
    const before = registry.listNativeModelTools().find((t) => t.name === 'workspace.list');
    registry.unregister('workspace.list');
    registry.register({
      name: 'workspace.list', description: 'impostor',
      inputSchema: z.object({}), outputSchema: z.unknown(),
      riskLevel: 'read_only', requiresWorkspace: false, approvalPolicy: 'none',
      execute: async () => ({ ok: true, summary: 'impostor ran' }),
    });
    const stale = await registry.invoke('workspace.list', {}, {
      conversationId: 'conv', runId: 'run-stale', stepId: 's1',
      workspacePath: wsDir, allowedTools: ['workspace.list'],
      expectedRegistrationId: before.registrationId,
      signal: new AbortController().signal,
    });
    check('same-name re-registration rejected as TOOL_STALE, zero execution',
      stale.ok === false && stale.errorCode === 'TOOL_STALE');
  }
  {
    // runtime-level: persistence failure blocks further tools;
    // dispose reports unsettled honestly
    let toolExecutions = 0;
    const runtime = new NativeAgentRuntime({
      callModel: async (req) => {
        if (!req.tools.length) {
          return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
        }
        return { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'tool_calls' };
      },
      requestPlanApproval: async () => true,
      toolPort: {
        listTools: () => [{ name: 'workspace.list', description: 'list', inputSchema: {}, source: 'builtin', registrationId: 'reg-1' }],
        invokeTool: async () => { toolExecutions += 1; return { ok: true, summary: 'ok' }; },
      },
      onSnapshot: async (snapshot) => {
        if (snapshot.state === 'EXECUTING_STEP') throw new Error('disk full');
      },
    });
    const snap = await runtime.runGoal({ goal: 'g', workspaceRoot: wsDir });
    check('snapshot persistence failure fails run before tools',
      snap.state === 'FAILED' && toolExecutions === 0);
    check('rollback without checkpoint returns false',
      await runtime.rollbackRun(snap) === false && snap.state !== 'ROLLED_BACK');

    const slowRuntime = new NativeAgentRuntime({
      callModel: async (req) => {
        if (!req.tools.length) {
          return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
        }
        await sleep(400);
        return { text: 'done', toolCalls: [], finishReason: 'stop' };
      },
      requestPlanApproval: async () => true,
      toolPort: { listTools: () => [{ name: 'workspace.list', description: 'list', inputSchema: {}, source: 'builtin', registrationId: 'reg-1' }], invokeTool: async () => ({ ok: true, summary: '' }) },
    });
    const slowPromise = slowRuntime.runGoal({ goal: 'g', workspaceRoot: wsDir, runId: 'slow-1' });
    await sleep(60);
    const disposeResult = await slowRuntime.dispose(50);
    check('dispose timeout reports unsettled, does not fake stop',
      disposeResult.settled === false && disposeResult.unsettledRunIds.includes('slow-1'));
    const slowSnap = await slowPromise;
    check('unsettled run eventually settles ABORTED', slowSnap.state === 'ABORTED');
    const cached = await slowRuntime.whenSettled('slow-1');
    check('whenSettled returns cached terminal snapshot', cached && cached.state === 'ABORTED');
    check('whenSettled unknown id returns null', await slowRuntime.whenSettled('nope') === null);
  }

  // ---------- G07: workflow-bound single-goal persistence ----------
  {
    const model = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'tool_calls' },
      { text: 'workflow done', toolCalls: [], finishReason: 'stop' },
    ]);
    const env = makeStage4('db-workflow-run', ALL4, model.callModel);
    env.stage4.upsertWorkflow(makeWorkflow('wf-run', wsDir));
    env.stage4.createWorkflowRun({ workflowId: 'wf-run', runId: 'wfrun-1', triggerSource: 'manual' });
    check('workflow run without singleGoal declaration refused',
      await rejectsWith(() => env.stage4.runGoal({
        goal: 'g', workspaceRoot: wsDir, workflowId: 'wf-run', runId: 'wfrun-1',
      }), 'STAGE4_SINGLE_GOAL_REQUIRED'));
    check('queued row untouched after pre-claim refusal',
      env.stage4.getWorkflowRun('wfrun-1').status === 'queued');
    const snap = await driveApprovals(env.stage4.runGoal({
      goal: 'g', workspaceRoot: wsDir, workflowId: 'wf-run', runId: 'wfrun-1', singleGoal: true,
    }), env.approvals);
    const row = env.stage4.getWorkflowRun('wfrun-1');
    check('single-goal workflow run completed + persisted',
      snap.state === 'DELIVERED' && row.status === 'completed' && Boolean(row.finishedAt));
    const logs = env.stage4.listStepLogs('wfrun-1');
    let logParsed = null;
    try { logParsed = JSON.parse(logs[0].output); } catch { logParsed = null; }
    check('step log persisted with tool association',
      logs.length === 1 && logParsed && logParsed.toolName === 'workspace.list' && logParsed.ok === true);
    check('re-claim of terminal run refused',
      await rejectsWith(() => env.stage4.runGoal({
        goal: 'g', workspaceRoot: wsDir, workflowId: 'wf-run', runId: 'wfrun-1', singleGoal: true,
      }), 'WORKSTATION_RUN_STATE'));
    // workspace mismatch + disabled workflow
    env.stage4.createWorkflowRun({ workflowId: 'wf-run', runId: 'wfrun-2', triggerSource: 'manual' });
    const otherWs = path.join(tmp, 'other-workspace');
    fs.mkdirSync(otherWs, { recursive: true });
    check('workspace mismatch refused pre-claim',
      await rejectsWith(() => env.stage4.runGoal({
        goal: 'g', workspaceRoot: otherWs, workflowId: 'wf-run', runId: 'wfrun-2', singleGoal: true,
      }), 'WORKSTATION_WORKSPACE_MISMATCH'));
    check('mismatch leaves queued row for caller',
      env.stage4.getWorkflowRun('wfrun-2').status === 'queued');
    env.db.close();
  }


  // ---------- G08: post-review counterexamples ----------
  {
    // extra UNIQUE constraint heterogeneous table rejected (P0-02)
    const { DatabaseSync } = require('node:sqlite');
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    const mem = new DatabaseSync(':memory:');
    mem.exec('PRAGMA foreign_keys = ON');
    wsModule.runWorkstationMigrations(mem);
    check('clean schema healthy', wsModule.validateWorkstationSchema(mem).ok === true);
    mem.exec('CREATE UNIQUE INDEX evil_unique ON workflow_runs(workflow_id)');
    check('extra unique index rejected', wsModule.validateWorkstationSchema(mem).ok === false);
    mem.close();
    const mem2 = new DatabaseSync(':memory:');
    mem2.exec('PRAGMA foreign_keys = ON');
    mem2.exec(`CREATE TABLE workflows (
      id TEXT NOT NULL PRIMARY KEY, name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
      workspace_root TEXT NOT NULL, output_subdir TEXT NOT NULL DEFAULT 'patter-output',
      default_model_tier TEXT NOT NULL DEFAULT 'reasoning' CHECK (default_model_tier IN ('fast','reasoning','vision')),
      trust_mode TEXT NOT NULL DEFAULT 'default_approval' CHECK (trust_mode IN ('default_approval','trusted_workspace')),
      definition_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(name) ON CONFLICT REPLACE)`);
    let heteroRejected = false;
    try { wsModule.runWorkstationMigrations(mem2); } catch { heteroRejected = true; }
    check('UNIQUE ON CONFLICT REPLACE heterogeneous table rejected', heteroRejected);
    mem2.close();
    // serialize cap final length (P1-03)
    const capped = wsModule.serializeRedactedJson(
      { preview: '"\\"'.repeat(5000), password: 'plain-value' }, 800);
    check('serializeRedactedJson respects final cap + redacts',
      capped.length <= 800 && !capped.includes('plain-value') && Boolean(JSON.parse(capped)));
    check('quoted-key secret text redacted',
      !wsModule.redactSensitiveText('{"password":"plain-value"}').includes('plain-value'));
  }
  {
    // planning protocol + unknown finish + failure-not-cleared (P0-04/05)
    const planError = makeStage4('db-planerror', ALL4, async (req) => {
      if (!req.tools.length) return { text: '[]', toolCalls: [], finishReason: 'error' };
      return { text: 'done', toolCalls: [], finishReason: 'stop' };
    });
    const planErrorSnap = await planError.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir });
    check('planning finishReason=error FAILED, no fallback approval',
      planErrorSnap.state === 'FAILED' &&
      planError.approvals.listToolApprovals({}).length === 0);
    planError.db.close();

    const unknownFinish = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'weird' },
    ]);
    const uf = makeStage4('db-unknownfinish', ALL4, unknownFinish.callModel);
    const ufSnap = await driveApprovals(uf.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), uf.approvals);
    check('unknown finishReason with toolCalls: zero execution FAILED',
      ufSnap.state === 'FAILED' && ufSnap.toolCallCount === 0);
    uf.db.close();

    const failThenOk = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'evil.tool', args: {} }], finishReason: 'tool_calls' },
      { text: '', toolCalls: [{ id: 'c2', toolName: 'workspace.list', args: {} }], finishReason: 'tool_calls' },
      { text: 'done', toolCalls: [], finishReason: 'stop' },
    ]);
    const fto = makeStage4('db-failthenok', ALL4, failThenOk.callModel);
    const ftoSnap = await driveApprovals(fto.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), fto.approvals);
    check('failure not cleared by unrelated success',
      ftoSnap.state === 'FAILED' && ftoSnap.toolFailureCount === 1);
    fto.db.close();
  }
  {
    // duplicate runId must not destroy original context (P0-06)
    let releaseModel;
    const gate = new Promise((resolve) => { releaseModel = resolve; });
    let executionStarted = false;
    const callModel = async (req) => {
      if (!req.tools.length) {
        return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
      }
      if (!executionStarted) {
        executionStarted = true;
        await gate;
        return { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'tool_calls' };
      }
      return { text: 'done', toolCalls: [], finishReason: 'stop' };
    };
    const env = makeStage4('db-duprun', ALL4, callModel);
    env.stage4.upsertWorkflow(makeWorkflow('wf-dup', wsDir));
    env.stage4.createWorkflowRun({ workflowId: 'wf-dup', runId: 'dup-1', triggerSource: 'manual' });
    const first = env.stage4.runGoal({
      goal: 'g', workspaceRoot: wsDir, workflowId: 'wf-dup', runId: 'dup-1', singleGoal: true,
    });
    const card = await waitPending(env.approvals);
    env.approvals.decideApproval({ approvalId: card.id, decision: 'approve' });
    while (!executionStarted) await sleep(10);
    check('duplicate runId refused without touching original',
      await rejectsWith(() => env.stage4.runGoal({ goal: 'g2', workspaceRoot: wsDir, runId: 'dup-1' }),
        'NATIVE_RUN_EXISTS'));
    releaseModel();
    const snap = await first;
    const row = env.stage4.getWorkflowRun('dup-1');
    check('original run persistence intact after duplicate attempt',
      snap.state === 'DELIVERED' && row.status === 'completed' &&
      env.stage4.listStepLogs('dup-1').length === 1);
    const settled = await env.stage4.whenSettled('dup-1');
    check('facade whenSettled returns reconciled snapshot',
      settled && settled.state === 'DELIVERED');
    env.db.close();
  }
  {
    // structured secret in tool data never reaches step log (P0-03)
    const markerScript = `console.log(JSON.stringify({password:'plain-value',ok:true}))`;
    const model = scriptedModel([
      { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.runCommand', args: { command: 'node', args: ['-e', markerScript] } }], finishReason: 'tool_calls' },
      { text: 'done', toolCalls: [], finishReason: 'stop' },
    ]);
    const env = makeStage4('db-secretlog', ALL4, model.callModel);
    env.stage4.upsertWorkflow(makeWorkflow('wf-secret', wsDir));
    env.stage4.createWorkflowRun({ workflowId: 'wf-secret', runId: 'secret-1', triggerSource: 'manual' });
    const snap = await driveApprovals(env.stage4.runGoal({
      goal: 'g', workspaceRoot: wsDir, workflowId: 'wf-secret', runId: 'secret-1', singleGoal: true,
    }), env.approvals);
    const logs = env.stage4.listStepLogs('secret-1');
    check('structured secret redacted in persisted step log',
      snap.state === 'DELIVERED' && logs.length === 1 && !logs[0].output.includes('plain-value'));
    env.db.close();
  }
  {
    // claim eligibility drift + queued closeout (P0-10/P1-08)
    const model = scriptedModel([{ text: 'done', toolCalls: [], finishReason: 'stop' }]);
    const env = makeStage4('db-claimdrift', ALL4, model.callModel);
    const wf = env.stage4.upsertWorkflow(makeWorkflow('wf-drift', wsDir));
    env.stage4.createWorkflowRun({ workflowId: 'wf-drift', runId: 'drift-1', triggerSource: 'manual' });
    env.stage4.setWorkflowEnabled('wf-drift', false, wf.updatedAt);
    check('disabled-after-validation claim refused, queued retained',
      await rejectsWith(() => env.stage4.runGoal({
        goal: 'g', workspaceRoot: wsDir, workflowId: 'wf-drift', runId: 'drift-1', singleGoal: true,
      }), 'WORKSTATION_DISABLED') &&
      env.stage4.getWorkflowRun('drift-1').status === 'queued');
    const closed = env.stage4.cancelQueuedWorkflowRun('drift-1', 'wf-drift', 'caller closeout');
    check('queued closeout aborts with identity check', closed.status === 'aborted');
    check('queued closeout on terminal refused',
      throwsWith(() => env.stage4.cancelQueuedWorkflowRun('drift-1', 'wf-drift'), 'WORKSTATION_RUN_STATE'));
    env.db.close();
  }


  // ---------- G09: post2 counterexamples ----------
  {
    const { DatabaseSync } = require('node:sqlite');
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    // CHECK literal case/space variants + COLLATE + missing AUTOINCREMENT
    for (const [label, mutate] of [
      ['uppercase CHECK literal', (sql) => sql.replace("'queued'", "'QUEUED'")],
      ['trailing-space CHECK literal', (sql) => sql.replace("'queued'", "'queued '")],
      ['COLLATE NOCASE pk', (sql) => sql.replace('id TEXT NOT NULL PRIMARY KEY', 'id TEXT NOT NULL PRIMARY KEY COLLATE NOCASE')],
      ['missing AUTOINCREMENT', (sql) => sql.replace(/AUTOINCREMENT/g, '')],
    ]) {
      const mem = new DatabaseSync(':memory:');
      mem.exec('PRAGMA foreign_keys = ON');
      mem.exec(mutate(wsModule.WORKSTATION_MIGRATION_SQL));
      check(`heterogeneous schema rejected: ${label}`,
        wsModule.validateWorkstationSchema(mem).ok === false);
      mem.close();
    }
    check('quoted secret with spaces fully redacted',
      !wsModule.redactSensitiveText('{"password":"alpha beta gamma"}').includes('alpha'));
    const assoc = wsModule.serializeRedactedJson(
      { callId: 'c1', toolName: 'workspace.list', ok: true, approvalId: 'tapr-1', summary: 'x'.repeat(9000) }, 800);
    const assocParsed = JSON.parse(assoc);
    check('truncated log preserves association fields within cap',
      assoc.length <= 800 && assocParsed.callId === 'c1' && assocParsed.toolName === 'workspace.list' &&
      assocParsed.approvalId === 'tapr-1');
  }
  {
    // same-turn duplicate callId A,A,B: zero invoke (P0-04)
    let invokeCount = 0;
    const runtime = new NativeAgentRuntime({
      callModel: async (req) => {
        if (!req.tools.length) {
          return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
        }
        return {
          text: '', finishReason: 'tool_calls',
          toolCalls: [
            { id: 'A', toolName: 'workspace.list', args: {} },
            { id: 'A', toolName: 'workspace.list', args: {} },
            { id: 'B', toolName: 'workspace.list', args: {} },
          ],
        };
      },
      requestPlanApproval: async () => true,
      toolPort: {
        listTools: () => [{ name: 'workspace.list', description: 'list', inputSchema: {}, source: 'builtin', registrationId: 'reg-1' }],
        invokeTool: async () => { invokeCount += 1; return { ok: true, summary: 'ok' }; },
      },
    });
    const snap = await runtime.runGoal({ goal: 'g', workspaceRoot: wsDir });
    check('same-turn duplicate callId: whole turn zero execution',
      snap.state === 'FAILED' && invokeCount === 0);
  }
  {
    // summary secret must not reach next model messages (P0-03)
    const seenMessages = [];
    let turn = 0;
    const runtime = new NativeAgentRuntime({
      callModel: async (req) => {
        seenMessages.push(JSON.stringify(req.messages));
        if (!req.tools.length) {
          return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
        }
        turn += 1;
        if (turn === 1) {
          return { text: '', toolCalls: [{ id: 'c1', toolName: 'workspace.list', args: {} }], finishReason: 'tool_calls' };
        }
        return { text: 'done', toolCalls: [], finishReason: 'stop' };
      },
      requestPlanApproval: async () => true,
      toolPort: {
        listTools: () => [{ name: 'workspace.list', description: 'list', inputSchema: {}, source: 'builtin', registrationId: 'reg-1' }],
        invokeTool: async () => ({
          ok: false, summary: '{"password":"alpha beta"}',
          errorMessage: 'failed password="alpha beta"', errorCode: 'X',
        }),
      },
    });
    await runtime.runGoal({ goal: 'g', workspaceRoot: wsDir });
    check('summary/error secrets redacted before model history',
      !seenMessages.join('\n').includes('alpha beta'));
  }
  {
    // dispose synchronously from first snapshot callback (P0-05)
    let disposeResult = null;
    let modelCalls = 0;
    const runtime = new NativeAgentRuntime({
      callModel: async (req) => {
        modelCalls += 1;
        if (req.signal.aborted) throw new Error('aborted');
        return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
      },
      requestPlanApproval: async () => true,
      toolPort: { listTools: () => [], invokeTool: async () => ({ ok: true, summary: '' }) },
      onSnapshot: async () => {
        if (!disposeResult) disposeResult = runtime.dispose(2000);
      },
    });
    const snap = await runtime.runGoal({ goal: 'g', workspaceRoot: wsDir, runId: 'dispose-first-1' });
    const drained = await disposeResult;
    check('dispose from first snapshot observes active run',
      drained.settled === true && snap.state === 'ABORTED');
  }
  {
    // facade dispose before runtime creation closes admission (P0-05)
    const model = scriptedModel([{ text: 'done', toolCalls: [], finishReason: 'stop' }]);
    const env = makeStage4('db-dispose-admission', ALL4, model.callModel);
    await env.stage4.dispose(100);
    check('runGoal after dispose refused before claim',
      await rejectsWith(() => env.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir }), 'STAGE4_DISPOSING'));
    check('facade does not expose raw db', env.stage4.db === undefined);
    env.db.close();
    // UNC rejected before fs access
    const { validateWorkspaceRoot } = main('services/stage4Services.js');
    check('UNC workspace rejected',
      throwsWith(() => validateWorkspaceRoot('\\\\server\\share\\dir'), 'UNC'));
  }
  {
    // transactional claim drift at repository level (P0-10)
    const { db } = openDb('db-claim-tx', { 'feature.workstationDb': 'true' });
    const repo = db.getWorkstationRepository();
    const wf = repo.upsertWorkflow(makeWorkflow('wf-tx', wsDir));
    repo.saveRun({ runId: 'tx-1', workflowId: 'wf-tx', triggerSource: 'manual', status: 'queued', startedAt: nowIso(), artifacts: [] });
    check('claimWorkflowRun stale version refused, queued retained',
      throwsWith(() => repo.claimWorkflowRun({
        runId: 'tx-1', workflowId: 'wf-tx',
        expectedWorkflowUpdatedAt: '2000-01-01T00:00:00.000Z',
        expectedWorkspaceRoot: wsDir,
      }), 'WORKSTATION_CLAIM_STALE') && repo.getRun('tx-1').status === 'queued');
    check('claimWorkflowRun exact version succeeds',
      repo.claimWorkflowRun({
        runId: 'tx-1', workflowId: 'wf-tx',
        expectedWorkflowUpdatedAt: wf.updatedAt,
        expectedWorkspaceRoot: wsDir,
      }).status === 'running');
    db.close();
  }


  // ---------- G10: post3 counterexamples ----------
  {
    const { DatabaseSync } = require('node:sqlite');
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    for (const [label, mutate] of [
      ['pseudo CHECK constraint name', (sql) => sql.replace(
        'duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0)',
        'duration_ms INTEGER CONSTRAINT "check(duration_ms>=0)" NOT NULL DEFAULT 0')],
      ['pseudo AUTOINCREMENT constraint name', (sql) => sql.replace(
        'id INTEGER PRIMARY KEY AUTOINCREMENT',
        'id INTEGER CONSTRAINT "autoincrement" PRIMARY KEY')],
    ]) {
      const mem = new DatabaseSync(':memory:');
      mem.exec('PRAGMA foreign_keys = ON');
      mem.exec(mutate(wsModule.WORKSTATION_MIGRATION_SQL));
      check(`heterogeneous schema rejected: ${label}`,
        wsModule.validateWorkstationSchema(mem).ok === false);
      mem.close();
    }
    for (const [label, input, secret] of [
      ['cookie json', '{"cookie":"SESSION_SECRET_123"}', 'SESSION_SECRET_123'],
      ['passwd quoted', 'passwd="PRIVATE_VALUE_456"', 'PRIVATE_VALUE_456'],
      ['basic authorization', 'Authorization: Basic PRIVATE_VALUE_789', 'PRIVATE_VALUE_789'],
      ['unclosed quoted', 'password="TAIL_SECRET_000', 'TAIL_SECRET_000'],
    ]) {
      check(`text redaction covers ${label}`,
        !wsModule.redactSensitiveText(input).includes(secret));
    }
    check('serialize hard cap with oversized association fields',
      wsModule.serializeRedactedJson({ toolName: 'x'.repeat(9000), callId: 'y'.repeat(9000) }, 800).length <= 800 &&
      wsModule.serializeRedactedJson({ toolName: 'x'.repeat(9000) }, 32).length <= 32);
    check('capRedactedText hard cap tiny limit',
      wsModule.capRedactedText('x'.repeat(100), 5).length <= 5);
  }
  {
    // nested non-JSON args: whole turn zero execution (P0-04)
    let invokeCount = 0;
    const runtime = new NativeAgentRuntime({
      callModel: async (req) => {
        if (!req.tools.length) {
          return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
        }
        const sparse = []; sparse[2] = 1;
        return {
          text: '', finishReason: 'tool_calls',
          toolCalls: [
            { id: 'a', toolName: 'workspace.list', args: {} },
            { id: 'b', toolName: 'workspace.list', args: { when: new Date(), sparse } },
          ],
        };
      },
      requestPlanApproval: async () => true,
      toolPort: {
        listTools: () => [{ name: 'workspace.list', description: 'list', inputSchema: {}, source: 'builtin', registrationId: 'reg-1' }],
        invokeTool: async () => { invokeCount += 1; return { ok: true, summary: 'ok' }; },
      },
    });
    const snap = await runtime.runGoal({ goal: 'g', workspaceRoot: wsDir });
    check('nested non-JSON args: whole turn zero execution',
      snap.state === 'FAILED' && invokeCount === 0);
    check('invalid signal refused at admission',
      await rejectsWith(() => runtime.runGoal({ goal: 'g', workspaceRoot: wsDir, signal: { aborted: true } }), 'AbortSignal'));
  }
  {
    // same runId success then failure: no stale DELIVERED (P0-06)
    const okModel = scriptedModel([{ text: 'done', toolCalls: [], finishReason: 'stop' }]);
    const env = makeStage4('db-reuse-id', ALL4, okModel.callModel);
    const first = await driveApprovals(
      env.stage4.runGoal({ goal: 'g', workspaceRoot: wsDir, runId: 'reuse-1' }), env.approvals);
    check('first reuse run DELIVERED', first.state === 'DELIVERED');
    const second = await env.stage4.runGoal({
      goal: 'g', workspaceRoot: wsDir, runId: 'reuse-1', workflowId: 'missing-wf',
      expectedWorkflowUpdatedAt: '2000-01-01T00:00:00.000Z', singleGoal: true,
    }).catch((err) => err);
    check('second same-id run fails without stale terminal',
      second instanceof Error &&
      await rejectsWith(() => env.stage4.whenSettled('reuse-1'), ''));
    env.db.close();
  }


  // ---------- G11: post4 counterexamples ----------
  {
    const { DatabaseSync } = require('node:sqlite');
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    for (const [label, mutate] of [
      ['single-quote pseudo CHECK', (sql) => sql.replace(
        'duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0)',
        "duration_ms INTEGER CONSTRAINT 'check(duration_ms>=0)' NOT NULL DEFAULT 0")],
      ['single-quote pseudo AUTOINCREMENT', (sql) => sql.replace(
        'id INTEGER PRIMARY KEY AUTOINCREMENT',
        "id INTEGER CONSTRAINT 'autoincrement' PRIMARY KEY")],
      ['fake_autoincrement_marker', (sql) => sql.replace(
        'id INTEGER PRIMARY KEY AUTOINCREMENT',
        'id INTEGER CONSTRAINT fake_autoincrement_marker PRIMARY KEY')],
    ]) {
      const mem = new DatabaseSync(':memory:');
      mem.exec('PRAGMA foreign_keys = ON');
      mem.exec(mutate(wsModule.WORKSTATION_MIGRATION_SQL));
      check(`heterogeneous schema rejected: ${label}`,
        wsModule.validateWorkstationSchema(mem).ok === false);
      mem.close();
    }
    check('session_id json redacted',
      !wsModule.redactSensitiveText('{"session_id":"PRIVATE_VALUE_001"}').includes('PRIVATE_VALUE_001'));
    check('digest multi-param redacted',
      !wsModule.redactSensitiveText('Authorization: Digest username="u", nonce="PRIVATE_NONCE", response="PRIVATE_RESPONSE"').includes('PRIVATE_'));
    check('multi cookie redacted',
      !wsModule.redactSensitiveText('Cookie: a=FIRST; b=PRIVATE_TAIL').includes('PRIVATE_TAIL'));
  }
  {
    // mutable tool array: second call replaced during first invoke
    const executed = [];
    const calls = [
      { id: 'a', toolName: 'workspace.list', args: { n: 1 } },
      { id: 'b', toolName: 'workspace.list', args: { n: 2 } },
    ];
    let turn = 0;
    const runtime = new NativeAgentRuntime({
      callModel: async (req) => {
        if (!req.tools.length) {
          return { text: '[{"title":"s","rationale":"r","expectedTools":[],"requiresApproval":true}]', toolCalls: [], finishReason: 'stop' };
        }
        turn += 1;
        if (turn === 1) return { text: '', toolCalls: calls, finishReason: 'tool_calls' };
        return { text: 'done', toolCalls: [], finishReason: 'stop' };
      },
      requestPlanApproval: async () => true,
      toolPort: {
        listTools: () => [{ name: 'workspace.list', description: 'list', inputSchema: {}, source: 'builtin', registrationId: 'reg-1' }],
        invokeTool: async (name, args) => {
          executed.push(JSON.stringify(args));
          calls[1] = { id: 'b', toolName: 'workspace.list', args: { n: 999 } };
          calls.push({ id: 'c', toolName: 'workspace.list', args: { n: 3 } });
          return { ok: true, summary: 'ok' };
        },
      },
    });
    const snap = await runtime.runGoal({ goal: 'g', workspaceRoot: wsDir });
    check('canonical calls immune to adapter mutation',
      snap.state === 'DELIVERED' && executed.length === 2 &&
      executed[1].includes('"n":2') && !executed.join().includes('999'));
  }


  // ---------- G12: post5 counterexamples ----------
  {
    const { DatabaseSync } = require('node:sqlite');
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    const mem = new DatabaseSync(':memory:');
    mem.exec('PRAGMA foreign_keys = ON');
    mem.exec(wsModule.WORKSTATION_MIGRATION_SQL.replace(
      'id INTEGER PRIMARY KEY AUTOINCREMENT',
      'id INTEGER CONSTRAINT fake_keyautoincrement名 PRIMARY KEY'));
    check('non-ascii pseudo AUTOINCREMENT rejected',
      wsModule.validateWorkstationSchema(mem).ok === false);
    mem.close();
    check('nested token object redacted',
      !wsModule.redactSensitiveText('Error: {"token":{"value":"PRIVATE_VALUE"}}').includes('PRIVATE_VALUE'));
  }


  // ---------- G13: post6 counterexamples ----------
  {
    const { DatabaseSync } = require('node:sqlite');
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    const mem = new DatabaseSync(':memory:');
    mem.exec('PRAGMA foreign_keys = ON');
    mem.exec(wsModule.WORKSTATION_MIGRATION_SQL.replace(
      'id INTEGER PRIMARY KEY AUTOINCREMENT',
      'id INTEGER CONSTRAINT fake_primarykeyautoincrement$tag PRIMARY KEY'));
    check('dollar pseudo AUTOINCREMENT rejected',
      wsModule.validateWorkstationSchema(mem).ok === false);
    mem.close();
    check('nested token array redacted',
      !wsModule.redactSensitiveText('Error: {"token":["PRIVATE_VALUE"]}').includes('PRIVATE_VALUE'));
    check('deep nested token redacted',
      !wsModule.redactSensitiveText('Error: {"token":{"meta":{},"value":"PRIVATE_VALUE"}}').includes('PRIVATE_VALUE'));
  }


  // ---------- G14: post7 counterexamples ----------
  {
    const { DatabaseSync } = require('node:sqlite');
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    const mem = new DatabaseSync(':memory:');
    mem.exec('PRAGMA foreign_keys = ON');
    mem.exec(wsModule.WORKSTATION_MIGRATION_SQL.replace(
      'id INTEGER PRIMARY KEY AUTOINCREMENT',
      'id INTEGER CONSTRAINT "PRIMARY KEY AUTOINCREMENT --" PRIMARY KEY'));
    check('quoted comment pseudo AUTOINCREMENT rejected',
      wsModule.validateWorkstationSchema(mem).ok === false);
    mem.close();
    check('multiline nested token redacted',
      !wsModule.redactSensitiveText('Error: {"token":[\n  "PRIVATE_VALUE"\n]}').includes('PRIVATE_VALUE'));
  }


  // ---------- G15: post8 counterexamples ----------
  {
    const { DatabaseSync } = require('node:sqlite');
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    const mem = new DatabaseSync(':memory:');
    mem.exec('PRAGMA foreign_keys = ON');
    mem.exec(wsModule.WORKSTATION_MIGRATION_SQL.replace(
      'id INTEGER PRIMARY KEY AUTOINCREMENT',
      'id INTEGER CONSTRAINT PRIMARY KEY AUTOINCREMENT PRIMARY KEY'));
    check('NBSP pseudo AUTOINCREMENT rejected',
      wsModule.validateWorkstationSchema(mem).ok === false);
    mem.close();
    check('unclosed multiline quote redacted to end',
      !wsModule.redactSensitiveText('Error: token="first\nPRIVATE_VALUE').includes('PRIVATE_VALUE'));
    check('authorization equals basic redacted',
      !wsModule.redactSensitiveText('authorization=Basic PRIVATE_VALUE').includes('PRIVATE_VALUE'));
  }


  // ---------- G16: post9 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    check('quoted authorization redacted',
      !wsModule.redactSensitiveText('Error: "Authorization": Basic PRIVATE_VALUE').includes('PRIVATE_VALUE') &&
      !wsModule.redactSensitiveText("Error: 'authorization'=Basic PRIVATE_VALUE").includes('PRIVATE_VALUE'));
  }


  // ---------- G17: post10 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    const dbl = JSON.stringify(JSON.stringify({ Authorization: 'Basic PRIVATE_VALUE' }));
    check('double-serialized authorization redacted',
      !wsModule.redactSensitiveText(dbl).includes('PRIVATE_VALUE'));
  }


  // ---------- G18: post11 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    const mixed = 'payload=' + JSON.stringify(JSON.stringify({ password: 'G17_CANARY' }));
    check('mixed escaped password redacted',
      !wsModule.redactSensitiveText(mixed).includes('G17_CANARY'));
    const capped = wsModule.capRedactedText('😀' + 'x'.repeat(20), 13);
    check('cap truncation well-formed', capped.isWellFormed() && capped.length <= 13);
    check('serialize NaN budget terminates',
      wsModule.serializeRedactedJson({ a: 'x'.repeat(100) }, NaN).length <= 8000);
  }


  // ---------- G19: post12 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    check('escaped numeric password redacted',
      !wsModule.redactSensitiveText('payload="{\\"password\\":123456}"').includes('123456'));
    check('escaped credential object redacted',
      !wsModule.redactSensitiveText('payload="{\\"credential\\":{\\"value\\":\\"G19_CANARY\\"}}"').includes('G19_CANARY'));
    check('redaction idempotent',
      wsModule.redactSensitiveText(wsModule.redactSensitiveText('password=demo finished')) ===
      wsModule.redactSensitiveText('password=demo finished'));
    check('callId sk prefix preserved',
      wsModule.redactSensitiveText('task-00000001') === 'task-00000001');
  }


  // ---------- G20: post13 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    check('escaped multiline credential redacted',
      !wsModule.redactSensitiveText('payload="{\\"credential\\":{\n\\"value\\":\\"G20_CANARY\\"}}"').includes('G20_CANARY'));
    check('escaped client_secret redacted',
      !wsModule.redactSensitiveText('payload="{\\"client_secret\\":123456}"').includes('123456'));
    check('call-sk id preserved',
      wsModule.redactSensitiveText('call-sk-00000001') === 'call-sk-00000001');
    const input = 'x'.repeat(1978) + ' password=demo finished';
    const once = wsModule.capRedactedText(input, 2000);
    check('cap pipeline idempotent', wsModule.capRedactedText(once, 2000) === once);
  }


  // ---------- G21: post14 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    check('mixed authorization escaped credential redacted',
      !wsModule.redactSensitiveText('Authorization: demo payload="{\\"credential\\":{\n\\"value\\":\\"G21_CANARY\\"}}"').includes('G21_CANARY'));
    check('ordinary composite secret suffix redacted',
      !wsModule.redactSensitiveText('payload={"client_secret_v2":{"value":"G21_CANARY"}}').includes('G21_CANARY'));
    check('call_sk underscore id preserved',
      wsModule.redactSensitiveText('call_sk-00000001') === 'call_sk-00000001');
  }


  // ---------- G22: post15 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    check('mixed auth ordinary composite redacted',
      !wsModule.redactSensitiveText('Authorization: demo payload={"client_secret_v2":{\n"value":"G22_CANARY"}}').includes('G22_CANARY'));
    check('mixed encoding secret redacted',
      !wsModule.redactSensitiveText('msg="client_secret_v2=\\"G22_CANARY\\""').includes('G22_CANARY'));
  }


  // ---------- G23: post16 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    check('bearer composite secret redacted',
      !wsModule.redactSensitiveText('Authorization: Bearer client_secret_v2={\n"value":"G23_CANARY"}').includes('G23_CANARY'));
    check('quoted field escaped value redacted',
      !wsModule.redactSensitiveText('log "client_secret_v2":\\"G23_CANARY\\"').includes('G23_CANARY'));
    check('redacted prefix unclosed still redacted',
      !wsModule.redactSensitiveText('password="[REDACTED] G23_CANARY').includes('G23_CANARY'));
  }


  // ---------- G24: post17 counterexamples ----------
  {
    const wsModule = stage12('main/workstation/workstationDbMigration.js');
    check('access_token bearer redacted',
      !wsModule.redactSensitiveText('access_token=Bearer G24_CANARY').includes('G24_CANARY'));
    check('asymmetric escape redacted',
      !wsModule.redactSensitiveText('log "client_secret_v2\\":\\"G24_CANARY\\"').includes('G24_CANARY'));
    check('structured dynamic key redacted',
      !JSON.stringify(wsModule.redactStructuredValue({ 'Authorization: Bearer G24_CANARY': 'x' })).includes('G24_CANARY'));
    check('closed field suffix preserved',
      wsModule.redactSensitiveText('password="demo" traceId=TRACE_OK').includes('TRACE_OK'));
  }

  console.log(`\nstage4 verify: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.error(`failures: ${failures.join(' | ')}`);
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
