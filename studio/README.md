# 淅语工作室 · 6.3.0-beta.1

Windows x64 独立便携预发布。[下载便携包和 SHA-256 清单](https://github.com/xixiyu954/Patter-Agents/releases/tag/v6.3.0-beta.1)。解压到可写的新目录，运行 `Patter-Preview/Patter-Studio.exe`。应用在程序旁建立 `Preview-Data`，不迁移已有资料。本版未签名，不初始化自动更新。

在工作室写下目标，按 Ctrl + Enter 或点击「先规划」。可切换四套本地模板，在依赖图中选中任务，修改说明、前置任务和执行端。复核时可选 Git 仓库与模型，默认关闭前置成果交接。启动和创建工作树分别审批，运行可能产生费用。常规对话可用「直接派发」。Ctrl + K 搜索操作，左侧可切回原驾驶舱。

## Windows x64 从此分支构建

根目录保留早期工程，6.3 的命令在 `studio` 下运行。使用 Node.js 26、npm 11 和 Git，首次安装需下载 Electron 45.8.2。请在新检出目录运行。

```powershell
Set-Location studio
npm ci
npm run runtime
npm test
npm run pack
npm run verify
```

构建结果位于 `build/portable/Patter-Preview`。打包只接受新的输出目录，避免带入用户资料。基准来自已分发的 6.2.1-beta.2 编译产物。重建时校验 1,843 个文件，保留存量主进程、审批与舰队服务，加入独立工作室。便携版只改 4 个原有文件并新增 105 个资源。原有 Electron 及字库许可随包保留。

## 验收

```powershell
$env:PATTER_TEST_PORTABLE = '1'
node tests/ui.cjs studio
node tests/ui.cjs boot
node tests/ui.cjs all
node tests/ui.cjs reject
node tests/ui.cjs approve
```

完整自动化需要可用的本机 Codex CLI 和 Git。测试运行在临时副本中，直接派发拦截进程间请求，审批通过测试使用模拟执行器和真实的临时 Git 工作树。未验证实际在线模型计费、NSIS 安装或自动升级。
