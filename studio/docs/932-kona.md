# Kona 与淅语 · 在同一项目里并行工作

**调研基线**　[Kona 0.1.2 版本与许可证](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/package.json) · [中文功能页](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/README.zh-CN.md) · [作者介绍](https://v2ex.com/t/1267527) · [官网](https://konnga.github.io/kona/) · 淅语 9.3.2-local.1 工作树。上游链接固定到 4d99c9e，官网在线页未能直接读取，改查[官网固定版页面文案](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/website/src/i18n/content.ts)。官网中的关窗交互属于演示，作者帖用于交叉核对。对照采用文档、源代码与官方明暗主题截图。未安装 Kona，未调用真实模型或读取私人凭据。Kona 标注 AGPL-3.0-only，本对照只引用公开资料，未把 Kona 代码、商标或截图引入淅语。

**最值得借鉴的流程**　同时查看两个会话的进度，随时知道当前输入会发给谁、哪个任务在等人，再把需要的上下文交给下一位。淅语把同项目会话并排与跨通道交接分开。前者要让每个窗格的草稿、发送与停止互相独立，后者要先确认哪些文字会发到哪个站点。用量控制与改道记录另见 [Agent2API 对照](932-agent2api.md)，具体操作见 [淅语使用与来源](932-sources.md)。

下文「已有」指当前源码中可定位的对应操作，「部分」指入口或范围不同，「缺口」指尚未找到等效链路。「已有」不代表在 Windows 连接过全部真实服务。验收条件用于复测，实际结果另见对应构建的验收记录。

## 先核对会话与协作

| Kona 的操作 | 淅语入口与状态 | 复测时重点观察 |
| --- | --- | --- |
| [同项目分屏](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/workspace.md) | 部分 · [并排会话](../src/Parallel.jsx) 在主会话旁选择同工作区会话，最多三栏。副栏展示近期消息，仅在直连会话且目标可复核时允许发送，其余只读。 | 各栏分别写入不同文字，切焦点、调宽、关闭副栏再返回，确认窗口内的草稿仍属于原会话。不承诺分屏草稿跨重启保留。只停止一栏时，其他栏继续接收。 |
| [从终端或其他工具续接会话](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/workspace.md) | 部分 · [交接会话](../src/Handoff.jsx) 手选 Claude Code 或 Codex 本机 JSONL，最多 8 MB，取近期 16 段，每段最多 4,000 字符。可另选当前对话最近八条与有效规则。选择后创建关联的新会话。 | 不扫描私人目录。预览后取消应当零发送。未经选择的内容、旧会话权限和工具结果不能自动带入。仍缺原工具会话 ID 下的原地续写。 |
| [并行任务与分工](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/work-overview.md) | 部分 · [看板](../src/Board.jsx) 选中任务按 G，[编队](../src/squad-panel.jsx) 指定成员、依赖与验收要求。 | 依赖成环、跨项目或缺证据时不得误放行。改动上游后复核旧结论。独立 Git 工作树和自动汇总另计。 |
| [跨引擎移交](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/work-overview.md) | 部分 · [交接存储](../src/handoff-store.cjs) 核对目标、站点与身份，正文最多 24,000 字符，五分钟内一次确认。原会话留存，未发草稿加密暂存七天。 | 双击确认、预览过期、凭据变化、断流后返回原会话。不能隐式换号重试，不能把本机停止接收当作上游停费。 |


## 智能体接入和账号隔离

Kona [接入状态](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/readiness.md) 与 [安装及账号说明](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/agent-setup.md) 分别说明了运行时、账号和验证条件。上游自报完整桌面验收的平台是 Apple Silicon Mac。Windows、Linux 有适配代码，不能据此认定 PTY、签名、原生登录和历史接管在 Windows 已全部通过。

| 运行时 | Kona 的实际边界 | 淅语对应实现与差距 |
| --- | --- | --- |
| Codex | app-server 支持审批、提问、私密输入、历史和配额。共享 Unix socket 才能接管运行中的外部轮次，普通跟看不取得控制权。 | 部分 · [对话路由](../src/chat932/chatRoute932.js) 使用本机登录，临时只读执行，过滤环境变量、忽略用户配置并禁用记忆与子智能体。没有同一原生轮次的接管、私密问答或订阅窗口读取。舰队另有工作树执行路径。 |
| Claude Code | stream-json、JSONL、恢复、审批、多账号和 OAuth 配额。 | 部分 · 支持导入选段，舰队有单次 CLI 执行适配。API 模型选择、CLI 执行和原生登录为三种能力。尚缺原生流式问答、审批回写与套餐余量。 |
| Antigravity | ACP 会话发现、加载、审批和额度。 | 部分 · [普通对话](../src/chat932/chatService.js) 调用本机 CLI 的 plan 模式。隔离交接未开放，未提供 ACP 历史和配额。 |
| Pi 1.7+ | RPC 与审批扩展，npm 安装可读原生历史。禁用 MCP 和外部扩展，独立二进制不读历史。 | 缺口 · 尚未找到等效 RPC 运行时与审批扩展。 |
| DeepSeek Harness | ACP、临时只读查询插件、原生历史和官方余额。 | 缺口 · 中转站的 DeepSeek 模型与余额不能证明已接入 Harness。 |
| ZCode | 以 0.18.0 的 app-server 记录为准，支持执行、审批和原生历史。 | 缺口 · 需要独立协议、历史和停止验证。 |
| WorkBuddy 国内与国际 | 分开登录、刷新、目录和历史，兼容 CodeBuddy ACP。另有国内开发者配置。商业账号云端仍需本人验证。 | 缺口 · 未找到两套隔离登录、原生恢复和刷新闭环。 |
| 通用 ACP | [18 个 CLI 选项](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/README.zh-CN.md#L191-L215) 包括 Cursor、OpenCode、Gemini CLI、Kimi Code、Qwen Code、CodeBuddy、TRAE、Qoder、Qoder CN、Kiro、GitHub Copilot、MiniMax Code、Goose、Kilo CLI、Cline、Oh My Pi、Hermes、Auggie。执行能力服从本机程序。 | 部分 · [智能体目录](../src/Catalog.jsx) 能扫描、查看版本、安装与启停。仅管理的条目有提示。尚缺通用 ACP 初始化、建会话、提问、工具授权和取消的端到端联验。不能按品牌条目数计算协议覆盖。 |
| 豆包、ChatGPT 个人聊天 | 豆包开放平台有 OAuth、PKCE 和轮询入口，待资质联调，未开放 SSE 与附件。个人 ChatGPT 聊天未接入。 | 不计为上游已验证功能。不要将豆包 CLI、API 通道或 Codex 登录算入个人会话覆盖。 |

### 从「找到程序」到「真正能执行」

1. **安装和检查**　Kona 可指定路径，独立安装 Codex、Claude Code、Pi 和 WorkBuddy，检查入口与版本。补配置时保留目标和草稿。程序存在、握手通过、模型验证分开显示。淅语已有目录检测与终端安装，仍需要逐协议握手、失败原因和安装后回原草稿。真实验证必须由用户明确触发并提示计费。
2. **选定服务**　Kona 的 [协议元数据](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/shared/src/model-providers.ts#L12-L44) 将 Messages 分配给 Claude、DSH、ZCode，将 Responses 分配给 Codex、DSH、ZCode，将 Chat Completions 分配给 Pi、DSH、ZCode 和两版 WorkBuddy。[用户文档](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/agent-setup.md) 只列出其中四个引擎的典型组合。额外组合只记为声明支持。淅语的 [站点](../src/Treasury.jsx)、[通道](../src/Channels.jsx)、[网关](../src/live/loopback.cjs) 已分层，具体入站协议与限制见 [Agent2API 对照](932-agent2api.md)。
3. **绑定和恢复**　Kona 使用系统密钥存储为子进程提供密钥，既有会话绑定原配置。账号检查期间锁定同引擎相关修改。另有 [cc-switch 导入实现](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/desktop/src/main/cc-switch-import.ts)，作者说明为只读导入。淅语 [分屏及交接](../src/handoff-store.cjs) 会复核目标，默认本机 Codex 发现网关或自定义端点时拒绝继续。覆盖缺口包括跨引擎独立账号目录、配置被引用时的删除保护、只读迁移和重启后的会话身份复核。
4. **明确改动范围**　淅语新对话使用临时目录，仍允许 CLI 访问自己的登录路径。旧版运行时的 toolAdapter.js 中 applyCodexConfigLocked 另有备份并写入用户 Codex 配置的逻辑。该路径未在本轮执行。必须分别核对旧入口的可达性和显式授权，不能对全应用承诺绝不修改个人配置。


## 八个典型界面的设计对照

下表左列直达该版本官方原图。对照的是已有淅语本机截图和对应组件。截图只能证明可见层级与控件位置，无法证明动画时长、帧率、真实模型结果或费用。最右列是复测要求，未通过的项目不能算入交付。

| Kona 画面 | 观察结果 | 淅语现状及复测要求 |
| --- | --- | --- |
| [分屏 · 浅色](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/assets/shots/split-panes-light.webp) | 一道暖色细线框住活动窗格，侧栏同一条目浅色选中。执行者放在发送区域，放大、关闭均留在栏头。 | [分屏](../src/Parallel.jsx) 有独立标题、目标摘要、草稿、聚焦、关闭和停止。切换时需同步核对当前焦点与目标，不能依赖边框颜色单独说明。拖动中只移分隔线，松手再改比例。方向键调宽，回车复位。 |
| [协作 · 深色](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/assets/shots/collaboration-dark.webp) | 子任务紧贴输入区，每行只保留角色、进度和必要动作。只有涉及提交的成员显示合并。 | [协作中心](../src/Hub.jsx) 可按角色汇总与比较版本，[舰队](../src/Fleet.jsx) 有成员输出和审阅。父会话内尚缺统一的最新子任务入口。应标清回传资料和合并代码的区别。 |
| [工作台 · 浅色](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/assets/shots/workbench-light.webp) | 左侧项目树，中间阅读与输入，右侧文件树与编辑器。消息尾部只显示本轮变动文件。 | 淅语驾驶舱现有左侧业务导航、中间对话、右侧通道参数。保留常用参数入口，窄屏先收起辅助区。代码任务仍缺从对话直接定位到文件行的完整编辑流程。 |
| [差异 · 深色](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/assets/shots/diff-dark.webp) | 当前行显示批注编辑区，新增、删除、选择各有颜色和符号。文件树显示各文件净变化。 | 舰队已嵌入审阅器。切换成员、文件或版本后应重新校验批注锚点。新增与删除需同时有符号标识，反馈先进入草稿。 |
| [总览 · 浅色](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/assets/shots/overview-light.webp) | 需要人处理的请求位于普通记录之前，给出动作、对象和所属项目，最近工作压成单行。 | [导航和审批](../src/Bridge.jsx)、[操作面板](../src/Operations.jsx) 已提供入口。仍缺跨项目的统一待办视图，需保留原筛选与滚动位置，长路径不能遮住拒绝或停止。 |
| [终端 · 深色](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/assets/shots/terminal-dark.webp) | 终端横跨中央与右侧，保留左侧项目树。路径、搜索、分屏和收起只占一行。 | 现有舰队输出只适合阅读。未来若引入交互终端，需一直标出实际工作目录、Shell 与所属任务，确认按键只进焦点终端。 |
| [模型服务 · 浅色](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/assets/shots/providers-light.webp) | 供应商预设和协议位于表单上方，配置与受影响的智能体之间有连线。测试、保存和读取列表为独立动作。 | [中转台](../src/Cabin.jsx) 与 [客户端请求](../src/GatewayClients.jsx) 已有主备站、凭据提示、目标模型和明细。优先用可复制的「客户端 → 站点 → 模型」文字让人核对去向，窄窗也应读全。 |
| [用量 · 深色](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/assets/shots/usage-dark.webp) | 时间、来源和项目先于数字，趋势贴近指标。协作节省估计与历史用量分开。 | 当前中转台和工具台已显示不同范围用量。实报、估算、未知和限额要分开标记，不能用零代替未上报。成本热图与跨智能体基准仍待补。 |

**视觉与交互尺度**　Kona [工作台样式](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/workbench-theme.css#L1-L39) 在卡片上收掉阴影，菜单以底色、字重和勾选表达选中。淅语保留 [本地排版与动效令牌](../src/tokens.json) 的 12 / 14 / 18 像素辅助、正文与标题层级，中文优先使用可用的无衬线字体，数字、命令和文件路径用等宽体。品牌强调色只提示当前对象和关键动作。文字区、表格和编辑区保留实底。导航、分段和弹层的局部材质应可关闭。验证时分别测试明暗主题、100% 与 125% 缩放、键盘焦点、减少动效和快速连续切换。标题栏、拖动和缩放沿用 Windows 行为。

## 日常工作路径与功能差距

### 会话、任务和多智能体协作

| 上游依据 | 淅语当前状态 | 缺口与验收条件 |
| --- | --- | --- |
| [历史归属、阅读与状态栏](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/workspace.md) | 部分 · 工作区有会话、模型、余额、上下文选项和已接收内容恢复。分屏副栏显示最近 60 条，过长单条只显示尾部。 | Kona 对已适配的引擎可按真实目录发现历史，正文默认由原工具保存，工作台保存索引。仍缺跨 CLI 分组、跟看、长列表虚拟滚动和书签轨迹的组合。搜索应说明仅覆盖已加载部分，右上角窗口容量不可当成实报用量。 |
| [排队与插话](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/ComposerQueueBar.vue)、[目标进度](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/NativeGoalBar.vue) | 部分 · [工作室](../src/Studio.jsx) 能从草稿进入分工、复核与审批，[模板](../src/StarterLibrary.jsx) 支持预览插入与撤销。 | 缺运行中消息队列、插话、退回编辑与原生目标的统一状态。引入后逐项检查目标会话，取消队列时不能同时中止正在生成的一轮。 |
| [工作总览与验收](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/work-overview.md) | 部分 · 看板可派发、送审、完成和重开。组队证据绑定执行成员、修订、差异、状态、模型和依赖证据。 | Kona 有按轮结果、文件快照、工具退出码与验收时复核 Git 指纹。淅语的证据位置和复核结论由人填写，未自动检查证据文件。普通看板的完成操作也不能替代版本验收。 |
| [子任务与依赖队列](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/work-overview.md) | 部分 · [组队计划](../src/squad-model.cjs) 选同工作区 1 至 12 个待办，每批复核后放行。[预算](../src/fleet-budget.cjs) 按每位成员预计分钟数相加。 | Kona 的单层子任务上限为 16，可限制并发为 1 至 4。淅语仍缺等效后台暂停、继续、单项取消与父子卡回传。进程重启、任一任务失败或证据过期后不能自行重放。 |
| [角色编排](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/CollaborationPresetSheet.vue)、[任务模板](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/TaskPresetLibrary.vue) | 部分 · 协作房间可复用分工、职责、依赖和非私密笔记。工作室确认后再交舰队。 | 缺按角色固定工具声明版本、最小上下文、只读评审和批量回传的统一界面。变更模板不能追改已派发任务，角色文字不得提升权限。 |
| [多路对照](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/MultiAgentComparePanel.vue)、[讨论和盲审](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/BlindReviewPanel.vue) | 部分 · 舰队有同目标赛马，协作中心可对比版本。[文字用例](../src/Insights.jsx) 与 [本地视频盲评](../src/video-compare.jsx) 是两类独立评估。 | 缺编码任务匿名盲答、只读评审、多轮修订、结论转任务和采纳后归档候选的统一链路。盲审阶段不得通过模型名或导出文件名泄露答案。 |
| [事项收件箱](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/IssueInboxPanel.vue) | 缺口 · 看板能本机录入任务。 | 未见 GitHub Issues、Linear 与本地灵感聚合的等效入口。外部同步应按项目隔离、保留来源，回写评论另行确认且断网不重发。 |


### 文件、Git 和执行环境

| 上游依据 | 淅语当前状态 | 缺口与验收条件 |
| --- | --- | --- |
| [文件与编辑器](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/workspace.md) | 部分 · [工作区工具](../src/Vault.jsx) 允许选定目录，在预览和复核后处理文稿与快照。 | Kona 支持文件树、图片和 Markdown 预览、CodeMirror、代码行引用与每会话最多 24 个内容标签。淅语缺一体化源码编辑器。保存前必须识别外部改动、保留草稿、避免覆盖正在写入的文件。 |
| [文件内容查找](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/files.ts#L492-L524)、[跨项目搜索与审计](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/GlobalSearchAuditSheet.vue) | 部分 · [工作区搜索](../src/Workspace.jsx)、[资料库规则](../src/decisions-view.jsx)、[工具审计](../src/Vault.jsx) 可分别定位内容。 | 上游接入说明称无全局文件内容搜索，但源码存在受范围、条数和时间约束的工作区文本检索。按有界检索记，不推定整机索引。淅语仍缺结果统一跳转和截断说明。 |
| [差异与暂存](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/git-workspace.md)、[选行处理](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/git/line-selection.ts) | 部分 · 舰队按成员显示文件、输出、工作树、差异与审阅。 | 缺工作区、暂存区、本轮、会话、提交与分支多视角，以及按块或行暂存、撤销暂存。写入前需重新核验文件、HEAD 与索引。批注反馈不能隐式提交。 |
| [三方冲突](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/GitConflictPanel.vue)、[Git 操作](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/git/operations.ts) | 缺口 · 已有审阅入口无法替代冲突编辑。 | 共同祖先、左右版本、块级选择、保存与标记已解决应分别验证。合并、变基、拣选、还原的继续和中止需独立预览及恢复副本。 |
| [分支与历史](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/git/history.ts)、[工作树清理](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/WorktreeManagerPanel.vue)、[手动合并](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/WorktreeMergeSheet.vue) | 部分 · 舰队按成员建立独立工作树，创建和合并可走审批。 | 仍缺可浏览的历史图、按文件追溯、跨提交对照、占用检查、孤立副本清理和常规或压缩合并的统一管理。上游有手动合并，回传结果本身不等于合并分支。 |
| [远程同步](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/git/sync.ts)、[推送](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/git/push.ts)、[GitHub PR](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/PullRequestPanel.vue) | 缺口 · 未找到同等的用户可见远程检查和 PR 生命周期。 | 只读查看本地缓存与联网复核分开。推送仅允许新分支或快进。创建草稿 PR 要预览、确认、持久记录、断网先重查。上游真实托管账号仍需另验。 |
| [后台与终端](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/workspace.md) | 部分 · 支持在终端安装工具，[启动检查](../src/Polish.jsx) 可复核中断操作和内存趋势。 | 缺每项目 3 个、全局 8 个的独立 PTY、分屏搜索、实时目录和重连。Kona 的关窗保活依赖后台进程存活。淅语未承诺关窗后继续执行。 |
| [网页预览](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/BrowserPanel.vue) | 部分 · [网页动作](../src/Media.jsx) 在独立窗口录制与回放本机静态网页，关闭联网、脚本、填表和下载。 | 未提供同一工作区中可登录、可访问 localhost 并引用链接的网页标签。保留当前离线模式，将来另设预览需要隔离 Cookie、权限和 IPC。 |

### 技能、MCP、配置与治理

| 上游依据 | 淅语当前状态 | 缺口与验收条件 |
| --- | --- | --- |
| [来源扫描与运行时核验](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/agent-capabilities.md) | 部分 · 目录有本机技能、导入、GitHub 发现和启停。工具台可保存技能正文，插入草稿。 | 需区分磁盘候选、已启用和当前进程真实加载。Kona 也仅对空闲 Codex 提供特定核验。仍缺按项目根扫描、来源漂移比较、技能包、跨引擎同步预览与恢复。 |
| [能力市场](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/CapabilityDiscovery.vue)、[批量操作](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/CapabilityBatchPanel.vue) | 部分 · [工具台](../src/Tools.jsx) 具备技能、插件和操作记录入口。 | 缺 skills.sh、SkillHub、魔搭、mcp.so 与本机包缓存等来源的统一预览。对同名配置必须显示目标文件，保留各自启停状态，禁止自动运行附属脚本。 |
| [MCP 配置](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/McpConfigurationPanel.vue)、[跨来源传递](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/mcp-transfer.ts) | 部分 · [MCP 调用](../src/live/vault-mcp.cjs) 仅本机 Streamable HTTP，操作内复用连接，逻辑会话与停止信号分开，最多并行五项。 | Kona 能管理 stdio、HTTP、SSE、WebSocket 配置，支持 JSON、JSONC、TOML 等来源。淅语未提供全部跨引擎写入和运行时加载。配置格式支持也不能代替工具调用验证。 |
| [项目治理](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/PlatformGovernanceSettings.vue)、[策略实现](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/platform-governance.ts) | 部分 · [设置](../src/Preferences.jsx) 有全局急停、审批和外部智能体访问偏好。[项目规则](../src/decisions-store.cjs) 保留来源、修订与撤销。访问偏好尚未在所有执行路径强制执行。 | 缺统一项目覆盖策略、命令规则、质量校验、有限修订、自动交叉审查和工作树初始化。新项目脚本、忽略文件复制与新外发目标应分别确认。复测时不可只检查开关状态。 |
| [编排服务](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/orchestration.ts)、[编排 MCP](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/orchestration-mcp.ts) | 部分 · 工作室预览分工，协作中心支持交接，舰队执行和评审。 | 未形成自动注入编排工具、并行结果合并、按需唤醒主控的通路。应记录来源、目标、调用次数及是否实际唤醒，审批不可继承。 |
| [外部通知、定时巡检与预算](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/PlatformGovernanceSettings.vue#L773-L875) | 部分 · [本机提醒与协作](../src/Relay.jsx)、预算提醒、组队预算和网关限额各有范围。 | 缺外部 Webhook、定时创建隔离工作树巡检和按预算暂停队列的统一管理。提醒事件不应自动变为执行授权。 |
| [审批伴侣](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/companion-server.ts)、[远程主机](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/remote-hosts.ts#L73-L180) | 缺口 · 淅语本机代理、离线同步与局域网审批服务的权限不同。 | 上游有移动审批、SSH 探测、仓库检查与远程工作树代码，尚不足以证明任意远端智能体执行。淅语应保留本机默认值，不随本地网关开放远程权限。 |
| [设置与快捷键](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/settings.md)、[更新](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/AppUpdateSection.vue) | 部分 · 支持搜索设置、浅深配色、局部玻璃、减少动效、代理、任务归档与快捷操作。9.3.2 便携预览与旧数据隔离，未接入自动更新。 | 差距包括多语言、主题成对导入导出与对比度校正、字体密度、快捷键清单、工作区布局恢复。保留淅语 Ctrl+K 与看板 G，输入法组词和文本框中不抢快捷键。 |


### 用量、额度与故障处置

| 上游依据 | 淅语当前状态 | 缺口与验收条件 |
| --- | --- | --- |
| [42 个用量来源](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/shared/src/usage-sources.ts#L1-L5)、[统计口径](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/usage-dashboard.md) | 部分 · [站点用量](../src/Cabin.jsx) 可选今天、7 天和 30 天，按日呈现请求、Token、费用与失败。工具台另记本地推理。 | 采集来源数与可执行引擎数无关。淅语未采集同等范围的外部日志。若扩展，按授权来源增量读取，仅保留必要统计及去重依据，禁止保存提示词和工具输出。重复读同一文件或大文件断点续读不得重复计费。 |
| [用量看板](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/UsageDashboard.vue)、[价格编辑](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/UsagePriceEditor.vue) | 部分 · [月度预算](../src/Usage.jsx) 按已记录费用提醒，不主动停止任务。 | 缺按来源、项目、时段、周期环比、年度热图和小时下钻。多币种换算、汇率日期、缓存读写、未分类和估算要分开。修改模型别名或单价前先预览影响，不能覆盖服务商实报。 |
| [效能基准](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/AgentBenchmarkPanel.vue) | 部分 · 文字用例对照、人工复核、估计工时与用量分散记录。 | 缺按引擎展示样本量、平均时长、质量校验通过率、采纳率和费用的横向比较。仅对同类任务作比较。精简上下文、批量回传等节省值必须有估算依据，避免相加重复。 |
| [底部额度栏](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/apps/web/src/components/AgentStatusBar.vue) 与 [额度来源](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/usage-dashboard.md) | 部分 · 交接预览展示站点余额和更新时间，记录超过半小时标记过期。网关客户端有今日请求、已上报 Token、并发数和速率限制。 | 缺 Codex 和 Claude 订阅窗口、Antigravity 额度及 DSH 原币余额等原生读数。站点余额、客户端上限与个人套餐必须分别命名。刷新失效时保留来源与时间，未知不补成满额，退避时不反复联网。 |
| [限流后选择备用账号](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/packages/service/src/manager.ts#L1508-L1527) | 已有不同范围的实现 · [网关客户端](../src/live/gateway-clients.cjs) 可事先绑定同模型的另一份凭据。主路上游返回 429 后，冷却窗口内下一次请求才走后备。对话交接仍需人确认。 | Kona 可选在失败后切换所选账号并提示重发。淅语不扩大到全应用。验证本地限额拦截、上游限流、已收到部分输出、取消与重启五种情况，分别检查去向、次数及已存内容。 |
| [原生历史与恢复](https://github.com/konnga/kona/blob/4d99c9ed36b2ea4aa5e2ddea621260c5bc3ec6d3/docs/zh-CN/workspace.md) | 部分 · [接收进度](../src/chat932/chatCheckpoints932.js) 与中转台输出记录支持保留部分正文或标出仅有状态。 | 断流后先检查已保存片段，恢复到草稿由人决定是否发送。不能推断上游仍保留推理状态。验证退出前最后一段可能未写入、取消后不重复续传和导出内容完整性提示。 |

## 建议按风险顺序验收

| 顺序 | 场景 | 放行条件 |
| --- | --- | --- |
| 1 | [分屏](../tests/parallel-ui.cjs)、[会话交接](../tests/handoff932.test.cjs)、[路由](../tests/route932.test.cjs)、[网关客户端](../tests/gateway-clients.test.cjs) | 用两套隔离工作区和本机测试服务，分别覆盖并发、切焦点、取消、重复点击、凭据变化、429 和中途断流。核对每一笔请求的目标与次数，原会话和未发送文字不串栏。 |
| 2 | [组队](../tests/squad.test.cjs)、[工时预算](../tests/fleet-budget.test.cjs)、[规则](../tests/decisions.test.cjs) | 用相同工时预算比较不同编队。超额不放行，等额只允许进入复核。上游任务修订、项目切换、证据过期后，下游不得沿用旧验收。 |
| 3 | [MCP](../tests/mcp932.test.cjs)、[交互](../tests/interaction932.cjs)、[视频盲评](../tests/video-compare.test.cjs) | 核对并行调用的会话与结果，单独停止不能影响其他任务。反复拖动、收起和切换后仍能输入。实际对照需记录主题、缩放、样本量和起止状态。 |
| 4 | 未来的外部账号、插件写入、终端、Git、远程与自动化能力 | 各自独立验证权限、失败恢复、明确的退出方式和异常后不自动重放。开源项目提供此功能本身不能代替本机验收。 |

本表只列源码覆盖与复测标准。通过、失败和未验证范围以对应构建的成品验收记录为准。
