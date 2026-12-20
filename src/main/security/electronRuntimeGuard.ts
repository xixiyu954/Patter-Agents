import {
  BrowserWindow,
  ipcMain,
  shell,
  type IpcMainInvokeEvent,
  type Session,
} from "electron";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Integration adaptations (stage 1+2, xhigh pre-review R06):
 * - file:// entry check is an exact normalized-path comparison, not the
 *   pack's substring `includes("renderer/index.html")` test.
 * - permission denial is opt-in per call site: setPermissionRequestHandler
 *   acts on the whole Session, not just one window.
 * - the third-party login popup reuses the site's existing session
 *   partition (persist:site-<siteId>) so OAuth cookies are shared with the
 *   login window instead of a fresh persist:site-oauth-<hostname> jar.
 * - exact-origin equality is separated from transport-protocol policy so
 *   existing http:// relay panels keep working.
 */

export function isExactSameOrigin(currentUrl: string, targetBaseUrl: string): boolean {
  try {
    const cur = new URL(currentUrl);
    const tgt = new URL(targetBaseUrl);
    const isLocalHttp =
      cur.protocol === "http:" &&
      (cur.hostname === "127.0.0.1" || cur.hostname === "localhost");
    if (cur.protocol !== "https:" && !isLocalHttp) return false;
    return cur.origin === tgt.origin;
  } catch {
    return false;
  }
}

/** Pure origin equality with no protocol policy (http panels included). */
export function isSameOriginExact(currentUrl: string, targetBaseUrl: string): boolean {
  try {
    const cur = new URL(currentUrl);
    const tgt = new URL(targetBaseUrl);
    if (cur.protocol !== "https:" && cur.protocol !== "http:") return false;
    return cur.origin === tgt.origin;
  } catch {
    return false;
  }
}

function normalizeFsPath(p: string): string {
  const resolved = resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/**
 * True only when `url` is exactly the renderer entry file (normalized path
 * equality) or, for a dev-server entry, exactly same-origin http(s).
 */
export function isAllowedMainEntryUrl(url: string, allowedEntry: string): boolean {
  if (!url || !allowedEntry) return false;
  if (/^https?:\/\//i.test(allowedEntry)) {
    return isExactSameOrigin(url, allowedEntry);
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "file:") return false;
    return normalizeFsPath(fileURLToPath(parsed)) === normalizeFsPath(allowedEntry);
  } catch {
    return false;
  }
}

export function hardenMainWindow(
  win: BrowserWindow,
  allowedEntryOriginOrFile: string,
  opts: { denyPermissions?: boolean } = {}
): void {
  win.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedMainEntryUrl(url, allowedEntryOriginOrFile)) {
      event.preventDefault();
    }
  });
  win.webContents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });
  if (opts.denyPermissions) {
    win.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => {
      callback(false);
    });
  }
}

export function hardenThirdPartyLoginWindow(
  win: BrowserWindow,
  siteSession: Session,
  targetBaseUrl: string,
  opts: { partition?: string; denyPermissions?: boolean } = {}
): void {
  if (opts.denyPermissions) {
    siteSession.setPermissionRequestHandler((_wc, _permission, callback) => {
      callback(false);
    });
  }

  win.webContents.on("will-navigate", (event, url) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return {
          action: "allow",
          overrideBrowserWindowOptions: {
            width: 900,
            height: 700,
            autoHideMenuBar: true,
            webPreferences: {
              // Reuse the login window's own partition so the OAuth popup
              // shares cookies/session state with it.
              partition:
                opts.partition ??
                `persist:site-oauth-${new URL(targetBaseUrl).hostname}`,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
    } catch {
      // ignore invalid URL
    }
    return { action: "deny" };
  });
}

export function createSecureIpcRegistrar(
  getMainWindow: () => BrowserWindow | null,
  isAllowedMainUrl: (url: string) => boolean
) {
  return function registerSecureIpc<TArgs extends unknown[], TResult>(
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: TArgs) => TResult | Promise<TResult>
  ): void {
    ipcMain.handle(channel, (event, ...args) => {
      // Resolve the window at call time: registerIpc() runs before
      // createWindow(), and the window can be destroyed/recreated.
      const mainWin = getMainWindow();
      if (!mainWin || mainWin.isDestroyed()) {
        throw new Error(`IPC rejected (${channel}): main window unavailable`);
      }
      if (
        event.sender !== mainWin.webContents ||
        event.senderFrame !== mainWin.webContents.mainFrame ||
        !isAllowedMainUrl(event.senderFrame?.url || "")
      ) {
        throw new Error(`IPC rejected (${channel}): untrusted sender frame`);
      }
      return handler(event, ...(args as TArgs));
    });
  };
}

export async function openExternalUrlSafely(
  rawUrl: string,
  opts: { blockIdn?: boolean } = {}
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { ok: false, reason: "仅允许打开 http/https 外部网页链接" };
    }
    if (opts.blockIdn && parsed.hostname.includes("xn--")) {
      return { ok: false, reason: `检测到国际编码域名（${parsed.hostname}），请核实后手动访问` };
    }
    await shell.openExternal(parsed.toString());
    return { ok: true };
  } catch {
    return { ok: false, reason: "链接地址格式无效" };
  }
}
