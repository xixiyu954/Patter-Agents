"use strict";

// Patter 6.2.1 branch ⑤.
// All update decisions, including native electron-updater events, go through
// the same strict SemVer/channel policy. Native operations are generation-bound.

const DEFAULT_UPDATE_FEED_URL =
  "https://patter-releases.chenovo495666.workers.dev/win";

function validateUpdateFeedUrl(raw) {
  if (typeof raw !== "string") {
    return {
      ok: false,
      normalized: "",
      reason: "更新源 URL 格式无效，请输入 https:// 开头的完整地址",
    };
  }

  const trimmed = raw.trim().replace(/\/+$/, "");

  if (!trimmed) {
    return { ok: true, normalized: "" };
  }

  let url;

  try {
    url = new URL(trimmed);
  } catch {
    return {
      ok: false,
      normalized: trimmed,
      reason: "更新源 URL 格式无效，请输入 https:// 开头的完整地址",
    };
  }

  const isLocalTest =
    url.protocol === "http:" &&
    (url.hostname === "127.0.0.1" || url.hostname === "localhost");

  if (url.protocol !== "https:" && !isLocalTest) {
    return {
      ok: false,
      normalized: trimmed,
      reason: "出于安全考虑，更新源必须使用 HTTPS 协议（本地联调除外）",
    };
  }

  if (url.username || url.password) {
    return {
      ok: false,
      normalized: trimmed,
      reason: "更新源地址不得包含用户名或密码",
    };
  }

  if (url.search || url.hash) {
    return {
      ok: false,
      normalized: trimmed,
      reason: "更新源必须是目录地址，不能包含查询参数或 URL 片段",
    };
  }

  return { ok: true, normalized: trimmed };
}

const SEMVER_PATTERN =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

const NUMERIC_IDENTIFIER = /^[0-9]+$/;

function safeVersionNumber(text) {
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : text;
}

function parseSemver(version) {
  if (typeof version !== "string" || !version || version !== version.trim()) {
    return null;
  }

  const match = SEMVER_PATTERN.exec(version);
  if (!match || match[0] !== version) return null;

  const prerelease = match[4] ? match[4].split(".") : [];
  const build = match[5] ? match[5].split(".") : [];

  for (const identifier of prerelease) {
    if (
      NUMERIC_IDENTIFIER.test(identifier) &&
      identifier.length > 1 &&
      identifier[0] === "0"
    ) {
      return null;
    }
  }

  return {
    major: safeVersionNumber(match[1]),
    minor: safeVersionNumber(match[2]),
    patch: safeVersionNumber(match[3]),
    prerelease,
    build,
  };
}

