'use strict'
// Only interact with the picker belonging to this test's portable child.
// No global keystrokes, no inspection of unrelated windows or files.
const {execFile}=require('node:child_process')
const {promisify}=require('node:util')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const driver=String.raw`
$ErrorActionPreference="Stop"
$ProgressPreference="SilentlyContinue"
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
# This picker can expose both the Edit and Button as UIA Pane without Value/Invoke.
# Restrict the native search to threads in this isolated Electron process.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class WorkspacePicker {
    delegate bool Visitor(IntPtr hwnd, IntPtr data);
    const string User = "user32.dll";
    const int WM_SETTEXT = 12, WM_GETTEXT = 13, BM_CLICK = 0xf5;
    const int FileNameField = 1152, AcceptButton = 1;
    [DllImport(User)] static extern bool EnumThreadWindows(int thread, Visitor visit, IntPtr data);
    [DllImport(User)] static extern bool EnumChildWindows(IntPtr parent, Visitor visit, IntPtr data);
    [DllImport(User)] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int pid);
    [DllImport(User)] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport(User)] static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport(User)] static extern bool IsChild(IntPtr parent, IntPtr hwnd);
    [DllImport(User)] static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport(User, CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int length);
    [DllImport(User, CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder title, int length);
    [DllImport(User, CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr wparam, string text);
    [DllImport(User, CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr wparam, StringBuilder buffer);
    [DllImport(User)] static extern bool PostMessage(IntPtr hwnd, int message, IntPtr wparam, IntPtr lparam);

    static bool Matches(IntPtr hwnd, int pid, string kind) {
        int owner;
        if (hwnd == IntPtr.Zero || GetWindowThreadProcessId(hwnd, out owner) == 0 || owner != pid ||
            !IsWindowVisible(hwnd) || !IsWindowEnabled(hwnd)) return false;
        var cls = new StringBuilder(64);
        return GetClassName(hwnd, cls, cls.Capacity) > 0 && cls.ToString() == kind;
    }
    static bool IsPicker(IntPtr hwnd, int pid) {
        var title = new StringBuilder(128);
        return Matches(hwnd, pid, "#32770") && GetWindowText(hwnd, title, title.Capacity) > 0 &&
            title.ToString() == "选择工作区项目文件夹 — Patter 淅语";
    }
    static bool IsControl(IntPtr parent, IntPtr hwnd, int pid, int id, string kind) {
        return Matches(hwnd, pid, kind) && IsChild(parent, hwnd) && GetDlgCtrlID(hwnd) == id;
    }
    public static string TryChoose(int pid, string folder) {
        IntPtr dialog = IntPtr.Zero, edit = IntPtr.Zero, ok = IntPtr.Zero;
        int dialogs = 0, fields = 0, buttons = 0;
        using (var process = Process.GetProcessById(pid)) {
            foreach (ProcessThread thread in process.Threads) {
                EnumThreadWindows(thread.Id, delegate(IntPtr window, IntPtr ignored) {
                    if (IsPicker(window, pid)) { dialog = window; dialogs++; }
                    return true;
                }, IntPtr.Zero);
            }
        }
        if (dialogs != 1) return "Expected one workspace picker, found " + dialogs;
        EnumChildWindows(dialog, delegate(IntPtr window, IntPtr ignored) {
            if (IsControl(dialog, window, pid, FileNameField, "Edit")) { edit = window; fields++; }
            if (IsControl(dialog, window, pid, AcceptButton, "Button")) { ok = window; buttons++; }
            return true;
        }, IntPtr.Zero);
        if (fields != 1 || buttons != 1) return "Expected Edit 1152 and Button 1, found " + fields + " and " + buttons;
        if (!IsPicker(dialog, pid) || !IsControl(dialog, edit, pid, FileNameField, "Edit")) return "Picker changed";
        if (SendMessage(edit, WM_SETTEXT, IntPtr.Zero, folder) == IntPtr.Zero) return "Path entry rejected";
        var value = new StringBuilder(folder.Length + 2);
        SendMessage(edit, WM_GETTEXT, (IntPtr)value.Capacity, value);
        if (!String.Equals(value.ToString(), folder, StringComparison.Ordinal)) return "Path confirmation mismatch";
        if (!IsPicker(dialog, pid) || !IsControl(dialog, ok, pid, AcceptButton, "Button")) return "OK button changed";
        return PostMessage(ok, BM_CLICK, IntPtr.Zero, IntPtr.Zero) ? "Picker accepted" : "Button click failed";
    }
}
'@
$limit=[DateTime]::UtcNow.AddSeconds(14)
do {
  $why=[WorkspacePicker]::TryChoose([int]$env:PT_CHILD, $env:PT_TEST_PATH)
  if($why -eq 'Picker accepted'){Write-Output $why; exit 0}
  Start-Sleep -Milliseconds 130
} while ([DateTime]::UtcNow -lt $limit)
Write-Output ("Picker unavailable "+$why);exit 1`
module.exports=async(app,page,locator,target)=>{
 assert.equal(path.resolve(target),target)
 assert.equal(path.basename(target),'WindowLab')
 assert.ok(fs.lstatSync(target).isDirectory())
 // The portable launcher PID differs from the Electron process owning the dialog.
 const pid=await app.evaluate(()=>process.pid)
 const accepted=promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(driver,'utf16le').toString('base64')],{windowsHide:true,timeout:23000,env:{...process.env,PT_CHILD:String(pid),PT_TEST_PATH:target}})
 const [result]=await Promise.all([accepted,locator.click({timeout:25000})])
 assert.match(result.stdout,/Picker accepted/)
 // A posted click alone does not prove the shell returned the requested path.
 await page.waitForFunction(folder=>document.querySelector('#folder, [data-testid=br-folder]')?.title===folder,target,{timeout:12000})
 assert.equal(await locator.getAttribute('title'),target)
}
