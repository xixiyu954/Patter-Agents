# 淅语工作台 · Workspace

这是一套 Windows 桌面应用的界面约定。打开工作室，先看到能继续编辑的草稿，再看到项目和通道。对话有了内容后，把可用宽度优先交给阅读。固定海面背景延伸至玻璃导航，浪峰经过侧栏时形成水珠，列表、表单和成果正文保持清晰实底。

## 参考与取舍

本机参考库使用 [VoltAgent/awesome-design-md 990a5dc](https://github.com/VoltAgent/awesome-design-md/tree/990a5dcc995de6690a4af28ad65c2cad0b2eb475)。这些文件是社区对界面的观察。项目继续使用自己的品牌和素材。

|参考文档|在淅语中的位置|约定|
|---|---|---|
|[Linear](https://github.com/VoltAgent/awesome-design-md/blob/990a5dcc995de6690a4af28ad65c2cad0b2eb475/design-md/linear.app/DESIGN.md)|导航、智能体和通道列表|4 px 为基础步长。选中行靠浅底和一条定位线标识，主导航与二级筛选分层。|
|[Apple](https://github.com/VoltAgent/awesome-design-md/blob/990a5dcc995de6690a4af28ad65c2cad0b2eb475/design-md/apple/DESIGN.md)|玻璃控件、分段选择和输入区|区分背景、操作、阅读三个层次。空间按 8、12、16、24 px 组织。操作行保留 32 至 36 px 点击高度。|
|[Notion](https://github.com/VoltAgent/awesome-design-md/blob/990a5dcc995de6690a4af28ad65c2cad0b2eb475/design-md/notion/DESIGN.md)|消息、草稿、工具说明|编辑正文 16 px，消息 15 px。用行距、分隔线和标题组合组织内容。|
|[Raycast](https://github.com/VoltAgent/awesome-design-md/blob/990a5dcc995de6690a4af28ad65c2cad0b2eb475/design-md/raycast/DESIGN.md)|快速操作、悬停快捷键、会话工具|键帽 6 px、筛选 8 px、输入控件 9 px。优先键盘路径，焦点清楚且关闭后归还。|

## 排版和颜色

- 字体继承应用的无衬线字体栈与本地字体资源。主标题随窗口在 23 至 29 px 间调整，弹层标题 19/28，分组 16/24，操作 13 至 14 px。费用与用量采用等宽数字。
- 主题参数在 [pocket.css](src/pocket.css)。日间纸面 #FFFFFF、侧栏与控件衬底 #F4F7FB、文字 #152C43、弱文字 #54687D、选中 #E2EFFE、强调 #075CAE。夜间依次为 #192536、#131E2D、#EFF6FF、#B0BFD0、#223E5E、#8BCBFF。暖色继续表示发送或规划这一类任务主动作。蓝色用于定位、选中和本地操作。
- 工作室与驾驶舱共用项目、文件、模板、会话工具。左侧工具紧邻材料，右端进入会话工具。发送和规划在下方保留原顺序。字数和键位提示按内容收缩，额度按两个时间窗排列，未知值保留原样。
- 会话工具使用 184 px 导航和弹性内容栏。内容过长时区域内滚动，表单主动作留在底部。窄于 740 px 的页面使用上方工具切换。工具台按四类操作呈现，协作中心采用紧凑图标导航。
- 状态切换以 160 至 180 毫秒为主，按钮按下仅局部缩放。减少动态效果时停止新增位移和缩放，窗口失焦时海面与水珠沿用既有暂停策略。
- 检查新页面时，同时核对浅深色、键盘焦点、系统缩放、无背景、长内容、无通道和未知额度。实际截图和复测方法见 [Workspace 交付说明](docs/932-workspace.md)。

## Workspace R2

- 驾驶舱标题与「接手、分屏、新建」放在一条基线上。三项共用透光底和细分隔线，悬停和焦点只落在当前动作上。分屏后将透明背景退到窗口边缘，独立阅读区放实底，避免白色字影落在白纸上。
- 主会话在空白时显示真实执行通道和状态，右侧直接提供搜索和新建。侧栏既保留关闭与专注，也可移到主会话确认发送目标。未选通道时只保留文字。
- 「账号与通道」在工作室与驾驶舱使用同一个弹层。主层分为本机与通道、账号与额度池、MCP 与 CLI。前者用左右分栏核对站点和通道，后两者按需读取。脱敏账号、未知额度、零额度和过期快照分别呈现。影响外部客户端或可能计费的操作单独确认。
- 详情与复测步骤见 [Workspace R2 使用说明](docs/932-workspace-r2.md)。
