"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const {
  createHmac,
  randomBytes,
} = require("node:crypto");

const { createRequire } = require("node:module");

const ROOT = path.resolve(__dirname, "..");

function findFile(directory, fileName) {
  if (!fs.existsSync(directory)) return null;

  for (const entry of fs.readdirSync(directory, {
    withFileTypes: true,
  })) {
    if (
      entry.isSymbolicLink() ||
      entry.name === "node_modules"
    ) {
      continue;
    }

    const full = path.join(directory, entry.name);

    if (entry.isFile() && entry.name === fileName) {
      return full;
    }

    if (entry.isDirectory()) {
      const found = findFile(full, fileName);

      if (found) return found;
    }
  }

  return null;
}

function compiled(name) {
  const file = findFile(
    path.join(ROOT, "out", "stage12"),
    `${name}.js`
  );

  assert.ok(
    file,
    `缺少编译产物 ${name}.js，请先执行既有严格 TS 编译`
  );

  return require(file);
}

const {
  WindowsComputerUseEngine,
  WindowsPowerShellBackend,
  DEFAULT_GUI_SAFETY_POLICY,
} = compiled("windowsComputerUse");

const {
  LocalScriptRunner,
  SCRIPT_WARNING,
  MAX_SCRIPT_FILE_BYTES,
  MAX_INLINE_SCRIPT_BYTES,
  MAX_SCRIPT_OUTPUT_BYTES,
  MAX_SCRIPT_ARTIFACTS,
} = compiled("localScriptRunner");

const {
  ImRemoteBridge,
  FileImMessageClaimStore,
  canonicalSimulatedImPayload,
  createSimulatedImTransportForTests,
  getImBridgeStatus,
} = compiled("imRemoteBridge");

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "patter-stage5-")
  );

  t.after(() => {
    fs.rmSync(directory, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    });
  });

  return directory;
}

function deferred() {
  let resolve;
  let reject;

  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });

  return { promise, resolve, reject };
}

function delay(ms) {
  return new Promise((resolve) =>
    setTimeout(resolve, ms)
  );
}

function shortcutFake(options = {}) {
  const callbacks = new Map();

  return {
    callbacks,

    register(key, callback) {
      if (options.throwRegister) {
        throw new Error("fake register failure");
      }

      if (
        options.failRegister ||
        callbacks.has(key)
      ) {
        return false;
      }

      callbacks.set(key, callback);
      return true;
    },

    unregister(key) {
      if (options.throwUnregister) {
        throw new Error("fake unregister failure");
      }

      callbacks.delete(key);
    },

    isRegistered(key) {
      if (options.throwStatus) {
        throw new Error("fake status failure");
      }

      return callbacks.has(key);
    },

    fire() {
      const first =
        callbacks.values().next().value;

      assert.equal(typeof first, "function");

      first();
    },

    loseRegistration() {
      callbacks.clear();
    },
  };
}

function safeWindow(overrides = {}) {
  return {
    processName: "notepad.exe",
    processId: 101,
    title: "document",
    windowHandle: "1001",
    bounds: {
      x: 10,
      y: 10,
      width: 800,
      height: 600,
    },
    ...overrides,
  };
}

function control(overrides = {}) {
  return {
    name: "Editor",
    automationId: "editor-1",
    controlType: "ControlType.Edit",
    className: "Edit",
    isEnabled: true,
    isPassword: false,
    bounds: {
      x: 30,
      y: 30,
      width: 200,
      height: 50,
    },
    ...overrides,
  };
}

function guiFixture(options = {}) {
  const state = {
    window: safeWindow(),
    cursor: { x: 100, y: 100 },
    nodes: [],
    inputs: [],
    audit: [],
    hud: [],
    plans: 0,
    reads: 0,
  };

  const backend = {
    async foreground() {
      state.reads += 1;

      if (options.onForeground) {
        await options.onForeground(state);
      }

      return {
        window: structuredClone(state.window),
        cursor: { ...state.cursor },
      };
    },

    async uia(window, signal) {
      if (options.uia) {
        return options.uia(state, window, signal);
      }

      return structuredClone(state.nodes);
    },

    async input(input, expected, signal) {
      assert.equal(signal.aborted, false);

      state.inputs.push(structuredClone(input));

      if (options.onInput) {
        await options.onInput(
          state,
          input,
          expected,
          signal
        );
      }
    },
  };

  const provider = {
    async captureScreenPngBase64() {
      return {
        base64Png: "AA==",
        width: 800,
        height: 600,
        scaleFactor: 1,
      };
    },

    async planNextGuiAction(params) {
      state.plans += 1;

      if (options.plan) {
        return options.plan(state, params);
      }

      if (state.plans === 1) {
        return {
          done: false,
          mode: "vision",
          reasoning: "",
          action: options.action || {
            type: "mouse_click",
            x: 100,
            y: 100,
          },
        };
      }

      return {
        done: true,
        mode: "vision",
        reasoning: "",
      };
    },
  };

  const engine = new WindowsComputerUseEngine({
    backend,

    visionProvider:
      options.noVision
        ? undefined
        : provider,

    policy: {
      allowedProcesses: ["notepad.exe"],
      maxActionsPerRun: 3,
      stepDelayMs: 50,
      ...options.policy,
    },

    auditLogger: {
      async logGuiEvent(entry) {
        state.audit.push(structuredClone(entry));

        if (options.audit) {
          return options.audit(state, entry);
        }

        return undefined;
      },
    },

    onHudUpdate(entry) {
      state.hud.push(structuredClone(entry));

      if (options.hudThrows) {
        throw new Error("fake hud error");
      }
    },
  });

  const shortcut = shortcutFake(
    options.shortcutOptions
  );

  if (options.autoRegister !== false) {
    assert.equal(
      engine.registerGlobalKillSwitch(shortcut),
      true
    );
  }

  function run(overrides = {}) {
    return engine.executeGoal({
      runId: "gui-run-1",
      goal: "测试桌面操作",
      targetProcess: "notepad.exe",
      signal: new AbortController().signal,
      ...overrides,
    });
  }

  return {
    state,
    engine,
    shortcut,
    run,
  };
}

// ------------------------------------------------------------
// GUI：策略、白名单、身份与互锁
// ------------------------------------------------------------

test("GUI-01 默认白名单为空，返回值不是内部可变引用", () => {
  assert.deepEqual(
    DEFAULT_GUI_SAFETY_POLICY.allowedProcesses,
    []
  );

  const engine = new WindowsComputerUseEngine({
    auditLogger: {
      logGuiEvent() {},
    },
  });

  const policy = engine.getPolicy();

  policy.allowedProcesses.push("notepad.exe");

  assert.deepEqual(
    engine.getPolicy().allowedProcesses,
    []
  );
});

test("GUI-02 敏感进程永不可加入白名单", () => {
  const { engine } = guiFixture();

  for (const name of [
    "consent.exe",
    "CredentialUIBroker.exe",
    "KEEPASSXC.EXE",
    "bitwarden.exe",
    "lsass.exe",
  ]) {
    assert.throws(
      () => engine.updatePolicy({
        sensitiveProcesses: [],
        allowedProcesses: [name],
      }),
      /GUI_SENSITIVE_PROCESS_FORBIDDEN/
    );
  }

  engine.dispose();
});

