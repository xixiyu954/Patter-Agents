# 淅语统一工作台 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 统一三页并削减空闲开销。
**Architecture:** 从构建注入点复用原有状态与控制器。页面与主进程分离。
**Tech Stack:** Electron 45、React、esbuild、Node、Playwright
**Spec:** studio/docs/superpowers/specs/bridge.md

## Global Constraints

1024 × 660 至 1536 × 864，中文、明暗两色，保持真实 IPC 与审批，测试独立档案。

## Review Focus

- 跨页未保存草稿和中文输入
- 多任务切换后的操作对象
- 搜索词无匹配或包含标点
- 宽窄窗口切换与长文本
- 后台和空闲动画

### Task 1: C1–C5 三页接入与桌面回归

- [ ] 对旧版运行 tests/bridge-bench.cjs 记录旧路径。添加独立路由与交互断言，确认旧包失败。
- [ ] 在 src/studio-hooks.cjs、Studio.jsx、Bridge.jsx 和 bridge.css 实现外壳、导航、对话与动效。src/Fleet.jsx、fleet-hooks.cjs、fleet.css 负责筛选与审阅。src/Preferences.jsx、preferences-hooks.cjs、preferences.css 负责设置查询和定位。
- [ ] 接入 build.cjs。运行 npm test、npm run pack、npm run accept 和 tests/ui.cjs 相关模式，检查审批、无意派发、页面尺寸、空闲负载及原有功能。
- [ ] 汇总 Claude 评审，修复并重测，提交本地分支，独立重建和校验压缩包。
