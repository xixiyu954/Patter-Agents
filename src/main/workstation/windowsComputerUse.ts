import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";

import type {
  ForegroundWindowInfo,
  GuiAction,
  GuiBounds,
  GuiPoint,
  GuiSafetyPolicy,
  HudOverlayState,
  UiaControlNode,
} from "./types";

export interface VisionCaptureProvider {
  /**
   * 生产接线时必须只捕获已校验的目标窗口。
   * 不允许把整个桌面无条件发送给远端模型。
   */
  captureScreenPngBase64: (
    target?: ForegroundWindowInfo,
    signal?: AbortSignal
  ) => Promise<{
    base64Png: string;
    width: number;
    height: number;
    scaleFactor: number;
  }>;

  planNextGuiAction: (params: {
    goal: string;
    foreground: ForegroundWindowInfo;
    uiaControls: UiaControlNode[];
    screenshotBase64?: string;
    history: string[];
    signal?: AbortSignal;
  }) => Promise<{
    done: boolean;
    mode: "uia" | "vision";
    reasoning: string;
    action?: GuiAction;
  }>;
}

export interface GuiAuditEntry {
  runId: string;
  mode: "uia" | "vision" | "safety_guard";
  processName: string;
  windowTitle: string;
  actionJson: string;
  outcome:
    | "ok"
    | "paused"
    | "blocked"
    | "emergency_stopped"
    | "error";
  detail?: string;
}

export interface GuiAuditLogger {
  /**
   * 必须在持久化成功后返回。
   * 同步 throw、Promise reject、显式 false 均视为失败。
   */
  logGuiEvent: (
    entry: GuiAuditEntry
  ) => unknown;
}

export interface GuiForegroundSnapshot {
  window: ForegroundWindowInfo;
  cursor: GuiPoint;
}

export type GuiPrimitiveInput =
  | {
      kind: "click";
      x: number;
      y: number;
      button: "left" | "right";
    }
  | {
      kind: "text";
      text: string;
    }
  | {
      kind: "keys";
      virtualKeys: number[];
    }
  | {
      kind: "scroll";
      delta: number;
    };

export interface GuiBackend {
  foreground: (
    signal?: AbortSignal
  ) => Promise<GuiForegroundSnapshot>;

  uia: (
    target: ForegroundWindowInfo,
    signal?: AbortSignal
  ) => Promise<UiaControlNode[]>;

  /**
   * 后端约定：
   * 真实输入前必须在后端内再次核对 expected。
   * 不得以坐标或标题作为唯一身份。
   */
  input: (
    input: GuiPrimitiveInput,
    expected: ForegroundWindowInfo,
    signal: AbortSignal
  ) => Promise<void>;
}

export interface KillSwitchGlobalShortcut {
  register(
    accelerator: string,
    callback: () => void
  ): boolean;

  unregister(accelerator: string): void;

  isRegistered(accelerator: string): boolean;
}

interface KillSwitchRegistration {
  owner: KillSwitchGlobalShortcut;
  accelerator: string;
}

export interface GuiGoalBindings {
  readonly targetProcess: string;
  readonly policyHash: string;
  readonly safetyEpoch: number;
}

export interface GuiGoalRequest {
  runId: string;
  goal: string;
  targetProcess: string;
  signal: AbortSignal;

  /**
   * 工具注册表审批准备阶段生成。
   * 引擎独立守卫测试可以省略。
   */
  expectedBindings?: GuiGoalBindings;
}

export interface GuiGoalResult {
  ok: boolean;
  summary: string;
}

export interface WindowsComputerUseDependencies {
  visionProvider?: VisionCaptureProvider;
  auditLogger: GuiAuditLogger;
  backend?: GuiBackend;
  onHudUpdate?: (state: HudOverlayState) => void;
  policy?: Partial<GuiSafetyPolicy>;
}

const BASE_SENSITIVE_PROCESSES = [
  "consent.exe",
  "credentialuibroker.exe",
  "logonui.exe",
  "lsass.exe",
  "winlogon.exe",
  "1password.exe",
  "bitwarden.exe",
  "keepass.exe",
  "keepassxc.exe",
  "dashlane.exe",
  "lastpass.exe",
];

const BASE_SENSITIVE_TITLES = [
  "密码",
  "支付",
  "网银",
  "银行",
  "验证码",
  "凭据",
  "用户帐户控制",
  "用户账户控制",
  "uac",
  "administrator",
  "password",
  "passcode",
  "checkout",
  "payment",
  "credential",
  "one-timecode",
];

export const DEFAULT_GUI_SAFETY_POLICY: GuiSafetyPolicy = {
  allowedProcesses: [],
  sensitiveProcesses: [...BASE_SENSITIVE_PROCESSES],
  sensitiveTitlePatterns: [...BASE_SENSITIVE_TITLES],
  enableTopLeftFailsafe: true,
  maxActionsPerRun: 25,
  stepDelayMs: 350,
};

Object.freeze(DEFAULT_GUI_SAFETY_POLICY.allowedProcesses);
Object.freeze(DEFAULT_GUI_SAFETY_POLICY.sensitiveProcesses);
Object.freeze(DEFAULT_GUI_SAFETY_POLICY.sensitiveTitlePatterns);
Object.freeze(DEFAULT_GUI_SAFETY_POLICY);

export const DEFAULT_GLOBAL_KILL_SWITCH_ACCELERATOR =
  "CommandOrControl+Alt+Shift+F8";

const MAX_UIA_NODES = 80;
const MAX_TEXT_LENGTH = 4096;
const MAX_SCREENSHOT_BASE64 = 12 * 1024 * 1024;

const PROCESS_PATTERN =
  /^[a-z0-9][a-z0-9_.-]{0,121}\.exe$/i;

function fail(code: string): never {
  throw new Error(code);
}

function normalizeProcess(value: string): string {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    !PROCESS_PATTERN.test(value) ||
    value.includes("..")
  ) {
    fail("GUI_INVALID_PROCESS_NAME");
  }

  return value.toLowerCase();
}

function normalizeTitle(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{Cf}]/gu, "");
}

function clampInteger(
  value: number,
  minimum: number,
  maximum: number
): number {
  if (!Number.isFinite(value)) {
    fail("GUI_INVALID_POLICY_NUMBER");
  }

  return Math.min(
    maximum,
    Math.max(minimum, Math.trunc(value))
  );
}