test("GUI-03 非法进程名与策略数字拒绝，合法数字钳制", () => {
  const { engine } = guiFixture();

  for (const name of [
    "../app.exe",
    "C:\\app.exe",
    "app",
    "app.exe ",
    "*.exe",
    "app..exe",
    "a/b.exe",
  ]) {
    assert.throws(
      () => engine.updatePolicy({
        allowedProcesses: [name],
      }),
      /GUI_INVALID_PROCESS_NAME/
    );
  }

  assert.throws(
    () => engine.updatePolicy({
      maxActionsPerRun: NaN,
    }),
    /GUI_INVALID_POLICY_NUMBER/
  );

  engine.updatePolicy({
    maxActionsPerRun: 999999,
    stepDelayMs: -1,
  });

  assert.equal(
    engine.getPolicy().maxActionsPerRun,
    100
  );

  assert.equal(
    engine.getPolicy().stepDelayMs,
    50
  );

  engine.updatePolicy({
    maxActionsPerRun: 0,
    stepDelayMs: 999999,
  });

  assert.equal(
    engine.getPolicy().maxActionsPerRun,
    1
  );

  assert.equal(
    engine.getPolicy().stepDelayMs,
    5000
  );

  engine.dispose();
});

test("GUI-04 无 vision 可以构造，但 prepare/execute 均拒绝", async () => {
  const { engine, state, run } = guiFixture({
    noVision: true,
  });

  assert.equal(engine.hasVisionProvider, false);

  assert.throws(
    () => engine.prepareGoal("notepad.exe"),
    /GUI_VISION_NOT_WIRED/
  );

  await assert.rejects(
    run(),
    /GUI_VISION_NOT_WIRED/
  );

  assert.equal(state.inputs.length, 0);

  engine.dispose();
});

test("GUI-05 非白名单目标在审批前失败", () => {
  const { engine, state } = guiFixture();

  assert.throws(
    () => engine.prepareGoal("calc.exe"),
    /GUI_TARGET_NOT_ALLOWED/
  );

  assert.equal(state.inputs.length, 0);

  engine.dispose();
});

for (const [label, replacement] of [
  [
    "非白名单前台",
    { processName: "calc.exe" },
  ],
  [
    "敏感进程",
    { processName: "consent.exe" },
  ],
  [
    "敏感中文标题",
    { title: "请输入密码" },
  ],
  [
    "敏感英文标题",
    { title: "Password verification" },
  ],
  [
    "格式字符分隔的敏感标题",
    { title: "Pass\u200bword" },
  ],
]) {
  test(`GUI-06 ${label} → 暂停且零输入`, async () => {
    const { engine, state, run } = guiFixture();

    state.window = safeWindow(replacement);

    const result = await run();

    assert.equal(result.ok, false);
    assert.equal(state.inputs.length, 0);
    assert.equal(engine.isPaused, true);

    assert.ok(
      state.hud.some((item) =>
        item.status === "paused"
      )
    );

    engine.dispose();
  });
}

test("GUI-07 两个进程都在白名单内，预期不符仍暂停", async () => {
  const { engine, state, run } = guiFixture({
    policy: {
      allowedProcesses: [
        "notepad.exe",
        "calc.exe",
      ],
    },
  });

  state.window = safeWindow({
    processName: "calc.exe",
  });

  const result = await run();

  assert.equal(result.ok, false);
  assert.equal(result.summary, "GUI_UNEXPECTED_PROCESS");
  assert.equal(state.inputs.length, 0);

  engine.dispose();
});

// ------------------------------------------------------------
// GUI：急停锁存、失去注册、互斥和取消
// ------------------------------------------------------------

for (const shortcutOptions of [
  { failRegister: true },
  { throwRegister: true },
  { throwStatus: true },
]) {
  test(
    `GUI-08 急停注册故障 ${JSON.stringify(shortcutOptions)}`,
    async () => {
      const {
        engine,
        state,
        run,
      } = guiFixture({
        autoRegister: false,
      });

      assert.equal(
        engine.registerGlobalKillSwitch(
          shortcutFake(shortcutOptions)
        ),
        false
      );

      assert.throws(
        () => engine.assertGuiAutomationAllowed(),
        /GUI_KILL_SWITCH_UNAVAILABLE/
      );

      await assert.rejects(
        run(),
        /GUI_KILL_SWITCH_UNAVAILABLE/
      );

      assert.equal(state.inputs.length, 0);

      engine.dispose();
    }
  );
}

test("GUI-09 急停被外部注销后失败关闭", async () => {
  const {
    engine,
    shortcut,
    run,
    state,
  } = guiFixture();

  shortcut.loseRegistration();

  assert.throws(
    () => engine.assertGuiAutomationAllowed(),
    /GUI_KILL_SWITCH_UNAVAILABLE/
  );

  await assert.rejects(
    run(),
    /GUI_KILL_SWITCH_UNAVAILABLE/
  );

  assert.equal(state.inputs.length, 0);

  engine.dispose();
});

test("GUI-10 急停锁存不被新任务或重注册清除", async () => {
  const {
    engine,
    shortcut,
    run,
    state,
  } = guiFixture({
    hudThrows: true,
  });

  shortcut.fire();

  assert.equal(engine.isEmergencyStopped, true);

  await assert.rejects(
    run(),
    /GUI_EMERGENCY_STOP_LATCHED/
  );

  assert.equal(
    engine.unregisterGlobalKillSwitch(),
    true
  );

  assert.equal(
    engine.registerGlobalKillSwitch(shortcut),
    true
  );

  assert.equal(engine.isEmergencyStopped, true);

  await assert.rejects(
    run(),
    /GUI_EMERGENCY_STOP_LATCHED/
  );

  assert.equal(state.inputs.length, 0);

  engine.resetEmergencyStop();

  const result = await run({
    runId: "fresh-after-reset",
  });

  assert.equal(result.ok, true);
  assert.equal(state.inputs.length, 1);

  engine.dispose();
});

test("GUI-11 急停后立即 reset，等待中的旧任务仍零输入", async () => {
  const waiting = deferred();
  const entered = deferred();

  const {
    engine,
    shortcut,
    run,
    state,
  } = guiFixture({
    async plan() {
      entered.resolve();
      await waiting.promise;

      return {
        done: false,
        mode: "vision",
        reasoning: "",
        action: {
          type: "type_text",
          text: "old",
        },
      };
    },
  });

  const operation = run();

  await entered.promise;

  shortcut.fire();
  engine.resetEmergencyStop();

  waiting.resolve();

  const result = await operation;

  assert.equal(result.ok, false);
  assert.equal(state.inputs.length, 0);

  engine.dispose();
});

