# Agent2API 与淅语 · 客户端、额度和请求去向

**调研基线**　[Agent2API v3.7.5 发布记录](https://github.com/aimod-cc/Agent2API/releases/tag/v3.7.5) · [固定源码 50281f8](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/docs/README.zh-CN.md) · 淅语 9.3.2-local.1 工作树。对比对象是这个版本的桌面入口、接口文档和公开图片。未安装第三方程序，未使用个人账户发起请求。下文“已有”表示能定位到代码，构建是否通过、上游实测情况以验收记录为准。

一名用户给两个本机应用分配额度时，最常问的是「谁在用」「为什么被拒」「下次会到哪里」。建议把三件事放在中转台同一处完成。日用量留在客户端行，请求详情留住发生当时的选择。核账再进入额度页，避免在多个页面间对照三个不同口径的数字。

## 逐页对照

按[侧栏注册表](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/sidebar-layout.js#L71-L102)的四组逐一核对。各行标题链接直达相应的页面实现。交互项据页面控件和文档整理，出现按钮不代表所有上游都实现了相应能力。

### 概览

| 入口与主要工作 | 淅语的对应能力与差距 | 页面取舍和细节 |
| --- | --- | --- |
| [对话](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/assistant-page.tsx)　会话历史、双栏对照、按 Key 切模型和推理强度、工具、贴底跟随 | [驾驶舱](../src/Bridge.jsx)已有对话和通道选择，[交接](../src/Handoff.jsx)能选择性继承上下文。缺同题并排、每栏独立 Key 和取消状态 | 每栏标题固定显示目标和状态，比较前明确将产生几次请求。向上读历史时暂停贴底，在输入区上方出现「回到最新」 |
| [报表](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/report-page.tsx)　请求与成功率、Token、缓存、历史热图、趋势、账号与供应商排名、消耗和额度来源 | [用量](../src/Usage.jsx)与[司库](../src/Treasury.jsx)提供用量和站点视图。客户端今日计数另存。缺从单一客户端贯穿供应商、账号、模型的多维分析 | 先选时间和范围，再看次数、Token、错误分布。把每项样本数、缺报率和数据时间放在图旁，保留可读的表格 |
| [账号](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/accounts-page.tsx)　分组、筛选、排序、多选、增删改、状态和额度查询、失败重试 | [中转台](../src/Relay.jsx)有站点和凭据，[通道](../src/Channels.jsx)有可调用性。对第三方本机登录态、批量导入和统一维护的覆盖有限 | 站点行展开凭据，仅列尾号、状态、最近检查和下一步。批处理明确选中数及失败项，默认不读取浏览器或 CLI 登录文件 |
| [签到中心](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/checkin-page.tsx)　按站点签到、计划与补签、结果记录、插件动作、兑换和中止 | 站点同步与工具提醒可复用。缺覆盖各供应商的签到、补签和兑换执行器 | 只给明确支持且已获授权的站点显示动作。将「计划」「已执行」「待核对」分开，响应丢失后先查结果，避免重复兑换 |

### 转发链路

| 入口与主要工作 | 淅语的对应能力与差距 | 页面取舍和细节 |
| --- | --- | --- |
| [路由](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/routing-page.tsx)　模型映射、路由组、优先级与轮转、亲和、全局错误规则、并发、特殊请求策略和回放 | [客户端引擎](../src/live/gateway-clients.cjs)支持固定目标和显式同模型后备。缺多候选评分、分组调度和完整决策树 | 优先显示本次实际去向。单独列出「下次新请求」的冷却截止时间。模拟路由只读且不发包，重发需要单独确认 |
| [模型管理](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/models-page.tsx)　拉取模型、别名、规格、来源、可见性、倍率、费用与部分供应商分时规则 | [目录](../src/Catalog.jsx)和[通道模型](../src/channel-model.cjs)能定位模型及站点。缺统一版本化别名、分时价和变更影响预览 | 分开展示公开名、上游 ID 和协议。修改别名时预览受影响客户端。缺单价或缓存费率时保留原始用量 |
| [Agent 配置](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/agent-page.tsx)　选择客户端与配置位置、本地或远端目标、导入、切换、提示词、压缩策略及恢复 | [智能体中心](../src/Hub.jsx)和[聊天路由](../src/chat932/chatRoute932.js)已有部分运行路径。旧版适配器仍有写配置、备份和回退分支。缺通用的逐项变更预览 | 优先一次性复制本机端点与专用令牌。改写用户配置必须先列文件位置、差异和恢复办法，作为单独操作 |
| [MCP 与技能](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/tools-page.tsx)　按适配器管理工具、搜索、视觉能力、导入安装、作用域与版本状态 | [工具台](../src/Tools.jsx)和[MCP 服务](../src/live/vault-mcp.cjs)覆盖部分连接与工具操作。缺各运行时格式的统一安装、漂移比对与撤销 | 一行一个连接，分别标明项目、运行时、传输和最后探测。将安装、启用和调用分成三次独立授权 |
| [网络代理](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/proxies-page.tsx)　按协议管理代理、导入与筛选、批量测试、关联使用情况及 EasyClash 入口 | [本机网关](../src/live/loopback.cjs)管理入站接口。缺独立出站代理池和批量探测 | 出站网络放高级设置，显示影响的站点与测试时间，避免把代理地址填到模型地址里。隐藏 URL 中的凭据 |
| [网关 Key](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/keys-page.tsx)　按提供商、账号、分组和模型设置允许或排除项，启停、批量操作、有效期、并发和日周月及总量限制，列表展示今日用量 | [客户端界面](../src/GatewayClients.jsx)已有创建、复制、轮换、限额调整、撤销和请求明细。当前按单一主目标授权，可设同模型后备。缺持久身份、到期、周月累计和成组策略 | 默认行直接比较今日次数、Token、在途和主备。表单先命名、选目标，再填限额。删除时说清令牌失效范围与历史保留 |
| [文档](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/docs-page.tsx)　内置客户端配置步骤、协议示例、端点复制和帮助 | [本地使用说明](932-sources.md)能解释流程。缺按当前端口、当前客户端和协议生成的交互式指南 | 当前行展开「如何接入」，按协议显示基础地址、模型和占位令牌。复制示例时永远不内嵌密钥，单独复制令牌 |

### 诊断与系统

| 入口与主要工作 | 淅语的对应能力与差距 | 页面取舍和细节 |
| --- | --- | --- |
| [请求日志](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/requests-page.tsx)　请求时间、端点、传输、状态、在途、详情与定位 | [明细](../src/GatewayClients.jsx)可按客户端、站点、模型、状态和 ID 查找，记录协议、用时、凭据引用和主备。缺长历史、完整阶段耗时、候选淘汰原因 | 首行显示结果、目标和用时。展开按「准入 → 选择 → 响应」解释，失败在第一处停止。默认只展示元数据 |
| [日志](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/logs-panel.tsx)　运行日志、级别筛选、导出和清理 | [监控](../src/live/monitor.cjs)与[本地审计](../src/live/vault-audit.cjs)有独立记录。缺跨模块同一请求串联和统一脱敏导出 | 业务请求与程序故障不同页签。诊断包先预览字段、时间范围、大小和隐藏项 |
| [定时任务](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/scheduled-jobs-page.tsx)　计划表达式、任务和脚本、运行记录及控制 | [工具台](../src/Tools.jsx)可管理提醒。缺等价的脚本调度、授权和执行历史 | 提醒留在工具台。执行计划要提供下一次本地时间、错过时规则、重叠保护、取消和权限说明 |
| [自动维护](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/tasks-panel.tsx)　凭据维护、目录更新、预热及运行状态 | [站点同步](../src/live/relay-sync.cjs)提供数据刷新。缺统一的后台维护编排和预热预算 | 每项列出实际网络行为和上次结果。分开控制只读同步与可能付费的预热，后者默认关闭 |
| [插件](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/plugins-page.tsx)　目录、来源、安装、更新、权限、额度与区域适配 | [插件服务](../src/live/vault-plugins.cjs)与本机审计可复用。缺等价源管理和供应商适配生态 | 先展示来源、版本、访问对象和命令范围，再给安装按钮。增加权限时重新确认，撤销后清理残留授权 |
| [设置](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/settings-page.tsx)　外观、导航编排、服务与认证、登录退出、验证码和 IP 保护等 | [设置](../src/Preferences.jsx)已有主题与偏好。本机代理绑定回环，未开放远程管理、浏览器后台或公网部署 | 将仅本机边界写在启动处。按个人习惯隐藏低频项，同时保留固定设置入口、搜索直达、恢复默认布局 |

## 接口和额度的真实边界

[官方接口说明](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/docs/README.zh-CN.md)还覆盖无桌面服务、容器和浏览器管理等形态。淅语本轮只对比 Windows 本机工作台。不要把兼容上游协议、把同一台机器上的不同客户端分开、让外部设备远程访问混在一个开关里。

| 项目 | 对照结果与验收要点 |
| --- | --- |
| 协议 | Agent2API 说明覆盖 Chat、Responses、Messages、图片生成与编辑、语音等。淅语网关在 127.0.0.1 提供带令牌的模型列表和 Chat、Responses、Messages 请求，限制请求体与总并发。独立多媒体页面不代表网关提供图片或语音接口。按每种协议分别核对串流、取消和错误体 |
| 余额 | Agent2API 的[只读额度接口](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/docs/quota-api.zh-CN.md)默认关闭，只读取已采集快照，不主动查上游。淅语已有站点余额与时间提示，尚未提供同样的外部接口。建议先明确缺失、过期、来源和可查看范围，避免普通客户端读取其他账户 |
| 临时令牌 | 当前有默认令牌和最多 24 个专属客户端，专属令牌及绑定保存在内存。关闭后需重新建立。SQLite 按本机日期和名称保留统计，同名重建会沿用当日用量。令牌轮换不清空用量。默认令牌不能替代专属客户端的细粒度限制 |
| 计数 | 开始放行时记一次，已放行后上游失败也会计数。本机按每分钟、日次数、日 Token 和并发拒绝的请求不增加次数。Token 来自已收到的用量回报，缺报、长流或并发均可能使计数滞后。不能据此承诺硬性费用封顶 |
| 限流 | 本机限制可返回 429 及等待提示。主目标返回上游 429 后，只有已选后备的客户端才在冷却时段把后续新请求送往同模型的另一凭据。旧请求不会自动重发。凭据或地址发生实质变化时需要重新绑定 |
| 持久记录 | 当前最多留存 200 条，状态接口取最近 100 条。重启前未结束的请求需人工核对。未经准入的所有身份错误没有完整审计链。将请求 ID 与名义目标、实际转发、上游响应分开看，不能从失败行推断已扣费 |

## 视觉和交互落点

1. **一张表回答日常问题。** 参照[账号表](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/accounts-list-light.webp)、[客户端表](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/keys-list-light.webp)、[新建表单](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/keys-create-light.webp)与[表格组件](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/islands/table-shell.tsx)。固定名称列，数值采用等宽数字并右对齐，宽屏显示操作，窄屏折入行菜单，重要状态保留文字。窄表展开详情时保持原行可见。教程图片的圈注与说明浮层不属于产品组件。
2. **让每次选择都可解释。** 参照[路由配置](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/routing-config-light.webp)、[回放](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/routing-replay-light.webp)和[接入指引](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/clients-agent-light.webp)。主备使用明确的文字标签，凭据只露可辨认的非敏感部分。为本地拒绝、上游拒绝、连接失败和中断后未知分别给出可执行的下一步。复制 ID 后原位反馈，关闭详情回到触发行。
3. **低频管理逐级展开。** 参照[模型编辑](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/models-edit-light.webp)、[插件目录](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/plugins-catalog-light.webp)与[来源](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/assets/docs/zh-CN/plugins-sources-light.webp)。列表保留名称、适配范围和风险。编辑时右侧展开表单，保留查询状态，保存时只更新受影响的行。按钮只在写入期间阻止重复提交。
4. **数值要可核查。** 对比[总览](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/assets/screenshots/report-overview.png)与[趋势](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/assets/screenshots/report-trends.png)。趋势图下放可复制数据，显示统计窗口、时区和更新时间。点击异常点带时间与客户端条件回到请求明细。无数据时保留文字说明，不绘制模拟趋势。
5. **采用淅语现有尺寸。** 对方[主题](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-kit/styles/theme.css)使用 OKLCH、中性色和蓝色主操作，基础圆角 14px，界面和代码采用不同字体。[侧栏](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui/sidebar-layout.js)和[延迟加载](https://github.com/aimod-cc/Agent2API/blob/50281f8cb6b0d5162ecaa070b8c0886968995315/desktop-tauri/ui-islands/src/island-lazy.ts)也值得借鉴。淅语沿用[令牌](../src/tokens.json)的 14px 正文、12px 说明、34px 控件，列表和编辑区实底。首次打开明细按需加载，筛选和关闭不触发全页刷新。焦点、悬停和按下用边线或底色区分，减少动态效果时立即切换。

## 建议的验证顺序

- 用两个虚构客户端和本地模拟上游制造同一秒的本地限流与上游限流，核对请求 ID、实际命中次数、冷却及恢复时间，另查未授权目标是否收到任何请求。
- 重复轮换、撤销、重建、跨日和重启，核对历史、在途与令牌的寿命。模拟流式输出只返回部分文字或完全没有用量，确认报告不会把未知当作免费。
- 1280×800 与窄窗口、浅深色、高缩放和键盘逐项检查。验证输入焦点、筛选、滚动锚点和返回路径，截图需隐藏真实凭据与私人地址。
- 长期依赖统一客户端身份、授权和审计后，再考虑周月配额、历史报表和外部快照。远程访问、自动签到、脚本和凭据导入需要分别界定授权范围。

本对照使用公开资料和源码观察。未复制 AGPL 项目代码、商标、截图或教程标注到淅语。另见 [Kona 的运行时和工作区对照](932-kona.md)。
