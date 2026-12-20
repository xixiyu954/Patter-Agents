import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

export type HudStatus =
  | "idle"
  | "running"
  | "awaiting_approval"
  | "paused"
  | "completed"
  | "failed"
  | "aborted"
  | "emergency_stopped";

export type HudMode =
  | "agent"
  | "workflow"
  | "script"
  | "gui";

export interface HudState {
  visible: boolean;
  runId: string | null;
  status: HudStatus;
  mode: HudMode;
  stepLabel: string;
  stepIndex: number;
  totalSteps: number;
  message: string;
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface HudContents {
  getURL(): string;

  send(channel: string, state: HudState): void;

  setWindowOpenHandler(
    callback: () => { action: "deny" }
  ): void;

  on(
    event: "will-navigate",
    callback: (
      event: { preventDefault(): void },
      url: string
    ) => void
  ): unknown;
}

interface HudWindow {
  webContents: HudContents;

  isDestroyed(): boolean;
  isVisible(): boolean;

  showInactive(): void;
  hide(): void;
  destroy(): void;

  getBounds(): Rect;
  setBounds(bounds: Rect): void;

  setAlwaysOnTop(
    enabled: boolean,
    level: "screen-saver"
  ): void;

  loadFile(file: string): Promise<void>;

  on(event: "closed", callback: () => void): unknown;
}

interface HudScreen {
  getPrimaryDisplay(): { workArea: Rect };

  getDisplayMatching?(
    bounds: Rect
  ): { workArea: Rect };

  on(
    event: string,
    listener: () => void
  ): unknown;

  removeListener(
    event: string,
    listener: () => void
  ): unknown;
}

export interface HudOverlayOptions {
  BrowserWindow: new (
    options: Record<string, unknown>
  ) => HudWindow;

  screen: HudScreen;

  preloadPath: string;
  htmlPath: string;

  stateChannel?: string;
  onError?: (code: string) => void;
}

const STATUSES = new Set<string>([
  "idle",
  "running",
  "awaiting_approval",
  "paused",
  "completed",
  "failed",
  "aborted",
  "emergency_stopped",
]);

const MODES = new Set<string>([
  "agent",
  "workflow",
  "script",
  "gui",
]);

const SCREEN_EVENTS = [
  "display-added",
  "display-removed",
  "display-metrics-changed",
];

function initialState(): HudState {
  return {
    visible: false,
    runId: null,
    status: "idle",
    mode: "workflow",
    stepLabel: "",
    stepIndex: 0,
    totalSteps: 0,
    message: "",
  };
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string"
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .slice(0, max)
    : "";
}

function boundedNumber(
  value: unknown,
  max: number
): number {
  return (
    typeof value === "number" &&
    Number.isFinite(value)
  )
    ? Math.max(0, Math.min(max, Math.trunc(value)))
    : 0;
}

export function sanitizeHudState(
  input: Partial<HudState> | null | undefined
): HudState {
  const state = input ?? {};
  const total = boundedNumber(state.totalSteps, 100_000);

  return {
    visible: state.visible === true,

    runId:
      typeof state.runId === "string" &&
      /^[A-Za-z0-9_.:-]{1,128}$/.test(state.runId)
        ? state.runId
        : null,

    status:
      typeof state.status === "string" &&
      STATUSES.has(state.status)
        ? state.status
        : "idle",

    mode:
      typeof state.mode === "string" &&
      MODES.has(state.mode)
        ? state.mode
        : "workflow",

    stepLabel: cleanText(state.stepLabel, 100),
    stepIndex: boundedNumber(state.stepIndex, total),
    totalSteps: total,
    message: cleanText(state.message, 240),
  };
}

export function clampHudBounds(
  workArea: Rect,
  previous?: Rect
): Rect {
  const width = Math.max(
    1,
    Math.min(420, Math.floor(workArea.width))
  );

  const height = Math.max(
    1,
    Math.min(104, Math.floor(workArea.height))
  );

  const minX = Math.floor(workArea.x);
  const minY = Math.floor(workArea.y);

  const maxX = Math.max(
    minX,
    Math.floor(workArea.x + workArea.width - width)
  );

  const maxY = Math.max(
    minY,
    Math.floor(workArea.y + workArea.height - height)
  );

  const wantedX = previous?.x ?? maxX - 20;
  const wantedY = previous?.y ?? minY + 20;

  return {
    width,
    height,

    x: Math.max(
      minX,
      Math.min(maxX, Math.round(wantedX))
    ),

    y: Math.max(
      minY,
      Math.min(maxY, Math.round(wantedY))
    ),
  };
}

export class HudOverlayManager {
  private window: HudWindow | null = null;
  private state = initialState();

