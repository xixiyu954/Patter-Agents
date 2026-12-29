# Patter 淅语

**换个智能体，接着同一个项目做。**

淅语是一款本地优先的 Windows 多智能体工作台。你可以在工作室拆解需求，确认任务依赖和分工后再派发。遇到额度用尽、会话太长或需要换人复核时，用交接单和本地 Git 快照留住改动、卡点与验证结果。

**[下载 Windows x64 安装包 · 9.4.1 · 395 MiB](https://github.com/xixiyu954/Patter-Agents/releases/download/v9.4.1/Patter-Studio-9.4.1-Setup-x64.exe)**　·　[备用下载](https://patter-releases.chenovo495666.workers.dev/download)　·　[SHA-256](https://github.com/xixiyu954/Patter-Agents/releases/download/v9.4.1/Patter-Studio-9.4.1-Setup-x64.exe.sha256)　·　[发行说明](https://github.com/xixiyu954/Patter-Agents/releases/tag/v9.4.1)

![淅语工作室。输入一条会话搜索需求，右侧可读取额度，下方选择先规划或直接派发。](studio/docs/studio-940.png)

## 舰队与项目接力 · 9.4.1

按 **Ctrl + 3** 打开「舰队」，在同一个项目查看任务依赖和接力路径。按 **Ctrl + 6** 可直接进入接力任务，选择「试用三人接力示例」体验下图的分叉。示例使用本机演示数据，无需登录或选择自己的仓库。

![Atlas 演示项目的分支图。Antigravity 交接后，Codex 已完成，Claude Code 的大文件验证停在 68%。](studio/docs/fleet-941.png)

点「需处理」找到阻塞与待接手的节点。双击节点可查看进度和交付依据，按来源查找传话，将已核对的原话引用到项目记忆。任务页会定期复核共享记录，客户端现场仍需本人确认。

## 先试一次规划

在「工作室」输入下面这条需求，按 <kbd>Ctrl</kbd> + <kbd>Enter</kbd>，或点「先规划」。

> 为桌面端新增会话搜索与标签筛选。支持按标题和正文检索，保留当前选中的会话，清空搜索后回到原来的列表。

打开分工页时，任务还没有派发。你可以检查哪些任务能并行，决定由谁执行、允许修改哪个仓库，以及总工时是否合适。

<details>
<summary>查看分工和复核截图 · 四项任务如何分三批执行？</summary>

先确定搜索范围和接口，再并行实现本地搜索、设计测试，最后核对交付结果。你可以点选任意任务，修改执行端和前置依赖。

![工作室的任务依赖图。需求与接口完成后，实现本地搜索和测试设计可同时开始，交付核对需要等两项都完成。](studio/docs/plan-940.png)

在「复核计划」里，4 项任务各预留 40 分钟，合计 160 分钟，低于 3 小时预算。这里统计的是各任务的工时总和。预算用于送审前检查，执行中不会按时限自动停机。

![深色主题的舰队复核页。计划工时为 160 分钟，执行范围和成果共享可选，内置通道待配置。](studio/docs/review-940.png)

图中计划满足工时预算，但内置通道还没有配置。你可以先配置通道，或改用已就绪的本机 CLI。提交前还可以选择是否向后续任务交接成果。

</details>

## 接手一项做到 68% 的任务

在 **Atlas 示例** 里，Codex 的实现和 Claude Code 的大文件验证属于同一上游的两个分支。小批量导出已经通过，还缺一份 10 万行的脱敏样本。

接手的人需要知道哪些内容已经验过，才能决定下一步做什么。

1. **看进度。** 点「当前 N-003」回到 Claude Code 的任务，查看当前执行者、已完成的工作和阻塞原因。
2. **选内容。** 在「传话」核对来源和回复，在「记忆」保留已验证的经验。选择交接时要带走的传话和重点，检查预览。
3. **留证据。** 在「交接单」写下已完成的工作、改过的文件、未解决的问题和下一步。在「快照」里对照上次记录，确认这次验证的范围。
4. **交给下一位。** 先暂停当前任务。选择接手者，核对差异与交接内容。领取后复制开工指令，在目标客户端检查目录和分支，再由你发送。

在这个例子里，接手者可以直接准备脱敏样本、复核导出行数与顺序。确认结果并解除阻塞后，再提交结项。

<details>
<summary>查看 9.4.0 的快照对比示例 · 两次交接之间改了什么？</summary>

![本地快照对比，逐行显示交接单中新增和删除的验证事项](studio/docs/relay-diff-940.png)

快照在本地 Git 中单独保存。比较记录不会切换工作分支，也不会覆盖源码。

</details>

## 常用功能

| 我想做什么 | 从哪里开始 | 可以做什么 |
| --- | --- | --- |
| 把需求变成可执行的计划 | 工作室 | 加入文件和项目目录，按 **Ctrl + Enter** 预览任务依赖、执行范围与工时预算，确认后再派发。 |
| 同时尝试两种实现 | 驾驶舱 | 在同一项目并排打开两个会话，各自保留草稿，按通道支持情况调整模型与推理深度。 |
| 查看谁在做、哪里卡住了 | 舰队与看板 | 按执行状态跟踪分工与依赖，核对成果与验收证据。 |
| 换智能体或交给别人复核 | 舰队 → 项目接力 | 用交接单、项目记忆和快照保留上下文。可查找已打开的客户端窗口，切换、并排和还原。 |
| 判断还能用哪个通道 | 中转台、司库与 Agent HUD | 查看通道、额度池和请求记录。驾驶舱可读取本机额度快照，联网刷新前需确认。服务未提供的额度保留为未知。 |
| 找回上次的资料和决定 | 会话记录与资料库 | 检索对话、复用已有资料，把需要长期保留的决定写进项目记忆。 |

**常用操作**　<kbd>Ctrl</kbd> + <kbd>K</kbd> 搜索功能　·　<kbd>Ctrl</kbd> + <kbd>6</kbd> 打开项目接力　·　<kbd>Alt</kbd> + <kbd>←</kbd> 返回上页

## 安装与数据

- **环境**　Windows x64。项目接力需要 .NET Framework 4.8。安装包和应用尚未签名，下载后请比对[校验文件](https://github.com/xixiyu954/Patter-Agents/releases/download/v9.4.1/Patter-Studio-9.4.1-Setup-x64.exe.sha256)。
- **安装**　选择当前用户可写的专用目录。升级前先退出应用并备份程序旁的 `Preview-Data`。卸载保留这份资料。便携版或其他目录中的资料不会自动迁移。
- **更新**　使用 [GitHub Releases](https://github.com/xixiyu954/Patter-Agents/releases/latest) 或 [Cloudflare 下载站](https://patter-releases.chenovo495666.workers.dev/) 手动下载安装。

在下载目录打开 PowerShell，运行以下命令即可查看安装包的 SHA-256。

```powershell
Get-FileHash .\Patter-Studio-9.4.1-Setup-x64.exe -Algorithm SHA256
```

## 项目、账号与权限

- 选择自己的项目时，请先核对目录。确认初始化后，淅语会按需创建本地 Git 仓库，在项目中增补 `AGENTS.md`、`CLAUDE.md` 和 `.workbench` 下的接力文件。
- 项目接力只使用你写入项目的内容。它不会读取其他客户端的私有对话、自动登录、切换账号或代发消息。外部模型和在线通道按各自服务的规则计费。
- 窗口操作面向已打开的桌面客户端。Claude Code 对应 Claude 桌面端的 Code 页面。9.4.0 的窗口组件在 Codex 桌面窗口完成了切换、并排和还原测试。Antigravity 和 Claude 桌面端仅经过模拟窗口验证。

## 开发与文档

桌面应用在 [studio](studio/) 目录。请用 Git LFS 克隆仓库，以便同时取得原创海面视频。直接下载源码压缩包可能缺少视频本体。

```sh
git lfs install
git clone https://github.com/xixiyu954/Patter-Agents.git
cd Patter-Agents
git lfs pull
```

完成后留在仓库根目录，按 [Windows x64 构建指南](studio/README.md#windows-x64-构建) 安装依赖、测试和打包。

[项目接力使用指南](studio/docs/relay-workbench.md)　·　[设计规范](studio/DESIGN.md)　·　[图标来源](studio/docs/brand-sources.md)　·　[第三方依赖](studio/relay/README.md)　·　[MIT 许可](LICENSE)
