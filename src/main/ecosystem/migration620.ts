export const MIGRATION_620_KEY = "migrations.applied.6.2.0-skeletons";
export const MIGRATION_620_BACKUP_KEY = "migrations.backup.6.2.0-skeletons";

export const MIGRATION_620_FLAGS: readonly string[] = Object.freeze([
  "engineeringHarness",
  "openUiCards",
  "editorialDiagrams",
  "unifiedApproval",
]);

const VERSION_620 = "6.2.0";

export interface MigrationStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface Migration620Result {
  applied: boolean;
  alreadyApplied: boolean;
  flipped: string[];
  backup: Record<string, string | null>;
}

function featureKey620(name: string): string {
  return `feature.${name}`;
}

/**
 * MigrationStore 没有删除接口，统一以空字符串作为清除哨兵。
 * 读取侧必须将 "" 视为缺失，包括 feature、标记和备份键。
 * 不对其他字符串做 trim 或大小写转换，以保留非法原值。
 */
function readSetting620(store: MigrationStore, key: string): string | null {
  const value = store.get(key);

  if (value !== null && typeof value !== "string") {
    throw new Error(`6.2.0 迁移：设置值类型不符合契约：${key}`);
  }

  return value === "" ? null : value;
}

function isRecord620(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 一次性迁移，仅访问固定白名单中的四个 feature 键。
 *
 * 顺序：检查标记 → 收集原值 → 持久化备份 → 翻转 → 写入标记。
 * 不捕获存储异常，不在 finally 中补写标记。
 *
 * MigrationStore 不提供事务；中途失败可能已经写入部分开关，
 * 下次运行允许按当时的实际值重新建立备份并继续迁移。
 */
export function runMigration620(
  store: MigrationStore,
  nowIso: string,
): Migration620Result {
  if (readSetting620(store, MIGRATION_620_KEY) !== null) {
    return {
      applied: false,
      alreadyApplied: true,
      flipped: [],
      backup: {},
    };
  }

  const backup: Record<string, string | null> = {};
  const flipped: string[] = [];

  for (const name of MIGRATION_620_FLAGS) {
    const original = readSetting620(store, featureKey620(name));
    backup[name] = original;

    if (original === "false") {
      flipped.push(name);
    }
  }

  const stamp = {
    version: VERSION_620,
    appliedAt: nowIso,
  };

  store.set(
    MIGRATION_620_BACKUP_KEY,
    JSON.stringify({
      ...stamp,
      original: backup,
    }),
  );

  for (const name of flipped) {
    store.set(featureKey620(name), "true");
  }

  // 唯一的提交标记写入点，必须位于所有其他写入之后。
  store.set(
    MIGRATION_620_KEY,
    JSON.stringify({
      ...stamp,
      flipped,
    }),
  );

  return {
    applied: true,
    alreadyApplied: false,
    flipped,
    backup,
  };
}

/**
 * 允许在迁移中途失败、尚未生成标记时使用已有备份回滚。
 * 必须先校验整份备份，再执行任何写入。
 * 不根据备份中提供的任意键名生成写入目标。
 */
export function rollbackMigration620(
  store: MigrationStore,
): { restored: string[] } {
  const raw = readSetting620(store, MIGRATION_620_BACKUP_KEY);

  if (raw === null) {
    throw new Error("6.2.0 回滚失败：未找到迁移备份");
  }

  const snapshot: unknown = JSON.parse(raw);

  if (
    !isRecord620(snapshot) ||
    snapshot["version"] !== VERSION_620 ||
    typeof snapshot["appliedAt"] !== "string"
  ) {
    throw new Error("6.2.0 回滚失败：备份版本或结构无效");
  }

  const original = snapshot["original"];

  if (
    !isRecord620(original) ||
    Object.keys(original).length !== MIGRATION_620_FLAGS.length
  ) {
    throw new Error("6.2.0 回滚失败：备份开关集合不完整或超出白名单");
  }

  const changes = MIGRATION_620_FLAGS.map((name) => {
    const value = original[name];

    if (
      !Object.prototype.hasOwnProperty.call(original, name) ||
      (value !== null && typeof value !== "string")
    ) {
      throw new Error(`6.2.0 回滚失败：开关备份无效：${name}`);
    }

    // 原值为 null 表示原先不存在，写 "" 清除，读取侧将其视为缺失。
    return {
      name,
      value: value === null ? "" : value,
    };
  });

  for (const change of changes) {
    store.set(featureKey620(change.name), change.value);
  }

  // 全部原值恢复成功后再清除标记，最后清除备份。
  // 若恢复过程抛错，备份仍然可供再次回滚。
  store.set(MIGRATION_620_KEY, "");
  store.set(MIGRATION_620_BACKUP_KEY, "");

  return {
    restored: changes.map((change) => change.name),
  };
}

/**
 * superpowers620 强度归一化规则的独立副本，避免形成循环依赖。
 * 两处规则应同步维护：字符串去首尾空白、转小写，非四档回落标准档。
 */
export function normalizeDisciplineSetting(
  raw: unknown,
): "off" | "light" | "standard" | "strict" {
  const level = typeof raw === "string" ? raw.trim().toLowerCase() : "";

  switch (level) {
    case "off":
    case "light":
    case "standard":
    case "strict":
      return level;
    default:
      return "standard";
  }
}

/**
 * 无外部依赖、无真实 DB 写入。
 * 返回失败项列表；空数组表示全部自检通过。
 */
export function runMigration620SelfTests(): string[] {
  const failures: string[] = [];
  const nowIso = "2026-01-01T00:00:00.000Z";

  const harness = "feature.engineeringHarness";
  const cards = "feature.openUiCards";
  const diagrams = "feature.editorialDiagrams";
  const approval = "feature.unifiedApproval";

  const protectedNames = [
    "dbMaintenance",
    "vaultV2Write",
    "attachmentOrphanSweep",
    "gatewayAuth",
    "gatewayCorsStrict",
    "vaultStrictNoPlaintext",
    "promptCacheSticky",
    "mcpClientTools",
    "imRemoteBridge",
  ];

  function memory(initial: Record<string, string> = {}) {
    const data: Record<string, string> = { ...initial };
    const reads: string[] = [];
    const writes: string[] = [];

    return {
      data,
      reads,
      writes,

      get(key: string): string | null {
        reads.push(key);
        return Object.prototype.hasOwnProperty.call(data, key)
          ? data[key] ?? null
          : null;
      },

      set(key: string, value: string): void {
        writes.push(key);
        data[key] = value;
      },
    };
  }

  function check(condition: boolean, message: string): void {
    if (!condition) {
      throw new Error(message);
    }
  }

  function test(name: string, run: () => void): void {
    try {
      run();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${name}：${message}`);
    }
  }

  function captureError(run: () => void): unknown {
    try {
      run();
    } catch (error) {
      return error;
    }

    return undefined;
  }

  test("四开关显式 false 翻转、写入顺序及保留开关隔离", () => {
    const db = memory({
      [harness]: "false",
      [cards]: "false",
      [diagrams]: "false",
      [approval]: "false",
    });

    for (const name of protectedNames) {
      db.data[`feature.${name}`] = "false";
    }

    const result = runMigration620(db, nowIso);

    check(result.applied && !result.alreadyApplied, "首次迁移状态错误");
    check(
      result.flipped.join(",") ===
        "engineeringHarness,openUiCards,editorialDiagrams,unifiedApproval",
      "翻转名单或顺序错误",
    );

    for (const key of [harness, cards, diagrams, approval]) {
      check(db.data[key] === "true", `${key} 未翻转`);
    }

    check(
      db.writes.join("|") ===
        [
          MIGRATION_620_BACKUP_KEY,
          harness,
          cards,
          diagrams,
          approval,
          MIGRATION_620_KEY,
        ].join("|"),
      "未严格按备份、开关、标记顺序写入",
    );

    for (const name of protectedNames) {
      const key = `feature.${name}`;
      check(db.data[key] === "false", `${key} 被修改`);
      check(db.reads.indexOf(key) === -1, `${key} 被读取`);
      check(db.writes.indexOf(key) === -1, `${key} 被写入`);
    }

    const marker: unknown = JSON.parse(db.data[MIGRATION_620_KEY] ?? "null");

    check(
      isRecord620(marker) &&
        marker["version"] === VERSION_620 &&
        marker["appliedAt"] === nowIso &&
        JSON.stringify(marker["flipped"]) === JSON.stringify(result.flipped),
      "提交标记内容错误",
    );
  });

  test("true、缺失及非法值保持不动，备份保留原值", () => {
    const db = memory({
      [harness]: "false",
      [cards]: "true",
      [approval]: " FALSE ",
    });

    const expected = {
      engineeringHarness: "false",
      openUiCards: "true",
      editorialDiagrams: null,
      unifiedApproval: " FALSE ",
    };

    const result = runMigration620(db, nowIso);

    check(
      result.flipped.join(",") === "engineeringHarness",
      "翻转了非显式 false 的开关",
    );
    check(db.data[cards] === "true", "原 true 值被修改");
    check(db.get(diagrams) === null, "缺失值被创建");
    check(db.data[approval] === " FALSE ", "非法值被改写");
    check(
      db.writes.join("|") ===
        [MIGRATION_620_BACKUP_KEY, harness, MIGRATION_620_KEY].join("|"),
      "对无需翻转的开关执行了写入",
    );
    check(
      JSON.stringify(result.backup) === JSON.stringify(expected),
      "返回的原值备份错误",
    );

    const snapshot: unknown = JSON.parse(
      db.data[MIGRATION_620_BACKUP_KEY] ?? "null",
    );

    check(
      isRecord620(snapshot) &&
        snapshot["version"] === VERSION_620 &&
        snapshot["appliedAt"] === nowIso &&
        JSON.stringify(snapshot["original"]) === JSON.stringify(expected),
      "持久化备份内容错误",
    );
  });

  test("重复运行幂等，保留迁移后的用户修改", () => {
    const db = memory({ [harness]: "false" });

    runMigration620(db, nowIso);
    db.data[harness] = "false";

    const before = JSON.stringify(db.data);
    db.reads.length = 0;
    db.writes.length = 0;

    const result = runMigration620(db, "2026-01-02T00:00:00.000Z");

    check(!result.applied && result.alreadyApplied, "未识别已有标记");
    check(result.flipped.length === 0, "重复运行仍然报告翻转");
    check(db.writes.length === 0, "重复运行发生写入");
    check(
      db.reads.length === 1 && db.reads[0] === MIGRATION_620_KEY,
      "已有标记时仍读取了其他设置",
    );
    check(JSON.stringify(db.data) === before, "重复运行改变了原数据");
  });

  test("回滚还原四开关、清除哨兵及再次迁移", () => {
    const db = memory({
      [harness]: "false",
      [cards]: "true",
      [approval]: "invalid",
    });

    runMigration620(db, nowIso);

    db.data[cards] = "false";
    db.data[diagrams] = "true";
    db.data[approval] = "true";
    db.writes.length = 0;

    const result = rollbackMigration620(db);

    check(
      result.restored.join(",") ===
        "engineeringHarness,openUiCards,editorialDiagrams,unifiedApproval",
      "回滚名单错误",
    );
    check(db.data[harness] === "false", "原 false 未恢复");
    check(db.data[cards] === "true", "原 true 未恢复");
    check(db.data[diagrams] === "", "原缺失值未写清除哨兵");
    check(db.data[approval] === "invalid", "非法原值未恢复");
    check(db.data[MIGRATION_620_KEY] === "", "标记未清除");
    check(db.data[MIGRATION_620_BACKUP_KEY] === "", "备份未清除");
    check(
      db.writes.join("|") ===
        [
          harness,
          cards,
          diagrams,
          approval,
          MIGRATION_620_KEY,
          MIGRATION_620_BACKUP_KEY,
        ].join("|"),
      "回滚写入顺序错误",
    );

    const reapplied = runMigration620(db, nowIso);

    check(reapplied.applied, "空标记被误判为已迁移");
    check(
      reapplied.backup["editorialDiagrams"] === null,
      "空字符串未按缺失值读取",
    );
  });

  test("无备份、损坏备份及非法原值类型拒绝回滚", () => {
    const db = memory({ [harness]: "true" });

    check(
      captureError(() => rollbackMigration620(db)) instanceof Error,
      "无备份时未抛错",
    );

    db.data[MIGRATION_620_BACKUP_KEY] = "";

    check(
      captureError(() => rollbackMigration620(db)) instanceof Error,
      "空备份时未抛错",
    );

    db.data[MIGRATION_620_BACKUP_KEY] = "{";

    check(
      captureError(() => rollbackMigration620(db)) instanceof Error,
      "损坏 JSON 未被拒绝",
    );

    db.data[MIGRATION_620_BACKUP_KEY] = JSON.stringify({
      version: VERSION_620,
      appliedAt: nowIso,
      original: {
        engineeringHarness: "false",
        openUiCards: "true",
        editorialDiagrams: null,
        unifiedApproval: 1,
      },
    });

    check(
      captureError(() => rollbackMigration620(db)) instanceof Error,
      "非法原值类型未被拒绝",
    );
    check(db.writes.length === 0, "备份校验失败前发生了部分恢复");
  });

  test("读取失败不写备份或标记", () => {
    const db = memory({ [harness]: "false" });
    const fault = new Error("模拟读取失败");

    const broken: MigrationStore = {
      get(key: string): string | null {
        if (key === diagrams) {
          throw fault;
        }
        return db.get(key);
      },
      set: db.set,
    };

    check(
      captureError(() => runMigration620(broken, nowIso)) === fault,
      "读取异常未原样向上抛出",
    );
    check(db.writes.length === 0, "读取失败后仍发生写入");
    check(db.get(MIGRATION_620_KEY) === null, "读取失败后存在标记");
  });

  for (const failedKey of [
    MIGRATION_620_BACKUP_KEY,
    cards,
    MIGRATION_620_KEY,
  ]) {
    test(`写入失败不提交且允许重试：${failedKey}`, () => {
      const db = memory({
        [harness]: "false",
        [cards]: "false",
      });

      const fault = new Error(`模拟写入失败：${failedKey}`);

      const broken: MigrationStore = {
        get: db.get,
        set(key: string, value: string): void {
          if (key === failedKey) {
            throw fault;
          }
          db.set(key, value);
        },
      };

      check(
        captureError(() => runMigration620(broken, nowIso)) === fault,
        "写入异常未原样向上抛出",
      );
      check(db.get(MIGRATION_620_KEY) === null, "失败后存在提交标记");

      if (failedKey === MIGRATION_620_BACKUP_KEY) {
        check(db.writes.length === 0, "备份失败后仍修改了开关");
      }

      const retry = runMigration620(db, nowIso);

      check(retry.applied && !retry.alreadyApplied, "失败后无法重试");
      check(
        db.data[harness] === "true" && db.data[cards] === "true",
        "重试未完成剩余翻转",
      );
      check(db.get(MIGRATION_620_KEY) !== null, "重试成功后未提交标记");
    });
  }

  test("回滚写入失败保留备份和标记", () => {
    const db = memory({
      [harness]: "false",
      [cards]: "false",
    });

    runMigration620(db, nowIso);

    const backup = db.data[MIGRATION_620_BACKUP_KEY];
    const marker = db.data[MIGRATION_620_KEY];
    const fault = new Error("模拟回滚写入失败");

    const broken: MigrationStore = {
      get: db.get,
      set(key: string, value: string): void {
        if (key === cards) {
          throw fault;
        }
        db.set(key, value);
      },
    };

    check(
      captureError(() => rollbackMigration620(broken)) === fault,
      "回滚异常未原样向上抛出",
    );
    check(db.data[MIGRATION_620_BACKUP_KEY] === backup, "失败后备份被清除");
    check(db.data[MIGRATION_620_KEY] === marker, "失败后标记被清除");

    rollbackMigration620(db);

    check(
      db.data[harness] === "false" && db.data[cards] === "false",
      "再次回滚未恢复原值",
    );
  });

  test("工程门禁强度归一化", () => {
    for (const level of ["off", "light", "standard", "strict"]) {
      check(normalizeDisciplineSetting(level) === level, `${level} 未正确识别`);
    }

    check(normalizeDisciplineSetting(" STRICT ") === "strict", "大小写归一化错误");
    check(normalizeDisciplineSetting(null) === "standard", "空值回落错误");
    check(normalizeDisciplineSetting(1) === "standard", "非字符串回落错误");
    check(normalizeDisciplineSetting("unknown") === "standard", "非法档位回落错误");
  });

  return failures;
}
