# MVVM 00 · 分屏改造前的基线

基线来自工作树 `6abff55`，Windows x64 便携版 9.3.2-local.1。此阶段仅新增测试、测量脚本和说明。页面结构、业务行为和主进程代码保持原样。

## 可复核的基线

- 构建逐项核对了基础归档的 1,843 个文件。重建后应用资源的 SHA-256 为 `AABE266597A3586F3CC8403F8791D8A4970B7CFA2088D48AB5215FB174DA4C42`，与本地交付版一致。
- `tests/mvvm-boundaries.test.cjs` 检查当前 32 个 JSX 文件。9 个文件有 10 处直接调用 `window.patter.studioDesk` 的位置。另记分屏的流监听和停止，以及两个允许在渲染器中使用的计算模块。迁移某一视图时，同步收紧它的例外清单。现阶段没有迁移视图。
- 检查使用项目已有的 esbuild，仅分析直接静态引用。它能区分同名局部函数与全局网络访问。动态拼接的属性、间接依赖与宿主注入代码另做审查。主进程仍负责最终的权限和范围校验。
- `tests/pane-read-bench.cjs` 使用内存 SQLite 和实际交接处理器。主副各 1,000 条合成消息。基线的消息查询顺序为副、主、副，共返回给处理器 3,000 行。界面只接收副会话末尾 60 条，即第 941 至 1,000 条。一次首次读取后再测 30 次，比较调用次序、读取行数、返回体积、中位数和 P95。硬件和负载会影响耗时，功能测试不依赖时间阈值。
- 实机基线采用 100% 缩放和本机模拟通道。并行会话 5 次请求，停止右栏不影响左栏。交接 3 次请求并检查 20 次连续开关。客户端按上游 429、备用 200、本机 429 的次序处理，共计 2 次转发。预算检查没有派发。原版 GPU 实测中，快捷操作与驾驶舱重复点击至更新的 P95 分别为 30.7、35.4 毫秒。这两项只作为全局交互回归参照。

## 复测

使用独立构建目录。比较两版时保持同一数据集、窗口、缩放和 GPU 设置，先完成当前的桌面测试再运行下一份。不要向真实用户配置写入测试数据。

```powershell
node --test tests/mvvm-boundaries.test.cjs
node tests/pane-read-bench.cjs
node tests/portable.cjs
node tests/parallel-ui.cjs build/evidence portable 1
node tests/handoff-ui.cjs build/evidence portable 1
node tests/client-panel-ui.cjs build/evidence portable 1
$env:PATTER_TEST_PORTABLE = '1'
node tests/fleet-budget-launch.cjs budget build/evidence
node tests/interaction932.cjs build/portable/Patter-Preview build/evidence timing
node tests/perf.cjs build/portable/Patter-Preview build/evidence frames 2
```

验收时同时检查分屏草稿、关闭重开、跨工作区拒绝、旧确认失效、未选消息不外发、审批恢复不重放。截图、完整日志和本机运行记录只保留在工作树外。