function normalizedPolicy(
  raw: GuiSafetyPolicy
): GuiSafetyPolicy {
  if (
    !Array.isArray(raw.allowedProcesses) ||
    !Array.isArray(raw.sensitiveProcesses) ||
    !Array.isArray(raw.sensitiveTitlePatterns) ||
    typeof raw.enableTopLeftFailsafe !== "boolean" ||
    raw.allowedProcesses.length > 128 ||
    raw.sensitiveProcesses.length > 256 ||
    raw.sensitiveTitlePatterns.length > 256
  ) {
    fail("GUI_INVALID_POLICY");
  }

  const sensitiveProcesses = [
    ...new Set([
      ...BASE_SENSITIVE_PROCESSES,
      ...raw.sensitiveProcesses.map(normalizeProcess),
    ]),
  ].sort();

  const sensitiveSet = new Set(sensitiveProcesses);

  const allowedProcesses = [
    ...new Set(raw.allowedProcesses.map(normalizeProcess)),
  ].sort();

  for (const item of allowedProcesses) {
    if (sensitiveSet.has(item)) {
      fail("GUI_SENSITIVE_PROCESS_FORBIDDEN");
    }
  }

  const patterns = raw.sensitiveTitlePatterns.map((item) => {
    if (
      typeof item !== "string" ||
      item.length > 128 ||
      normalizeTitle(item).length === 0
    ) {
      fail("GUI_INVALID_TITLE_PATTERN");
    }

    return normalizeTitle(item);
  });

  return {
    allowedProcesses,
    sensitiveProcesses,
    sensitiveTitlePatterns: [
      ...new Set([
        ...BASE_SENSITIVE_TITLES.map(normalizeTitle),
        ...patterns,
      ]),
    ].sort(),

    enableTopLeftFailsafe: raw.enableTopLeftFailsafe,
    maxActionsPerRun: clampInteger(
      raw.maxActionsPerRun,
      1,
      100
    ),
    stepDelayMs: clampInteger(raw.stepDelayMs, 50, 5000),
  };
}

function copyPolicy(policy: GuiSafetyPolicy): GuiSafetyPolicy {
  return {
    ...policy,
    allowedProcesses: [...policy.allowedProcesses],
    sensitiveProcesses: [...policy.sensitiveProcesses],
    sensitiveTitlePatterns: [...policy.sensitiveTitlePatterns],
  };
}

function isPoint(value: GuiPoint): boolean {
  return (
    !!value &&
    Number.isSafeInteger(value.x) &&
    Number.isSafeInteger(value.y) &&
    Math.abs(value.x) <= 1_000_000 &&
    Math.abs(value.y) <= 1_000_000
  );
}

function isBounds(value: GuiBounds): boolean {
  return (
    isPoint(value) &&
    Number.isSafeInteger(value.width) &&
    Number.isSafeInteger(value.height) &&
    value.width > 0 &&
    value.height > 0 &&
    value.width <= 1_000_000 &&
    value.height <= 1_000_000
  );
}

function contains(bounds: GuiBounds, point: GuiPoint): boolean {
  return (
    isBounds(bounds) &&
    isPoint(point) &&
    point.x >= bounds.x &&
    point.y >= bounds.y &&
    point.x < bounds.x + bounds.width &&
    point.y < bounds.y + bounds.height
  );
}

function identicalWindow(
  a: ForegroundWindowInfo,
  b: ForegroundWindowInfo
): boolean {
  return (
    a.processId === b.processId &&
    a.processName.toLowerCase() === b.processName.toLowerCase() &&
    a.windowHandle === b.windowHandle &&
    a.title === b.title &&
    a.bounds.x === b.bounds.x &&
    a.bounds.y === b.bounds.y &&
    a.bounds.width === b.bounds.width &&
    a.bounds.height === b.bounds.height
  );
}

function copyWindow(
  value: ForegroundWindowInfo
): ForegroundWindowInfo {
  return {
    ...value,
    bounds: { ...value.bounds },
  };
}

function actionText(value: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > MAX_TEXT_LENGTH ||
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    fail("GUI_INVALID_TEXT");
  }

  return value;
}

/**
 * 明确列出的键盘组合，不解释任意 SendKeys 表达式。
 * 不允许 Win、Alt+Tab、系统锁屏、任务管理器等组合。
 */
function hotkeyVirtualKeys(keys: string[]): number[] {
  if (
    !Array.isArray(keys) ||
    keys.length < 1 ||
    keys.length > 3 ||
    keys.some((k) => typeof k !== "string" || k.length > 16)
  ) {
    fail("GUI_INVALID_HOTKEY");
  }

  const chord = keys
    .map((k) => k.toLowerCase())
    .join("+");

  const allowed = new Map<string, number[]>([
    ["enter", [0x0d]],
    ["tab", [0x09]],
    ["escape", [0x1b]],
    ["backspace", [0x08]],
    ["delete", [0x2e]],
    ["up", [0x26]],
    ["down", [0x28]],
    ["left", [0x25]],
    ["right", [0x27]],
    ["home", [0x24]],
    ["end", [0x23]],
    ["shift+tab", [0x10, 0x09]],
    ["ctrl+a", [0x11, 0x41]],
    ["ctrl+c", [0x11, 0x43]],
    ["ctrl+v", [0x11, 0x56]],
    ["ctrl+x", [0x11, 0x58]],
    ["ctrl+z", [0x11, 0x5a]],
    ["ctrl+y", [0x11, 0x59]],
    ["ctrl+f", [0x11, 0x46]],
    ["ctrl+s", [0x11, 0x53]],
    ["ctrl+shift+z", [0x11, 0x10, 0x5a]],
  ]);

  const result = allowed.get(chord);

  if (!result) {
    fail("GUI_HOTKEY_NOT_ALLOWED");
  }

  return [...result];
}

function abortableDelay(
  milliseconds: number,
  signal: AbortSignal
): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new Error("GUI_CANCELLED"));
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;

      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);

      if (error) reject(error);
      else resolve();
    };

    const onAbort = (): void => {
      finish(new Error("GUI_CANCELLED"));
    };

    const timer = setTimeout(() => finish(), milliseconds);

    signal.addEventListener("abort", onAbort, { once: true });

    if (signal.aborted) onAbort();
  });
}

/**
 * 整个 PowerShell 程序为静态常量。
 * 外部数据只经 stdin 的 Base64(JSON) 数据通道进入。
 * 不把窗口标题、文本、快捷键、坐标插入 PowerShell 源码。
 */
const WINDOWS_BACKEND_PS = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

