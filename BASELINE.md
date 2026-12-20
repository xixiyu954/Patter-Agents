# Patter · 淅语 v5.0.0 基线冻结（Phase 0 / P0-1）

从官方安装包 `Patter-5.0.0-Setup-x64.exe` 的解包产物重建的可构建基线项目。
原始源码不存在；本目录是后续 v5.5 升级的唯一代码基线。`installer/` 下的原始解包文件未做任何修改。

- 重建日期：2026-12-20（Asia/Shanghai）
- 输入：`../installer/asar-extracted/`（app.asar 解包）、`../installer/app/`（安装目录解包）、`../installer/nsis/`（NSIS 解包）
- 拆分工具：`tools/reconstruct-from-installer.js`（可复现重跑）；验证工具：`tools/verify-baseline.js`

## 1. 冻结的身份值（升级时不得擅自变更）

| 项 | 值 | 证据来源 |
|---|---|---|
| package name / version | `patter` / `5.0.0` | asar 内 package.json |
| productName | `Patter 淅语` | exe 文件名、NSIS DisplayName、窗口标题 |
| appId（AUMI） | `com.patter.desktop` | NSIS 脚本字符串表：`WinShell.dll SetLnkAUMI` 的参数（解压 NSIS header 后提取，见 §5） |
| NSIS GUID（卸载注册表键） | `e2ce8b10-a086-59d2-a9c0-875f99498144` | NSIS 字符串：`Software\Microsoft\Windows\CurrentVersion\Uninstall\<GUID>`、`Software\<GUID>\InstallLocation`、安装互斥体名。已显式写入 `build.nsis.guid`，不依赖 electron-builder 由 appId 派生（实测其派生算法与此 GUID 不一致，疑似原配置显式指定） |
| Publisher / CompanyName | `Patter` | exe 与安装器版本资源 |
| Copyright | `Copyright © 2026 Patter` | 版本资源 LegalCopyright |
| FileVersion / ProductVersion | `5.0.0` / `5.0.0.0` | 版本资源 |
| artifactName | `Patter-${version}-Setup-x64.exe` | 已发布安装包文件名 |
| Electron | `45.8.2`（Chrome 156.0.8078.159，内嵌 Node v24.24.0） | `Patter 淅语.exe` 内字符串 `Electron/45.8.2`、`Chrome/156.0.8078.159`、`node.js/v24.24.0`。已在 devDependencies 精确锁定 `45.8.2` |
| 更新 feed | `https://patter-releases.chenovo495666.workers.dev/win`，provider `generic`，`useMultipleRangeRequest: false`，`updaterCacheDirName: patter-updater` | `resources/app-update.yml`；主进程内 `DEFAULT_UPDATE_FEED_URL` 同值。重建后 electron-builder 生成的 app-update.yml 与已发布版**逐字节一致**（已 diff 验证） |
| app.setName | `"Patter"`（主进程入口显式调用） | main bundle `electron.app.setName("Patter")` |
| userData 目录 | Windows：`%APPDATA%\Patter`（由 setName 决定；Linux 实测 `~/.config/Patter`） | 代码 + 实测。注意：不是 productName `Patter 淅语`，也不是 appId |
| 数据目录 | `<userData>/data/` | `new PatterDatabase(join(app.getPath("userData"), "data"), vault)` |
| 数据库 | `<userData>/data/patter.db`，`node:sqlite` DatabaseSync，WAL + foreign_keys=ON，schema_version=5，31 张表 | database.ts 模块；实测新库与原版新库 schema 完全一致（92 个 schema 对象） |
| 数据子目录 | `data/backups/`（`patter-<stamp>.db`、`pre-v5-migration-<stamp>.db`）、`data/attachments/`、`data/artifacts/`、`data/skills/github/` | 代码 + 实测 |
| Vault | 无独立文件；密文存 DB，`electron.safeStorage`（Windows DPAPI），前缀 `dpapi-b64:`，不可用时回退 `plain-b64:` | vault.ts 模块 |
| 配置 | 无 config 文件；全部存 DB `settings` 表（如 `gatewayPort`、`update_feed_url`、`update_channel`、`update_auto_check`、`schema_version`） | 代码 |
| IPC | 前缀 `patter:`，共 **143** 个 channel（`out/shared/ipcChannels.js`）；preload 以 `contextBridge.exposeInMainWorld("patter", …)` 暴露 | 代码 + 实测计数 |
| 单实例锁 | `app.requestSingleInstanceLock()`；`--p5-accept/--p3-accept/--p1-accept/--smoke-test/--ask-astra` 时跳过；second-instance 聚焦窗口 | 主进程入口 |
| 本地网关 | `127.0.0.1:8787`（settings `gatewayPort`，占用时随机端口回退） | gatewayServer.ts |
| autoUpdater | `autoDownload=false`，`autoInstallOnAppQuit=true`，启动 6s 后自动检查（可关），`setFeedURL({provider:"generic", url, channel})`，channel `latest`/`beta`，`quitAndInstall(false, true)`；仅 packaged 时启用 electron-updater | autoUpdateService.ts |
| 窗口 | 1400×880（min 1024×660），`titleBarStyle:"hidden"` + overlay，`contextIsolation:true, nodeIntegration:false, sandbox:true`，preload `../preload/index.js`，`loadFile(../renderer/index.html)`（`ELECTRON_RENDERER_URL` 时 loadURL），无自定义 protocol | 主进程入口 |
| extraResources | `brand/`、`builtin-skills/` 位于安装目录 `resources/` 下（asar 外）；同时 asar 内也有 `resources/brand`、`resources/builtin-skills` 副本 | 安装目录解包实测；代码按 `process.resourcesPath` → appPath → cwd → `__dirname` 顺序探测 |
| 依赖（asar 内实装版本） | diff 9.0.0、dompurify 3.5.1、electron-updater 6.8.11、lucide-react 1.94.0、marked 18.4.2、motion 15.0.3、react/react-dom 19.3.1、yaml 2.9.1、zod 4.6.7 | asar 内 node_modules 各 package.json；package.json 保留原 semver range |

