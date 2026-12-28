# 淅语 MVVM 00–06

独立工作树从 `6abff55` 开始。00–01 的回退点为 `0b38216`。06 版沿用 9.3.2-local.1 的宿主、数据和 IPC 协议。本次工作只用于本机验证。

## 现在从哪里开始看

| 场景 | 入口 | 负责范围 |
| --- | --- | --- |
| 分屏 | `src/Parallel.jsx` → `src/features/session/pane-vm.cjs` | 分屏视图保留焦点、滚动和拖动。每个窗口有独立的会话状态，按工作区和会话分开保存草稿、交接编辑、打开意图和进行中的任务。 |
| 会话读取 | `src/features/session/pane-api.cjs` → `src/handoff-store.cjs` | 先核对两个会话及工作区，再读一次副会话。返回末尾 60 条，全部历史参与版本计算。快照只在同一个同步操作内有效。 |
| 交接 | `src/Handoff.jsx` → `src/features/handoff/flow.cjs` | 核对来源、规则、目标和到期时间。主进程预留后，宿主先切换会话，再执行。结果不明时人工核对。预览标记不写盘。 |
| 中转与客户端 | `src/features/relay/` | 路由与命令面板合并同一作用域内重叠的摘要读取。详情独立失效，写入不合并。展示实际访问的上游，本机拒绝优先。 |
| 审批 | `src/features/review/review-flow.cjs` | 规划、看板与舰队沿用各自的工时规则。原有主进程权限和逐次审批继续生效。结果未知保留提醒，恢复不重放。 |
| 工具台、资料库、协作中心 | `src/features/tools/`、`desk/`、`hub/` | 只向各自模块开放所需的请求类型。旧查询无法覆盖新范围，协作生成和取消归属同一请求。 |
| 启动 | `src/features/startup.cjs` | 先取本机快照，随后完整刷新。窗口卸载后不再启动扫描。现有目录与设置的纯模型保留。 |

现有 React 已提供 `useSyncExternalStore`。分屏需要跨卸载维持任务和草稿，其他模块对并发、取消、恢复的要求各不相同。本次选择按功能组织可注入状态，在分屏使用 React 订阅。没有新增状态框架或持久化依赖。

## 测试边界

`tests/mvvm-boundaries.test.cjs` 使用固定版本的 esbuild 分析 JSX。旧的 10 处视图直连已清除，仅保留协作计算和语音处理两个纯计算引用。这个测试能拦截静态直接依赖，动态拼接和跨模块转发仍需审查。实际的权限校验始终在主进程完成。

早期基线与采样方法见 [00 说明](932-mvvm-baseline.md)。后续变更前，在独立的 studio 目录准备锁定依赖和干净的便携构建目录。所有 GUI 脚本都要在隔离副本上进行。审批演练使用临时仓库与本地模拟执行器。

```powershell
node --test tests/*.test.cjs
node build.cjs --portable
node tests/portable.cjs
node tests/extension-gates.cjs --portable
node tests/catalog-ui.cjs
node tests/decisions-ui.cjs
$evidence = 'build/mvvm-verification'
New-Item -ItemType Directory -Force $evidence | Out-Null
$env:PATTER_TEST_PORTABLE = '1'
node tests/parallel-ui.cjs $evidence portable 1
node tests/client-panel-ui.cjs $evidence portable 1
node tests/fleet-budget-launch.cjs budget $evidence
foreach ($scale in '1','1.25','1.5') { node tests/handoff-ui.cjs $evidence portable $scale }
foreach ($mode in 'desk','hub','studio','bridge','quality','boot','reject','approve','recover') { node tests/ui.cjs $mode }
$package = 'build/portable/Patter-Preview'
foreach ($scale in '1','1.25') { node tests/mvvm-ui.cjs $package $evidence $scale }
node tests/interaction932.cjs $package $evidence timing
node tests/perf.cjs $package $evidence frames 2
node tests/startup-timeline.cjs $package "$evidence/startup.json"
```

## 解释测量结果

分屏的内存 SQLite 基准只量消息读取与快照处理。主副会话各有 1,000 条消息时，三个往返读取降为一次。整机启动和导航要另测。启动记录从拉起 Electron 测试进程开始，包含自动化连接开销。页面重载使用已经存在的进程，不能直接与全新启动比较。当前数据不足以将冷启动成本归因于某个页面，保留原有加载顺序。
