"use strict";

const SENSITIVE_CHANNELS = new Set([
  "patter:datadir:migrate",
  "patter:datadir:open",
  "patter:datadir:choose",
  "patter:datadir:preflight",

  "patter:ui-settings:set",

  "patter:decompose:commit",
  "patter:decompose:preview",

  "patter:archive:restore",
  "patter:archive:run-auto",

  "patter:quota:pref:set",
  "patter:quota:assembly:apply",

  "patter:agent:quick-config",

  "patter:update:setConfig",
  "patter:update:download",
  "patter:update:quitAndInstall",
]);

function isSensitiveChannel(channel) {
  return typeof channel === "string" && SENSITIVE_CHANNELS.has(channel);
}

function untrusted(channel) {
  const error = new Error(
    `拒绝敏感 IPC 请求（${String(channel)}）：发送方不是受信任的主窗口主页面`
  );
  error.code = "IPC_SENDER_UNTRUSTED";
  return error;
}

function assertTrustedSender(event, deps, channel) {
  try {
    if (
      !event ||
      !deps ||
      typeof deps.getMainWindow !== "function" ||
      typeof deps.isAllowedUrl !== "function"
    ) {
      throw untrusted(channel);
    }

    // 在调用时获取主窗口，不能缓存注册 IPC 时尚未创建的窗口或旧窗口。
    const mainWindow = deps.getMainWindow();

    if (
      !mainWindow ||
      typeof mainWindow.isDestroyed !== "function" ||
      mainWindow.isDestroyed()
    ) {
      throw untrusted(channel);
    }

    const contents = mainWindow.webContents;
    const sender = event.sender;
    const frame = event.senderFrame;

    if (
      !contents ||
      !sender ||
      sender !== contents ||
      !frame ||
      frame !== sender.mainFrame ||
      (typeof contents.isDestroyed === "function" && contents.isDestroyed()) ||
      typeof frame.url !== "string" ||
      !frame.url ||
      deps.isAllowedUrl(frame.url) !== true
    ) {
      throw untrusted(channel);
    }

    return true;
  } catch {
    // Electron 已销毁的 WebContents/WebFrameMain getter 也可能直接抛错。
    throw untrusted(channel);
  }
}

function wrapSensitiveHandler(channel, handler, deps) {
  if (!isSensitiveChannel(channel)) return handler;

  return async function trustedSensitiveHandler(event, ...args) {
    assertTrustedSender(event, deps, channel);
    return handler.call(this, event, ...args);
  };
}

module.exports = {
  SENSITIVE_CHANNELS,
  isSensitiveChannel,
  assertTrustedSender,
  wrapSensitiveHandler,
};