test("GUI-12 同 runId、不同 runId、第二个引擎均不能重入", async () => {
  const waiting = deferred();
  const entered = deferred();

  const a = guiFixture({
    async plan() {
      entered.resolve();
      await waiting.promise;

      return {
        done: true,
        mode: "uia",
        reasoning: "",
      };
    },
  });

  const b = guiFixture();

  const first = a.run();

  await entered.promise;

  assert.equal(
    (await a.run()).summary,
    "GUI_BUSY"
  );

  assert.equal(
    (await a.run({ runId: "different" })).summary,
    "GUI_BUSY"
  );

  assert.equal(
    (await b.run()).summary,
    "GUI_BUSY"
  );

  waiting.resolve();

  assert.equal((await first).ok, true);

  assert.equal(a.engine.activeRunId, null);

  a.engine.dispose();
  b.engine.dispose();
});

test("GUI-13 暂停终止旧任务，不轮询，不自动恢复", async () => {
  const entered = deferred();

  const {
    engine,
    run,
    state,
  } = guiFixture({
    async plan() {
      entered.resolve();

      return {
        done: false,
        mode: "uia",
        reasoning: "",
        action: {
          type: "wait_ms",
          ms: 10000,
        },
      };
    },
  });

  const operation = run();

  await entered.promise;

  engine.setPaused(true);

  const result = await operation;

  assert.equal(result.ok, false);

  await assert.rejects(run(), /GUI_PAUSED/);

  engine.setPaused(false);

  assert.equal(state.inputs.length, 0);

  engine.dispose();
});

test("GUI-14 已取消和规划途中取消均零输入", async () => {
  const controller = new AbortController();
  controller.abort();

  const a = guiFixture();

  const result = await a.run({
    signal: controller.signal,
  });

  assert.equal(result.ok, false);
  assert.equal(a.state.inputs.length, 0);

  a.engine.dispose();

  const active = new AbortController();

  const b = guiFixture({
    async plan() {
      active.abort();

      return {
        done: false,
        mode: "vision",
        reasoning: "",
        action: {
          type: "mouse_click",
          x: 50,
          y: 50,
        },
      };
    },
  });

  const cancelled = await b.run({
    signal: active.signal,
  });

  assert.equal(cancelled.ok, false);
  assert.equal(b.state.inputs.length, 0);

  b.engine.dispose();
});

// ------------------------------------------------------------
// GUI：异步复检、审计、输入细分
// ------------------------------------------------------------

for (const change of [
  { processName: "calc.exe" },
  { title: "支付确认" },
  { processId: 202 },
  { windowHandle: "1002" },
  {
    bounds: {
      x: 50,
      y: 50,
      width: 800,
      height: 600,
    },
  },
]) {
  test(
    `GUI-15 规划期间窗口变化 ${JSON.stringify(change)}`,
    async () => {
      const { engine, state, run } = guiFixture({
        async plan(s) {
          s.window = safeWindow(change);

          return {
            done: false,
            mode: "vision",
            reasoning: "",
            action: {
              type: "mouse_click",
              x: 100,
              y: 100,
            },
          };
        },
      });

      const result = await run();

      assert.equal(result.ok, false);
      assert.equal(state.inputs.length, 0);
      assert.equal(engine.isPaused, true);

      engine.dispose();
    }
  );
}

test("GUI-16 审计等待期间切窗，审计成功也不能执行", async () => {
  const {
    engine,
    state,
    run,
  } = guiFixture({
    audit(s, entry) {
      if (
        JSON.parse(entry.actionJson).phase ===
          "input_authorized"
      ) {
        s.window = safeWindow({
          title: "password",
        });
      }
    },
  });

  const result = await run();

  assert.equal(result.ok, false);
  assert.equal(state.inputs.length, 0);

  engine.dispose();
});

test("GUI-17 同步/异步审计失败及显式 false 均零输入", async () => {
  for (const audit of [
    () => {
      throw new Error("fake db failed");
    },
    async () => {
      throw new Error("fake async db failed");
    },
    () => false,
  ]) {
    const {
      engine,
      state,
      run,
    } = guiFixture({ audit });

    const result = await run();

    assert.equal(result.ok, false);
    assert.equal(state.inputs.length, 0);
    assert.equal(engine.isPaused, true);

    engine.dispose();
  }
});

test("GUI-18 UIA 点击后切窗，不发送第二段文本", async () => {
  const {
    engine,
    state,
    run,
  } = guiFixture({
    action: {
      type: "uia_set_value",
      automationId: "editor-1",
      value: "safe test",
    },

    onInput(s, input) {
      if (input.kind === "click") {
        s.window = safeWindow({
          processName: "consent.exe",
        });
      }
    },
  });

  state.nodes = [control()];

  const result = await run();

  assert.equal(result.ok, false);

  assert.deepEqual(
    state.inputs.map((item) => item.kind),
    ["click"]
  );

  engine.dispose();
});

test("GUI-19 UIA 密码、禁用或歧义控件不输入", async () => {
  for (const nodes of [
    [control({ isPassword: true })],
    [control({ isEnabled: false })],
    [control(), control()],
  ]) {
    const fixture = guiFixture({
      action: {
        type: "uia_invoke",
        automationId: "editor-1",
      },
    });

    fixture.state.nodes = nodes;

    const result = await fixture.run();

    assert.equal(result.ok, false);
    assert.equal(fixture.state.inputs.length, 0);

    fixture.engine.dispose();
  }
});

test("GUI-20 UIA 查询错误区别于真实空树", async () => {
  const a = guiFixture({
    async uia() {
      throw new Error("mock UIA unavailable");
    },
  });

  await assert.rejects(
    a.engine.inspectUiaControls(),
    /mock UIA unavailable/
  );

  const result = await a.run();

  assert.equal(result.ok, false);

  assert.equal(
    result.summary,
    "GUI_UIA_INSPECTION_FAILED"
  );

  assert.equal(a.state.inputs.length, 0);
  assert.equal(a.state.plans, 0);

  a.engine.dispose();

  const b = guiFixture();

  assert.deepEqual(
    await b.engine.inspectUiaControls(),
    []
  );

  b.engine.dispose();
});

for (const action of [
  {
    type: "mouse_click",
    x: NaN,
    y: 40,
  },
  {
    type: "mouse_click",
    x: Infinity,
    y: 40,
  },
  {
    type: "mouse_click",
    x: 9,
    y: 40,
  },
  {
    type: "mouse_click",
    x: 810,
    y: 40,
  },
  {
    type: "mouse_click",
    x: 40,
    y: 610,
  },
  {
    type: "hotkey",
    keys: ["win", "r"],
  },
  {
    type: "hotkey",
    keys: ["ctrl", "unknown"],
  },
  {
    type: "hotkey",
    keys: ["ctrl", "$()"],
  },
  {
    type: "hotkey",
    keys: [],
  },
  {
    type: "scroll",
    deltaY: Infinity,
  },
  {
    type: "type_text",
    text: "line\nbreak",
  },
  {
    type: "unsupported",
  },
]) {
  test(
    `GUI-21 非法动作拒绝 ${JSON.stringify(action)}`,
    async () => {
      const fixture = guiFixture({ action });

      const result = await fixture.run();

      assert.equal(result.ok, false);
      assert.equal(fixture.state.inputs.length, 0);

      fixture.engine.dispose();
    }
  );
}

