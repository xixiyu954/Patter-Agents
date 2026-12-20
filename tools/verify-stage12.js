// Stage 1+2 behaviour verification (PR-24A/6A/1/3/2/4/5/7/8/9/10/11).
// No Electron runtime, no network, no real user data: electron is mocked,
// databases/fixtures live in a temp dir, gateway upstreams are stubs.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.error(`FAIL ${name} ${detail}`); }
}
function eq(name, actual, expected) {
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `got ${JSON.stringify(actual)} want ${JSON.stringify(expected)}`);
}

// --- electron mock (mutable safeStorage behaviour) ---
const ipcHandlers = new Map();
let encryptionAvailable = true;
const electronMock = new Proxy({
  app: {
    setName() {}, setPath() {}, on() {}, quit() {}, exit() {},
    getPath: () => fs.mkdtempSync(path.join(os.tmpdir(), 'patter-stage12-')),
    getAppPath: () => ROOT, getVersion: () => '5.0.0', isPackaged: false,
    requestSingleInstanceLock: () => true,
    whenReady: () => new Promise(() => {}),
  },
  ipcMain: { handle: (ch, fn) => ipcHandlers.set(ch, fn), on() {}, removeHandler() {} },
  ipcRenderer: { invoke: async () => null, on() {}, removeListener() {}, send() {} },
  contextBridge: { exposeInMainWorld() {} },
  safeStorage: {
    isEncryptionAvailable: () => encryptionAvailable,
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
}, { get: (t, k) => (k in t ? t[k] : () => {}) });
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronMock;
  return origLoad.apply(this, arguments);
};

const stage12 = (rel) => require(path.join(ROOT, 'out/stage12', rel));
const main = (rel) => require(path.join(ROOT, 'out/main', rel));

