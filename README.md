# Patter 淅语

面向 Windows 的多智能体工作室。可以先拆解任务和核对依赖，再让舰队执行。切换智能体时，项目接力会把进度、卡点、决策与验证记录留在项目里。

**[下载 Windows x64 安装包 · 9.4.0](https://github.com/xixiyu954/Patter-Agents/releases/download/v9.4.0/Patter-Studio-9.4.0-Setup-x64.exe)**　·　[校验文件](https://github.com/xixiyu954/Patter-Agents/releases/download/v9.4.0/Patter-Studio-9.4.0-Setup-x64.exe.sha256)　·　[Cloudflare 下载站](https://patter-releases.chenovo495666.workers.dev/)　·　[发行说明](https://github.com/xixiyu954/Patter-Agents/releases/tag/v9.4.0)

![淅语项目接力工作台，展示三个示例任务分支与阻塞原因](studio/docs/workbench-940.png)

## 第一次打开

1. 运行安装程序，选择当前账户有写入权限的专用目录。安装程序及应用未进行代码签名。建议下载后比对 SHA-256。
2. 打开左侧「协作」下的「项目接力」或按 **Ctrl + 6**。点「体验独立示例」即可查看本机的 Atlas 示例项目。示例无需登录第三方智能体。
3. 在「任务」核对分支和进度。在「交接单」填写本轮变更与下一步。冻结后先查看快照差异，确认无误再交接。
4. 要使用自己的项目，请选择可信的本地项目目录。首次初始化会请求确认并写入项目文件，详情见[项目接力指南](studio/docs/relay-workbench.md)。

## 数据与账号

- 数据保存在安装目录的 `Preview-Data`。便携版和其他安装目录的资料不会自动导入。升级前请退出程序并备份资料。卸载会保留用户资料。
- 「客户端窗口」操作已打开的受支持桌面窗口。Claude Code 对应 Claude 桌面端的 Code 页面。切换桌面窗口不会自动登录、切换账户或发送提示。其他在线通道按各自的账号和计费规则运行。
- 当前版本使用手动下载安装方式。旧版下载和旧更新地址已退役。

## 源码与构建

本版应用入口在 [studio](studio/)，保留了构建时校验的基础运行文件。请使用带 Git LFS 的 Git 客户端克隆仓库，执行 `git lfs pull` 取回 4K 海面视频。然后按[构建与验证说明](studio/README.md)安装依赖并构建。

[项目接力](studio/docs/relay-workbench.md)　·　[第三方依赖](studio/relay/README.md)　·　[许可](LICENSE)
