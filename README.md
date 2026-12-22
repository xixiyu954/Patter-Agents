> **本分支为 v6.3.0-beta.1 便携预发布。** 请使用 [studio 目录中的构建、下载与验收说明](studio/README.md)。以下保留早期版本文档。

# Patter · 淅语

> 灵境中枢驾驶舱、双档位推理控台、可视化任务看板、中转站额度池与多智能体生态工作台。

Patter · 淅语是一款 Windows 桌面 AI 多智能体工作站（Electron），把多个模型中转站、外部编程智能体与本地任务编排收进同一个驾驶舱：统一管理额度与价格、按任务档位调度推理、在看板上跟踪每个智能体的执行状态，断线时自动切换可用线路。

视觉主题为「雨过天青 · 粉墙水镜」——宋代汝窑天青瓷釉色 × 苏州博物馆粉墙黛瓦几何折线 × 液态水镜材质，设计契约见仓库根目录 [`DESIGN.md`](./DESIGN.md)。

## 下载

- 下载站（Windows 10/11 x64 安装包）：https://patter-releases.chenovo495666.workers.dev/
- 当前版本：**v6.1.3**（2026-12-20，「天青听雨」动效系统：背景雨丝/水面涟漪/雾气、月洞门光晕呼吸与旋转、水箱水波流动、卡片入场 stagger、视图切换过渡、悬停浮起+高光扫过、选择器浮层展开、对话流式打字光标/墨迹晕染、KPI 数字滚动、朱砂印章落章；窗口失焦/隐藏暂停循环动画，尊重 prefers-reduced-motion；上一发布版 v6.1.2，无代码签名，与此前版本一致）
- 支持从 v5.0.0 / v5.5.0 / v5.6.0 无损覆盖升级或应用内差分增量更新（`appId` 与 NSIS GUID 保持冻结一致）

### 自动更新