## 2. 拆分结果

原 bundle 是 rolldown 的 CommonJS 单文件输出：顶部 12 个外部 `require`，其后 56 个模块按依赖顺序
拼接在共享作用域，带 `// src/...` 路径注释，无混淆。
用 acorn + eslint-scope 做完整作用域分析后确认可安全拆分：

- 顶层声明 307 个，**重名 0**；
- 跨模块引用构成 **DAG，无循环、无反向边**（118 条模块级边）；
- **跨模块赋值 0**；被其他模块引用的绑定在模块求值后从不被重赋值
  （函数内重赋值仅发生在入口 `index.ts` 的服务单例上，且无人 import 它们）。

因此解构式 `const { X } = require(...)` 导入与原共享作用域语义等价。每个模块文件 = 文件头注释 +
按需外部 require（76 处）+ 内部 import（83 处、158 个名字）+ **原文逐字保留的模块代码** +
`module.exports = { 该模块全部顶层声明 }`（249 个导出名；入口模块不导出）。
目录镜像原始 `src/` 结构：`src/main/** → out/main/**`，`src/shared/** → out/shared/**`，
入口仍为 `out/main/index.js`，package.json `main` 不变。

| 部分 | 文件数 | 大小 |
|---|---|---|
| out/main（43 个模块，含入口） | 43 | 590,019 B |
| out/shared（13 个模块） | 13 | 107,894 B |
| out/preload（见下，合并保留） | 1 | 22,269 B |
| out/renderer（shipped bundle 原样） | 7 | 2,064,158 B |
| resources（brand 6 + builtin-skills 4） | 10 | 207,334 B |
| tools（拆分 + 验证脚本） | 2 | 11,745 B |

**未拆分（有意合并）**：preload。窗口 `sandbox: true`，沙箱化 preload 只能 `require('electron'|'events'|'timers'|'url')`，
不能 require 本地文件；原版因此把 `ipcChannels` 内联进 preload bundle（与 main 版逐字一致，已 diff 验证）。
重建版 preload = 已发布文件原文 + 3 行说明注释，单文件自包含。`out/shared/ipcChannels.js` 供主进程使用，
两份副本后续修改时必须同步（或在 Phase 1 引入构建步骤消除重复）。