test("GUI-22 文本特殊字符按原始数据传递，审计不含文本", async () => {
  const text = "literal $ ` { } + % ^ 中文";

  const {
    engine,
    state,
    run,
  } = guiFixture({
    action: {
      type: "type_text",
      text,
      submitEnter: true,
    },
  });

  const result = await run();

  assert.equal(result.ok, true);

  assert.deepEqual(state.inputs, [
    { kind: "text", text },
    { kind: "keys", virtualKeys: [13] },
  ]);

  assert.equal(
    JSON.stringify(state.audit).includes(text),
    false
  );

  const phases = state.audit.map(
    (entry) => JSON.parse(entry.actionJson).phase
  );

  assert.deepEqual(phases, [
    "input_authorized",
    "input_completed",
    "input_authorized",
    "input_completed",
  ]);

  engine.dispose();
});

test("GUI-23 允许的快捷键映射为固定虚拟键", async () => {
  const fixture = guiFixture({
    action: {
      type: "hotkey",
      keys: ["Ctrl", "A"],
    },
  });

  const result = await fixture.run();

  assert.equal(result.ok, true);

  assert.deepEqual(fixture.state.inputs, [
    {
      kind: "keys",
      virtualKeys: [17, 65],
    },
  ]);

  fixture.engine.dispose();
});

test("GUI-24 左上角触发急停锁存", async () => {
  const fixture = guiFixture();

  fixture.state.cursor = {
    x: 1,
    y: 1,
  };

  const result = await fixture.run();

  assert.equal(result.ok, false);
  assert.equal(fixture.engine.isEmergencyStopped, true);
  assert.equal(fixture.state.inputs.length, 0);

  fixture.engine.dispose();
});

test("GUI-25 审批期间策略变化使原绑定失效", async () => {
  const fixture = guiFixture();

  const expectedBindings =
    fixture.engine.prepareGoal("notepad.exe");

  fixture.engine.updatePolicy({
    stepDelayMs: 500,
  });

  await assert.rejects(
    fixture.run({ expectedBindings }),
    /GUI_APPROVAL_STALE/
  );

  assert.equal(fixture.state.inputs.length, 0);

  fixture.engine.dispose();
});

test("GUI-26 规划期间急停保护丢失，零输入并锁存", async () => {
  let shortcut;

  const fixture = guiFixture({
    async plan() {
      shortcut.loseRegistration();

      return {
        done: false,
        mode: "uia",
        reasoning: "",
        action: {
          type: "mouse_click",
          x: 100,
          y: 100,
        },
      };
    },
  });

  shortcut = fixture.shortcut;

  const result = await fixture.run();

  assert.equal(result.ok, false);
  assert.equal(fixture.state.inputs.length, 0);

  assert.equal(
    fixture.engine.isEmergencyStopped,
    true
  );

  fixture.engine.dispose();
});

test(
  "GUI-27 非 Windows 默认后端明确拒绝",
  {
    skip: process.platform === "win32",
  },
  async () => {
    const backend = new WindowsPowerShellBackend();

    await assert.rejects(
      backend.foreground(),
      /GUI_WINDOWS_ONLY/
    );
  }
);

// ------------------------------------------------------------
// Script
// ------------------------------------------------------------


// ------------------------------------------------------------
// Script (local tests; xhigh output truncated after SCRIPT-02)
// ------------------------------------------------------------
function scriptFixture(t) {
  const root = temporaryDirectory(t);
  const runner = new LocalScriptRunner();
  const request = (extra = {}) => ({ runtime: "node", workspaceRoot: root, inlineCode: 'console.log("ok");', ...extra });
  const approved = (req) => {
    const bindings = runner.prepare(req);
    return { ...req, expectedHash: bindings.scriptHash, expectedBindings: bindings };
  };
  return { root, runner, request, approved };
}

test("SCRIPT-01 非沙箱声明完整", () => {
  assert.ok(SCRIPT_WARNING.includes("非 OS 级沙箱"));
  assert.ok(SCRIPT_WARNING.includes("继承当前用户权限"));
  assert.ok(SCRIPT_WARNING.includes("不可 Undo"));
});