$encoded = [Console]::In.ReadToEnd()
$data = [Text.Encoding]::UTF8.GetString(
  [Convert]::FromBase64String($encoded)
) | ConvertFrom-Json

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class PatterNative {
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT {
    public int X;
    public int Y;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct MI {
    public int dx;
    public int dy;
    public uint mouseData;
    public uint flags;
    public uint time;
    public UIntPtr extra;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct KI {
    public ushort vk;
    public ushort scan;
    public uint flags;
    public uint time;
    public UIntPtr extra;
  }

  [StructLayout(LayoutKind.Explicit)]
  public struct UNION {
    [FieldOffset(0)] public MI mi;
    [FieldOffset(0)] public KI ki;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public UNION data;
  }

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  public static extern int GetWindowText(
    IntPtr h, StringBuilder text, int count
  );

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(
    IntPtr h, out uint pid
  );

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(
    IntPtr h, out RECT rect
  );

  [DllImport("user32.dll")]
  public static extern bool GetCursorPos(out POINT point);

  [DllImport("user32.dll")]
  public static extern bool SetCursorPos(int x, int y);

  [DllImport("user32.dll")]
  public static extern IntPtr WindowFromPoint(POINT point);

  [DllImport("user32.dll")]
  public static extern IntPtr GetAncestor(IntPtr h, uint flags);

  [DllImport("user32.dll", SetLastError=true)]
  static extern uint SendInput(
    uint count, INPUT[] inputs, int size
  );

  static INPUT Key(ushort vk, ushort scan, uint flags) {
    INPUT x = new INPUT();
    x.type = 1;
    x.data.ki.vk = vk;
    x.data.ki.scan = scan;
    x.data.ki.flags = flags;
    return x;
  }

  static INPUT Mouse(uint flags, uint data) {
    INPUT x = new INPUT();
    x.type = 0;
    x.data.mi.flags = flags;
    x.data.mi.mouseData = data;
    return x;
  }

  static void Send(INPUT[] items) {
    if (items.Length == 0 ||
        SendInput((uint)items.Length, items,
          Marshal.SizeOf(typeof(INPUT))) != (uint)items.Length) {
      throw new Exception("GUI_SENDINPUT_FAILED");
    }
  }

  public static void Text(string text) {
    List<INPUT> items = new List<INPUT>();

    foreach (char c in text) {
      items.Add(Key(0, (ushort)c, 4));
      items.Add(Key(0, (ushort)c, 6));
    }

    Send(items.ToArray());
  }

  public static void Keys(ushort[] keys) {
    List<INPUT> items = new List<INPUT>();

    foreach (ushort key in keys) {
      items.Add(Key(key, 0, 0));
    }

    for (int i = keys.Length - 1; i >= 0; i--) {
      items.Add(Key(keys[i], 0, 2));
    }

    Send(items.ToArray());
  }

  public static void Click(bool right) {
    Send(new INPUT[] {
      Mouse(right ? 8u : 2u, 0),
      Mouse(right ? 16u : 4u, 0)
    });
  }

  public static void Scroll(int delta) {
    Send(new INPUT[] {
      Mouse(0x0800u, unchecked((uint)delta))
    });
  }
}
'@

function Read-Foreground {
  $h = [PatterNative]::GetForegroundWindow()

  if ($h -eq [IntPtr]::Zero) {
    throw 'GUI_NO_FOREGROUND'
  }

  $procId = [uint32]0

  if ([PatterNative]::GetWindowThreadProcessId(
    $h, [ref]$procId
  ) -eq 0) {
    throw 'GUI_PID_FAILED'
  }

  $proc = Get-Process -Id $procId -ErrorAction Stop
  $sb = New-Object Text.StringBuilder 8192

  $length = [PatterNative]::GetWindowText($h, $sb, 8192)

  if ($length -ge 8191) {
    throw 'GUI_TITLE_TRUNCATED'
  }

  $rect = New-Object PatterNative+RECT
  $point = New-Object PatterNative+POINT

  if (-not [PatterNative]::GetWindowRect(
    $h, [ref]$rect
  )) {
    throw 'GUI_WINDOW_RECT_FAILED'
  }

  if (-not [PatterNative]::GetCursorPos(
    [ref]$point
  )) {
    throw 'GUI_CURSOR_FAILED'
  }

  return [PSCustomObject]@{
    window = [PSCustomObject]@{
      windowHandle = $h.ToInt64().ToString()
      processName = ($proc.ProcessName + '.exe')
      processId = [int64]$procId
      title = $sb.ToString()
      bounds = [PSCustomObject]@{
        x = $rect.Left
        y = $rect.Top
        width = ($rect.Right - $rect.Left)
        height = ($rect.Bottom - $rect.Top)
      }
    }
    cursor = [PSCustomObject]@{
      x = $point.X
      y = $point.Y
    }
  }
}

function Assert-Expected {
  $snapshot = Read-Foreground
  $a = $snapshot.window
  $b = $data.expected

  if (
    $a.windowHandle -cne [string]$b.windowHandle -or
    $a.processId -ne $b.processId -or
    $a.processName -ine $b.processName -or
    $a.title -cne $b.title -or
    $a.bounds.x -ne $b.bounds.x -or
    $a.bounds.y -ne $b.bounds.y -or
    $a.bounds.width -ne $b.bounds.width -or
    $a.bounds.height -ne $b.bounds.height
  ) {
    throw 'GUI_WINDOW_CHANGED'
  }

  if (
    $data.failsafe -and
    $snapshot.cursor.x -ge 0 -and
    $snapshot.cursor.y -ge 0 -and
    $snapshot.cursor.x -le 2 -and
    $snapshot.cursor.y -le 2
  ) {
    throw 'GUI_CORNER_FAILSAFE'
  }

  return $snapshot
}

function Assert-Hit([int]$x, [int]$y) {
  $point = New-Object PatterNative+POINT
  $point.X = $x
  $point.Y = $y

  $hit = [PatterNative]::WindowFromPoint($point)
  $root = [PatterNative]::GetAncestor($hit, 2)

  if (
    $hit -eq [IntPtr]::Zero -or
    $root.ToInt64().ToString() -cne
      [string]$data.expected.windowHandle
  ) {
    throw 'GUI_POINT_COVERED'
  }
}

switch ($data.op) {
  'foreground' {
    $result = Read-Foreground
    $result | ConvertTo-Json -Depth 6 -Compress
  }

  'uia' {
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes

    $null = Assert-Expected

    $handle = [IntPtr]([int64]$data.expected.windowHandle)

    $root = [System.Windows.Automation.AutomationElement]::FromHandle(
      $handle
    )

    if ($null -eq $root) {
      throw 'GUI_UIA_ROOT_FAILED'
    }

    $condition = [System.Windows.Automation.Condition]::TrueCondition

    $nodes = $root.FindAll(
      [System.Windows.Automation.TreeScope]::Descendants,
      $condition
    )

    $items = New-Object System.Collections.Generic.List[object]
    $limit = [Math]::Min($nodes.Count, 80)

    for ($i = 0; $i -lt $limit; $i++) {
      $node = $nodes.Item($i)
      $current = $node.Current

      if ($current.IsPassword -or $current.IsOffscreen) {
        continue
      }

      $b = $current.BoundingRectangle

      if (
        $b.IsEmpty -or
        $b.Width -le 0 -or
        $b.Height -le 0
      ) {
        continue
      }

      $items.Add([PSCustomObject]@{
        name = $current.Name
        automationId = $current.AutomationId
        controlType = $current.ControlType.ProgrammaticName
        className = $current.ClassName
        isEnabled = $current.IsEnabled
        isPassword = $false
        bounds = [PSCustomObject]@{
          x = [int]$b.X
          y = [int]$b.Y
          width = [int]$b.Width
          height = [int]$b.Height
        }
      })
    }

    $null = Assert-Expected

    ConvertTo-Json -InputObject @($items.ToArray()) -Depth 6 -Compress
  }

  'input' {
    $a = $data.input
    $snapshot = Assert-Expected

    switch ($a.kind) {
      'click' {
        Assert-Hit ([int]$a.x) ([int]$a.y)

        if (-not [PatterNative]::SetCursorPos(
          [int]$a.x, [int]$a.y
        )) {
          throw 'GUI_CURSOR_MOVE_FAILED'
        }

        $snapshot = Assert-Expected

        if (
          $snapshot.cursor.x -ne $a.x -or
          $snapshot.cursor.y -ne $a.y
        ) {
          throw 'GUI_CURSOR_MOVED'
        }

        Assert-Hit ([int]$a.x) ([int]$a.y)
        [PatterNative]::Click($a.button -eq 'right')
      }

      'text' {
        $null = Assert-Expected
        [PatterNative]::Text([string]$a.text)
      }

      'keys' {
        $null = Assert-Expected
        [PatterNative]::Keys([uint16[]]$a.virtualKeys)
      }

      'scroll' {
        Assert-Hit (
          [int]$snapshot.cursor.x
        ) (
          [int]$snapshot.cursor.y
        )

        $null = Assert-Expected
        [PatterNative]::Scroll([int]$a.delta)
      }

      default {
        throw 'GUI_UNKNOWN_INPUT'
      }
    }

    [Console]::Out.Write('true')
  }

  default {
    throw 'GUI_UNKNOWN_OPERATION'
  }
}
`;
async function runNativePowerShell(
  payload: object,
  signal?: AbortSignal
): Promise<unknown> {
  if (process.platform !== "win32") {
    fail("GUI_WINDOWS_ONLY");
  }

  if (signal?.aborted) {
    fail("GUI_CANCELLED");
  }

  const systemRoot = process.env.SystemRoot;

  if (!systemRoot || !/^[a-z]:\\/i.test(systemRoot)) {
    fail("GUI_SYSTEM_ROOT_UNAVAILABLE");
  }

  const executable = join(
    systemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe"
  );

  const encodedScript = Buffer.from(
    WINDOWS_BACKEND_PS,
    "utf16le"
  ).toString("base64");

  const encodedPayload = Buffer.from(
    JSON.stringify(payload),
    "utf8"
  ).toString("base64");

  return new Promise<unknown>((resolve, reject) => {
    const child = spawn(
      executable,
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        encodedScript,
      ],
      {
        windowsHide: true,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
      }
    );

    const output: Buffer[] = [];
    let size = 0;
    let failure: Error | undefined;

    const terminate = (code: string): void => {
      failure ??= new Error(code);

      try {
        child.kill();
      } catch {
        // 等待 close；不假定进程已经退出。
      }
    };

    const onAbort = (): void => terminate("GUI_CANCELLED");

    const timer = setTimeout(
      () => terminate("GUI_BACKEND_TIMEOUT"),
      12_000
    );

    signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", () => {
      failure ??= new Error("GUI_BACKEND_SPAWN_FAILED");
    });

    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;

      if (size > 2 * 1024 * 1024) {
        terminate("GUI_BACKEND_OUTPUT_LIMIT");
        return;
      }

      output.push(chunk);
    });

    // 不把原始 PowerShell 错误、窗口标题、命令参数透传到审计。
    child.stderr.resume();

    child.stdin.on("error", () => {
      terminate("GUI_BACKEND_STDIN_FAILED");
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);

      if (failure) {
        reject(failure);
        return;
      }

      if (code !== 0) {
        reject(new Error("GUI_BACKEND_GUARD_FAILED"));
        return;
      }

      try {
        const text = Buffer.concat(output)
          .toString("utf8")
          .replace(/^\uFEFF/u, "")
          .trim();

        resolve(JSON.parse(text) as unknown);
      } catch {
        reject(new Error("GUI_BACKEND_INVALID_RESPONSE"));
      }
    });

    if (signal?.aborted) {
      onAbort();
      child.stdin.end();
      return;
    }

    child.stdin.end(encodedPayload, "ascii");
  });
}

export class WindowsPowerShellBackend implements GuiBackend {
  constructor(
    private readonly failsafeEnabled: () => boolean =
      () => true
  ) {}

  async foreground(
    signal?: AbortSignal
  ): Promise<GuiForegroundSnapshot> {
    return await runNativePowerShell(
      { op: "foreground" },
      signal
    ) as GuiForegroundSnapshot;
  }

  async uia(
    target: ForegroundWindowInfo,
    signal?: AbortSignal
  ): Promise<UiaControlNode[]> {
    if (!target.windowHandle) {
      fail("GUI_WINDOW_HANDLE_REQUIRED");
    }

    const value = await runNativePowerShell(
      {
        op: "uia",
        expected: target,
        failsafe: this.failsafeEnabled(),
      },
      signal
    );

    if (!Array.isArray(value)) {
      fail("GUI_UIA_INVALID_RESPONSE");
    }

    return value as UiaControlNode[];
  }

  async input(
    input: GuiPrimitiveInput,
    expected: ForegroundWindowInfo,
    signal: AbortSignal
  ): Promise<void> {
    if (!expected.windowHandle) {
      fail("GUI_WINDOW_HANDLE_REQUIRED");
    }

    if (signal.aborted) {
      fail("GUI_CANCELLED");
    }

    const result = await runNativePowerShell(
      {
        op: "input",
        input,
        expected,
        failsafe: this.failsafeEnabled(),
      },
      signal
    );

    if (result !== true) {
      fail("GUI_INPUT_NOT_CONFIRMED");
    }
  }
}

interface ActiveGuiTask {
  runId: string;
  controller: AbortController;
  epoch: number;
}

/**
 * 进程范围互斥，不能通过构造第二个引擎绕过。
 */
let processGuiOwner: ActiveGuiTask | null = null;

export class WindowsComputerUseEngine {
  private policy: GuiSafetyPolicy;
  private readonly backend: GuiBackend;

  private active: ActiveGuiTask | null = null;

  private emergencyStopFlag = false;
  private pausedFlag = false;

  private safetyEpoch = 1;

  private killSwitchRegistration:
    KillSwitchRegistration | null = null;

  private killSwitchReady = false;

  constructor(
    private readonly deps: WindowsComputerUseDependencies
  ) {
    this.policy = normalizedPolicy({
      ...copyPolicy(DEFAULT_GUI_SAFETY_POLICY),
      ...deps.policy,
    });

    this.backend =
      deps.backend ??
      new WindowsPowerShellBackend(
        () => this.policy.enableTopLeftFailsafe
      );
  }

  get hasVisionProvider(): boolean {
    const provider = this.deps.visionProvider;

    return (
      !!provider &&
      typeof provider.captureScreenPngBase64 === "function" &&
      typeof provider.planNextGuiAction === "function"
    );
  }

  get isEmergencyStopped(): boolean {
    return this.emergencyStopFlag;
  }

  get isPaused(): boolean {
    return this.pausedFlag;
  }

  get activeRunId(): string | null {
    return this.active?.runId ?? null;
  }

  getPolicy(): GuiSafetyPolicy {
    return copyPolicy(this.policy);
  }

  updatePolicy(patch: Partial<GuiSafetyPolicy>): void {
    const next = normalizedPolicy({
      ...this.getPolicy(),
      ...patch,
    });

    if (
      JSON.stringify(next) === JSON.stringify(this.policy)
    ) {
      return;
    }

    this.policy = next;
    this.invalidateInFlight();
  }

  getPolicyHash(): string {
    return createHash("sha256")
      .update(JSON.stringify(this.policy), "utf8")
      .digest("hex");
  }

  private invalidateInFlight(): void {
    this.safetyEpoch += 1;
    this.active?.controller.abort();
  }

  private hud(state: HudOverlayState): void {
    try {
      this.deps.onHudUpdate?.(state);
    } catch {
      // HUD 失败不能改变安全状态。
    }
  }

  registerGlobalKillSwitch(
    owner: KillSwitchGlobalShortcut,
    accelerator = DEFAULT_GLOBAL_KILL_SWITCH_ACCELERATOR
  ): boolean {
    const normalized =
      typeof accelerator === "string"
        ? accelerator.trim()
        : "";

    if (
      !normalized ||
      !owner ||
      typeof owner.register !== "function" ||
      typeof owner.unregister !== "function" ||
      typeof owner.isRegistered !== "function"
    ) {
      this.disableKillSwitchProtection();
      return false;
    }

    const old = this.killSwitchRegistration;

    if (
      old?.owner === owner &&
      old.accelerator === normalized &&
      this.isGlobalKillSwitchRegistered
    ) {
      return true;
    }

    if (!this.unregisterGlobalKillSwitch()) {
      return false;
    }

    try {
      const registration: KillSwitchRegistration = {
        owner,
        accelerator: normalized,
      };

      const success = owner.register(normalized, () => {
        if (
          this.killSwitchRegistration !== registration ||
          !this.killSwitchReady
        ) {
          return;
        }

        this.triggerEmergencyStop("已触发全局急停");
      });

      if (success !== true) {
        this.killSwitchReady = false;
        return false;
      }

      this.killSwitchRegistration = registration;
      this.killSwitchReady = true;
      this.invalidateInFlight();

      if (!this.isGlobalKillSwitchRegistered) {
        this.unregisterGlobalKillSwitch();
        return false;
      }

      // 绝不在注册时清除急停或暂停锁存。
      return true;
    } catch {
      this.disableKillSwitchProtection();
      return false;
    }
  }

  get isGlobalKillSwitchRegistered(): boolean {
    const registration = this.killSwitchRegistration;

    if (!registration || !this.killSwitchReady) {
      return false;
    }

    try {
      if (
        registration.owner.isRegistered(
          registration.accelerator
        ) === true
      ) {
        return true;
      }
    } catch {
      // 检测失败与已丢失保护等价。
    }

    this.disableKillSwitchProtection();
    return false;
  }

  private disableKillSwitchProtection(): void {
    const wasReady = this.killSwitchReady;

    this.killSwitchReady = false;

    if (wasReady) {
      this.invalidateInFlight();
    }

    if (this.active && !this.emergencyStopFlag) {
      this.triggerEmergencyStop("全局急停保护已失效");
    }
  }

  unregisterGlobalKillSwitch(): boolean {
    const registration = this.killSwitchRegistration;

    this.disableKillSwitchProtection();

    if (!registration) {
      return true;
    }

    try {
      registration.owner.unregister(
        registration.accelerator
      );

      if (
        registration.owner.isRegistered(
          registration.accelerator
        )
      ) {
        return false;
      }

      this.killSwitchRegistration = null;
      return true;
    } catch {
      // 保留所有权记录供 dispose 重试。
      return false;
    }
  }

  triggerEmergencyStop(
    reason = "桌面操控已紧急停止"
  ): void {
    this.emergencyStopFlag = true;
    this.invalidateInFlight();

    this.hud({
      visible: true,
      runId: this.activeRunId,
      status: "emergency_stopped",
      mode: "safety_guard",
      stepLabel: "已紧急熔断",
      stepIndex: 0,
      totalSteps: 0,
      message: reason,
    });
  }

  /**
   * 只能由显式本地安全中心操作调用。
   * 不得由模型、工作流、IM、自动重连调用。
   */
  resetEmergencyStop(): void {
    if (!this.isGlobalKillSwitchRegistered) {
      fail("GUI_KILL_SWITCH_UNAVAILABLE");
    }

    this.invalidateInFlight();
    this.emergencyStopFlag = false;

    // 不清除独立的保护性暂停。
  }

  setPaused(paused: boolean): void {
    if (typeof paused !== "boolean") {
      fail("GUI_INVALID_PAUSE_STATE");
    }

    if (this.pausedFlag === paused) return;

    this.pausedFlag = paused;
    this.invalidateInFlight();
  }

  assertGuiAutomationAllowed(): void {
    if (!this.isGlobalKillSwitchRegistered) {
      fail("GUI_KILL_SWITCH_UNAVAILABLE");
    }

    if (this.emergencyStopFlag) {
      fail("GUI_EMERGENCY_STOP_LATCHED");
    }

    if (this.pausedFlag) {
      fail("GUI_PAUSED");
    }
  }

  prepareGoal(targetProcess: string): GuiGoalBindings {
    this.assertGuiAutomationAllowed();

    if (!this.hasVisionProvider) {
      fail("GUI_VISION_NOT_WIRED");
    }

    const target = normalizeProcess(targetProcess);

    if (
      this.policy.sensitiveProcesses.includes(target) ||
      !this.policy.allowedProcesses.includes(target)
    ) {
      fail("GUI_TARGET_NOT_ALLOWED");
    }

    return Object.freeze({
      targetProcess: target,
      policyHash: this.getPolicyHash(),
      safetyEpoch: this.safetyEpoch,
    });
  }

  async inspectForegroundAndCursor(
    signal?: AbortSignal
  ): Promise<GuiForegroundSnapshot> {
    const snapshot = await this.backend.foreground(signal);

    if (
      !snapshot ||
      !snapshot.window ||
      !isPoint(snapshot.cursor) ||
      typeof snapshot.window.processName !== "string" ||
      typeof snapshot.window.title !== "string" ||
      snapshot.window.title.length > 8192 ||
      !Number.isSafeInteger(snapshot.window.processId) ||
      snapshot.window.processId <= 0 ||
      !isBounds(snapshot.window.bounds)
    ) {
      fail("GUI_FOREGROUND_INVALID");
    }

    return {
      window: copyWindow(snapshot.window),
      cursor: { ...snapshot.cursor },
    };
  }

  async inspectUiaControls(
    target?: ForegroundWindowInfo,
    signal?: AbortSignal
  ): Promise<UiaControlNode[]> {
    const window =
      target ??
      (await this.inspectForegroundAndCursor(signal)).window;

    const nodes = await this.backend.uia(
      copyWindow(window),
      signal
    );

    if (!Array.isArray(nodes)) {
      fail("GUI_UIA_INVALID_RESPONSE");
    }

    const result: UiaControlNode[] = [];

    for (const node of nodes.slice(0, MAX_UIA_NODES)) {
      if (
        !node ||
        typeof node.isEnabled !== "boolean" ||
        typeof node.name !== "string" ||
        typeof node.automationId !== "string" ||
        typeof node.controlType !== "string" ||
        typeof node.className !== "string" ||
        !isBounds(node.bounds)
      ) {
        fail("GUI_UIA_INVALID_NODE");
      }

      if (node.isPassword) continue;

      result.push({
        ...node,
        name: node.name.slice(0, 256),
        automationId: node.automationId.slice(0, 256),
        controlType: node.controlType.slice(0, 128),
        className: node.className.slice(0, 128),
        bounds: { ...node.bounds },
      });
    }

    return result;
  }

  validateWindowSafety(
    window: ForegroundWindowInfo,
    expectedProcess?: string
  ): { safe: boolean; reason?: string } {
    let processName: string;

    try {
      processName = normalizeProcess(window.processName);
    } catch {
      return {
        safe: false,
        reason: "GUI_INVALID_PROCESS_NAME",
      };
    }

    if (
      this.policy.sensitiveProcesses.includes(processName)
    ) {
      return {
        safe: false,
        reason: "GUI_SENSITIVE_PROCESS",
      };
    }

    const title = normalizeTitle(window.title);

    if (
      this.policy.sensitiveTitlePatterns.some(
        (pattern) => title.includes(pattern)
      )
    ) {
      return {
        safe: false,
        reason: "GUI_SENSITIVE_TITLE",
      };
    }

    if (
      expectedProcess &&
      processName !== expectedProcess.toLowerCase()
    ) {
      return {
        safe: false,
        reason: "GUI_UNEXPECTED_PROCESS",
      };
    }

    if (
      !this.policy.allowedProcesses.includes(processName)
    ) {
      return {
        safe: false,
        reason: "GUI_PROCESS_NOT_ALLOWED",
      };
    }

    return { safe: true };
  }

  private async audit(
    task: ActiveGuiTask,
    mode: GuiAuditEntry["mode"],
    outcome: GuiAuditEntry["outcome"],
    processName: string,
    phase: string,
    actionKind: string,
    detail?: string
  ): Promise<void> {
    let result: unknown;

    try {
      result = await this.deps.auditLogger.logGuiEvent({
        runId: task.runId,
        mode,
        outcome,
        processName,
        // 不持久化窗口标题、键入内容、截图或模型推理。
        windowTitle: "",
        actionJson: JSON.stringify({
          phase,
          kind: actionKind,
        }),
        detail,
      });
    } catch {
      fail("GUI_AUDIT_FAILED");
    }

    if (result === false) {
      fail("GUI_AUDIT_FAILED");
    }
  }

  private assertLive(task: ActiveGuiTask): void {
    this.assertGuiAutomationAllowed();

    if (
      task !== this.active ||
      task !== processGuiOwner ||
      task.controller.signal.aborted ||
      task.epoch !== this.safetyEpoch
    ) {
      fail("GUI_CANCELLED");
    }
  }

  private async guardedForeground(
    task: ActiveGuiTask,
    expectedProcess: string,
    previous?: ForegroundWindowInfo
  ): Promise<GuiForegroundSnapshot> {
    this.assertLive(task);

    const snapshot =
      await this.inspectForegroundAndCursor(
        task.controller.signal
      );

    this.assertLive(task);

    const point = snapshot.cursor;

    if (
      this.policy.enableTopLeftFailsafe &&
      point.x >= 0 &&
      point.y >= 0 &&
      point.x <= 2 &&
      point.y <= 2
    ) {
      this.triggerEmergencyStop("触发左上角安全熔断");
      fail("GUI_CORNER_FAILSAFE");
    }

    const safety = this.validateWindowSafety(
      snapshot.window,
      expectedProcess
    );

    if (!safety.safe) {
      fail(safety.reason ?? "GUI_WINDOW_BLOCKED");
    }

    if (
      previous &&
      !identicalWindow(snapshot.window, previous)
    ) {
      fail("GUI_WINDOW_CHANGED");
    }

    return snapshot;
  }

  private async primitive(
    task: ActiveGuiTask,
    expectedProcess: string,
    expectedWindow: ForegroundWindowInfo,
    mode: "uia" | "vision",
    input: GuiPrimitiveInput
  ): Promise<void> {
    this.assertLive(task);

    if (
      input.kind === "click" &&
      !contains(expectedWindow.bounds, input)
    ) {
      fail("GUI_COORDINATE_OUT_OF_BOUNDS");
    }

    const beforeAudit = await this.guardedForeground(
      task,
      expectedProcess,
      expectedWindow
    );

    if (
      input.kind === "scroll" &&
      !contains(expectedWindow.bounds, beforeAudit.cursor)
    ) {
      fail("GUI_SCROLL_OUTSIDE_WINDOW");
    }

    /*
     * 此处的 ok 表示 guard 通过并已持久化，
     * 不是输入已执行。phase 区分前置记录与结果记录。
     */
    await this.audit(
      task,
      mode,
      "ok",
      expectedProcess,
      "input_authorized",
      input.kind
    );

    // 审计也可能是异步的，审计之后再复查窗口。
    const immediatelyBeforeInput =
      await this.guardedForeground(
        task,
        expectedProcess,
        expectedWindow
      );

    if (
      input.kind === "scroll" &&
      !contains(
        expectedWindow.bounds,
        immediatelyBeforeInput.cursor
      )
    ) {
      fail("GUI_SCROLL_OUTSIDE_WINDOW");
    }

    this.assertLive(task);

    await this.backend.input(
      input,
      copyWindow(expectedWindow),
      task.controller.signal
    );

    this.assertLive(task);

    await this.audit(
      task,
      mode,
      "ok",
      expectedProcess,
      "input_completed",
      input.kind
    );
  }

  private async performAction(
    task: ActiveGuiTask,
    target: string,
    window: ForegroundWindowInfo,
    controls: UiaControlNode[],
    mode: "uia" | "vision",
    action: GuiAction
  ): Promise<void> {
    this.assertLive(task);

    const send = (input: GuiPrimitiveInput): Promise<void> =>
      this.primitive(
        task,
        target,
        window,
        mode,
        input
      );

    switch (action.type) {
      case "wait_ms": {
        if (!Number.isFinite(action.ms)) {
          fail("GUI_INVALID_WAIT");
        }

        await abortableDelay(
          clampInteger(action.ms, 50, 10_000),
          task.controller.signal
        );

        this.assertLive(task);
        return;
      }

      case "mouse_click": {
        const button = action.button ?? "left";

        if (
          button !== "left" &&
          button !== "right" &&
          button !== "double"
        ) {
          fail("GUI_INVALID_BUTTON");
        }

        if (
          !Number.isFinite(action.x) ||
          !Number.isFinite(action.y)
        ) {
          fail("GUI_INVALID_COORDINATE");
        }

        const point = {
          kind: "click" as const,
          x: Math.round(action.x),
          y: Math.round(action.y),
          button: button === "right"
            ? "right" as const
            : "left" as const,
        };

        await send(point);

        if (button === "double") {
          await send({ ...point });
        }

        return;
      }

      case "type_text": {
        const text = actionText(action.text);

        if (
          action.submitEnter !== undefined &&
          typeof action.submitEnter !== "boolean"
        ) {
          fail("GUI_INVALID_SUBMIT_ENTER");
        }

        await send({ kind: "text", text });

        if (action.submitEnter) {
          await send({
            kind: "keys",
            virtualKeys: [0x0d],
          });
        }

        return;
      }

      case "hotkey":
        await send({
          kind: "keys",
          virtualKeys: hotkeyVirtualKeys(action.keys),
        });
        return;

      case "scroll": {
        if (
          !Number.isFinite(action.deltaY) ||
          Math.abs(action.deltaY) > 1200 ||
          Math.round(action.deltaY) === 0
        ) {
          fail("GUI_INVALID_SCROLL");
        }

        await send({
          kind: "scroll",
          delta: Math.round(action.deltaY),
        });

        return;
      }

      case "uia_invoke":
      case "uia_set_value": {
        if (
          (!action.automationId && !action.name) ||
          (
            action.automationId !== undefined &&
            typeof action.automationId !== "string"
          ) ||
          (
            action.name !== undefined &&
            typeof action.name !== "string"
          )
        ) {
          fail("GUI_UIA_SELECTOR_REQUIRED");
        }

        const matches = controls.filter((node) =>
          node.isEnabled &&
          !node.isPassword &&
          (
            !action.automationId ||
            node.automationId === action.automationId
          ) &&
          (
            !action.name ||
            node.name === action.name
          )
        );

        if (matches.length !== 1) {
          fail("GUI_UIA_TARGET_NOT_UNIQUE");
        }

        const node = matches[0];

        const value =
          action.type === "uia_set_value"
            ? actionText(action.value)
            : undefined;

        await send({
          kind: "click",
          x: node.bounds.x +
            Math.floor(node.bounds.width / 2),
          y: node.bounds.y +
            Math.floor(node.bounds.height / 2),
          button: "left",
        });

        if (value !== undefined) {
          // 点击可能导致焦点、窗口、进程发生变化。
          // 绝不复用点击前的安全检查。
          await send({
            kind: "text",
            text: value,
          });
        }

        return;
      }

      default:
        fail("GUI_UNKNOWN_ACTION");
    }
  }

  async executeGoal(
    params: GuiGoalRequest
  ): Promise<GuiGoalResult> {
    if (processGuiOwner !== null || this.active !== null) {
      return {
        ok: false,
        summary: "GUI_BUSY",
      };
    }

    if (
      !params ||
      typeof params.runId !== "string" ||
      params.runId.length === 0 ||
      typeof params.goal !== "string" ||
      params.goal.trim().length === 0 ||
      params.goal.length > 8192 ||
      !params.signal
    ) {
      fail("GUI_INVALID_REQUEST");
    }

    if (params.signal.aborted) {
      return { ok: false, summary: "GUI_CANCELLED" };
    }

    this.assertGuiAutomationAllowed();

    const bindings = this.prepareGoal(params.targetProcess);

    if (
      params.expectedBindings &&
      (
        params.expectedBindings.targetProcess !==
          bindings.targetProcess ||
        params.expectedBindings.policyHash !==
          bindings.policyHash ||
        params.expectedBindings.safetyEpoch !==
          bindings.safetyEpoch
      )
    ) {
      fail("GUI_APPROVAL_STALE");
    }

    const provider = this.deps.visionProvider;

    if (!provider) {
      fail("GUI_VISION_NOT_WIRED");
    }

    const task: ActiveGuiTask = {
      runId: params.runId,
      controller: new AbortController(),
      epoch: this.safetyEpoch,
    };

    this.active = task;
    processGuiOwner = task;

    const onAbort = (): void => {
      task.controller.abort();
    };

    params.signal.addEventListener("abort", onAbort, {
      once: true,
    });

    if (params.signal.aborted) onAbort();

    const history: string[] = [];
    let step = 0;

    try {
      for (
        step = 1;
        step <= this.policy.maxActionsPerRun;
        step += 1
      ) {
        this.assertLive(task);

        const snapshot = await this.guardedForeground(
          task,
          bindings.targetProcess
        );

        const window = snapshot.window;
        const signal = task.controller.signal;

        this.assertLive(task);

        let controls: UiaControlNode[];

        try {
          controls = await this.inspectUiaControls(
            window,
            signal
          );
        } catch {
          fail("GUI_UIA_INSPECTION_FAILED");
        }

        this.assertLive(task);

        await this.guardedForeground(
          task,
          bindings.targetProcess,
          window
        );

        let screenshotBase64: string | undefined;

        if (controls.length < 4) {
          this.assertLive(task);

          const capture =
            await provider.captureScreenPngBase64(
              copyWindow(window),
              signal
            );

          this.assertLive(task);

          if (
            !capture ||
            typeof capture.base64Png !== "string" ||
            !capture.base64Png ||
            capture.base64Png.length >
              MAX_SCREENSHOT_BASE64 ||
            !Number.isFinite(capture.width) ||
            !Number.isFinite(capture.height) ||
            !Number.isFinite(capture.scaleFactor) ||
            capture.width <= 0 ||
            capture.height <= 0 ||
            capture.scaleFactor <= 0
          ) {
            fail("GUI_CAPTURE_INVALID");
          }

          screenshotBase64 = capture.base64Png;

          await this.guardedForeground(
            task,
            bindings.targetProcess,
            window
          );
        }

        this.assertLive(task);

        const plan = await provider.planNextGuiAction({
          goal: params.goal,
          foreground: copyWindow(window),
          uiaControls: controls.map((node) => ({
            ...node,
            bounds: { ...node.bounds },
          })),
          screenshotBase64,
          history: [...history],
          signal,
        });

        this.assertLive(task);

        if (
          !plan ||
          typeof plan.done !== "boolean" ||
          (plan.mode !== "uia" && plan.mode !== "vision")
        ) {
          fail("GUI_INVALID_PLAN");
        }

        await this.guardedForeground(
          task,
          bindings.targetProcess,
          window
        );

        this.assertLive(task);

        if (plan.done) {
          this.hud({
            visible: true,
            runId: task.runId,
            status: "completed",
            mode: plan.mode,
            targetApp: bindings.targetProcess,
            stepLabel: "操控完成",
            stepIndex: step,
            totalSteps: step,
            message: "桌面操控已完成",
          });

          return {
            ok: true,
            summary: "桌面操控已完成",
          };
        }

        if (!plan.action) {
          fail("GUI_ACTION_REQUIRED");
        }

        this.hud({
          visible: true,
          runId: task.runId,
          status: "running",
          mode: plan.mode,
          targetApp: bindings.targetProcess,
          stepLabel: `第 ${step} 步`,
          stepIndex: step,
          totalSteps: this.policy.maxActionsPerRun,
          message: "正在执行已授权的桌面操作",
        });

        this.assertLive(task);

        await this.performAction(
          task,
          bindings.targetProcess,
          window,
          controls,
          plan.mode,
          plan.action
        );

        this.assertLive(task);

        history.push(
          `step=${step};mode=${plan.mode};action=${plan.action.type}`
        );

        if (step < this.policy.maxActionsPerRun) {
          await abortableDelay(
            this.policy.stepDelayMs,
            signal
          );
        }
      }

      return {
        ok: false,
        summary: "GUI_ACTION_LIMIT_REACHED",
      };
    } catch (error) {
      const raw =
        error instanceof Error ? error.message : "";

      const code = /^GUI_[A-Z0-9_]+$/.test(raw)
        ? raw
        : "GUI_OPERATION_FAILED";

      const stopped =
        this.emergencyStopFlag ||
        code === "GUI_CORNER_FAILSAFE" ||
        code === "GUI_KILL_SWITCH_UNAVAILABLE" ||
        code === "GUI_EMERGENCY_STOP_LATCHED";

      const cancelled =
        !stopped &&
        !this.pausedFlag &&
        (
          params.signal.aborted ||
          code === "GUI_CANCELLED" ||
          task.controller.signal.aborted
        );

      if (!stopped && !cancelled) {
        this.setPaused(true);
      }

      const outcome: GuiAuditEntry["outcome"] =
        stopped
          ? "emergency_stopped"
          : cancelled
            ? "blocked"
            : "paused";

      try {
        await this.audit(
          task,
          "safety_guard",
          outcome,
          bindings.targetProcess,
          "guard_stopped",
          "none",
          code
        );
      } catch {
        // 主路径已经停止；不能因为记录失败继续执行。
      }

      this.hud({
        visible: true,
        runId: task.runId,
        status: stopped
          ? "emergency_stopped"
          : cancelled
            ? "cancelled"
            : "paused",
        mode: "safety_guard",
        stepLabel: stopped
          ? "已紧急停止"
          : cancelled
            ? "已取消"
            : "已保护性暂停",
        stepIndex: step,
        totalSteps: this.policy.maxActionsPerRun,
        message: code,
      });

      return {
        ok: false,
        summary: stopped
          ? "GUI_EMERGENCY_STOPPED"
          : cancelled
            ? "GUI_CANCELLED"
            : code,
      };
    } finally {
      params.signal.removeEventListener("abort", onAbort);

      if (processGuiOwner === task) {
        processGuiOwner = null;
      }

      if (this.active === task) {
        this.active = null;
      }
    }
  }

  dispose(): boolean {
    this.invalidateInFlight();
    return this.unregisterGlobalKillSwitch();
  }
}
