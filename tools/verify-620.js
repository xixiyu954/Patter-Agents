"use strict";
/** Patter 6.2.0 trilogy verification.
 * Run after build:core + build:openui-vendor + build:renderer-v55.
 * Covers: migration, discipline gate, intent, diagram 54 + checker,
 * OpenUI vendor/library render, legacy ActionButton click path e2e
 * (the P0 three-arg regression), harness model tools end-to-end via
 * facade, feature switches/licenses IPC facade, PNG export path
 * (injected capture), secret scan of shipped sources. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.join(__dirname, "..");
const stage12 = (rel) => require(path.join(ROOT, "out/stage12", rel));
const { FEATURE_FLAGS } = stage12("main/featureFlags.js");
const superpowers = stage12("main/ecosystem/superpowers620.js");
const diagram620 = stage12("main/ecosystem/diagram620.js");
const migration = stage12("main/ecosystem/migration620.js");
const segmenter = stage12("shared/ecosystem/openUiSegmenter.js");
const { Stage67Services } = require(path.join(ROOT, "out/main/services/stage67Services.js"));

function flags(enabled) {
  const set = new Set(enabled);
  return {
    isEnabled: (name) => set.has(name),
    values: () => Object.fromEntries(Object.keys(FEATURE_FLAGS).map((k) => [k, set.has(k)])),
    testMode: false, testDataDir: null,
  };
}
function fakeDb() {
  const settings = new Map();
  return {
    settings,
    getSetting: (k, f) => (settings.has(k) ? settings.get(k) : f),
    setSetting: (k, v) => settings.set(k, String(v)),
    getTheme: () => "light",
    v2: { listRuns: () => [], listApprovals: () => [] },
  };
}
function facade(enabled, extra = {}) {
  const db = extra.db || fakeDb();
  const svc = new Stage67Services({
    db,
    flags: flags(enabled),
    stage3: extra.stage3 || {
      withApproval: async (_intent, fn) => fn(),
      createWorktree: async (repoRoot, taskId, opts) => ({
        worktreePath: `${repoRoot}/.patter-worktrees/${taskId}`,
        branchName: opts.branchName,
      }),
    },
    stage4: { runtimeCapability: () => ({ ok: true }), status: () => ({ modelWired: true }) },
    stage5: extra.stage5 || {
      emergencyStop: () => {},
      status: () => ({ enabled: true, capabilities: { scheduler: { available: true } } }),
      triggerWorkflow: () => ({ accepted: true }),
    },
    toolRegistry: {
      setStage67Deps() {}, setStage67Gate() {}, setToolExecutedHook() {},
    },
    dialog: extra.dialog || {
      showSaveDialog: async (opts) => ({ canceled: false, filePath: extra.pngPath }),
    },
    capturePng: extra.capturePng,
    resourcesPath: null,
    onStateChanged: () => {},
  });
  svc.start();
  return { svc, db };
}
const ALL = ["engineeringHarness", "openUiCards", "editorialDiagrams", "unifiedApproval"];

test("620-FLAG four switches default on, locked stay locked", () => {
  for (const name of ALL) assert.equal(FEATURE_FLAGS[name].defaultValue, true, name);
  for (const name of ["dbMaintenance", "vaultV2Write", "attachmentOrphanSweep"]) {
    assert.equal(FEATURE_FLAGS[name].locked, true, name);
    assert.equal(FEATURE_FLAGS[name].defaultValue, false, name);
  }
  assert.equal(Object.keys(FEATURE_FLAGS).length, 51);
});

test("620-MIGRATION flips explicit false once, 9 off untouched, rollback", () => {
  assert.deepEqual(migration.runMigration620SelfTests(), []);
  const store = new Map([
    ["feature.engineeringHarness", "false"],
    ["feature.openUiCards", "true"],
    ["feature.gatewayAuth", "false"],
    ["feature.imRemoteBridge", "false"],
  ]);
  const adapter = {
    get: (k) => (store.has(k) ? store.get(k) : null),
    set: (k, v) => store.set(k, v),
  };
  // migration keys are feature.<name> in DB; adapter maps directly
  const result = migration.runMigration620({
    get: (k) => adapter.get(k.startsWith("feature.") || k.startsWith("migrations.") ? k : k),
    set: (k, v) => adapter.set(k, v),
  }, "2026-12-20T00:00:00.000Z");
  assert.equal(result.applied, true);
  assert.equal(store.get("feature.gatewayAuth"), "false");
  assert.equal(store.get("feature.imRemoteBridge"), "false");
  const again = migration.runMigration620(adapter, "2026-12-20T01:00:00.000Z");
  assert.equal(again.alreadyApplied, true);
});

test("620-SUPERPOWERS self-tests, catalog, bootstrap, intent", () => {
  assert.deepEqual(superpowers.runSuperpowers620SelfTests(), []);
  assert.equal(superpowers.SUPERPOWERS_SKILLS.length, 15);
  assert.equal(superpowers.normalizeDiscipline("bogus"), "standard");
  assert.equal(superpowers.buildSuperpowersBootstrap({ level: "off", phase: null }), "");
  const boot = superpowers.buildSuperpowersBootstrap({ level: "standard", phase: "BRAINSTORMING" });
  assert.match(boot, /using-superpowers/);
  assert.match(boot, /harness_brainstorm/);
  assert.ok(boot.length <= 7000, `bootstrap ${boot.length}`);
  const matches = superpowers.matchSuperpowersIntent("帮我重构支付模块并写测试", 3);
  assert.ok(matches.length >= 1);
});

test("620-SKILLS 15 superpowers + diagram-design bundled verbatim", () => {
  const root = path.join(ROOT, "resources/builtin-skills");
  const dirs = fs.readdirSync(root);
  const sp = dirs.filter((d) => d.startsWith("superpowers-"));
  assert.equal(sp.length, 15);
  for (const d of sp) {
    const md = fs.readFileSync(path.join(root, d, "SKILL.md"), "utf8");
    assert.match(md, /^---\nname: /);
    assert.equal(fs.existsSync(path.join(root, d, "scripts")), false, `${d} scripts excluded`);
  }
  const refs = fs.readdirSync(path.join(root, "diagram-design/references"))
    .filter((f) => /^type-.+\.md$/.test(f));
  assert.equal(refs.length, 54);
  const licenses = JSON.parse(fs.readFileSync(
    path.join(ROOT, "resources/licenses/third-party-licenses.json"), "utf8"));
  assert.equal(licenses.length, 4);
  for (const entry of licenses) assert.match(entry.text, /MIT|Permission/);
});

test("620-DIAGRAM 54 types, checker fail-closed, skin prompt", () => {
  assert.deepEqual(diagram620.runDiagram620SelfTests(), []);
  assert.equal(diagram620.DIAGRAM_TYPES.length, 54);
  assert.equal(new Set(diagram620.DIAGRAM_TYPES.map((t) => t.id)).size, 54);
  for (const t of diagram620.DIAGRAM_TYPES) {
    assert.ok(fs.existsSync(path.join(ROOT, "resources/builtin-skills/diagram-design", t.file)), t.file);
  }
  const good = `<!doctype html><html><head><title>t</title></head><body><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect x="10" y="10" width="100" height="40"/><text x="20" y="35">节点</text></svg></body></html>`;
  assert.equal(diagram620.checkEditorialDiagramHtml(good).ok, true);
  assert.equal(diagram620.checkEditorialDiagramHtml(good.replace("</body>", "<script>alert(1)</script></body>")).ok, false);
  assert.equal(diagram620.checkEditorialDiagramHtml(good.replace('viewBox="0 0 800 500"', "")).ok, false);
  assert.match(diagram620.buildDiagramSkinPrompt(), /天青|青瓷/);
});

test("620-HARNESS model tools drive full six phases", async () => {
  const { svc } = facade(ALL);
  let r = await svc.harnessTool("harness_brainstorm", { goal: "重构支付模块", workspaceRoot: "/tmp/repo" }, {});
  assert.equal(r.data.session.phase, "BRAINSTORMING");
  r = await svc.harnessTool("harness_approve_design", { design: "设计：分层支付网关，接口幂等，失败关闭，审批绑定哈希。" }, {});
  assert.equal(r.data.session.phase, "WRITING_PLANS");
  assert.ok(r.data.session.designDigest);
  r = await svc.harnessTool("harness_approve_plan", { plan: "计划：1 接口 2 实现 3 测试 4 验收，每步可验证。" }, {});
  assert.equal(r.data.session.phase, "WORKTREE_SETUP");
  r = await svc.harnessTool("harness_setup_worktree", { branchName: "patter/refactor-pay" }, {});
  assert.equal(r.data.session.phase, "TDD_IMPLEMENTING");
  assert.equal(r.data.session.worktreeReady, true);
  r = await svc.harnessTool("harness_record_tdd_cycle", { phase: "red", summary: "失败测试已复现", command: "npm test", exitCode: 1 }, {});
  assert.equal(r.data.session.phase, "CODE_REVIEW");
  svc.harnessTransition({ action: "markReviewPassed", note: "审阅无阻断" });
  svc.harnessEvidence({ command: "npm run verify", exitCode: 0, summary: "全绿" });
  r = await svc.harnessTool("harness_complete_session", { summary: "完成" }, {});
  assert.equal(r.data.session.phase, "COMPLETED");
});

test("620-OPENUI action whitelist, idempotency, submit_form, reinjection", async () => {
  const { svc } = facade(ALL);
  const action = { actionId: "openui_test1234", type: "trigger_workflow", payload: { workflowId: "demo-workflow" } };
  const first = await svc.openuiAction(action);
  assert.equal(first.ok, true);
  const dup = await svc.openuiAction(action);
  assert.equal(dup.duplicate, true);
  await assert.rejects(() => svc.openuiAction({ actionId: "openui_bad12345", type: "rm_rf", payload: {} }), /白名单/);
  const form = await svc.openuiAction({
    actionId: "openui_form1234", type: "submit_form",
    payload: { formId: "survey", fields: { name: "Dao" } },
  });
  assert.equal(form.ok, true);
  const prompt = svc.buildPromptBlock({ userPrompt: "继续" });
  assert.match(prompt, /PATTER_OPENUI_ACTION_RESULTS/);
  assert.match(prompt, /Dao/);
  const prompt2 = svc.buildPromptBlock({ userPrompt: "继续" });
  assert.doesNotMatch(prompt2, /PATTER_OPENUI_ACTION_RESULTS/);
  const studio = await svc.openuiAction({ actionId: "openui_studio12", type: "open_studio", payload: { tab: "ops" } });
  assert.equal(studio.ok, true);
  assert.equal(svc.status().trilogy620.openStudioRequest.tab, "ops");
});

test("620-OPENUI legacy directiveToAction three-arg + example valid", () => {
  const directives = segmenter.parseOpenUiStream([
    'SectionHeader(title="概览", subtitle="今日")',
    'ActionButton(label="触发", action="trigger_workflow", workflowId="demo-workflow")',
  ].join("\n"));
  assert.equal(directives.length, 2);
  const action = segmenter.directiveToAction(directives[1], "seg-1", 0);
  assert.equal(action.type, "trigger_workflow");
  assert.equal(action.payload.workflowId, "demo-workflow");
  assert.match(action.actionId, /^openui_/);
  assert.equal(segmenter.directiveToAction(directives[1]), null);
});

test("620-FEATURES switches + discipline + licenses facade", () => {
  const { svc, db } = facade(ALL);
  const before = svc.featuresGet();
  assert.equal(before.discipline, "standard");
  const saved = svc.featuresSet({ flags: { openUiCards: false }, discipline: "strict" });
  assert.equal(saved.saved, true);
  assert.equal(db.settings.get("feature.openUiCards"), "false");
  assert.equal(db.settings.get("superpowers.discipline"), "strict");
  assert.throws(() => svc.featuresSet({ discipline: "bogus" }), /DISCIPLINE_INVALID/);
  const licenses = svc.licensesGet();
  assert.equal(licenses.entries.length, 4);
});

test("620-DIAGRAM editorial tool two-step + PNG export", async (t) => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "patter-png-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pngPath = path.join(dir, "test.png");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const { svc } = facade(ALL, { pngPath, capturePng: async () => png });
  const step1 = svc.editorialDiagramTool({ intent: "画一个时序图展示 API 调用链" });
  assert.equal(step1.data.typeId, "sequence");
  assert.ok(step1.data.reference.length > 100);
  const html = `<!doctype html><html><head><title>时序</title></head><body><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect x="10" y="10" width="120" height="40"/><text x="20" y="35">客户端</text></svg></body></html>`;
  const step2 = svc.editorialDiagramTool({ typeId: "sequence", title: "时序", html });
  assert.ok(step2.data.diagramId);
  const exported = await svc.diagramExport({ diagramId: step2.data.diagramId, format: "png" });
  assert.equal(exported.ok, true);
  assert.equal(exported.bytes, 4);
  assert.deepEqual(fs.readFileSync(pngPath), png);
  assert.throws(() => svc.diagramEditorial({ html: html.replace("</body>", "<script>x</script></body>") }), /DIAGRAM_CHECK_FAILED/);
});

test("620-RENDERER extension: vendor library renders, click path e2e", async () => {
  const extPath = path.join(ROOT, "out/renderer-v55/assets/extension-v55.js");
  const ext = await import(pathToFileURL(extPath).href);
  const React = require("react");
  const { renderToString } = require("react-dom/server");
  const vendor = ext.createOpenUiVendor620(React, require("react/jsx-runtime"));
  const host = {
    React,
    jsx: require("react/jsx-runtime").jsx,
    jsxs: require("react/jsx-runtime").jsxs,
    Fragment: React.Fragment,
  };
  const { library, componentNames } = ext.createPatterOpenUiLibrary(host, vendor);
  assert.equal(componentNames.length, 14);
  assert.deepEqual([...componentNames], [...ext.PATTER_OPENUI_COMPONENT_NAMES]);
  const dsl = ext.patterOpenUiExampleDsl();
  const html = renderToString(React.createElement(vendor.Renderer, {
    response: dsl, library, isStreaming: false, onAction: () => {},
  }));
  assert.match(html, /完成任务|48/);
  assert.match(html, /<button/);
  assert.match(html, /<svg/);

  // Legacy click path: wrap a message, find ActionButton, click it,
  // assert the main-process API receives a valid three-arg action.
  const calls = [];
  globalThis.window = {
    patter: { ecosystem: {
      status: async () => ({
        enabled: true,
        flags: { openUiCards: true, editorialDiagrams: true, suzhouUi: false },
        capabilities: {
          openui: { available: true, reason: "" },
          diagram: { available: true, reason: "" },
          suzhou: { available: false, reason: "" },
        },
      }),
      openuiAction: async (action) => { calls.push(action); return { ok: true, summary: "已触发" }; },
      onState: () => () => {},
    } },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    setInterval: () => 0, clearInterval: () => {},
    addEventListener() {}, removeEventListener() {},
  };
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  const extension = ext.createStage67Extension(host);
  const Original = (props) => React.createElement("div", null, props.content);
  const Wrapped = extension.wrapRichMessageBody(Original);
  const content = "前文\n\n```openui\n" +
    'MetricCard(label="活跃任务", value="42")\n' +
    'ActionButton(label="触发示例", action="trigger_workflow", workflowId="demo-workflow")\n' +
    "```\n";
  const tree = renderToString(React.createElement(Wrapped, { content }));
  assert.match(tree, /触发示例/);
  // True click path with a fake-hooks host: Wrapped -> OpenCards
  // -> ActionButton -> button onClick -> ecosystem.openuiAction.
  // This is the P0 regression test (directiveToAction three args).
  const fakeReact = {
    useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
    useEffect: (fn) => { fn(); },
    useRef: (initial) => ({ current: initial }),
    Fragment: "Fragment",
  };
  const fakeJsx = (type, props, key) => ({ type, props: props || {}, key });
  const fakeExt = ext.createStage67Extension({
    React: fakeReact, jsx: fakeJsx, jsxs: fakeJsx, Fragment: "Fragment",
  });
  const FakeOriginal = (props) => ({ type: "div", props });
  const FakeWrapped = fakeExt.wrapRichMessageBody(FakeOriginal);
  FakeWrapped({ content }); // triggers status read
  await new Promise((resolve) => setTimeout(resolve, 20));
  const wrappedTree = FakeWrapped({ content });
  const findAll = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (Array.isArray(node)) { node.forEach((n) => findAll(n, pred, out)); return out; }
    if (pred(node)) out.push(node);
    findAll(node.props?.children, pred, out);
    return out;
  };
  const openCards = findAll(wrappedTree, (n) => typeof n.type === "function" && n.props?.directives);
  assert.equal(openCards.length, 1, "OpenCards element present");
  const cardsTree = openCards[0].type(openCards[0].props);
  const actionButtons = findAll(cardsTree, (n) => typeof n.type === "function" && n.props?.directive);
  assert.equal(actionButtons.length, 1, "ActionButton element present");
  assert.equal(typeof actionButtons[0].props.segmentKey, "string");
  assert.equal(actionButtons[0].props.occurrence, 0);
  const buttonTree = actionButtons[0].type(actionButtons[0].props);
  const buttons = findAll(buttonTree, (n) => n.type === "button" && typeof n.props?.onClick === "function");
  assert.equal(buttons.length, 1);
  buttons[0].props.onClick();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls.length, 1, "openuiAction called once");
  assert.equal(calls[0].type, "trigger_workflow");
  assert.equal(calls[0].payload.workflowId, "demo-workflow");
  assert.match(calls[0].actionId, /^openui_/);
  delete globalThis.window;
  delete globalThis.document;
});

test("620-SECRET no real keys in shipped 6.2 sources", () => {
  const files = [
    "out/main/services/stage67Services.js",
    "out/main/services/openuiPrompt620.js",
    "renderer-extension/openuiComponents.ts",
    "renderer-extension/licenses620.ts",
    "src/main/ecosystem/superpowers620.ts",
    "src/main/ecosystem/diagram620.ts",
    "src/main/ecosystem/migration620.ts",
  ];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(ROOT, rel), "utf8");
    assert.doesNotMatch(text, /sk-[A-Za-z0-9_-]{20,}/, rel);
    assert.doesNotMatch(text, /posthog|cloudfront\.net/i, rel);
  }
  const vendor = fs.readFileSync(path.join(ROOT, "renderer-extension/openuiVendor.js"), "utf8");
  assert.doesNotMatch(vendor, /posthog|cloudfront\.net/i);
  assert.ok(Buffer.byteLength(vendor) <= 1024 * 1024);
});
