# Studio 9 本机验收 Implementation Plan
**Goal** 保持已有导航、交互和资料，修复确定的问题，加入本地可验证的升级能力。
**Architecture** 独立工作树、受信任的 IPC、现有 React 视图工厂和 SQLite 迁移。
**Tech Stack** Electron 45、React、Node、Playwright
**Spec** studio/docs/superpowers/specs/polish90.md
## Global Constraints
不迁移用户资料、不请求真实付费执行、不签名或发布。
## Review Focus
覆盖空状态、重复操作、异常中断、原始数据不变、测量值与未验证状态分开。
### Task 1: A–D 完成集成与本机验收
- [x] 测试迁移与实际费用。修复引擎，接入构建和基线验收。
- [x] 工具台和工作台界面、交互及布局，隔离模式下的实际功能。
- [x] 深浅色实机检查与便携包回归。独立重建和离线报告留在交付目录，核对源码归档生成的程序与验收版是否逐文件相同。
