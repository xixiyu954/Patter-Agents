# Patter 内置项目接力组件

使用说明见 [项目接力](../docs/relay-workbench.md)。

- Patter 的 Agent HUD 和 Workbench 负责界面。src/features/workbench/view-model.cjs 负责草稿、页面切换、视图版本及确认状态。
- 宿主侧的 src/live/workbench.cjs 只接受列出的操作，由主进程选择目录并保存窗口标识。tools/RelayHost.cs 每次处理一个请求，不接收命令行参数。
- 此目录的 src 只包含项目、工作流、Git 快照和本机窗口管理。tools/relay-pack.cjs 将这四个文件与宿主适配器一起编译。SHA256SUMS.txt 只固定版本化的第三方库和许可证。主程序在打包时写入当次构建的运行组件摘要。
- tests 下的六组 C# 回归测试由工作室的 tests/project-relay-engine.test.cjs 在临时目录中执行。测试程序不会打包。桌面交互测试见 tests/relay-workbench-ui.cjs，使用独立的 Patter 临时配置和合成数据。

以上 src、tools 和 tests 路径如未注明「此目录」，均以工作室源码根目录为准。