**Renderer**：原样保留 shipped 静态文件（`index.html` + assets 6 个，含 1.77MB 主 bundle），
与 asar 原件 `diff -r` 完全一致。加载方式照原版：主进程 `loadFile(../renderer/index.html)`，无自定义 protocol、无 session 拦截。
Renderer 源码（51 个 src 文件）未重建——不在 Phase 0 范围，UI 保持 v5.0.0 原样。

**唯一的源码改动**（3 处字符串，均有行内注释）：两个模块的 `__dirname` 相对路径因目录加深而调整，
保持解析结果不变：
- `out/main/desktop/desktopLifecycleService.js`：`"../../resources/brand"` → `"../../../resources/brand"`
- `out/main/services/skills/skillRegistry.js`：`"../../resources/builtin-skills"` → `"../../../../resources/builtin-skills"`；
  `"../../../resources/builtin-skills"` → `"../../../../../resources/builtin-skills"`

## 3. package.json / electron-builder 配置

`build` 字段写入 package.json：appId `com.patter.desktop`、productName `Patter 淅语`、
NSIS x64、artifactName `Patter-${version}-Setup-x64.exe`、generic publish（见 §1）、
`files: [out/**, resources/**, package.json]`、extraResources brand + builtin-skills、
win/nsis 图标 `resources/brand/patter.ico`（与安装器内 uninstallerIcon.ico 同大小 67,966 B）、
nsis.guid 显式锁定（见 §1）。

以下 NSIS 选项为**推断、未经 Windows 实测验证**（依据：NSIS 字符串含 multiUser 的
allusers/currentuser 参数、modern-wizard.bmp、delete-app-data/KeepShortcuts 标志、桌面与开始菜单快捷方式名）：
`oneClick: false`、`perMachine: false`、`allowToChangeInstallationDirectory: true`、
`createDesktopShortcut/createStartMenuShortcut: true`、`deleteAppDataOnUninstall: false`、`runAfterFinish: true`。
另 `npmRebuild: false`（无原生依赖；原配置未知）、electron-builder 版本 `^26.18.0`（原版未知，取当前最新稳定版）、
devDependencies 新增 acorn/eslint-scope（仅供 tools/ 拆分脚本）。新增 `package-lock.json`（原 asar 内无 lockfile）。

## 4. 验证结果（Linux 实测，2026-12-20）

| 验证 | 结果 |
|---|---|
| `node --check`（57 个拆分 JS 文件） | **57/57 通过** |
| require 图完整性（mock `electron`，加载全部 55 个非入口模块） | **55/55 加载成功**，249 个导出，undefined 导出 0；preload 与入口在 mock 下加载成功 |
| `npm install`（307 个包） | 成功；electron 45.8.2、electron-builder 26.18.0 |
| `electron --version` | `v45.8.2` |
| xvfb 无头冒烟（应用自带 `--smoke-test`，隔离 HOME） | `gatewayPort: 8787, schemaVersion: 5, skillsDiscovered: 3, consoleErrors: []`，截图成功；`smokeOk: false` 仅因本机无 keyring 导致 `safeStorage.isEncryptionAvailable()=false`（backend `basic_text`，已单独探针确认），与代码无关 |
| **与原版等价性**：同一冒烟跑 asar 原件 | 输出**逐项相同**（含 smokeOk:false 及原因） |
| 新建 DB 等价性 | 重建版与原版首次启动生成的 patter.db：31 张表，schema 92 个对象**完全一致**；userData/data 目录结构一致 |
| electron-builder 打包（`--linux dir`，验证配置与文件布局） | 成功；生成的 `resources/app-update.yml` 与已发布版**逐字节一致**；asar 布局与原版一致（out/、resources/、node_modules、package.json；extraResources brand/builtin-skills 在 asar 外） |
| 打包产物冒烟（linux-unpacked 二进制 `--smoke-test`） | 与上相同（8787 / schema 5 / skills 3 / 无 console error） |
| renderer / resources 原样性 | `diff -r` 与 asar 原件完全一致 |

