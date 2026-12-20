import { BrowserWindow, screen } from "electron";
import { join } from "node:path";

export interface SavedWindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  isMaximized?: boolean;
}

const DEFAULT_BOUNDS: SavedWindowBounds = { width: 1400, height: 880, isMaximized: false };

function sanitizeWindowBounds(raw: SavedWindowBounds | null): SavedWindowBounds {
  if (!raw || typeof raw.width !== "number" || typeof raw.height !== "number") {
    return DEFAULT_BOUNDS;
  }
  const width = Math.max(1024, Math.min(raw.width, 3840));
  const height = Math.max(660, Math.min(raw.height, 2160));
  if (typeof raw.x !== "number" || typeof raw.y !== "number") {
    return { width, height, isMaximized: Boolean(raw.isMaximized) };
  }
  const displays = screen.getAllDisplays();
  const visible = displays.some(({ workArea }) => {
    return (
      raw.x! + 120 > workArea.x &&
      raw.x! < workArea.x + workArea.width - 120 &&
      raw.y! + 80 > workArea.y &&
      raw.y! < workArea.y + workArea.height - 80
    );
  });
  return visible
    ? { x: raw.x, y: raw.y, width, height, isMaximized: Boolean(raw.isMaximized) }
    : { width, height, isMaximized: Boolean(raw.isMaximized) };
}

export function createInstantMainWindow(opts: {
  theme: "light" | "dark" | "paper";
  iconPath?: string;
  preloadPath: string;
  rendererEntry: string;
  loadSavedBounds: () => SavedWindowBounds | null;
  saveBounds: (b: SavedWindowBounds) => void;
  onWindowShown: (win: BrowserWindow) => void;
}): BrowserWindow {
  const isDark = opts.theme === "dark";
  const isPaper = opts.theme === "paper";
  const bounds = sanitizeWindowBounds(opts.loadSavedBounds());

  const win = new BrowserWindow({
    ...bounds,
    minWidth: 1024,
    minHeight: 660,
    show: false,
    title: "Patter · 淅语",
    icon: opts.iconPath,
    backgroundColor: isDark ? "#0E191B" : isPaper ? "#F6F1E7" : "#F5F8F7",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: isDark ? "#0B1517" : isPaper ? "#EFE8DB" : "#EDF3F1",
      symbolColor: isDark ? "#BDCECB" : isPaper ? "#514C42" : "#405551",
      height: 40,
    },
    webPreferences: {
      preload: opts.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const persistBounds = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const normalBounds = win.getNormalBounds();
      opts.saveBounds({
        x: normalBounds.x,
        y: normalBounds.y,
        width: normalBounds.width,
        height: normalBounds.height,
        isMaximized: win.isMaximized(),
      });
    }, 350);
  };
  win.on("resize", persistBounds);
  win.on("move", persistBounds);
  win.on("maximize", persistBounds);
  win.on("unmaximize", persistBounds);

  win.once("ready-to-show", () => {
    if (bounds.isMaximized) win.maximize();
    win.show();
    opts.onWindowShown(win);
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void win.loadFile(opts.rendererEntry || join(__dirname, "../renderer/index.html"));
  }
  return win;
}

export function scheduleDeferredServices(tasks: {
  startGatewayIfEnabled: () => Promise<void>;
  initTrayAndShortcuts: () => void;
  scanSkills: () => Promise<void>;
  initAutoUpdater: () => void;
  runDbMaintenanceIfDue: () => void;
}): void {
  setTimeout(() => {
    tasks.initTrayAndShortcuts();
    void tasks.startGatewayIfEnabled().catch(() => void 0);
  }, 120);
  setTimeout(() => {
    void tasks.scanSkills().catch(() => void 0);
  }, 600);
  setTimeout(() => tasks.initAutoUpdater(), 5_000);
  setTimeout(() => tasks.runDbMaintenanceIfDue(), 8_000);
}

export type BootstrapSliceName =
  | "sites"
  | "analytics"
  | "skills"
  | "external-agents"
  | "board"
  | "memories";

export function buildBootstrapShell(db: any, gatewayServer: any) {
  return {
    theme: db.getTheme(),
    layoutPrefs: db.v2.getLayoutPreferences(),
    schemaVersion: db.getSchemaVersion(),
    onboarding: {
      completed: db.getSetting("onboarding_completed", "false") === "true",
      completedAt: db.getSetting("onboarding_completed_at", "") || null,
    },
    conversations: db.listConversations({ limit: 30 }),
    roles: db.listRoles(),
    gateway: gatewayServer.getStatus(),
    pendingApprovals: db.v2.listApprovals({ status: "pending", limit: 20 }),
  };
}

export async function buildBootstrapSlice(
  slice: BootstrapSliceName,
  deps: {
    db: any;
    skillRegistry: any;
    connectorRegistry: any;
    externalAgentManager: any;
    projectMemoryService: any;
    routeOfferService: any;
  }
) {
  const { db } = deps;
  switch (slice) {
    case "sites":
      return {
        sites: db.listSites(),
        groups: db.listGroups(),
        apiKeys: db.listApiKeys(),
        accountProfiles: db.v5.listAccounts(),
        routeOffers: deps.routeOfferService.listOffers(),
      };
    case "analytics": {
      const sites = db.listSites();
      const lots = db.listPurchaseLots();
      const keys = db.listApiKeys();
      const subscriptions = db.v3.listSubscriptions();
      return {
        usageToday: db.getUsageTodaySummary(),
        recentUsage: db.listRecentUsage(30),
        usageAnalytics: db.v5.getUsageAnalytics({ sites, lots, keys, subscriptions }),
      };
    }
    case "skills":
      return {
        skills: deps.skillRegistry.listIndex(),
        skillBindings: deps.skillRegistry.listBindings(),
      };
    case "external-agents": {
      const [connectors, externalAgents] = await Promise.all([
        deps.connectorRegistry.listAll().catch(() => []),
        deps.externalAgentManager.list(false).catch(() => []),
      ]);
      return { connectors, externalAgents };
    }
    case "board":
      return { boardTasks: db.v5.listTasks() };
    case "memories":
      return { memories: deps.projectMemoryService.list() };
  }
}
