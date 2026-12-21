import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const WIN_SHELL_META = /[&|<>^%!\r\n]/;

export function unwrapNpmCmdShim(cmdPath: string): { nodeBin: string; scriptPath: string } | null {
  try {
    const content = readFileSync(cmdPath, "utf8");
    const m = content.match(/"%dp0%\\([^"]+\.(?:c?m?js))"/i);
    if (!m) return null;
    const baseDir = dirname(cmdPath);
    const scriptPath = resolve(baseDir, m[1].replace(/\\/g, "/"));
    if (!existsSync(scriptPath)) return null;
    const siblingNode = resolve(baseDir, "node.exe");
    const nodeBin = existsSync(siblingNode) ? siblingNode : "node.exe";
    return { nodeBin, scriptPath };
  } catch {
    return null;
  }
}

export async function execCliBinarySafely(
  foundPath: string,
  args: string[],
  opts: { timeoutMs?: number; env: NodeJS.ProcessEnv }
): Promise<{ stdout: string; stderr: string }> {
  const timeout = opts.timeoutMs ?? 2200;
  const isWin = process.platform === "win32";

  if (isWin && /\.(cmd|bat)$/i.test(foundPath)) {
    const unwrapped = unwrapNpmCmdShim(foundPath);
    if (unwrapped) {
      return await execFileAsync(unwrapped.nodeBin, [unwrapped.scriptPath, ...args], {
        timeout,
        windowsHide: true,
        shell: false,
        env: opts.env,
      });
    }
    if (WIN_SHELL_META.test(foundPath) || args.some((a) => WIN_SHELL_META.test(a))) {
      throw new Error("Blocked unsafe characters in Windows batch execution path/args");
    }
    return await execFileAsync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", foundPath, ...args], {
      timeout,
      windowsHide: true,
      shell: false,
      env: opts.env,
    });
  }

  return await execFileAsync(foundPath, args, {
    timeout,
    windowsHide: true,
    shell: false,
    env: opts.env,
  });
}
