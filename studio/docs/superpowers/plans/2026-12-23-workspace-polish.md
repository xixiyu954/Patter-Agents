# Patter 9.2.1 工作台精修

设计基准为 Claude Opus 5.6 对脱敏交互摘要的定稿和用户随后补充的截图要求。首页撤掉四个示例入口，全部归入模板，只有真实状态和可执行操作能占用首页。审批、密钥、外部记录默认关闭、本机分发边界延续 9.2。

| 验收 | 实现与证据 |
|---|---|
| AC01 回到上次位置 | 窗口内按项目和会话隔离。记录 ID、元数据筛选、段落位置与滚动保存在内存，切换全局路由后可返回。tests/quality-ui.cjs、tests/cabin-ui.cjs |
| AC02 命令与焦点 | src/Workspace.jsx 共享弹层保留当前页面。大小写无关的词项匹配、预览、键盘、Esc、中文输入法、焦点归还。tests/workspace-model.test.cjs 和 quality |
| AC03 工作室与模板 | src/Studio.jsx、StarterLibrary.jsx。主编写区与执行前检查，窄窗抽屉，4 个旧示例整合成按需选择、补充目标与约束、预览再插入。无草稿不规划，不直接发起调用。studio、starters、approve、reject |
| AC04 记录状态 | src/Cabin.jsx 由可恢复内容决定需处理状态。标清来源和保留方式，已查看或已处理可收起，不伪造恢复或重试结果。cabin、transit-audit |
| AC05 长文恢复 | 保留上游原文，支持跨分段定位、跳到断点、草稿撤销与防重复。cabin、workspace-model |
| AC06 查询 | 元数据搜索和当前记录正文查找分开。关闭留存时不建立正文索引。键盘斜杠、清空、空结果与复位。workspace-model、quality、cabin |
| AC07 可访问性 | 主题色、控件、可见焦点、禁用及小窗样式，尊重系统和应用减少动态效果。quality、studio、bridge |
| AC08 稳定性 | 隔离首启、单一刷新调度、复用未变化的行、过期结果保护与按需读取。单测、打包回归与性能抽样 |

测试先行。旧版 Ctrl+K 后按 Esc 丢失中转台的用例已复现。先以小范围数据与状态测试验证实现，再用隔离的 Electron 和临时资料重放，最后检查源码包与便携包。
