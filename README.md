# Patter 淅语

**让下一位接手的人看得见，改过什么、验证过什么、还有什么没做完。**

Patter 是一款本地优先的 Windows 多智能体工作台。你可以在工作室把需求拆成任务，在舰队里跟踪分工和阻塞，在同一份项目上接续 Codex、Claude Code 或 Antigravity 的工作。交接时，用本地 Git 快照核对文件变化，用时间线找回当时的决定。

**[下载 Windows x64 安装包 · 9.4.2 · 395 MiB](https://github.com/xixiyu954/Patter-Agents/releases/download/v9.4.2/Patter-Studio-9.4.2-Setup-x64.exe)**　·　[Cloudflare 备用下载](https://patter-releases.chenovo495666.workers.dev/download)　·　[SHA-256](https://github.com/xixiyu954/Patter-Agents/releases/download/v9.4.2/Patter-Studio-9.4.2-Setup-x64.exe.sha256)　·　[更新说明](https://github.com/xixiyu954/Patter-Agents/releases/tag/v9.4.2)

安装包未签名。升级前请完全退出应用，备份程序目录中的 `Preview-Data`。[安装与数据](#安装与数据) · [从源码构建](#开发与文档)

![淅语舰队的 Atlas 示例。左侧显示各分支的负责人、进度与阻塞原因，右侧按时间标出节点、传话和冻结记录。](studio/docs/timeline-942.png)

## 从一项停在 68% 的任务开始

按 <kbd>Ctrl</kbd> + <kbd>6</kbd> 打开项目接力，选择 **试用三人接力示例**。Atlas 是内置的本地演示项目，可以在连接模型、选择自己的仓库之前先试用。

1. **找出哪一步卡住了。** 点「需处理」，再选 N-003。Codex 的分页测试已经通过，Claude Code 的大文件验证还缺一份 10 万行的脱敏样本。两个分支可以有不同的验收结果。
2. **回看当时的决定。** 在「任务 → 时间轴」按负责人、文字或事件类型查找记录。拖选时间段可放大，双击刻度复原。筛选「快照」，点编号就能打开当时的文件。
3. **核对改动。** 在「快照」中对照当前文件，也可比较相邻两份快照。点一条新增或删除的行写批注。文件再改时，淅语会标出待核对的位置，保留原批注所对应的版本。
4. **交给下一位。** 在「交接单」写下改动、验证证据、卡点和下一步，选好要带走的传话。暂停任务，核对交接预览和接手人。领取后，在目标客户端确认目录和分支，由你发送开工指令。

![文件差异复核示例。旧批注对应第 5 行，文件更新后在第 6 行找到候选，等待本人核对。](studio/docs/review-942.png)

上图使用演示项目中的测试改动。批注保存在本机，支持撤销，默认不会随交接单发送。比较快照不会切换工作分支或覆盖源码。[查看文件范围、批注规则和撤销说明](studio/docs/942-project-review.md)

## 从新需求开始

打开「工作室」，输入一条需求，例如下面这项改动。

> 为桌面端新增会话搜索与标签筛选。支持按标题和正文检索，保留当前选中的会话，清空搜索后回到原来的列表。

按 <kbd>Ctrl</kbd> + <kbd>Enter</kbd> 或点「先规划」。检查哪些任务可以并行、由谁执行、允许修改哪个仓库，再决定是否派发。

<details>
<summary>查看分工和复核截图 · 四项任务如何分三批执行？</summary>

先确定搜索范围和接口，再并行实现本地搜索、设计测试，最后核对交付结果。你可以点选任意任务，修改执行端和前置依赖。

![工作室的任务依赖图。需求与接口完成后，实现本地搜索和测试设计可同时开始，交付核对需要等两项都完成。](studio/docs/plan-940.png)

在「复核计划」里，4 项任务各预留 40 分钟，合计 160 分钟，低于 3 小时预算。这里统计的是各任务的工时总和。预算用于送审前检查，执行中不会按时限自动停机。

![深色主题的舰队复核页。计划工时为 160 分钟，执行范围和成果共享可选，内置通道待配置。](studio/docs/review-940.png)

图中计划满足工时预算，但内置通道还没有配置。你可以先配置通道，或改用已就绪的本机 CLI。提交前还可以选择是否向后续任务交接成果。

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
| 检查消耗和缓存 | 工具台 → 用量与预算 | 逐小时查看过去 24 小时的调用和费用，区分输入缓存与路由缓存。缺失数据保留为未知。 |
| 在项目间复用工具 | 工具台 → 工具与技能 | 预览本机与项目清单的差异，手动确认并保留备份。支持纯文字技能和受限的本机 MCP 地址。 |

**常用操作**　<kbd>Ctrl</kbd> + <kbd>K</kbd> 搜索功能　·　<kbd>Ctrl</kbd> + <kbd>6</kbd> 打开项目接力　·　<kbd>Alt</kbd> + <kbd>←</kbd> 返回上页

## 安装与数据

- **环境**　Windows x64。项目接力需要 .NET Framework 4.8。安装包和应用尚未签名，下载后请比对[校验文件](https://github.com/xixiyu954/Patter-Agents/releases/download/v9.4.2/Patter-Studio-9.4.2-Setup-x64.exe.sha256)。
- **安装**　选择当前用户可写的专用目录。升级前先退出应用并备份程序旁的 `Preview-Data`。卸载保留这份资料。便携版或其他目录中的资料不会自动迁移。
- **更新**　使用 [GitHub Releases](https://github.com/xixiyu954/Patter-Agents/releases/latest) 或 [Cloudflare 下载站](https://patter-releases.chenovo495666.workers.dev/) 手动下载安装。

在下载目录打开 PowerShell，运行以下命令即可查看安装包的 SHA-256。

```powershell
Get-FileHash .\Patter-Studio-9.4.2-Setup-x64.exe -Algorithm SHA256
```

## 项目、账号与权限

- 选择自己的项目时，请先核对目录。确认初始化后，淅语会按需创建本地 Git 仓库，在项目中增补 `AGENTS.md`、`CLAUDE.md` 和 `.workbench` 下的接力文件。
- 项目接力只使用你写入项目的内容。它不会读取其他客户端的私有对话、自动登录、切换账号或代发消息。外部模型和在线通道按各自服务的规则计费。
- 窗口操作面向已打开的桌面客户端。Claude Code 对应 Claude 桌面端的 Code 页面。示例中的三个角色使用演示数据。不同客户端的窗口行为可能不同，接手前请核对实际工作目录和账号。

## 开发与文档

当前 Windows 客户端与构建入口在 [studio](studio/) 目录。请用 Git LFS 克隆仓库，以便同时取得原创海面视频。直接下载源码压缩包可能缺少视频本体。

```sh
git lfs install
git clone https://github.com/xixiyu954/Patter-Agents.git
cd Patter-Agents
git lfs pull
```

完成后留在仓库根目录，按 [Windows x64 构建指南](studio/README.md#windows-x64-构建) 安装依赖、测试和打包。

[项目接力使用指南](studio/docs/relay-workbench.md)　·　[设计规范](studio/DESIGN.md)　·　[图标来源](studio/docs/brand-sources.md)　·　[第三方依赖](studio/relay/README.md)　·　[MIT 许可](LICENSE)