  private loaded = false;
  private disposed = false;
  private listening = false;

  private generation = 0;

  constructor(private readonly options: HudOverlayOptions) {
    if (
      !isAbsolute(options.htmlPath) ||
      !isAbsolute(options.preloadPath)
    ) {
      throw new Error("HUD_ABSOLUTE_PATH_REQUIRED");
    }
  }

  getWindow(): HudWindow | null {
    return this.window && !this.window.isDestroyed()
      ? this.window
      : null;
  }

  getState(): HudState {
    return { ...this.state };
  }

  private report(code: string): void {
    try {
      this.options.onError?.(code);
    } catch {
      // 禁止诊断回调影响窗口生命周期。
    }
  }

  private readonly reposition = (): void => {
    const win = this.getWindow();

    if (!win) return;

    try {
      const previous = win.getBounds();

      const display =
        this.options.screen.getDisplayMatching?.(previous) ??
        this.options.screen.getPrimaryDisplay();

      win.setBounds(
        clampHudBounds(display.workArea, previous)
      );
    } catch {
      this.report("HUD_REPOSITION_FAILED");
    }
  };

  private listen(): void {
    if (this.listening) return;

    for (const event of SCREEN_EVENTS) {
      this.options.screen.on(event, this.reposition);
    }

    this.listening = true;
  }

  private unlisten(): void {
    if (!this.listening) return;

    for (const event of SCREEN_EVENTS) {
      this.options.screen.removeListener(
        event,
        this.reposition
      );
    }

    this.listening = false;
  }

  private render(): void {
    const win = this.getWindow();

    if (!win || !this.loaded || this.disposed) return;

    if (
      win.webContents.getURL() !==
      pathToFileURL(this.options.htmlPath).href
    ) {
      if (win.isVisible()) win.hide();

      this.report("HUD_UNTRUSTED_DOCUMENT");
      return;
    }

    try {
      win.webContents.send(
        this.options.stateChannel ?? "workstation:hud-state",
        this.getState()
      );

      if (this.state.visible) {
        if (!win.isVisible()) win.showInactive();
      } else if (win.isVisible()) {
        win.hide();
      }
    } catch {
      this.report("HUD_SEND_FAILED");
    }
  }

  private ensureWindow(): HudWindow {
    if (this.disposed) {
      throw new Error("HUD_DISPOSED");
    }

    const existing = this.getWindow();

    if (existing) return existing;

    const display = this.options.screen.getPrimaryDisplay();

    const bounds = clampHudBounds(display.workArea);

    const win = new this.options.BrowserWindow({
      ...bounds,

      frame: false,
      transparent: false,
      backgroundColor: "#18231f",

      resizable: false,
      movable: true,
      fullscreenable: false,
      maximizable: false,
      minimizable: false,

      alwaysOnTop: true,
      focusable: false,
      skipTaskbar: true,

      show: false,

      webPreferences: {
        preload: this.options.preloadPath,

        contextIsolation: true,
        sandbox: true,

        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,

        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,

        devTools: false,
      },
    });

    this.window = win;
    this.loaded = false;

    const generation = ++this.generation;

    win.on("closed", () => {
      if (this.window !== win) return;

      ++this.generation;

      this.window = null;
      this.loaded = false;
      this.state = initialState();

      this.unlisten();
    });

    try {
      win.setAlwaysOnTop(true, "screen-saver");

      win.webContents.setWindowOpenHandler(() => ({
        action: "deny",
      }));

      win.webContents.on("will-navigate", (event) => {
        event.preventDefault();
      });

      this.listen();

      void win.loadFile(this.options.htmlPath)
        .then(() => {
          if (
            this.disposed ||
            generation !== this.generation ||
            this.window !== win ||
            win.isDestroyed()
          ) {
            return;
          }

          this.loaded = true;
          this.render();
        })
        .catch(() => {
          if (
            generation !== this.generation ||
            this.window !== win
          ) {
            return;
          }

          this.report("HUD_LOAD_FAILED");

          if (!win.isDestroyed()) win.destroy();
        });
    } catch (error) {
      if (!win.isDestroyed()) win.destroy();

      throw error;
    }

    return win;
  }

  updateState(next: Partial<HudState>): void {
    if (this.disposed) return;

    this.state = sanitizeHudState(next);

    if (!this.state.visible && !this.getWindow()) {
      return;
    }

    if (this.state.visible) {
      this.ensureWindow();
    }

    this.render();
  }

  dispose(): void {
    if (this.disposed) return;

    this.disposed = true;
    ++this.generation;

    this.unlisten();

    const win = this.window;

    this.window = null;
    this.loaded = false;
    this.state = initialState();

    if (win && !win.isDestroyed()) {
      win.destroy();
    }
  }
}