应用内增量更新基于 electron-updater（generic provider），更新 feed 为 `https://patter-releases.chenovo495666.workers.dev/win`（`latest` / `beta` 双通道）。应用启动后自动检查（可在设置中关闭），发现新版本后由用户确认下载，退出时安装。本地数据存放在 `%APPDATA%\Patter\data\`（SQLite），卸载默认保留用户数据。

## 核心功能（v5.0.0 现网）

- **中转站额度池与比价**：多家中转站/账号统一入池，余额、用量、模型价格集中比对，按成本与健康状态选路。
- **双档位推理控台**：同一任务可在快速档与深度推理档之间切换，档位与模型能力矩阵联动。
- **可视化任务看板**：任务、子任务与智能体执行状态看板化呈现，流式输出实时可见。
- **断线 failover**：线路健康监测与冷却机制，单站故障时自动切换到可用凭证继续执行。
- **编程计划与外部智能体生态**：编程计划编排，接入 Claude Code、Codex、Antigravity 等外部智能体（目录见 `out/shared/externalAgentCatalog.js`），外部智能体使用各自的云端直连配置（v6.1.1 起本地网关已移除，桌面端纯云端直连、不监听本机端口）。
- **技能中心**：内置技能 + GitHub 技能安装，技能信任分级与静态检查。
- **应用内增量更新**：见上。
- **本地优先**：数据与密钥存本机 SQLite + 系统密钥库加密（Windows DPAPI），无云端账号体系。

## v6.1.3 重点更新（天青听雨 · 动效系统）

- **环境活感**：背景斜雨丝（双层雨幕 + 可见雨线）+ 水面涟漪扩散 + 雾气光晕漂移 + 底部水线流动；推演中雨势与涟漪增强。环境层位于内容之下、不挡交互。
- **月洞门与水箱**：光晕呼吸、金色虚线环旋转、五节点错峰入场+浮动、完成时三重涟漪+朱砂「成」印落章；水箱三层水波错速流动、液面扫光、气泡上浮。
- **交互动效**：卡片/列表 stagger 入场、视图切换过渡、悬停浮起+高光扫过、按钮按压回弹、通道选择浮层弹簧展开、弹窗/抽屉/Toast 入场、对话流式打字光标+墨迹晕染、KPI 与站点余额数字滚动。
- **性能守则**：仅 transform/opacity 合成层动画；窗口隐藏/失焦暂停循环动画；`prefers-reduced-motion` 全停并保留静态结构。

## v6.1.2 重点更新（汝窑天青 · 苏州博物馆 OS 视觉重做）

- **视觉重做**：字体本地打包离线加载（书法大标题/朱砂印章/金色细线），天青渐变底 + 博物馆几何折线背景层，水镜玻璃卡（backdrop blur + 天青边 + 顶部高光），字号层级拉开、密度降至约 4/10，月洞门水镜与液态水箱强化。
- **选择器防截断**：智能体/中转站/分组/模型来源行、路由芯片、通道按钮与浮层行全部可换行完整可读，芯片与按钮不再互相覆盖，1280×720 → 2560×1440 各档不截断。

## v6.1.1 重点更新（纯云端直连 + 来源标注验收版）

- **本地网关移除**：删除界面上的本地桥接开关与状态入口；启动时不再按历史设置自启本地网关，`gateway:toggle` 恒保持关闭，也不再把本地网关地址写入外部 CLI 配置。桌面端所有对话、路由与适配器纯云端直连，不占用本机端口（IM 远程桥接开关显式开启时仍需本地 webhook 接收端，默认关闭）。
- **全界面来源标注与通道切换**（6.1 引入、6.1.1 验收）：左下通道选择器、右上路由胶囊、Orca 舰队与看板统一标注智能体来源 + 中转站 + 分组/倍率 + 模型，可直接切换通道；倍率未回传时如实标注，不伪造。
- 版本号由 6.1.0 升至 6.1.1，保证差分更新干净；`appId`、NSIS GUID 与更新 feed 不变。

## v6.1.0 更新（天青水镜 × Orca 多智能体舰队指挥舱）

- 底部 Dock 新增「灵枢舰队」：独立 Git Worktree 并行分屏、逐行 Diff 批注退回、统一审批门禁抽屉、双层司库额度护栏。
- 全界面智能体来源标注与通道直接切换（见 v6.1.1 说明）。

## v6.0.0 更新（天青听雨 · 玉兆灵枢）

- 后端流式根治：非流式长推理超 Node 响应头超时，改默认 `/v1/responses` 流式 SSE。
- 移除本机旧密钥，DPAPI 入库新密钥并测活；云端直连不占用本地端口。

## v5.6.0 重点更新（云端直连默认 + 四大生产适配器接线 + Windows 工程工具补齐）

- **默认云端直连（取消强制本地 `:8787` 网关）**：桌面端所有中转站对话、模型路由与适配器默认直接联网调用云端 API，正常启动不再监听 `127.0.0.1:8787`；左下角状态栏更新为绿点「云端直连」与实时应用版本号 `v5.6.0`。本地桥接（`:8787`）改为设置中按需开关（仅供外部 CLI 如 Codex / Claude Code 需要桥接时开启）。
- **四大生产适配器全量接线（`out/main/services/productionAdapters.js`）**：
  - `createProductionModelAdapter`：复用 `costRouter` + `NetworkProxyService.fetch` + `protocolCompat`，接入 Native Agent Runtime 与 Agent Fleet（未配置 Key 时严格失败关闭 `NO_ACTIVE_API_KEY`）。
  - `createProductionVisionProvider`：Windows 静态 PowerShell 窗口级截图（前台窗口复检 + `CopyFromScreen`，不抓全屏）与多模态 GUI 规划器。
  - `createProductionAcpReviewer`：按 `generatorModel` 排除同源模型执行异构审阅，单卡委托审批。
  - `createProductionImTransport`：飞书（`X-Lark-Signature` SHA-256 + `url_verification`）、企业微信（`msg_signature` SHA-1）、Telegram（`X-Telegram-Bot-Api-Secret-Token`）官方验签 + 去重持久化 + `POST /im/webhook/:provider`。
- **Windows 工程工具补齐**：`workspace.grep` 新增无 `rg` 环境的纯 Node BFS 检索回退（排除敏感路径/二进制/1 MB 上限），`toolRegistry` 危险命令前置硬拦截（`rm -rf /` 恒返 `APPROVAL_HARD_DENY`），`verify:stage3` 在 Windows 达 `138/138` 全通。
- **苏州界面与交互精修**：修复园林/迎宾全屏模式 `z-index` 层级遮挡，新增「工作站」与「生态 · 苏州」双抽屉互斥关闭，并补充 `npm run verify:wiring` 专项验证（全量 526 项测试 0 失败）。

## v5.5.0 基础能力（阶段 1–7 已集成，51 个特性开关出厂默认全关）

v5.5.0 在 v5.0.0 基线上分阶段完成三组升级（Core / Workstation / Ecosystem）。**重要说明：新能力全部由特性开关控制，51 个开关出厂默认全部关闭**（开关注册表 `src/main/featureFlags.ts`，其中 3 个破坏性/降级不兼容项被锁定、真实用户库上不可开启）；开关全关时加载原件渲染层冷回退，行为与 v5.0.0 完全一致。以下如实标注已集成能力与尚未接线的边界：

已集成（阶段 1–7，默认关）：

- 数据库加固：生产级 SQLite PRAGMA、迁移前一致性备份、迁移台账与索引（`sqliteHardening`）。
- 安全底座：Vault 容错读与严格模式、IPC 发送方校验、主窗口/登录窗强化、Windows 外部 CLI 受控执行（去掉 `shell: true`）。
- 本地网关治理：Host 校验、请求体上限、严格 CORS、本地鉴权、用量计量、熔断（各自独立开关；开启鉴权前需先配置强 key 并同步外部工具）。
- 协议兼容：请求净化、400 自愈、工具名编解码、代理私网绕过、SSE 空闲看门狗。
- Codex 配置非破坏性局部修补（此项为默认开的修复：预览脱敏、双文件快照与回滚）。
- 流式合批与快照重同步底座、项目记忆相关性检索、附件文本解码/图片优化、多模态构建、工作区智能扫描与自适应提示词增强。
- 统一审批底座：确定性风险分类 + 单次临时审批 + 文件级 Undo 检查点（无 UI；命令/MCP/网络副作用不可 Undo）。
- Skill 整目录包安装与锁校验、工程工具（grep / applyPatch / 受控 runCommand，非 OS 级沙箱）、MCP HTTP 客户端工具（stdio 真实启动未开放）、Git Worktree 隔离与 ACP 异构评审（真实 bridge 未开放）、跨工具配置同步协调器。
- 依赖瘦身：运行时仅保留 diff / yaml / zod / electron-updater；Electron Fuses 实验开关（构建期，默认不翻转）。

- 工作站数据库与 Native Agent 内核（阶段 4）：四张工作站表（workflows / workflow_runs / workflow_step_logs / gui_audit_events）+ Repository（校验/CAS/原子 claim/中断恢复/结构化脱敏），与既有迁移共用一次备份+完整性检查、拒绝异构表绝不自动修复；Native Agent 执行骨架三重互锁统一审批、工具唯一经 ToolRegistry 审批管线。**生产模型适配器尚未接线**（`NATIVE_MODEL_NOT_WIRED` 失败关闭），checkpoint/产物验证缺失。
- 工作流调度（阶段 5）：DAG/cron（五字段+IANA 时区、错过不补跑）/file_watch 调度器，父运行终态归调度器、原子 claim 绑定工作流版本，script/GUI 节点逐次审批，六条件启动门禁任一不满足零触发。
- 受控本地脚本与 Windows GUI 自动化（阶段 5）：`script.run` 逐次审批、绑定脚本 SHA-256、明示非 OS 沙箱；GUI 引擎白名单默认空、逐动作前台复检、急停锁存、审计先行。**生产 vision 未接线**（`GUI_VISION_NOT_WIRED`，工具不注册），Windows 真机未验。
- HUD / Workflow Studio / 安全中心（阶段 5）：独立不抢焦点 HUD 窗口（sandbox+最小 preload）；Studio/Artifact Drawer/安全中心面板经 renderer 接缝（路线 d，2 段/4 写入点）挂载于生成副本 `out/renderer-v55/`，原 shipped renderer 不改、开关关时冷回退；安全降级操作逐次统一审批。
- IM 桥接骨架（阶段 5）：三渠道官方接入未明，生产恒拒绝（`IM_CHANNEL_NOT_WIRED`），不伪造接通。
- 更新协调：退出安装前先进入维护态、暂停调度并等活动运行真实 settle，超时拒绝安装不强杀。
- 种子密钥修复：移除 v5.0.0 种子逻辑中的硬编码凭证，改为无密钥默认（用户填自己的密钥）。

- **阶段 6+7 生态与视觉扩展（6 个新开关，默认关，IPC 161→180）**：
  - **Design Registry**（`designRegistry`）：4 套内联视觉契约预设 + 项目根 `DESIGN.md` 解析与低权限注入（防符号链接逃逸与伪造闭合标签）。
  - **Engineering Harness**（`engineeringHarness`，互锁 `unifiedApproval`）：六阶段严格工程门禁（澄清定稿→拆解计划→Worktree 隔离→TDD→审阅→证据校验→完成），状态持久化于 `patter.db` settings 表，设计变更使证据失效。
  - **Agent Fleet 编排**（`agentFleet`，互锁 `unifiedApproval + worktreeIsolation + nativeAgentRuntime + workstationDb`）：依赖 DAG 调度、并发 1..6 校验、批注 diffHash 绑定、重启不自动续跑；**生产模型与 PTY 尚未接线**（`FLEET_CAPABILITY_DISABLED: NATIVE_MODEL_NOT_WIRED` 失败关闭）。
  - **OpenUI 交互卡**（`openUiCards`）：单管线分段器 + 白名单组件（`SectionHeader/MetricCard/ChecklistItem/ActionButton`）+ Action 白名单与持久化幂等（`emergency_stop` 急停不等待审批）。
  - **Editorial Diagrams**（`editorialDiagrams`）：10 类可区分布局 SVG 生成、严格 hex 校验防注入、WCAG 对比度校准与导出安全扫描。
  - **苏州 v9 UI 契约层**（`suzhouUi`，纯视觉可逆）：`renderer-extension/suzhou-contract.css` 两层 Token 桥接、MoonGate 三态适配器、真实水位水箱、动效预算与三层模式（`Alt+Z` / `Esc` / `Alt+M`），保留原 `light/paper/dark` 主题配置不覆盖；welcome/garden 原画资产与离线字体暂未启用。

尚未接线边界（均失败关闭，不伪造接通）：

- 生产模型适配器（Native Agent Runtime / Fleet Worker）、Fleet Terminal/PTY、Windows GUI 生产 vision、ACP 真实 reviewer bridge、IM 三渠道生产接入、welcome/garden 原画与离线字体资产、Windows 安装包代码签名。

## 仓库结构说明

本仓库由 v5.0.0 发布安装包重建基线（见 `BASELINE.md`）演进而来，结构与常规 Electron 项目不同，请先读这一节：

| 路径 | 内容 | 说明 |
|---|---|---|
| `out/main/`、`out/shared/`、`out/preload/` | 主进程 / 共享 / preload 的 JS 模块 | **这是重建后的源码本体**（由发布 bundle 按原始模块拆分、未混淆），直接在此编辑 |
| `out/renderer/` | 渲染进程 shipped bundle（`index.html` + assets） | 渲染层源码尚未重建，此目录为随包发布的静态产物，必须保留才能运行/打包；后续重建渲染源码后移除 |
| `src/` | v5.5 新增能力的 TypeScript 源码 | `npm run build:core` 编译到 `out/stage12/`（生成物，勿手改） |
| `renderer-extension/` | Studio/苏州面板等渲染扩展源码 + 契约 CSS | `npm run build:renderer-v55` 编译并接缝进生成副本 |
| `out/renderer-v55/` | 带扩展接缝的渲染生成副本 | 生成目录，不进仓库；`workstationStudio` 开且入口存在时加载，否则回退原 renderer |
| `out/hud/` | HUD 独立窗口页面（手写 HTML/CSS/JS） | 随包发布，`workstationHud` 开时由主进程 loadFile |
| `out/stage12/` | TS 编译产物 | 生成目录，不进仓库（见 `.gitignore`），clone 后先跑 `npm run build:core` |
| `resources/` | 品牌资源与内置技能 | 打包时同时进 asar 与 extraResources |
| `tools/` | 构建与验证脚本 | `build-stage12.js`、各阶段 `verify-*.js`、afterPack Fuses、基线重建脚本 |
| `DESIGN.md` / `BASELINE.md` | 视觉设计契约 / v5.0.0 基线冻结记录 | |

## 开发与构建

环境：Node.js（建议与 Electron 45 内嵌的 Node 24 对齐）、npm。目标平台为 Windows x64；Linux 上可完成类型检查、验证脚本与冒烟，NSIS 安装包的最终验证需在 Windows 真机进行。

```bash
npm install            # 或 npm ci（仓库含 package-lock.json）
npm run build:core     # 编译 src/ TypeScript -> out/stage12/（clone 后首次必跑）
npm run typecheck      # tsc --noEmit 严格类型检查
npm run verify         # 基线验证：语法、require 图、stage12 manifest 哈希
npm run verify:stage12 # 阶段 1+2 行为验证
npm run verify:stage3  # 阶段 3 行为验证
npm run verify:stage4  # 阶段 4 行为验证
npm run build:renderer-v55 # 生成 out/renderer-v55/（Studio/苏州面板接缝；校验原 bundle 摘要锁）
npm run verify:stage5  # 阶段 5 行为验证（需先 build:core + build:renderer-v55）
npm run verify:stage67 # 阶段 6+7 行为验证（需先 build:core + build:renderer-v55）
npm start              # electron . 本地运行
npm run smoke          # electron . --smoke-test 冒烟
```

打包 Windows NSIS 安装包（`predist:win` 会先自动 `build:core` + `verify`）：

```bash
npm run dist:win       # electron-builder --win nsis --x64，产物在 release/
npm run pack:win       # 仅打包目录版（--dir），便于快速检查 asar 内容
```

说明：

- 打包配置在 `package.json` 的 `build` 字段：appId `com.patter.desktop`、NSIS x64、产物名 `Patter-${version}-Setup-x64.exe`、generic 更新 feed 指向上述 Cloudflare 地址。发布到更新 feed 需要发布方凭据，普通构建不触发上传。
- Linux 上可验证范围：`typecheck`、全部 `verify:*`、xvfb 下 `smoke`、Linux dir 打包与 asar 内容检查。不可在 Linux 验证：NSIS 安装/覆盖升级、DPAPI 密钥往返、`.cmd/.bat` shim、托盘/全局快捷键、electron-updater 全链路——这些以 Windows 真机验收为准。
- 特性开关存放在应用数据库 settings 表（`feature.<name>`），无 UI；开发期隔离测试可用环境变量覆盖（仅未打包 + `PATTER_FEATURE_TEST_MODE=1`），详见 `src/main/featureFlags.ts` 头注释。

## 版本更新日志

### v6.1.1（2026-12-20）

- 本地网关移除（界面入口、启动自启、外部 CLI 网关配置写入全部关闭），纯云端直连。
- 6.1 来源标注四文件专项点验（无硬编码密钥、无危险 HTML 注入面），全量验证通过后重新打包。

### v6.1.0（2026-12-20，本机版）

- Orca 多智能体舰队指挥舱、Worktree 并行、逐行 Diff 批注、审批门禁与额度护栏；全界面来源标注与通道切换。

### v6.0.0（2026-12-20，本机版）

- 天青听雨 · 玉兆灵枢重构；`/v1/responses` 流式 SSE 根治长推理超时；DPAPI 密钥轮换测活。

### v5.6.0（2026-12-20 正式发布）

- 默认云端直连：取消正常启动强制监听 `127.0.0.1:8787` 本地网关，改为设置中按需启停；左下角状态栏升级为绿点「云端直连」+ 动态版本号 `v5.6.0`。
- 四大生产适配器接线：`Model` / `Vision` / `ACP` / `IM`（飞书/企微/Telegram）完整接入并新增 `verify:wiring`（5/5 通过）。
- Windows 工程工具补齐：`workspace.grep` 纯 Node 回退与 `toolRegistry` 高危命令前置硬拦截，`verify:stage3` 在 Windows 138/138 全绿。
- 苏州 UI 精修：修复全屏园林模式层叠遮挡、新增「工作站」与「生态 · 苏州」抽屉互斥；全量验证 526/526 通过。

### v5.5.0（2026-12-20 正式发布）

- 阶段 1+2（Core 底座）：TS 隔离构建管线、数据库加固、Vault/IPC/窗口安全、网关治理、协议兼容、Codex 配置修补、流式合批、记忆检索、附件与工作区智能——全部开关默认关，v5.0.0 行为默认不变，降级读升级后数据库已实测。
- 阶段 3（Agent 工具底座）：统一审批与 Undo、Skill 包安装与锁校验、工程工具、MCP HTTP 客户端、Worktree/ACP 服务层、跨工具配置同步、依赖瘦身——默认关，互锁统一审批。
- 阶段 4（Workstation 数据库 + Native Runtime 骨架）：四张工作站表与 Repository、迁移台账与降级读实测、Native Agent 骨架三重互锁——默认关；生产模型未接线。验证：`verify:stage4` 192/192。
- 阶段 5（Workflow/GUI/HUD/IM + 种子密钥修复）：DAG/cron/file_watch 调度器、受控本地脚本、Windows GUI 引擎（vision 未接线）、HUD/Studio/安全中心、IM 骨架（恒拒绝）、更新前排空协调、移除 v5.0.0 硬编码种子凭证。验证：`verify:stage5` 76/76，IPC 143→161 channel。
- 阶段 6+7（生态扩展 + 苏州 v9 UI 契约层）：Design Registry、Engineering Harness 六阶段门禁、Agent Fleet DAG 编排骨架、OpenUI 交互卡、Editorial Diagrams（10 类 SVG）、苏州 MoonGate 三态与 `suzhou-contract.css` Token 桥接——累计 51 个特性开关默认全关，IPC 161→180 channel。验证：`verify:stage67` 20/20。
- Windows 真机验收结论（2026-12-20 实测通过）：全新安装 v5.5.0（注册表 GUID `e2ce8b10-a086-59d2-a9c0-875f99498144`、DPAPI 密钥库自检、本地网关 `:8787`、`consoleErrors: []`、新库 0 种子密钥）、从 v5.0.0 覆盖升级到 v5.5.0（单份注册表记录、全库 31 表零数据丢失、已有加密密钥逐字节一致且真机 DPAPI 可解密）、以及干净卸载（保留 `%APPDATA%\patter`）均已实测通过；默认关闭的高级特性（GUI/HUD/未接线外部能力）待后续按批开启与专项实测。

### v5.0.0

- 现网公开版本：灵境中枢驾驶舱、双档位推理控台、可视化任务看板、中转站额度池与比价、断线 failover、编程计划与外部智能体生态、技能中心、应用内增量更新（Cloudflare generic feed）。
- 本仓库的 v5.0.0 基线由该版本发布安装包重建并冻结（`BASELINE.md`），身份值（appId、NSIS GUID、userData/DB 路径、IPC channel 集、更新 feed）升级时保持不变，保证覆盖升级与数据兼容。

## 许可证

MIT，见 [`LICENSE`](./LICENSE)。

---

## English (brief)

Patter (淅语) is a Windows desktop AI multi-agent workstation built with Electron. It connects directly to cloud model-relay APIs (no mandatory local `:8787` gateway), pools multiple relay accounts with quota/price comparison, offers a dual-tier reasoning console and visual task board, wires production Model/Vision/ACP/IM adapters, orchestrates external agents (Claude Code, Codex, Antigravity, …), and ships a skill center plus in-app incremental updates. Data stays local (SQLite + Windows DPAPI encryption). Download: https://patter-releases.chenovo495666.workers.dev/ — v6.1.1 (cloud-direct only, local gateway removed). License: MIT.
