# Patter 9.3.2 Workspace 本机版

此副本沿用 9.3.2-local.1 的版本标识。以程序目录名称和 app.asar 的 SHA-256 区分构建。发布包只包含程序和运行所需资源。首次打开后，在本程序目录创建 Preview-Data。旧包和旧会话没有迁入，新版打开后可能没有历史消息。回退时退出新版，使用原来的 Patter-Studio.exe。保留两个目录即可分别保留各自数据。工作室和驾驶舱使用一段固定的原创海面动画，不提供自定义背景或封面图库。

## 从输入框开始

工作室和驾驶舱的输入区都有「会话工具」。两页也可以按 Ctrl+K 输入下列四个工具名。Esc 关闭，选好内容后按「插入草稿」。插入后尚未继续修改时可以按 Ctrl+Z 还原。原有的 Ctrl+Enter 仍然进入规划。

|入口|本地实现|边界|
|---|---|---|
|提示应用|从简报、复核、润色开始，也可另存、新建、编辑和删除。用 {{产品}}、{{正文:长文本}} 和 {{读者\|团队\|客户}} 定义字段。|按项目保存定义，未绑定工作区时按会话区分。关闭后不保留填写值。一次最多 12 个字段。自行填写的提示词会保存在本地，勿放入密钥。模型沿用会话选择。|
|查找与收藏|查找已载入的用户和助手消息，按收藏筛选。在驾驶舱可以跳到原文，两页均能引用。|收藏仅保存消息编号。不同会话和分支各自管理。不会搜索其他项目。|
|项目记忆|从最近 120 条消息中筛选用户明确表达的偏好、决定、限制、纠正和待办。可编辑后逐条确认。项目规则可撤销，引用前复查版本。|本地词法提炼与匹配。可调整阈值、结果条数和从草稿取词开关。只读本项目最近 500 条有效规则。撤销不会改写历史消息或草稿。|
|成果预览|检索本会话成果，按标题或同名文件切换版本。查看 Markdown、静态 HTML、SVG 与源码，可复制、请求保存或插入草稿。|仅渲染安全子集。外部资源、脚本、活动内容均不执行。不支持的内容显示源码，部分类型下载时追加 .txt。|
|驾驶舱消息旁的分支按钮|输入名称，预览截至所选消息的内容，确认后创建独立会话。标题处可跳转到原会话或子分支。|附件、系统消息及命中敏感规则的内容会过滤，仍需核对预览。新分支首次使用须明确关联通道，权限从询问开始。超过 2,000 条或 200 万字符时改用较早的分支点或交接。|

### 已有功能如何衔接

- 会话草稿、工作区、模型、推理深度和上下文复用现有设置。原来的模板仍可起稿，提示应用处理反复填写的结构化内容。
- 看板负责项目进度，舰队负责并行任务。协作中心、交接会话、资料库保留原有职责。原有批次和审批规则继续有效。
- 工具台保留本地模型、文档溯源、网页动作、工具与技能、定时提醒等入口。已有 MCP 和技能功能没有凭这次改版获得额外权限。
- [Alma 公开功能目录](https://alma.now/docs/features/)、[提示应用](https://alma.now/docs/zh/features/prompt-apps)、[项目记忆参考](https://alma.now/docs/zh/settings/memory) 和 [成果预览](https://alma.now/docs/zh/features/artifacts) 用于行为调研。实现未捆绑 Alma 客户端、商标素材或服务。没有实现外部账号同步、herdr 远程客户端、浏览器扩展、自动向量记忆、任意 React/JavaScript 沙箱或服务端团队同步。没有自行启用联网、自动发消息或付费模型。
- 界面参考与尺度约定见 [DESIGN.md](../DESIGN.md)。视觉对比以同窗口尺寸的海面工作台为基准。测试数据是新建的本机项目和模拟消息。

## 开发与复测

从 studio 目录使用已有受控基线 base/app.asar、开发依赖和 Electron 运行时。源码归档不附带基线程序或 node_modules。以下脚本在开发机使用独立测试副本，不要在安装目录运行构建脚本。

~~~powershell
node build.cjs --portable
node tests/portable.cjs
node --test --test-concurrency=3 tests/*.test.cjs
$portable = 'build/portable/Patter-Preview'
node tests/pocket-forms.cjs $portable build/forms -
node tests/pocket-history.cjs $portable build/history -
node tests/mvvm-ui.cjs $portable build/screens 1
node tests/mvvm-ui.cjs $portable build/screens 1.25
node tests/tide-uhd-ui.cjs $portable build/tide-ui "D:/path/to/ffmpeg-win64.exe"
node tests/perf.cjs $portable build workspace-perf 2
~~~

两个 pocket 脚本的第三个参数可换为 FFmpeg 的绝对路径以录制窗口。验收脚本模拟系统文件夹选择返回值，阻止发送和舰队启动，使用独立数据库。只验证本机 UI 与规则，不验证外部 API、真实计费、系统保存窗口或第三方服务。