复现：`npm install && npm run verify`；冒烟：`xvfb-run -a npx electron . --smoke-test --no-sandbox`。

## 5. appId / GUID 证据链

NSIS 脚本字符串不在 exe 明文里（header 经 raw-deflate 压缩）。做法：定位 NSIS firstheader
（签名 `0xDEADBEEF "NullsoftInst"`，偏移 114,180），跳过 4 字节长度字段后 raw-deflate 解压 header
（214,022 B），提取 UTF-16LE 字符串表，得到：`com.patter.desktop`（SetLnkAUMI 参数）、
卸载键 `Software\Microsoft\Windows\CurrentVersion\Uninstall\e2ce8b10-a086-59d2-a9c0-875f99498144`、
`Software\e2ce8b10-...\InstallLocation`、DisplayName `Patter 淅语`、Publisher `Patter`、
DisplayVersion `5.0.0`、EstimatedSize 430479、快捷方式 `Patter 淅语.lnk`、卸载程序 `Uninstall Patter 淅语.exe`。

## 6. 未验证项（需 Windows / 发布前确认）

1. **NSIS 安装包实际构建与覆盖安装**：Linux 上未构建 Windows NSIS（需 Wine/Windows）。
   `npm run dist:win` 须在 Windows 上验证：产物名、安装目录、覆盖升级 v5.0.0 时是否识别为同一应用
   （GUID 已锁定，预期可覆盖）、快捷方式 AUMI、卸载保留数据行为。
2. **NSIS 选项推断**（§3）：oneClick/perMachine/allowToChangeInstallationDirectory 等与原版是否一致，
   只能靠在 Windows 上对比安装器 UI 行为确认；不影响覆盖升级身份，但影响安装体验一致性。
3. **Windows DPAPI vault**：`safeStorage` 在 Windows 上的加密往返未实测（Linux 无 keyring）。
   冒烟 `smokeOk` 在 Windows 上预期为 true，须实测；且 v5.5 必须能解密 v5.0.0 写入的 `dpapi-b64:` 密文
   （同机同用户 DPAPI，appId/userData 不变则无碍）。
4. **真实用户数据迁移**：未用 Dao 现有 v5.0.0 的 patter.db 实测启动（仅全新库）。
   发布前须用真实库副本验证。
5. **electron-updater 全链路**：未做真实检查/下载/quitAndInstall（Phase 0 不发布、不动 Cloudflare/R2）。
   app-update.yml 已逐字节对齐；latest.yml 生成与 Range 请求行为待发布阶段验证。
6. **Windows 原生行为**：托盘、全局快捷键 `CommandOrControl+Alt+Space`、titleBarOverlay、单实例锁、
   站点登录 partition session、外部 CLI 探测等均未在 Windows 实测。
7. **代码签名**：原安装包签名状态未核查（Linux 无工具链验证 Authenticode）；重建配置未设签名，
   与原版是否一致待确认。
8. Renderer 源码未重建（仅 shipped bundle）；后续 UI 改动需另行处理（不在 Phase 0 范围）。

## 7. 与原安装包的已知差异

- main 由单文件 bundle 变为 56 个 CommonJS 模块文件（代码逐字保留，仅加 require/export 与 3 处 `__dirname` 路径深度调整，见 §2）。
- preload 多 3 行文件头注释，其余原文。
- 新增：`tools/`（2 个脚本）、`package-lock.json`、`.gitignore`、本文件；package.json 新增 scripts/devDependencies/build 字段（dependencies 与原版一致）。
- asar 内文件集合预期与原版相同类别，但 main 文件数增多、node_modules 版本由 lockfile 锁定（与原实装版本一致，见 §1）。
- 未包含：原项目 TypeScript 源码、构建配置（electron-vite 等）、renderer 源码——均不存在于安装包中，无法重建。