function compareNumericText(left, right) {
  const a = String(left);
  const b = String(right);

  if (a.length !== b.length) return a.length > b.length ? 1 : -1;
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

function compareParsedSemver(left, right) {
  for (const component of ["major", "minor", "patch"]) {
    const compared = compareNumericText(left[component], right[component]);
    if (compared !== 0) return compared;
  }

  const a = left.prerelease;
  const b = right.prerelease;

  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;

  const length = Math.min(a.length, b.length);

  for (let index = 0; index < length; index++) {
    const ai = a[index];
    const bi = b[index];

    if (ai === bi) continue;

    const aNumeric = NUMERIC_IDENTIFIER.test(ai);
    const bNumeric = NUMERIC_IDENTIFIER.test(bi);

    if (aNumeric && bNumeric) return compareNumericText(ai, bi);
    if (aNumeric) return -1;
    if (bNumeric) return 1;

    // SemVer uses ASCII lexical ordering for non-numeric identifiers.
    return ai > bi ? 1 : -1;
  }

  if (a.length === b.length) return 0;
  return a.length > b.length ? 1 : -1;
}

function compareSemver(a, b) {
  const left = parseSemver(a);
  const right = parseSemver(b);

  if (!left || !right) {
    throw new TypeError("compareSemver requires two valid SemVer strings");
  }

  return compareParsedSemver(left, right);
}

function defaultChannelForVersion(version) {
  const parsed = parseSemver(version);
  return parsed && parsed.prerelease.length ? "beta" : "latest";
}

function isChannel(value) {
  return value === "latest" || value === "beta";
}

function evaluateUpdate({ currentVersion, channel, offeredVersion } = {}) {
  if (!isChannel(channel)) {
    return { eligible: false, reason: "invalid_channel" };
  }

  const current = parseSemver(currentVersion);
  if (!current) {
    return { eligible: false, reason: "invalid_current_version" };
  }

  const offered = parseSemver(offeredVersion);
  if (!offered) {
    return { eligible: false, reason: "invalid_offered_version" };
  }

  if (channel === "latest" && offered.prerelease.length > 0) {
    return { eligible: false, reason: "prerelease_not_allowed" };
  }

  const compared = compareParsedSemver(offered, current);

  if (compared < 0) {
    return { eligible: false, reason: "downgrade_not_allowed" };
  }

  if (compared === 0) {
    return { eligible: false, reason: "already_latest" };
  }

  return { eligible: true, reason: "higher_version" };
}

function parseLatestYmlManifest(yml) {
  const text = typeof yml === "string" ? yml.replace(/^\uFEFF/, "") : "";

  function scalar(key) {
    const pattern = new RegExp(`^${key}:[\\t ]*([^\\r\\n]*)`, "m");
    const match = text.match(pattern);
    if (!match) return null;

    let value = match[1].trim();
    if (!value) return null;

    if (value[0] === "'" || value[0] === '"') {
      const quote = value[0];
      const end = value.lastIndexOf(quote);

      if (end <= 0) return null;

      const remainder = value.slice(end + 1).trim();
      if (remainder && !remainder.startsWith("#")) return null;

      value = value.slice(1, end);
    } else {
      value = value.replace(/[ \t]+#.*$/, "").trim();
    }

    return value || null;
  }

  return {
    version: scalar("version"),
    releaseDate: scalar("releaseDate"),
    releaseNotes: scalar("releaseNotes"),
  };
}

function tryLoadElectronUpdater() {
  try {
    return require("electron-updater")?.autoUpdater ?? null;
  } catch {
    return null;
  }
}

function now() {
  return new Date().toISOString();
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

function normalizeNotes(notes) {
  if (typeof notes === "string") return notes;

  if (Array.isArray(notes)) {
    return notes
      .map((item) => {
        if (typeof item === "string") return item;
        return item && typeof item.note === "string" ? item.note : "";
      })
      .filter(Boolean)
      .join("\n") || null;
  }

  return null;
}

function resetOfferFields() {
  return {
    availableVersion: null,
    offeredVersion: null,
    downloadedVersion: null,
    releaseNotes: null,
    releaseDate: null,
    eligible: false,
    reason: null,
    downloadPercent: 0,
    transferredBytes: 0,
    totalBytes: 0,
    bytesPerSecond: 0,
  };
}

function notAvailableMessage(currentVersion, reason) {
  switch (reason) {
    case "downgrade_not_allowed":
      return `当前版本 v${currentVersion} 高于该通道提供的版本，不会降级，请等待更高版本`;
    case "prerelease_not_allowed":
      return "正式通道不接受预发布版本，请等待新的正式版本";
    case "invalid_current_version":
      return "当前版本号不是有效的 SemVer，已停止升级，请等待有效版本";
    case "invalid_offered_version":
      return "更新清单版本号无效，已拒绝安装，请等待有效版本";
    case "invalid_channel":
      return "更新通道无效，请重新选择通道后等待检查";
    case "native_not_available":
      return `当前已是最新可用版本 v${currentVersion}，请等待后续发布`;
    default:
      return `当前已是最新版本 v${currentVersion}`;
  }
}

function numericProgress(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

class AutoUpdateService {
  constructor(db, network, options = {}) {
    this.db = db;
    this.network = network;

    this.listeners = new Set();
    this.updater = null;
    this.initialized = false;
    this.onBeforeQuitAndInstall = options.onBeforeQuitAndInstall;
    this.updaterFactory = typeof options.updaterFactory === "function"
      ? options.updaterFactory
      : tryLoadElectronUpdater;

    this._startupTimer = null;
    this._installTimer = null;
    this._checkTask = null;
    this._downloadTask = null;
    this._offerGeneration = null;
    this._downloadedGeneration = null;
    this._nativeQueues = new WeakMap();
    this._errorSinks = new WeakSet();
    this._nativeOperation = null;
    this._disposed = false;

    const savedUrl = this.db.getSetting("update_feed_url", DEFAULT_UPDATE_FEED_URL);
    const savedChannel = this.db.getSetting("update_channel", null);
    const channel = isChannel(savedChannel)
      ? savedChannel
      : defaultChannelForVersion(options.currentVersion);

    const autoCheck = this.db.getSetting("update_auto_check", "true") !== "false";
    const isPreview = Boolean(options.isPreview);
    const feedUrl = typeof savedUrl === "string" ? savedUrl.trim() : DEFAULT_UPDATE_FEED_URL;

    this.state = {
      phase: "idle",
      currentVersion: options.currentVersion,
      ...resetOfferFields(),
      feedUrl,
      channel,
      generation: 0,
      isPreview,
      autoCheckOnStart: !isPreview && autoCheck,
      isPackaged: Boolean(options.isPackaged),
      message: isPreview
        ? "独立预览版 · 数据单独保存，应用内升级已停用"
        : feedUrl
          ? `当前版本 v${options.currentVersion}，更新源已就绪`
          : `当前版本 v${options.currentVersion}（填入更新源地址即可开启自动升级）`,
      checkedAt: null,
    };
  }

  onStateChange(cb) {
    if (typeof cb !== "function") throw new TypeError("Listener must be a function");
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit(patch) {
    this.state = { ...this.state, ...patch };
    const snapshot = this.state;

    for (const callback of this.listeners) {
      try {
        callback(snapshot);
      } catch {}
    }

    return snapshot;
  }

  getState() {
    return this.state;
  }

  _isCurrent(generation) {
    return !this._disposed && this.state.generation === generation;
  }

  _disableAutoInstall(updater = this.updater) {
    if (!updater) return;
    try {
      updater.autoInstallOnAppQuit = false;
    } catch {}
  }

  _clearOffer() {
    this._offerGeneration = null;
    this._downloadedGeneration = null;
    this._disableAutoInstall();

    if (this._installTimer) {
      clearTimeout(this._installTimer);
      this._installTimer = null;
    }
  }

  _configureUpdater(updater, channel, feedUrl) {
    if (!updater) return;

    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;

    // electron-updater's channel setter may enable allowDowngrade implicitly.
    // Set the downgrade flag after every channel assignment.
    updater.channel = channel;
    updater.allowPrerelease = channel === "beta";
    updater.allowDowngrade = false;

    const check = validateUpdateFeedUrl(feedUrl);

    if (check.ok && check.normalized && typeof updater.setFeedURL === "function") {
      updater.setFeedURL({
        provider: "generic",
        url: check.normalized,
        channel,
      });
    }

    updater.allowPrerelease = channel === "beta";
    updater.allowDowngrade = false;
  }

  _attachErrorSink(updater) {
    if (
      !updater ||
      typeof updater.on !== "function" ||
      this._errorSinks.has(updater)
    ) {
      return;
    }

    // EventEmitter treats an unhandled "error" as a process-level exception.
    // Operational error handlers below are short-lived and generation-bound.
    updater.on("error", () => {});
    this._errorSinks.add(updater);
  }

  _loadUpdater() {
    if (!this.state.isPackaged || this.state.isPreview || this._disposed) return null;

    let updater;

    try {
      updater = this.updaterFactory();
    } catch {
      updater = null;
    }

    if (!updater) return null;

    this._attachErrorSink(updater);
    this._configureUpdater(updater, this.state.channel, this.state.feedUrl);

    return updater;
  }

  initialize() {
    if (this.initialized || this._disposed) return;

    this.initialized = true;

    if (!this.state.isPackaged || this.state.isPreview) return;

    try {
      this.updater = this._loadUpdater();
    } catch (error) {
      this.updater = null;
      this.emit({
        phase: "error",
        reason: "updater_initialization_failed",
        message: `更新服务初始化失败：${messageOf(error)}`,
      });
      return;
    }

    if (this.state.autoCheckOnStart && this.state.feedUrl) {
      const generation = this.state.generation;

      this._startupTimer = setTimeout(() => {
        this._startupTimer = null;

        if (
          this._isCurrent(generation) &&
          this.state.autoCheckOnStart &&
          this.state.phase === "idle"
        ) {
          this.checkForUpdates().catch(() => {});
        }
      }, 6000);

      this._startupTimer.unref?.();
    }
  }

  setConfig(patch = {}) {
    if (this.state.isPreview || this._disposed) return this.state;

    if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
      throw new TypeError("更新配置必须是对象");
    }

    let feedUrl = this.state.feedUrl;
    let channel = this.state.channel;
    let autoCheckOnStart = this.state.autoCheckOnStart;

    if (patch.feedUrl !== undefined) {
      const checked = validateUpdateFeedUrl(patch.feedUrl);
      if (!checked.ok) throw new Error(checked.reason || "更新源地址非法");
      feedUrl = checked.normalized;
    }

    if (patch.channel !== undefined) {
      if (!isChannel(patch.channel)) {
        throw new Error("更新通道只能是 latest 或 beta");
      }
      channel = patch.channel;
    }

    if (patch.autoCheckOnStart !== undefined) {
      autoCheckOnStart = Boolean(patch.autoCheckOnStart);
    }

    const channelChanged = channel !== this.state.channel;
    const feedChanged = feedUrl !== this.state.feedUrl;
    const invalidate = channelChanged || feedChanged;

    // All input is validated before the first persistent write.
    if (patch.feedUrl !== undefined) {
      this.db.setSetting("update_feed_url", feedUrl);
    }
    if (patch.channel !== undefined) {
      this.db.setSetting("update_channel", channel);
    }
    if (patch.autoCheckOnStart !== undefined) {
      this.db.setSetting("update_auto_check", autoCheckOnStart ? "true" : "false");
    }

    if (!autoCheckOnStart && this._startupTimer) {
      clearTimeout(this._startupTimer);
      this._startupTimer = null;
    }

    if (!invalidate) {
      return this.emit({
        feedUrl,
        channel,
        autoCheckOnStart,
        message: feedUrl
          ? "更新配置已保存"
          : "已清空自定义更新源地址",
      });
    }

    if (this._startupTimer) {
      clearTimeout(this._startupTimer);
      this._startupTimer = null;
    }

    this._clearOffer();
    this._checkTask = null;
    this._downloadTask = null;

    const generation = this.state.generation + 1;

    // Publish the new generation before touching the native updater.
    const saved = this.emit({
      ...resetOfferFields(),
      generation,
      feedUrl,
      channel,
      autoCheckOnStart,
      phase: "idle",
      checkedAt: null,
      message: feedUrl
        ? `已切换到${channel === "beta" ? "预发布" : "正式"}通道，正在重新检查更新`
        : "已清空自定义更新源地址",
    });

    if (!this._isCurrent(generation)) return saved;

    try {
      if (!this.initialized) {
        this.initialize();
      } else if (this.updater) {
        this._configureUpdater(this.updater, channel, feedUrl);
      } else if (this.state.isPackaged) {
        this.updater = this._loadUpdater();
      }
    } catch (error) {
      if (this._isCurrent(generation)) {
        this._disableAutoInstall();
        return this.emit({
          phase: "error",
          reason: "updater_configuration_failed",
          message: `更新通道配置失败：${messageOf(error)}`,
        });
      }

      return saved;
    }

    // setConfig remains synchronous. A subsequent renderer check joins the
    // in-flight task rather than starting a second native update operation.
    if (this._isCurrent(generation)) {
      this.checkForUpdates().catch(() => {});
    }

    return saved;
  }

  _publishDecision(generation, info, nativeAvailable = true) {
    if (!this._isCurrent(generation)) return this.state;

    const offeredVersion =
      info && typeof info.version === "string" ? info.version : null;

    let evaluation = evaluateUpdate({
      currentVersion: this.state.currentVersion,
      channel: this.state.channel,
      offeredVersion,
    });

    if (evaluation.eligible && !nativeAvailable) {
      evaluation = { eligible: false, reason: "native_not_available" };
    }

    if (!evaluation.eligible) {
      this._clearOffer();

      return this.emit({
        ...resetOfferFields(),
        phase: "not_available",
        offeredVersion,
        eligible: false,
        reason: evaluation.reason,
        checkedAt: now(),
        message: notAvailableMessage(this.state.currentVersion, evaluation.reason),
      });
    }

    this._offerGeneration = generation;
    this._downloadedGeneration = null;
    this._disableAutoInstall();

    return this.emit({
      ...resetOfferFields(),
      phase: "available",
      availableVersion: offeredVersion,
      offeredVersion,
      releaseNotes: normalizeNotes(info.releaseNotes),
      releaseDate: typeof info.releaseDate === "string" ? info.releaseDate : null,
      eligible: true,
      reason: evaluation.reason,
      checkedAt: now(),
      message: `发现新版本 v${offeredVersion}（当前 v${this.state.currentVersion}）`,
    });
  }

  _publishError(generation, reason, message) {
    if (!this._isCurrent(generation)) return this.state;

    this._clearOffer();

    return this.emit({
      ...resetOfferFields(),
      phase: "error",
      reason,
      checkedAt: now(),
      message,
    });
  }

  _hasEligibleOffer(generation, version = this.state.availableVersion) {
    if (
      !this._isCurrent(generation) ||
      this._offerGeneration !== generation ||
      !version ||
      version !== this.state.availableVersion ||
      this.state.eligible !== true
    ) {
      return false;
    }

    return evaluateUpdate({
      currentVersion: this.state.currentVersion,
      channel: this.state.channel,
      offeredVersion: version,
    }).eligible;
  }

  _hasCurrentDownload(generation, version = this.state.downloadedVersion) {
    return (
      this.state.phase === "downloaded" &&
      this._downloadedGeneration === generation &&
      this.state.downloadedVersion === version &&
      this._hasEligibleOffer(generation, version)
    );
  }

  _queueNative(updater, generation, operation) {
    // electron-updater is normally a singleton. Its events have no request ID.
    // Never overlap two operations on the same emitter, even across generations.
    // This prevents an old check/download from being interpreted as a new one.
    const previous = this._nativeQueues.get(updater) || Promise.resolve();

    const task = previous.catch(() => {}).then(async () => {
      if (!this._isCurrent(generation) || this.updater !== updater) {
        return this.state;
      }

      const token = { updater, generation };
      this._nativeOperation = token;

      const active = () =>
        this._nativeOperation === token &&
        this.updater === updater &&
        this._isCurrent(generation);

      const subscriptions = [];

      const listen = (event, callback) => {
        if (typeof updater.on !== "function") return;

        const handler = (...args) => {
          if (active()) callback(...args);
        };

        updater.on(event, handler);
        subscriptions.push([event, handler]);
      };

      try {
        return await operation(active, listen);
      } finally {
        if (this._nativeOperation === token) this._nativeOperation = null;

        for (const [event, handler] of subscriptions) {
          try {
            if (typeof updater.off === "function") {
              updater.off(event, handler);
            } else if (typeof updater.removeListener === "function") {
              updater.removeListener(event, handler);
            }
          } catch {}
        }
      }
    });

    const tail = task.then(() => undefined, () => undefined);
    this._nativeQueues.set(updater, tail);

    tail.then(() => {
      if (this._nativeQueues.get(updater) === tail) {
        this._nativeQueues.delete(updater);
      }
    });

    return task;
  }

  async _checkNative(generation, updater, feedUrl, channel) {
    return this._queueNative(updater, generation, async (active, listen) => {
      let availableInfo = null;
      let unavailableInfo = null;
      let reportedError = null;
      let reportedAvailability = null;

      listen("checking-for-update", () => {
        this.emit({
          phase: "checking",
          message: "正在连接更新服务器检查新版本…",
        });
      });

      listen("update-available", (info) => {
        availableInfo = info || {};
        reportedAvailability = true;
      });

      listen("update-not-available", (info) => {
        unavailableInfo = info || {};
        reportedAvailability = false;
      });

      listen("error", (error) => {
        reportedError = error || new Error("未知更新错误");
      });

      this._configureUpdater(updater, channel, feedUrl);

      if (!active()) return this.state;

      const result = await updater.checkForUpdates();

      if (!active()) return this.state;
      if (reportedError) throw reportedError;

      if (reportedAvailability === true) {
        return this._publishDecision(generation, availableInfo, true);
      }

      if (reportedAvailability === false) {
        return this._publishDecision(generation, unavailableInfo, false);
      }

      if (result && result.updateInfo) {
        return this._publishDecision(
          generation,
          result.updateInfo,
          result.isUpdateAvailable !== false
        );
      }

      if (result && typeof result.version === "string") {
        return this._publishDecision(generation, result, true);
      }

      // No current-generation offer was confirmed by the native updater.
      this._clearOffer();

      return this.emit({
        ...resetOfferFields(),
        phase: "not_available",
        reason: "native_not_available",
        checkedAt: now(),
        message: notAvailableMessage(
          this.state.currentVersion,
          "native_not_available"
        ),
      });
    });
  }

  async _checkManifest(generation, feedUrl, channel) {
    if (!this.network || typeof this.network.fetch !== "function") {
      throw new Error("网络服务尚未就绪");
    }

    const ymlUrl = `${feedUrl}/${channel}.yml`;
    const response = await this.network.fetch(ymlUrl, { timeoutMs: 12000 });

    if (!this._isCurrent(generation)) return this.state;

    if (!response || !response.ok) {
      return this._publishError(
        generation,
        "manifest_http_error",
        `拉取 ${channel}.yml 失败（HTTP ${response?.status ?? "unknown"}），请确认已上传打包产物`
      );
    }

    const text = await response.text();

    if (!this._isCurrent(generation)) return this.state;

    return this._publishDecision(
      generation,
      parseLatestYmlManifest(text),
      true
    );
  }

  checkForUpdates() {
    if (this.state.isPreview || this._disposed) {
      return Promise.resolve(this.state);
    }

    if (!this.initialized) this.initialize();

    const generation = this.state.generation;

    if (this._checkTask && this._checkTask.generation === generation) {
      return this._checkTask.promise;
    }

    if (
      this._downloadTask &&
      this._downloadTask.generation === generation
    ) {
      return Promise.resolve(this.state);
    }

    if (this._installTimer) return Promise.resolve(this.state);

    const checked = validateUpdateFeedUrl(this.state.feedUrl);

    if (!checked.ok) {
      return Promise.resolve(this._publishError(
        generation,
        "invalid_feed_url",
        checked.reason || "更新源地址无效"
      ));
    }

    if (!checked.normalized) {
      this._clearOffer();

      return Promise.resolve(this.emit({
        ...resetOfferFields(),
        phase: "idle",
        reason: "feed_not_configured",
        checkedAt: now(),
        message: "尚未配置更新源地址：请填入 latest.yml 或 beta.yml 所在目录",
      }));
    }

    if (this._startupTimer) {
      clearTimeout(this._startupTimer);
      this._startupTimer = null;
    }

    const channel = this.state.channel;
    const updater = this.updater;

    this._clearOffer();

    const descriptor = { generation, promise: null };

    const operation = Promise.resolve().then(async () => {
      if (!this._isCurrent(generation)) return this.state;

      try {
        if (this.state.isPackaged && updater) {
          return await this._checkNative(
            generation,
            updater,
            checked.normalized,
            channel
          );
        }

        return await this._checkManifest(
          generation,
          checked.normalized,
          channel
        );
      } catch (error) {
        return this._publishError(
          generation,
          "check_failed",
          `检查更新失败：${messageOf(error)}`
        );
      }
    });

    descriptor.promise = operation.finally(() => {
      if (this._checkTask === descriptor) this._checkTask = null;
    });

    this._checkTask = descriptor;

    this.emit({
      ...resetOfferFields(),
      phase: "checking",
      message: `正在检查${channel === "beta" ? "预发布" : "正式"}通道的新版本…`,
    });

    return descriptor.promise;
  }

  downloadUpdate() {
    if (this.state.isPreview || this._disposed) {
      return Promise.resolve(this.state);
    }

    const generation = this.state.generation;

    if (
      this._downloadTask &&
      this._downloadTask.generation === generation
    ) {
      return this._downloadTask.promise;
    }

    if (this._hasCurrentDownload(generation)) {
      return Promise.resolve(this.state);
    }

    if (!this.state.isPackaged || !this.updater) {
      return Promise.resolve(this.emit({
        phase: "error",
        message: "仅通过 Windows 安装包（Setup.exe）安装后的正式版支持应用内增量下载升级",
      }));
    }

    const version = this.state.availableVersion;

    if (
      this.state.phase !== "available" ||
      !this._hasEligibleOffer(generation, version)
    ) {
      return Promise.resolve(this.emit({
        message: "暂无本通道中可安全下载的更高版本，请先检查更新",
      }));
    }

    const updater = this.updater;

    this._disableAutoInstall(updater);
    this._downloadedGeneration = null;

    const descriptor = { generation, promise: null };

    const operation = this._queueNative(
      updater,
      generation,
      async (active, listen) => {
        let downloadedInfo = null;
        let reportedError = null;

        listen("download-progress", (progress = {}) => {
          if (!this._hasEligibleOffer(generation, version)) return;

          const percent = Math.min(100, Math.round(numericProgress(progress.percent)));

          this.emit({
            phase: "downloading",
            downloadPercent: percent,
            transferredBytes: numericProgress(progress.transferred),
            totalBytes: numericProgress(progress.total),
            bytesPerSecond: numericProgress(progress.bytesPerSecond),
            message: `正在下载升级包 ${percent}%`,
          });
        });

        listen("update-downloaded", (info) => {
          // The download event alone must never resurrect an old offer.
          if (
            info &&
            info.version === version &&
            this._hasEligibleOffer(generation, version)
          ) {
            downloadedInfo = info;
          }
        });

        listen("error", (error) => {
          reportedError = error || new Error("未知下载错误");
        });

        if (!active() || !this._hasEligibleOffer(generation, version)) {
          return this.state;
        }

        await updater.downloadUpdate();

        if (!active()) return this.state;
        if (reportedError) throw reportedError;

        if (
          !downloadedInfo ||
          downloadedInfo.version !== version ||
          !this._hasEligibleOffer(generation, version)
        ) {
          throw new Error("未收到本代次、同版本的下载完成确认，已禁止安装");
        }

        this._downloadedGeneration = generation;
        updater.autoInstallOnAppQuit = true;

        if (!active() || !this._hasEligibleOffer(generation, version)) {
          this._disableAutoInstall(updater);
          return this.state;
        }

        return this.emit({
          phase: "downloaded",
          availableVersion: version,
          offeredVersion: version,
          downloadedVersion: version,
          eligible: true,
          downloadPercent: 100,
          bytesPerSecond: 0,
          message: `新版本 v${version} 已下载完成，点击「立即重启并安装」即可生效`,
        });
      }
    ).catch((error) => {
      if (!this._isCurrent(generation)) return this.state;

      this._downloadedGeneration = null;
      this._disableAutoInstall(updater);

      return this.emit({
        phase: "error",
        downloadedVersion: null,
        reason: "download_failed",
        message: `下载升级包失败：${messageOf(error)}`,
      });
    });

    descriptor.promise = operation.finally(() => {
      if (this._downloadTask === descriptor) this._downloadTask = null;
    });

    this._downloadTask = descriptor;

    this.emit({
      phase: "downloading",
      downloadedVersion: null,
      downloadPercent: 0,
      transferredBytes: 0,
      totalBytes: 0,
      bytesPerSecond: 0,
      message: "开始下载升级包…",
    });

    return descriptor.promise;
  }

  quitAndInstall() {
    const generation = this.state.generation;
    const version = this.state.downloadedVersion;
    const updater = this.updater;

    if (
      this.state.isPreview ||
      !this.state.isPackaged ||
      !updater ||
      this._disposed ||
      !this._hasCurrentDownload(generation, version)
    ) {
      return {
        ok: false,
        message: "暂无本代次已下载完成且符合通道规则的升级包可供安装",
      };
    }

    if (this._installTimer) {
      return { ok: true, message: "正在退出并启动自动安装升级…" };
    }

    try {
      this.onBeforeQuitAndInstall?.();
    } catch (error) {
      return {
        ok: false,
        message: `安装前准备失败：${messageOf(error)}`,
      };
    }

    if (
      this.updater !== updater ||
      !this._hasCurrentDownload(generation, version)
    ) {
      return {
        ok: false,
        message: "更新通道或版本已改变，已取消本次安装",
      };
    }

    this._installTimer = setTimeout(() => {
      this._installTimer = null;

      if (
        this.updater !== updater ||
        !this._hasCurrentDownload(generation, version)
      ) {
        return;
      }

      try {
        updater.quitAndInstall(false, true);
      } catch (error) {
        if (this._isCurrent(generation)) {
          this._disableAutoInstall(updater);
          this.emit({
            phase: "error",
            reason: "install_failed",
            message: `启动安装失败：${messageOf(error)}`,
          });
        }
      }
    }, 300);

    return {
      ok: true,
      message: "正在退出并启动自动安装升级…",
    };
  }

  dispose() {
    if (this._disposed) return;

    this._disposed = true;

    if (this._startupTimer) clearTimeout(this._startupTimer);
    if (this._installTimer) clearTimeout(this._installTimer);

    this._startupTimer = null;
    this._installTimer = null;
    this._nativeOperation = null;
    this._checkTask = null;
    this._downloadTask = null;
    this._offerGeneration = null;
    this._downloadedGeneration = null;

    this._disableAutoInstall();
    this.listeners.clear();
  }
}

module.exports = {
  DEFAULT_UPDATE_FEED_URL,
  validateUpdateFeedUrl,
  parseSemver,
  compareSemver,
  defaultChannelForVersion,
  evaluateUpdate,
  parseLatestYmlManifest,
  tryLoadElectronUpdater,
  AutoUpdateService,
};