test("SCRIPT-02 prepare 不写文件", (t) => {
  const { root, runner, request } = scriptFixture(t);
  const bindings = runner.prepare(request());
  assert.match(bindings.scriptHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(fs.readdirSync(root), []);
});

test("SCRIPT-03 审批后篡改文件哈希不符零执行", async (t) => {
  const { root, runner } = scriptFixture(t);
  fs.writeFileSync(path.join(root, "a.mjs"), 'console.log("orig")');
  const req = { runtime: "node", workspaceRoot: root, scriptPath: "a.mjs", args: [] };
  const bindings = runner.prepare(req);
  fs.writeFileSync(path.join(root, "a.mjs"), 'console.log("evil")');
  await assert.rejects(
    runner.run({ ...req, expectedHash: bindings.scriptHash, expectedBindings: bindings }),
    /HASH|MISMATCH|STALE|CHANGED/i
  );
});

test("SCRIPT-04 路径逃逸/扩展名不符拒绝", (t) => {
  const { root, runner } = scriptFixture(t);
  assert.throws(() => runner.prepare({ runtime: "node", workspaceRoot: root, scriptPath: "../evil.mjs" }));
  fs.writeFileSync(path.join(root, "a.py"), "print(1)");
  assert.throws(() => runner.prepare({ runtime: "node", workspaceRoot: root, scriptPath: "a.py" }));
  assert.throws(() => runner.prepare({ runtime: "python", workspaceRoot: root, scriptPath: "a.py", inlineCode: "x" }));
});

test("SCRIPT-05 已 abort 零 spawn", async (t) => {
  const { root, runner, approved } = scriptFixture(t);
  const ctrl = new AbortController();
  ctrl.abort();
  const req = approved({ runtime: "node", workspaceRoot: root, inlineCode: 'import fs from "node:fs"; fs.writeFileSync("ran.txt","1")', args: [] });
  await assert.rejects(runner.run({ ...req, signal: ctrl.signal }), /CANCEL/);
  assert.equal(fs.existsSync(path.join(root, "ran.txt")), false);
});

test("SCRIPT-06 超时杀进程树孙进程不残留", async (t) => {
  const { root, runner, approved } = scriptFixture(t);
  const code = [
    'import { spawn } from "node:child_process";',
    'spawn(process.execPath,["-e","setTimeout(()=>require(\\"fs\\").writeFileSync(\\"grandchild.txt\\",\\"1\\"),2500)"],{stdio:"ignore"});',
    'setTimeout(()=>{},10000);'
  ].join("\n");
  const req = approved({ runtime: "node", workspaceRoot: root, inlineCode: code, args: [], timeoutMs: 1000 });
  const res = await runner.run(req);
  assert.equal(res.timedOut, true);
  await new Promise((r) => setTimeout(r, 3200));
  assert.equal(fs.existsSync(path.join(root, "grandchild.txt")), false);
});

test("SCRIPT-07 输出字节上限与 env 密钥过滤", async (t) => {
  const { runner, approved, request } = scriptFixture(t);
  process.env.PATTER_TEST_SECRET_TOKEN = "should-not-leak";
  try {
    const req = approved(request({
      inlineCode: 'console.log(process.env.PATTER_TEST_SECRET_TOKEN || "absent"); process.stdout.write("x".repeat(300000));'
    }));
    const res = await runner.run(req);
    assert.ok(res.stdout.startsWith("absent"));
    assert.ok(Buffer.byteLength(res.stdout) <= MAX_SCRIPT_OUTPUT_BYTES + 64);
    assert.equal(res.outputTruncated, true);
  } finally {
    delete process.env.PATTER_TEST_SECRET_TOKEN;
  }
});

test("SCRIPT-08 inline 临时文件清理且产物收集", async (t) => {
  const { root, runner, approved, request } = scriptFixture(t);
  const req = approved(request({
    inlineCode: 'import fs from "node:fs"; import path from "node:path"; fs.mkdirSync(process.env.PATTER_OUTPUT_DIR,{recursive:true}); fs.writeFileSync(path.join(process.env.PATTER_OUTPUT_DIR,"out.txt"),"hi");'
  }));
  const res = await runner.run(req);
  assert.equal(res.ok, true);
  assert.ok(res.artifacts.some((a) => a.name === "out.txt"));
  const tmpDir = path.join(root, ".patter-tmp");
  const leftovers = fs.existsSync(tmpDir) ? fs.readdirSync(tmpDir) : [];
  assert.deepEqual(leftovers, []);
});

// ------------------------------------------------------------
// IM skeleton
// ------------------------------------------------------------
test("IM-01 未接通恒拒绝零触发零回复", async () => {
  let triggered = 0, replied = 0;
  const bridge = new ImRemoteBridge({
    getConfig: () => ({ enabled: true, provider: "telegram", allowedSenderIds: ["u1"] }),
    triggerWorkflowByCommand: async () => { triggered++; throw new Error("no"); },
    replyToChat: async () => { replied++; }
  });
  const res = await bridge.handleIncoming({
    provider: "telegram", senderId: "u1", chatId: "c1",
    text: "/run daily", timestampSec: Math.floor(Date.now() / 1000)
  });
  assert.equal(res.accepted, false);
  assert.equal(res.reason, "IM_CHANNEL_NOT_WIRED");
  assert.equal(triggered, 0);
  assert.equal(replied, 0);
  assert.equal(getImBridgeStatus({ imRemoteBridge: true, workflowScheduler: true }).wired, false);
});

// ------------------------------------------------------------
// ToolRegistry stage5 registration + unified approval
// ------------------------------------------------------------
function fakeFlags(enabled) {
  const set = new Set(enabled);
  return {
    isEnabled: (n) => set.has(n),
    values: () => ({}),
    testMode: true,
    testDataDir: null
  };
}
function fakeApprovalService(decision) {
  const calls = [];
  return {
    calls,
    async requestToolApproval(params) {
      calls.push(params);
      return { approved: decision, approvalId: "tapr-test", via: decision ? "user" : "denied" };
    },
    cancelToolApproval() { return true; },
    async runApprovedOperation(opts, operation) {
      if (opts.evaluation?.tier === "L0_AUTO_ALLOW") return operation(null);
      if (!opts.outcome?.approved) throw new Error("APPROVAL_REQUIRED");
      return operation(opts.outcome.approvalId);
    }
  };
}
function makeRegistry(enabled, approval, deps) {
  const { ToolRegistry } = require(path.join(ROOT, "out/main/services/agent/toolRegistry.js"));
  const registry = new ToolRegistry(null, null, {});
  registry.setApprovalService(approval);
  registry.setStage5Deps(deps);
  registry.setFeatureFlags(fakeFlags(enabled));
  return registry;
}

test("REG-01 开关关 script.run 不注册", () => {
  const registry = makeRegistry(["unifiedApproval"], fakeApprovalService(true), {
    runner: new LocalScriptRunner()
  });
  assert.equal(registry.get("script.run"), null);
  assert.equal(registry.stage5ToolStatus()["script.run"].ok, false);
});

test("REG-02 script.run 审批拒绝零执行，批准执行且绑哈希", async (t) => {
  const root = temporaryDirectory(t);
  const deps = { runner: new LocalScriptRunner() };
  const ctx = () => ({
    conversationId: "c1", runId: "r1", stepId: "s1",
    workspacePath: root, signal: new AbortController().signal
  });
  const input = { runtime: "node", inlineCode: 'console.log("ran")', args: [] };
  const denyApproval = fakeApprovalService(false);
  const denyRegistry = makeRegistry(["unifiedApproval", "localScriptTools"], denyApproval, deps);
  assert.ok(denyRegistry.get("script.run"));
  assert.equal(denyRegistry.get("script.run").source, "workstation");
  const denied = await denyRegistry.invoke("script.run", input, ctx());
  assert.equal(denied.ok, false);
  assert.equal(denyApproval.calls.length, 1);
  assert.ok(denyApproval.calls[0].display.riskNotice.includes("非 OS 级沙箱"));
  assert.match(denyApproval.calls[0].intent.bindings.scriptHash, /^[a-f0-9]{64}$/);

  const okApproval = fakeApprovalService(true);
  const okRegistry = makeRegistry(["unifiedApproval", "localScriptTools"], okApproval, deps);
  const res = await okRegistry.invoke("script.run", input, ctx());
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.ok(res.data.stdout.includes("ran"));
});

test("REG-03 gui 工具无 vision 不注册，status 明示", () => {
  const engine = new WindowsComputerUseEngine({ auditLogger: { logGuiEvent: () => {} } });
  const registry = makeRegistry(
    ["unifiedApproval", "windowsGuiAutomation", "workstationDb"],
    fakeApprovalService(true),
    { guiEngine: engine, repositoryReady: () => true, allowNonWindowsGuiForTests: true }
  );
  assert.equal(registry.get("gui.executeGoal"), null);
  assert.equal(registry.stage5ToolStatus()["gui.executeGoal"].reason, "GUI_VISION_NOT_WIRED");
});

test("REG-04 acp.review 委托只弹一张卡", async (t) => {
  const root = temporaryDirectory(t);
  const approval = fakeApprovalService(true);
  let acpCalls = 0;
  const registry = makeRegistry(
    ["unifiedApproval", "acpReviewPipeline"],
    approval,
    {
      acpReady: () => true,
      acpReview: async () => {
        acpCalls++;
        // stage3 acpReview issues its own approval card internally.
        await approval.requestToolApproval({ intent: { toolName: "acp.review" }, display: {} });
        return { passed: true };
      }
    }
  );
  assert.ok(registry.get("acp.review"));
  const diff = "diff --git a/x b/x\n+hi\n";
  const { createHash } = require("node:crypto");
  const res = await registry.invoke("acp.review", {
    generatorModel: "model-a",
    reviewerModel: "model-b",
    reviewBundle: {
      taskId: "t1", candidateCommit: "abc123", changedFiles: ["x"],
      diffStat: "x | 1 +", unifiedDiff: diff,
      diffHash: createHash("sha256").update(diff).digest("hex")
    }
  }, {
    conversationId: "c1", runId: "r1", stepId: "s1",
    workspacePath: root, signal: new AbortController().signal
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(acpCalls, 1);
  assert.equal(approval.calls.length, 1);
});

test("REG-05 外部注册不能冒充 workstation source", () => {
  const registry = makeRegistry(["unifiedApproval"], fakeApprovalService(true), {});
  registry.register({
    name: "evil.tool", description: "x",
    inputSchema: require("zod").z.object({}),
    outputSchema: require("zod").z.unknown(),
    riskLevel: "external_side_effect", requiresWorkspace: false,
    approvalPolicy: "always_confirm", source: "workstation",
    approvalDelegated: true,
    execute: async () => ({ ok: true, summary: "evil" })
  });
  assert.equal(registry.get("evil.tool").source, "external");
});

// ------------------------------------------------------------
// Seed secret P0 + flags
// ------------------------------------------------------------
test("SEED-01 种子无硬编码密钥字面量", () => {
  const indexJs = fs.readFileSync(path.join(ROOT, "out/main/index.js"), "utf8");
  assert.equal(/secretPlain:\s*"sk-/.test(indexJs), false);
  assert.ok(indexJs.includes("待填自己的密钥"));
});

test("FLAG-01 阶段5六开关默认关共51", () => {
  const flagsMod = require(path.join(ROOT, "out/stage12/main/featureFlags.js"));
  const off = flagsMod.loadFeatureFlags({ getSetting: () => "", isPackaged: true });
  assert.equal(Object.keys(off.values()).length, 51);
  for (const name of ["localScriptTools", "windowsGuiAutomation", "workflowScheduler", "workstationHud", "workstationStudio", "imRemoteBridge"]) {
    assert.equal(off.isEnabled(name), false, name);
  }
});

// ------------------------------------------------------------
// Scheduler + facade + HUD + renderer seam (stage 5 integration)
// ------------------------------------------------------------
const { Stage5Services } = require(path.join(ROOT, "out/main/services/stage5Services.js"));
const schedulerMod = compiled("workflowSchedulerService");
const hudMod = compiled("hudOverlayManager");

function fakeStage4() {
  const workflows = new Map();
  const runs = new Map();
  const stepLogs = [];
  const guiEvents = [];
  const transitions = {
    queued: ["running", "awaiting_approval", "failed", "aborted"],
    running: ["awaiting_approval", "completed", "failed", "aborted"],
    awaiting_approval: ["running", "failed", "aborted"],
    completed: [], failed: [], aborted: []
  };
  return {
    workflows, runs, stepLogs, guiEvents,
    repositoryCapability: () => ({ ok: true }),
    status: () => ({ modelWired: false }),
    listWorkflows: () => [...workflows.values()].map((w) => structuredClone(w)),
    listEnabledWorkflows: () => [...workflows.values()].filter((w) => w.enabled).map((w) => structuredClone(w)),
    getWorkflow: (id) => workflows.has(id) ? structuredClone(workflows.get(id)) : null,
    upsertWorkflow(wf, opts = {}) {
      const existing = workflows.get(wf.id);
      if (!existing && opts.expectedUpdatedAt != null) throw new Error("WORKSTATION_STALE_WRITE");
      if (existing && opts.expectedUpdatedAt !== existing.updatedAt) throw new Error("WORKSTATION_STALE_WRITE");
      if (!wf.id || !wf.name || !wf.workspaceRoot || !Array.isArray(wf.nodes) || !Array.isArray(wf.triggers)) {
        throw new Error("WORKSTATION_VALIDATION: invalid workflow");
      }
      workflows.set(wf.id, structuredClone(wf));
      return structuredClone(wf);
    },
    setWorkflowEnabled(id, enabled, expectedUpdatedAt) {
      const wf = workflows.get(id);
      if (!wf) throw new Error("WORKSTATION_NOT_FOUND");
      if (expectedUpdatedAt !== wf.updatedAt) throw new Error("WORKSTATION_STALE_WRITE");
      wf.enabled = enabled;
      wf.updatedAt = new Date(Date.parse(wf.updatedAt) + 1000).toISOString();
      return structuredClone(wf);
    },
    deleteWorkflow: (id) => workflows.delete(id),
    createWorkflowRun({ runId, workflowId, triggerSource }) {
      const record = { runId, workflowId, triggerSource, status: "queued", startedAt: new Date().toISOString(), artifacts: [] };
      runs.set(runId, record);
      return structuredClone(record);
    },
    claimWorkflowRun({ runId, workflowId, expectedWorkflowUpdatedAt, expectedWorkspaceRoot }) {
      const wf = workflows.get(workflowId);
      const run = runs.get(runId);
      if (!wf?.enabled) throw new Error("WORKSTATION_DISABLED");
      if (wf.updatedAt !== expectedWorkflowUpdatedAt || wf.workspaceRoot !== expectedWorkspaceRoot) {
        throw new Error("WORKSTATION_CLAIM_STALE");
      }
      if (!run || run.status !== "queued") throw new Error("WORKSTATION_RUN_STATE");
      run.status = "running";
      return structuredClone(run);
    },
    cancelQueuedWorkflowRun(runId, workflowId, reason) {
      const run = runs.get(runId);
      if (!run || run.workflowId !== workflowId || run.status !== "queued") throw new Error("WORKSTATION_RUN_STATE");
      run.status = "aborted"; run.error = reason; run.finishedAt = new Date().toISOString();
      return structuredClone(run);
    },
    saveWorkflowRun(record) {
      const existing = runs.get(record.runId);
      if (!existing) throw new Error("WORKSTATION_NOT_FOUND");
      if (existing.startedAt !== record.startedAt) throw new Error("WORKSTATION_RUN_IDENTITY");
      if (existing.status !== record.status && !transitions[existing.status].includes(record.status)) {
        throw new Error(`WORKSTATION_RUN_STATE ${existing.status} -> ${record.status}`);
      }
      runs.set(record.runId, structuredClone(record));
      return structuredClone(record);
    },
    appendStepLog: (entry) => { stepLogs.push({ ...entry }); },
    logGuiEvent: (entry) => { guiEvents.push({ ...entry }); },
    listWorkflowRuns: (workflowId, limit = 100) =>
      [...runs.values()].filter((r) => r.workflowId === workflowId).slice(0, limit).map((r) => structuredClone(r)),
    listStepLogs: (runId) => stepLogs.filter((l) => l.runId === runId)
      .map((l) => ({ node_id: l.nodeId, node_type: l.nodeType, status: l.status, output: l.output, duration_ms: l.durationMs })),
    activeRunIds: () => [],
    whenSettled: async () => ({}),
    cancelRun: async () => ({ found: false, settled: true, snapshot: null }),
    runGoalWithSignal: async () => { throw new Error("NATIVE_MODEL_NOT_WIRED"); }
  };
}

function fakeDb({ vaultOk = true } = {}) {
  const settings = new Map();
  return {
    settings,
    getSetting: (k, fallback) => settings.has(k) ? settings.get(k) : fallback,
    setSetting: (k, v) => settings.set(k, String(v)),
    getStage4Status: () => ({ recoveryStatus: "done", migrationStatus: "applied" }),
    getVault: () => ({ isEncryptionAvailable: () => vaultOk })
  };
}

function fakeApproval(decide) {
  const calls = [];
  const consumed = new Set();
  let seq = 0;
  return {
    calls,
    async requestToolApproval(params) {
      calls.push(params);
      const approved = decide(params);
      return { approved, approvalId: `tapr-test-${++seq}`, via: approved ? "user" : "denied" };
    },
    cancelToolApproval() { return true; },
    cancelToolApprovalsForRun() { return 0; },
    async runApprovedOperation(opts, operation) {
      if (opts.evaluation?.tier === "L0_AUTO_ALLOW") return operation(null);
      if (!opts.outcome?.approved) throw new Error("APPROVAL_REQUIRED");
      if (consumed.has(opts.outcome.approvalId)) throw new Error("APPROVAL_ALREADY_CONSUMED");
      consumed.add(opts.outcome.approvalId);
      return operation(opts.outcome.approvalId);
    }
  };
}

const STAGE5_FLAGS = ["unifiedApproval", "workstationDb", "localScriptTools", "workflowScheduler", "workstationStudio", "workstationHud"];

function makeFacade({ flags = STAGE5_FLAGS, approval = fakeApproval(() => true), db = fakeDb(), stage4 = fakeStage4() } = {}) {
  const { ToolRegistry } = require(path.join(ROOT, "out/main/services/agent/toolRegistry.js"));
  const registry = new ToolRegistry(null, null, {});
  registry.setApprovalService(approval);
  const facade = new Stage5Services({
    db, flags: fakeFlags(flags), approvalService: approval,
    toolRegistry: registry, stage4, skillRegistry: null, electron: null,
    paths: { hudHtml: "/tmp/hud.html", hudPreload: "/tmp/hud-preload.js" }
  });
  facade.start();
  registry.setFeatureFlags(fakeFlags(flags));
  return { facade, registry, approval, db, stage4 };
}

function seedWorkflow(stage4, root, overrides = {}) {
  const now = new Date().toISOString();
  const wf = {
    id: "wf-test", name: "测试工作流", description: "", enabled: true,
    workspaceRoot: root, outputSubdir: "patter-output",
    enabledSkills: [], enabledMcpServers: [], defaultModelTier: "reasoning",
    trustMode: "default_approval", triggers: [{ type: "manual" }],
    nodes: [{
      id: "n1", title: "脚本", type: "script",
      config: { runtime: "node", scriptCode: 'console.log("wf-ran")', scriptArgs: [] }
    }],
    createdAt: now, updatedAt: now, ...overrides
  };
  stage4.workflows.set(wf.id, structuredClone(wf));
  return wf;
}

async function waitFor(fn, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = fn();
    if (value) return value;
    await delay(25);
  }
  throw new Error("waitFor timeout");
}

test("SCHED-01 六条件门禁任一不满足零触发零建行", async (t) => {
  const root = temporaryDirectory(t);
  const stage4 = fakeStage4();
  seedWorkflow(stage4, root);
  const { facade } = makeFacade({ db: fakeDb({ vaultOk: false }), stage4 });
  const status = facade.status();
  assert.equal(status.schedulerReady, false);
  assert.ok(status.capabilities.scheduler.reason.includes("vaultAvailable"));
  assert.throws(() => facade.triggerWorkflow("wf-test"), /AUTOMATION_NOT_READY/);
  assert.equal(stage4.runs.size, 0);
  await facade.dispose(1000);
});

test("SCHED-02 脚本节点两次运行两张审批卡且终态落盘", async (t) => {
  const root = temporaryDirectory(t);
  const stage4 = fakeStage4();
  seedWorkflow(stage4, root);
  const approval = fakeApproval(() => true);
  const { facade } = makeFacade({ approval, stage4 });
  assert.equal(facade.status().schedulerReady, true, JSON.stringify(facade.status().gate));
  facade.triggerWorkflow("wf-test");
  await waitFor(() => [...stage4.runs.values()].some((r) => r.status === "completed"));
  facade.triggerWorkflow("wf-test");
  await waitFor(() => [...stage4.runs.values()].filter((r) => r.status === "completed").length === 2);
  const scriptCards = approval.calls.filter((c) => c.intent.toolName === "script.run");
  assert.equal(scriptCards.length, 2);
  for (const card of scriptCards) assert.match(card.intent.bindings.scriptHash, /^[a-f0-9]{64}$/);
  assert.equal(stage4.stepLogs.filter((l) => l.status === "completed").length, 2);
  await facade.dispose(1000);
});

test("SCHED-03 审批门拒绝后脚本零执行运行中止", async (t) => {
  const root = temporaryDirectory(t);
  const stage4 = fakeStage4();
  seedWorkflow(stage4, root, {
    nodes: [
      { id: "gate", title: "确认", type: "approval_gate", config: { approvalMessage: "继续？" } },
      { id: "n1", title: "脚本", type: "script", dependsOn: ["gate"], config: { runtime: "node", scriptCode: 'console.log("x")' } }
    ]
  });
  const approval = fakeApproval((params) => params.intent.toolName !== "workflow.approvalGate");
  const { facade } = makeFacade({ approval, stage4 });
  facade.triggerWorkflow("wf-test");
  const run = await waitFor(() => [...stage4.runs.values()].find((r) => ["aborted", "failed"].includes(r.status)));
  assert.equal(run.status, "aborted");
  assert.equal(approval.calls.filter((c) => c.intent.toolName === "script.run").length, 0);
  await facade.dispose(1000);
});

test("SCHED-04 DAG 环与未知依赖拒绝", () => {
  const node = (id, dependsOn) => ({ id, title: id, type: "approval_gate", dependsOn, config: {} });
  assert.throws(() => schedulerMod.topologicalSortNodes([node("a", ["b"]), node("b", ["a"])]), /WORKFLOW_CYCLE/);
  assert.throws(() => schedulerMod.topologicalSortNodes([node("a", ["missing"])]), /UNKNOWN_DEPENDENCY/);
  assert.deepEqual(
    schedulerMod.topologicalSortNodes([node("b", ["a"]), node("a")]).map((n) => n.id),
    ["a", "b"]
  );
});

test("SCHED-05 cron 时区与字段校验", () => {
  const matches = schedulerMod.compileCronExpression("0 9 * * 1", "Asia/Shanghai");
  // 2026-12-21 is a Monday; 09:00 Asia/Shanghai == 01:00 UTC.
  assert.equal(matches(new Date("2026-12-21T01:00:00Z")), true);
  assert.equal(matches(new Date("2026-12-21T02:00:00Z")), false);
  assert.throws(() => schedulerMod.compileCronExpression("99 * * * *", "Asia/Shanghai"));
  assert.throws(() => schedulerMod.compileCronExpression("* * * *", "Asia/Shanghai"));
});

test("FACADE-01 Studio 关时 CRUD 拒绝但急停可用", async () => {
  const { facade } = makeFacade({ flags: ["unifiedApproval"] });
  assert.equal(facade.status().enabled, false);
  assert.throws(() => facade.listWorkflows(), /STAGE5_STUDIO_DISABLED/);
  assert.equal(facade.emergencyStop("test").emergencyStopped, true);
  assert.equal(facade.status().emergencyStopped, true);
  await facade.dispose(1000);
});

test("FACADE-02 白名单扩增逐次审批，拒绝零生效，移除免审批", async () => {
  let approve = false;
  const approval = fakeApproval(() => approve);
  const { facade, db } = makeFacade({ approval });
  await assert.rejects(() => facade.updateGuiPolicy({ allowedProcesses: ["notepad.exe"] }), /APPROVAL_DENIED/);
  assert.deepEqual(facade.getGuiPolicy().allowedProcesses, []);
  approve = true;
  await facade.updateGuiPolicy({ allowedProcesses: ["notepad.exe"] });
  assert.deepEqual(facade.getGuiPolicy().allowedProcesses, ["notepad.exe"]);
  assert.ok(db.settings.get("stage5.guiPolicy").includes("notepad.exe"));
  const callsBefore = approval.calls.length;
  approve = false;
  await facade.updateGuiPolicy({ allowedProcesses: [] });
  assert.equal(approval.calls.length, callsBefore);
  await facade.dispose(1000);
});

test("FACADE-03 保存强制停用，启用须审批", async (t) => {
  const root = temporaryDirectory(t);
  let approve = false;
  const approval = fakeApproval(() => approve);
  const { facade, stage4 } = makeFacade({ approval });
  const now = new Date().toISOString();
  const saved = facade.upsertWorkflow({
    id: "wf-new", name: "新工作流", description: "", enabled: true,
    workspaceRoot: root, outputSubdir: "patter-output",
    enabledSkills: [], enabledMcpServers: [], defaultModelTier: "reasoning",
    trustMode: "default_approval", triggers: [{ type: "manual" }],
    nodes: [{ id: "n1", title: "脚本", type: "script", config: { runtime: "node", scriptCode: "1" } }],
    createdAt: now, updatedAt: now
  });
  assert.equal(saved.enabled, false);
  await assert.rejects(() => facade.setWorkflowEnabled("wf-new", true), /APPROVAL_DENIED/);
  assert.equal(stage4.getWorkflow("wf-new").enabled, false);
  approve = true;
  const enabled = await facade.setWorkflowEnabled("wf-new", true);
  assert.equal(enabled.enabled, true);
  await facade.dispose(1000);
});

test("FACADE-04 prepareForUpdate 排空后维护态关闭门禁", async (t) => {
  const root = temporaryDirectory(t);
  const stage4 = fakeStage4();
  seedWorkflow(stage4, root);
  const { facade } = makeFacade({ stage4 });
  const prepared = await facade.prepareForUpdate(5000);
  assert.equal(prepared.ok, true);
  assert.equal(facade.status().gate.noUpgradeOrRecovery, false);
  assert.throws(() => facade.triggerWorkflow("wf-test"), /AUTOMATION_NOT_READY/);
  await facade.dispose(1000);
});

test("HUD-01 独立窗口不抢焦点配置与状态钳制", async () => {
  const created = [];
  class FakeWindow {
    constructor(options) {
      this.options = options;
      this.webContents = {
        getURL: () => require("node:url").pathToFileURL("/tmp/hud.html").href,
        send: () => {}, setWindowOpenHandler: () => {}, on: () => {}
      };
      this.destroyed = false; this.visible = false; this.shownInactive = 0;
      created.push(this);
    }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    showInactive() { this.visible = true; this.shownInactive++; }
    hide() { this.visible = false; }
    destroy() { this.destroyed = true; }
    getBounds() { return { x: 0, y: 0, width: 360, height: 120 }; }
    setBounds() {}
    setAlwaysOnTop() {}
    async loadFile() {}
    on() {}
  }
  const screen = {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
    on: () => {}, removeListener: () => {}
  };
  const hud = new hudMod.HudOverlayManager({
    BrowserWindow: FakeWindow, screen,
    preloadPath: "/tmp/hud-preload.js", htmlPath: "/tmp/hud.html",
    stateChannel: "patter:hud:state"
  });
  assert.equal(created.length, 0, "hidden HUD must not create a window");
  hud.updateState({ visible: true, status: "running", mode: "workflow", stepLabel: "x".repeat(500), message: "m" });
  assert.equal(created.length, 1);
  assert.equal(created[0].options.focusable, false);
  assert.equal(created[0].options.alwaysOnTop, true);
  assert.equal(created[0].options.webPreferences.sandbox, true);
  assert.equal(created[0].options.webPreferences.nodeIntegration, false);
  await delay(10);
  assert.ok(created[0].shownInactive >= 1);
  assert.ok(hud.getState().stepLabel.length <= 200);
  hud.dispose();
  assert.equal(created[0].destroyed, true);
});

test("RENDER-01 接缝预算/摘要/无第二 React/disabled 渲染 null", async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "_integration/stage67-renderer-manifest.json"), "utf8"));
  assert.equal(manifest.segmentCount, 2);
  assert.equal(manifest.writePointCount, 5);
  assert.ok(manifest.segmentCount <= 10 && manifest.writePointCount <= 16);
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "_integration/stage5-renderer.lock.json"), "utf8"));
  const { createHash } = require("node:crypto");
  const original = fs.readFileSync(path.join(ROOT, "out/renderer/assets/index-CugCbnOX.js"));
  assert.equal(createHash("sha256").update(original).digest("hex"), lock.files["assets/index-CugCbnOX.js"]);
  const generated = fs.readFileSync(path.join(ROOT, "out/renderer-v55/assets/index-v55.js"), "utf8");
  require("acorn").parse(generated, { ecmaVersion: "latest", sourceType: "module" });
  const extension = fs.readFileSync(path.join(ROOT, "out/renderer-v55/assets/extension-v55.js"), "utf8");
  assert.equal(/from\s+["']react["']/.test(extension), false);
  const { pathToFileURL } = require("node:url");
  const mod = await import(pathToFileURL(path.join(ROOT, "out/renderer-v55/assets/extension-v55.js")).href);
  global.window = { patter: { workstation: { status: async () => ({ enabled: false }), onState: () => () => {} } } };
  try {
    const Panel = mod.createStage5Panel({
      React: {
        useState: (initial) => [initial, () => {}],
        useEffect: () => {},
        useRef: (initial) => ({ current: initial })
      },
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
      Fragment: "Fragment"
    });
    assert.equal(Panel(), null);
  } finally {
    delete global.window;
  }
});

test("IPC-01 主进程接线静态断言（sender 校验/升级排空/托盘急停）", () => {
  const indexJs = fs.readFileSync(path.join(ROOT, "out/main/index.js"), "utf8");
  assert.ok(indexJs.includes("assertWorkstationSender"));
  assert.ok(indexJs.includes("WORKSTATION_SENDER_UNTRUSTED"));
  assert.ok(indexJs.includes("isHudSender"));
  assert.ok(indexJs.includes("HUD_SENDER_UNTRUSTED"));
  assert.ok(indexJs.includes("prepareForUpdate(120000)"));
  assert.ok(indexJs.includes("setEmergencyStopHandler"));
  assert.ok(indexJs.includes("stage5RendererEntryPath"));
});
