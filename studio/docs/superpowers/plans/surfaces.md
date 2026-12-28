# 工作台二级界面 Implementation Plan

**Goal:** S1–S4 统一剩余入口和选择操作。
**Architecture:** 保留控制器，替换各自视图，入口共享外壳与主题，桌面测试用独立档案。
**Tech Stack:** Electron 45、React、Node、Playwright
**Spec:** studio/docs/superpowers/specs/surfaces.md

## Global Constraints

S1–S4 中文与键盘可操作、1024 × 660 至 1536 × 864、域内不误触发动作、不读取原有资料。

## Review Focus

- 选择模型和分组，关闭焦点，配置密钥不改变通道
- 智能体、市场与看板的窄屏布局，数据更新和真实操作
- 深浅色弹层、保留原审批和细分功能

### Task 1: S1–S4 集成与打包

- [x] S1 先建立失败用例，新增 src/Channels.jsx、通道模型和测试。
- [x] S2 src/Board.jsx、Treasury.jsx、Catalog.jsx 和各自样式及注入点，接入 src/Bridge.jsx 和导航。
- [x] S3 整合历史、审批、配置和其他弹层，确认窗口与焦点。
- [ ] S4 npm test、npm run pack、npm run accept，隔离桌面回归与观察、Claude 复核、源码包重建校验。