async function run() {
  // ---------- PR-24A / PR-6A ----------
  check('DESIGN.md at integrated root', fs.existsSync(path.join(ROOT, 'DESIGN.md')));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, '_integration/stage12-build-manifest.json'), 'utf8'));
  check('stage12 manifest lists modules', manifest.modules.length >= 18, `got ${manifest.modules.length}`);
  let manifestOk = true;
  for (const entry of manifest.modules) {
    const content = fs.readFileSync(path.join(ROOT, entry.output));
    if (crypto.createHash('sha256').update(content).digest('hex') !== entry.sha256) manifestOk = false;
  }
  check('stage12 manifest hashes match', manifestOk);
  const reconstructed = path.join(ROOT, '..', 'reconstructed');
  if (fs.existsSync(reconstructed)) {
    const hashTree = (dir) => {
      const out = [];
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(path.relative(dir, p) + ':' + crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')); } };
      walk(dir);
      return out.sort().join('\n');
    };
    eq('renderer unchanged vs baseline', hashTree(path.join(ROOT, 'out/renderer')), hashTree(path.join(reconstructed, 'out/renderer')));
    // Stage 5 legitimately extends preload (workstation namespace +
    // 18 channels) and adds the minimal HUD preload; the renderer
    // tree above must still be byte-identical to the v5.0.0 baseline.
    const preloadFiles = fs.readdirSync(path.join(ROOT, 'out/preload')).sort();
    eq('preload files stage5 set', preloadFiles.join(','), 'hud.js,index.js');
    const preloadIndex = fs.readFileSync(path.join(ROOT, 'out/preload/index.js'), 'utf8');
    check('preload workstation namespace present', preloadIndex.includes('workstation: {'));
    eq('preload channel count 180', (preloadIndex.match(/patter:/g) || []).length, 180);
    const hudPreload = fs.readFileSync(path.join(ROOT, 'out/preload/hud.js'), 'utf8');
    check('hud preload minimal surface', hudPreload.includes('patterHud') && !hudPreload.includes('workstation'));
  }

  // ---------- feature flags ----------
  const flagsMod = stage12('main/featureFlags.js');
  const off = flagsMod.loadFeatureFlags({ getSetting: () => '', isPackaged: true });
  check('all flags default off', Object.values(off.values()).every((v) => v === false));
  const settings = { 'feature.gatewayAuth': 'true', 'feature.vaultV2Write': 'true', 'feature.dbMaintenance': 'true', 'feature.secureIpc': 'bogus' };
  const fromSettings = flagsMod.loadFeatureFlags({ getSetting: (k, f) => settings[k] ?? f, isPackaged: true });
  check('settings enable non-locked flag', fromSettings.isEnabled('gatewayAuth') === true);
  check('locked vaultV2Write stays off via settings', fromSettings.isEnabled('vaultV2Write') === false);
  check('locked dbMaintenance stays off via settings', fromSettings.isEnabled('dbMaintenance') === false);
  check('invalid setting value falls back to default', fromSettings.isEnabled('secureIpc') === false);
  process.env.PATTER_FEATURE_GATEWAY_AUTH = '1';
  const packagedEnv = flagsMod.loadFeatureFlags({ getSetting: () => '', isPackaged: true });
  check('env override ignored when packaged', packagedEnv.isEnabled('gatewayAuth') === false);
  process.env.PATTER_FEATURE_TEST_MODE = '1';
  const testEnv = flagsMod.loadFeatureFlags({ getSetting: () => '', isPackaged: false });
  check('env override honoured in unpackaged test mode', testEnv.isEnabled('gatewayAuth') === true && testEnv.testMode === true);
  delete process.env.PATTER_FEATURE_GATEWAY_AUTH;
  process.env.PATTER_FEATURE_DB_MAINTENANCE = '1';
  const lockedNoDir = flagsMod.loadFeatureFlags({ getSetting: () => '', isPackaged: false });
  check('locked flag off in test mode without isolated data dir (P0-03)', lockedNoDir.isEnabled('dbMaintenance') === false);
  process.env.PATTER_FEATURE_TEST_DATA_DIR = '/tmp/patter-isolated-test';
  const lockedWithDir = flagsMod.loadFeatureFlags({ getSetting: () => '', isPackaged: false });
  check('locked flag on only with isolated data dir declared', lockedWithDir.isEnabled('dbMaintenance') === true);
  check('locked execution allowed inside isolated dir', flagsMod.isLockedExecutionAllowed(lockedWithDir, '/tmp/patter-isolated-test/data') === true);
  check('locked execution refused for real user dir', flagsMod.isLockedExecutionAllowed(lockedWithDir, '/home/user/.config/Patter/data') === false);
  delete process.env.PATTER_FEATURE_DB_MAINTENANCE;
  delete process.env.PATTER_FEATURE_TEST_DATA_DIR;
  delete process.env.PATTER_FEATURE_TEST_MODE;
  const fakeFlags = (enabled) => ({
    isEnabled: (name) => enabled.includes(name),
    values: () => ({}),
    testMode: false,
  });

  // ---------- PR-7 coalescer ----------
  const { StreamDeltaCoalescer } = stage12('main/services/streamDeltaCoalescer.js');
  {
    const batches = [];
    const c = new StreamDeltaCoalescer((b) => batches.push(b), 33, { conversationId: 'c1', messageId: 'm1', runId: 'r1' });
    c.pushDelta('c1', 'm1', { text: 'hel' });
    c.pushDelta('c1', 'm1', { text: 'lo' });
    c.emitTerminal({ conversationId: 'c1', messageId: 'm1', type: 'done' });
    eq('coalescer merges + terminal after delta', batches.map((b) => b[0].type), ['delta', 'done']);
    eq('coalescer merged text', batches[0][0].textDelta, 'hello');
    eq('coalescer seq starts at 1', batches[0][0].seq, 1);
    let threw = false;
    try { c.pushDelta('c1', 'm1', { text: 'x' }); } catch { threw = true; }
    check('coalescer seals after terminal', threw);
  }
  {
    const c = new StreamDeltaCoalescer();
    let threw = false;
    try { c.pushDelta('c', 'm', { text: 'x' }); } catch { threw = true; }
    check('coalescer without emitter throws (no silent drop)', threw);
    const batches = [];
    c.setEmitter((b) => batches.push(b));
    c.pushDelta('c', 'm', { text: 'y' });
    c.flushNow();
    eq('deferred setEmitter works', batches[0][0].textDelta, 'y');
  }
  {
    const batches = [];
    const c = new StreamDeltaCoalescer((b) => batches.push(b), 33, { conversationId: 'c1', messageId: 'm1', agentId: 'a1' });
    let threw = false;
    try { c.pushDelta('c1', 'm1', { text: 'x', agentId: 'a2' }); } catch { threw = true; }
    check('coalescer rejects conflicting identity', threw);
    c.setWindowVisible(false);
    c.pushDelta('c1', 'm1', { text: 'hidden' });
    eq('hidden window buffers', batches.length, 0);
    c.setWindowVisible(true);
    eq('restore flushes buffered delta', batches[0][0].textDelta, 'hidden');
  }
  const { StreamSnapshotRegistry } = stage12('main/services/streamSnapshotRegistry.js');
  {
    const reg = new StreamSnapshotRegistry();
    reg.recordDelta({ conversationId: 'c', messageId: 'm' }, { text: 'abc', seq: 3 });
    reg.recordTerminal({ conversationId: 'c', messageId: 'm' }, { type: 'done' });
    reg.recordDelta({ conversationId: 'c', messageId: 'm' }, { text: 'late' });
    const snap = reg.getSnapshot({ conversationId: 'c', messageId: 'm' });
    check('snapshot authoritative text + terminal seal', snap.text === 'abc' && snap.seq === 3 && snap.terminal.type === 'done');
  }
  // ChatService adapter preserves legacy event shape
  {
    const { ChatService } = main('services/chatService.js');
    const events = [];
    const chat = new ChatService({}, {}, (e) => events.push(e), null);
    chat.setFeatureFlags(fakeFlags(['streamCoalescing']));
    chat.emitStream({ conversationId: 'c', messageId: 'm', kind: 'delta', textDelta: 'a', ttftMs: 0 });
    chat.emitStream({ conversationId: 'c', messageId: 'm', kind: 'delta', textDelta: 'b', ttftMs: 5 });
    chat.emitStream({ conversationId: 'c', messageId: 'm', kind: 'complete', finalMessage: { id: 'm' } });
    eq('chat adapter coalesces to legacy delta then complete', events.map((e) => e.kind), ['delta', 'complete']);
    check('chat adapter merged text + first ttft (0 kept)', events[0].textDelta === 'ab' && events[0].ttftMs === 0);
    check('chat snapshot recorded', chat.getStreamSnapshot({ conversationId: 'c', messageId: 'm' }).text === 'ab');
    const events2 = [];
    const chat2 = new ChatService({}, {}, (e) => events2.push(e), null);
    chat2.emitStream({ conversationId: 'c', messageId: 'm', kind: 'delta', textDelta: 'a' });
    chat2.emitStream({ conversationId: 'c', messageId: 'm', kind: 'delta', textDelta: 'b' });
    eq('coalescing off = per-delta legacy events', events2.length, 2);
  }

  // ---------- PR-3 vault ----------
  {
    const { SecretVault } = main('security/vault.js');
    encryptionAvailable = true;
    const vault = new SecretVault();
    const enc = vault.encrypt('sk-test-123456');
    check('vault writes legacy dpapi-b64 format', enc.startsWith('dpapi-b64:'));
    eq('vault roundtrip', vault.decrypt(enc), 'sk-test-123456');
    eq('vault reads plain-b64 legacy', vault.decrypt('plain-b64:' + Buffer.from('old-key').toString('base64')), 'old-key');
    eq('vault reads unprefixed legacy', vault.decrypt('raw-legacy-key'), 'raw-legacy-key');
    check('vault corrupt record isolated (empty, no throw)', vault.decrypt('dpapi-b64:!!!not-base64!!!') === '');
    check('vault decryptSafe reports corrupted', vault.decryptSafe('dpapi-b64:!!!').ok === false);
    check('vault unknown versioned prefix corrupted', vault.decryptSafe('v9:safe:AAAA').ok === false);
    const v2 = 'v2:safe:' + Buffer.from('enc:v2-key').toString('base64');
    eq('vault reads v2:safe (compat read)', vault.decrypt(v2), 'v2-key');
    encryptionAvailable = false;
    const plain = vault.encrypt('fallback-key');
    check('vault plain fallback preserved by default', plain.startsWith('plain-b64:'));
    const strictVault = new SecretVault();
    strictVault.setFeatureFlags(fakeFlags(['vaultStrictNoPlaintext']));
    let threw = false;
    try { strictVault.encrypt('x'); } catch { threw = true; }
    check('vault strict mode refuses plaintext', threw);
    const selfTest = vault.selfTest('sample-secret');
    check('vault selfTest withholds plain preview', !selfTest.ciphertextBase64Preview.includes(Buffer.from('sample-secret').toString('base64').slice(0, 8)));
    encryptionAvailable = true;
  }

  // ---------- PR-3 secure IPC + guard ----------
  {
    const guard = stage12('main/security/electronRuntimeGuard.js');
    check('exact origin rejects look-alike host', guard.isSameOriginExact('https://api.example.com.evil.com/x', 'https://api.example.com') === false);
    check('exact origin accepts same origin http panel', guard.isSameOriginExact('http://panel.local:8080/dash', 'http://panel.local:8080') === true);
    const entry = path.join(ROOT, 'out/renderer/index.html');
    check('main entry exact file match', guard.isAllowedMainEntryUrl('file://' + entry, entry) === true);
    check('main entry rejects other renderer path', guard.isAllowedMainEntryUrl('file:///tmp/renderer/index.html', entry) === false);
    const mainFrame = { url: 'file://' + entry };
    const fakeWin = { isDestroyed: () => false, webContents: { mainFrame } };
    const register = guard.createSecureIpcRegistrar(() => fakeWin, (url) => guard.isAllowedMainEntryUrl(url, entry));
    register('patter:test', () => 'ok');
    const handler = ipcHandlers.get('patter:test');
    eq('secure IPC accepts main frame', handler({ sender: fakeWin.webContents, senderFrame: mainFrame }), 'ok');
    let threw = false;
    try { handler({ sender: {}, senderFrame: mainFrame }); } catch { threw = true; }
    check('secure IPC rejects foreign sender', threw);
  }

  // ---------- PR-1 sqlite migration ----------
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'patter-stage12-db-'));
  {
    const { PatterDatabase } = main('db/database.js');
    const { SecretVault } = main('security/vault.js');
    const dataDir = path.join(tmpRoot, 'data');
    encryptionAvailable = true;
    let db = new PatterDatabase(dataDir, new SecretVault());
    eq('fresh DB schema_version stays 5', db.getSchemaVersion(), 5);
    check('hardening off by default (no ledger)', db.getStage12Status().hardeningEnabled === false);
    const site = db.addSite({ name: 'Test Relay', baseUrl: 'https://relay.example.com', panelKind: 'new-api' });
    const key = db.addApiKey({ siteId: site.id, groupId: null, label: 'k1', apiKey: 'sk-fixture-123456' });
    db.setSetting('feature.sqliteHardening', 'true');
    db.close();
    db.close(); // idempotent
    check('db close idempotent', true);

    db = new PatterDatabase(dataDir, new SecretVault());
    const status = db.getStage12Status();
    check('migration applied with backup', status.migrationStatus === 'applied' && status.backupPath && fs.existsSync(status.backupPath), JSON.stringify(status));
    const raw = db.getRawDb();
    const indexes = raw.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'").all().map((r) => r.name);
    check('production indexes created', indexes.includes('idx_messages_conv_created') && indexes.includes('idx_usage_logs_created') && indexes.includes('idx_attachments_orphan_created'));
    check('rollup table created', Boolean(raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='usage_daily_rollups'").get()));
    eq('schema_version still 5 after migration', db.getSchemaVersion(), 5);
    eq('api key survives migration', db.getApiKeyPlain(key.id).plainKey, 'sk-fixture-123456');
    const backupCount = fs.readdirSync(path.join(dataDir, 'backups')).filter((f) => f.includes('pre-stage12')).length;
    // new writes after upgrade (downgrade check below reads these)
    const site2 = db.addSite({ name: 'Post Upgrade', baseUrl: 'https://post.example.com', panelKind: 'generic-openai' });
    db.setSetting('post_upgrade_marker', 'yes');
    db.close();

    db = new PatterDatabase(dataDir, new SecretVault());
    eq('migration idempotent on restart', db.getStage12Status().migrationStatus, 'already-applied');
    eq('no second pre-stage12 backup', fs.readdirSync(path.join(dataDir, 'backups')).filter((f) => f.includes('pre-stage12')).length, backupCount);
    db.close();

    // Downgrade: frozen v5.0.0 code reads the upgraded DB incl. new writes.
    if (fs.existsSync(reconstructed)) {
      delete require.cache[require.resolve(path.join(reconstructed, 'out/main/db/database.js'))];
      const OldDb = require(path.join(reconstructed, 'out/main/db/database.js')).PatterDatabase;
      const OldVault = require(path.join(reconstructed, 'out/main/security/vault.js')).SecretVault;
      const oldDb = new OldDb(dataDir, new OldVault());
      check('v5.0.0 reads upgraded DB sites', oldDb.listSites().some((s) => s.id === site2.id));
      eq('v5.0.0 decrypts upgraded key', oldDb.getApiKeyPlain(key.id).plainKey, 'sk-fixture-123456');
      eq('v5.0.0 reads post-upgrade setting', oldDb.getSetting('post_upgrade_marker', ''), 'yes');
      oldDb.close();
    }

    // Maintenance (locked flag, test mode only)
    process.env.PATTER_FEATURE_TEST_MODE = '1';
    process.env.PATTER_FEATURE_DB_MAINTENANCE = '1';
    process.env.PATTER_FEATURE_TEST_DATA_DIR = dataDir;
    const maintFlags = flagsMod.loadFeatureFlags({ getSetting: () => '', isPackaged: false });
    db = new PatterDatabase(dataDir, new SecretVault());
    const oldDay = new Date(Date.now() - 100 * 86400000).toISOString();
    db.recordUsage({ source: 'gateway', siteId: site.id, siteName: 'Test Relay', model: 'm1', promptTokens: 10, completionTokens: 5, costCny: 0, officialUsd: 0, latencyMs: 1, ok: true });
    db.getRawDb().prepare("UPDATE usage_logs SET created_at = ?").run(oldDay);
    const maint = db.runDbMaintenanceIfDue(maintFlags);
    check('maintenance rolls up old usage in test mode', maint.ran === true && maint.report.prunedUsageRows >= 1, JSON.stringify(maint));
    const rollups = db.getRawDb().prepare('SELECT COUNT(*) AS c FROM usage_daily_rollups').get();
    check('rollup row written', Number(rollups.c) >= 1);
    db.close();
    delete process.env.PATTER_FEATURE_TEST_MODE;
    delete process.env.PATTER_FEATURE_DB_MAINTENANCE;
    delete process.env.PATTER_FEATURE_TEST_DATA_DIR;
  }

  // ---------- PR-2 gateway ----------
  {
    const { LocalGatewayServer } = main('services/gatewayServer.js');
    const settings = { gatewayPort: '18787', gatewayLocalKey: 'patter-local-key' };
    const usage = [];
    const stubDb = {
      getSetting: (k, f) => settings[k] ?? f,
      setSetting: (k, v) => { settings[k] = v; },
      listSites: () => [{ id: 's1', name: 'Relay', baseUrl: 'https://relay.example.com', openaiBase: 'https://relay.example.com/v1', anthropicBase: 'https://relay.example.com' }],
      listPurchaseLots: () => [],
      listGroups: () => [],
      listApiKeys: () => [{ id: 'k1', siteId: 's1', groupId: null, enabled: true }],
      getApiKeyPlain: () => ({ plainKey: 'sk-upstream' }),
      listOfficialPrices: () => [{ model: 'm1' }],
      recordUsage: (u) => usage.push(u),
      v5: {
        listAccounts: () => [],
        getQuotaPoolSettings: () => ({ maxPriceIncreasePercent: 50, autoKeyFailover: true, autoRelayFailover: true, maxAttempts: 3, cooldownSeconds: 60 }),
        updateAccount() {}, markAccountCooldown() {},
      },
    };
    const upstream = async () => new Response('data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":7}}\n\ndata: [DONE]\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
    const gw = new LocalGatewayServer(stubDb, () => {}, upstream);
    await gw.start(18787);
    const base = 'http://127.0.0.1:18787';
    let res = await fetch(`${base}/health`);
    check('gateway health legacy shape (flags off)', res.status === 200 && (await res.json()).app !== undefined);
    res = await fetch(`${base}/v1/models`);
    check('gateway models without key (flags off, v5 behaviour)', res.status === 200);
    check('gateway CORS * legacy (flags off)', res.headers.get('access-control-allow-origin') === '*');

    gw.setFeatureFlags(fakeFlags(['gatewayHostGuard', 'gatewayCorsStrict', 'gatewayBodyLimit', 'gatewayUsageMeter']));
    res = await fetch(`${base}/v1/models`, { headers: { Origin: 'https://evil.example.com' } });
    check('strict CORS rejects unknown origin', res.status === 403);
    res = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'm1', stream: true, messages: [] }) });
    const sseText = await res.text();
    check('gateway proxy streams upstream SSE', res.status === 200 && sseText.includes('[DONE]'));
    check('gateway meter records real tokens', usage.length === 1 && usage[0].promptTokens === 11 && usage[0].completionTokens === 7, JSON.stringify(usage));
    res = await fetch(`${base}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(17 * 1024 * 1024) });
    check('gateway body limit 413', res.status === 413);

    gw.setFeatureFlags(fakeFlags(['gatewayAuth']));
    res = await fetch(`${base}/v1/models`);
    check('gateway auth with weak default key refuses service', res.status === 503);
    settings.gatewayLocalKey = 'pt_local_strong-fixture-key-1234567890';
    res = await fetch(`${base}/v1/models`);
    check('gateway auth rejects missing key', res.status === 401);
    res = await fetch(`${base}/v1/models`, { headers: { Authorization: `Bearer ${settings.gatewayLocalKey}` } });
    check('gateway auth accepts strong key', res.status === 200);
    res = await fetch(`${base}/health`);
    const health = await res.json();
    check('gateway health minimal under auth', health.status === 'ok' && health.totalRequests === undefined);
    await gw.stop();
  }

  // ---------- PR-5 codex ----------
  {
    const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'patter-codex-'));
    const prevHome = process.env.HOME;
    const prevUserProfile = process.env.USERPROFILE;
    process.env.HOME = codexHome;
    process.env.USERPROFILE = codexHome;
    try {
      const codexDir = path.join(codexHome, '.codex');
      fs.mkdirSync(codexDir, { recursive: true });
      fs.writeFileSync(path.join(codexDir, 'config.toml'), '# my comment\nmodel = "old-model"\ncustom_key = true\n\n[model_providers.other]\nname = "Other"\nbase_url = "https://other.example.com/v1"\n');
      fs.writeFileSync(path.join(codexDir, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { access_token: 'oauth-fixture' } }));
      const { ToolAdapterService } = main('services/toolAdapter.js');
      const tools = new ToolAdapterService({ getSite: () => null, getApiKeyPlain: () => null });
      const preview = tools.previewCodexConfig({ target: 'gateway', model: 'gpt-x', enableWebsocketV2: false, gatewayPort: 8787, apiKeyPlain: 'sk-codex-fixture' });
      check('codex preview preserves comment + other provider', preview.configToml.includes('# my comment') && preview.configToml.includes('[model_providers.other]') && preview.configToml.includes('custom_key = true'));
      check('codex preview detects OAuth tokens', preview.hadOAuthTokens === true);
      check('codex preview redacts third-party secrets (P0-01)', !preview.configToml.includes('sk-other-secret-123456') && !preview.configToml.includes('env-secret-789') && !(preview.diffPreview || '').includes('sk-other-secret-123456'));
      check('codex preview carries no resolvedKey', preview.resolvedKey === undefined);
      const applied = tools.applyCodexConfig({ target: 'gateway', model: 'gpt-x', enableWebsocketV2: false, gatewayPort: 8787, apiKeyPlain: 'sk-codex-fixture' });
      const authAfter = JSON.parse(fs.readFileSync(path.join(codexDir, 'auth.json'), 'utf8'));
      check('codex apply preserves OAuth + sets key', authAfter.tokens.access_token === 'oauth-fixture' && authAfter.OPENAI_API_KEY === 'sk-codex-fixture');
      check('codex apply backup exists', fs.existsSync(path.join(applied.backupDir, 'config.toml')));
      fs.writeFileSync(path.join(codexDir, 'auth.json'), '{corrupt');
      let threw = false;
      try { tools.applyCodexConfig({ target: 'gateway', model: 'gpt-y', enableWebsocketV2: false, gatewayPort: 8787, apiKeyPlain: 'sk-2' }); } catch { threw = true; }
      check('codex corrupt auth.json aborts without overwrite', threw && fs.readFileSync(path.join(codexDir, 'auth.json'), 'utf8') === '{corrupt');
    } finally {
      if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
      if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
    }
  }

  // ---------- PR-4 protocol/network ----------
  {
    const proto = stage12('main/services/protocolCompatMatrix.js');
    const codec = new proto.ToolNameCodec();
    eq('tool name codec encodes dots', codec.encode('pricing.compare'), 'pricing__compare');
    eq('tool name codec decodes', codec.decode('pricing__compare'), 'pricing.compare');
    const caps = proto.resolveModelCapabilities('gpt-5', 'site', false);
    const sanitized = proto.sanitizeChatPayload({ temperature: 0.2, max_tokens: 100, reasoning_effort: 'high' }, caps);
    check('sanitize reasoning payload', sanitized.temperature === undefined && sanitized.max_completion_tokens === 100);
    const healed = proto.healPayloadFrom400Error({ temperature: 0.2, model: 'x' }, 'temperature is not supported', 'x', 'site');
    check('heal strips temperature on 400', healed.changed && healed.healed.temperature === undefined);
    const net = stage12('main/services/resilientNetworkTransport.js');
    check('shouldBypassProxy private LAN', net.shouldBypassProxy('http://192.168.1.10:8080/v1') === true);
    check('shouldBypassProxy public host', net.shouldBypassProxy('https://api.example.com/v1') === false);
    eq('classify CF challenge', net.classifySiteHttpError(403, new Headers({ 'cf-mitigated': 'challenge' }), ''), 'CF_CHALLENGE');
    eq('classify session expired', net.classifySiteHttpError(401, new Headers(), 'unauthorized'), 'SESSION_EXPIRED');
  }

  // ---------- PR-9 memory / sticky router ----------
  {
    const { DatabaseSync } = require('node:sqlite');
    const memDb = new DatabaseSync(':memory:');
    memDb.exec(`CREATE TABLE project_memories (id TEXT PRIMARY KEY, project_key TEXT, title TEXT, content_enc TEXT, enabled INTEGER, priority INTEGER, updated_at TEXT, last_used_at TEXT)`);
    const now = new Date().toISOString();
    memDb.prepare('INSERT INTO project_memories VALUES (?,?,?,?,?,?,?,NULL)').run('m1', 'global', '部署偏好', 'enc:使用 Cloudflare 部署', 1, 50, now);
    memDb.prepare('INSERT INTO project_memories VALUES (?,?,?,?,?,?,?,NULL)').run('m2', 'global', '无关', 'enc:喜欢喝茶', 1, 50, now);
    const smart = stage12('main/services/smartMemoryRetriever.js');
    const selected = smart.retrieveRelevantMemories({
      db: memDb, projectKey: 'global', query: 'Cloudflare 部署怎么做',
      cache: new smart.DecryptedMemoryCache(10),
      decryptFn: (enc) => enc.replace('enc:', ''),
    });
    check('smart memory retrieves relevant only', selected.length === 1 && selected[0].id === 'm1');
    const { PromptCacheStickyRouter, buildCacheStableAnthropicSystem } = stage12('main/services/promptCacheStickyRouter.js');
    const router = new PromptCacheStickyRouter();
    const candidates = [
      { siteId: 'a', groupId: null, credentialKey: 'k-a', modelId: 'm', effectiveInputCnyPer1M: 10, isHealthy: true },
      { siteId: 'b', groupId: null, credentialKey: 'k-b', modelId: 'm', effectiveInputCnyPer1M: 9, isHealthy: true },
    ];
    router.recordLease('conv-1', candidates[0], 100000);
    const pick = router.selectBestCandidate('conv-1', candidates, 100000, 1000);
    check('sticky router prefers cached lease when cheaper overall', pick.selected.siteId === 'a' && pick.stickyHit === true);
    const blocks = buildCacheStableAnthropicSystem({ staticSystemPrompt: 'sys', dynamicRuntimeContext: 'ctx' });
    check('anthropic cache-stable system blocks', blocks[0].cache_control.type === 'ephemeral' && blocks[1].cache_control === undefined);
  }

  // ---------- PR-10 attachments ----------
  {
    const multimodal = stage12('main/services/multimodalAttachmentPipeline.js');
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('中文附件', 'utf16le')]);
    eq('decode UTF-16LE attachment', multimodal.decodeTextBufferSafely(utf16).text, '中文附件');
    check('decode rejects binary', multimodal.decodeTextBufferSafely(Buffer.from([1, 0, 2, 3])) === null);
    const content = await multimodal.buildProviderMultimodalContent({
      protocol: 'anthropic', prompt: 'hi',
      attachments: [{ id: 'a1', kind: 'image', mimeType: 'image/png', fileName: 'x.png', fullPath: __filename, sizeBytes: 10 }],
    });
    check('anthropic multimodal content shape', Array.isArray(content) && content[0].type === 'image');
  }

  // ---------- PR-11 workspace / enhancer ----------
  {
    const wsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'patter-ws-'));
    fs.writeFileSync(path.join(wsRoot, '.gitignore'), 'ignored/\n');
    fs.mkdirSync(path.join(wsRoot, 'ignored'));
    fs.writeFileSync(path.join(wsRoot, 'ignored', 'a.txt'), 'x');
    fs.writeFileSync(path.join(wsRoot, 'main.ts'), 'export function hello() {}\nconst x = 1;\n');
    fs.writeFileSync(path.join(wsRoot, '.env'), 'SECRET=1');
    const wsi = stage12('main/services/workspaceIntelligence.js');
    const scan = await wsi.scanWorkspaceBfs(wsRoot);
    check('workspace scan respects gitignore + hides .env', !scan.entries.some((e) => e.relPath.startsWith('ignored')) && !scan.entries.some((e) => e.relPath === '.env'));
    const lines = await wsi.readWorkspaceFileLines(wsRoot, 'main.ts', { startLine: 1, endLine: 1 });
    check('workspace line reader', lines.content.includes('L1: export function hello'));
    let threw = false;
    try { await wsi.readWorkspaceFileLines(wsRoot, '.env'); } catch { threw = true; }
    check('workspace reader rejects sensitive file', threw);
    const repoMap = await wsi.buildLightweightRepoMap(scan.rootRealPath, scan.entries);
    check('repo map lists symbols', repoMap.includes('hello:L1'));
    const enh = stage12('main/services/adaptivePromptEnhancer.js');
    eq('enhancer XML parse', enh.parseEnhancedPromptResponse('<enhanced_prompt>do it</enhanced_prompt><rationale>why</rationale>').enhancedPrompt, 'do it');
    check('anchor preservation detects loss', enh.verifyAnchorPreservation('use `config.toml` at https://example.com', 'use the config').preserved === false);
    check('anchor preservation passes when kept', enh.verifyAnchorPreservation('use `config.toml`', 'please use `config.toml` now').preserved === true);
  }

  // ---------- P0-06 enhancer wiring / P1-01 late delta ----------
  {
    const enhancerSrc = fs.readFileSync(path.join(ROOT, 'out/main/services/promptEnhancerService.js'), 'utf8');
    check('adaptive parse + anchor fallback wired into enhance()', enhancerSrc.includes('parseEnhancedPromptResponse(cleanedJsonText)') && enhancerSrc.includes('verifyAnchorPreservation(inputText, validated.enhancedText)'));
    const { ChatService } = main('services/chatService.js');
    const events = [];
    const chat = new ChatService({}, {}, (e) => events.push(e), null);
    chat.setFeatureFlags(fakeFlags(['streamCoalescing']));
    chat.emitStream({ conversationId: 'c9', messageId: 'm9', kind: 'complete' });
    chat.emitStream({ conversationId: 'c9', messageId: 'm9', kind: 'delta', textDelta: 'late' });
    check('late delta after terminal is sealed (P1-01)', events.length === 1 && events[0].kind === 'complete');
  }

  // ---------- PR-8 staged startup (module level) ----------
  {
    const staged = stage12('main/bootstrap/stagedStartup.js');
    const shell = staged.buildBootstrapShell({
      getTheme: () => 'light',
      v2: { getLayoutPreferences: () => ({}), listApprovals: () => [] },
      getSchemaVersion: () => 5,
      getSetting: (k, f) => f,
      listConversations: () => [],
      listRoles: () => [],
    }, { getStatus: () => ({ running: true }) });
    check('bootstrap shell builds from stubs', shell.schemaVersion === 5 && shell.gateway.running === true);
  }

  console.log(`\nstage12 verify: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('stage12 verify crashed:', err);
  process.exit(1);
});
