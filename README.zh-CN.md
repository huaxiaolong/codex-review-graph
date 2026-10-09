# Codex 审图 · Codex 插件

[English](README.md) · MIT · 版本 0.6.3

入口在当前对话的右侧工具面板。文件关系、**流程图 AI** 与只读代码差异放在同一可调整宽度的界面中。

支持项目选择、提交与分支下拉、统一/左右 Diff、自动换行、折叠文件、渐进展开上下文、已审阅标记和文件列表。流程图使用当前对话的模型与推理设置；默认提示词可编辑。Mermaid 绘制、缩放、差异着色和代码跳转均在本地运行，旧缓存无需重新生成。未变化为蓝色、旧侧变化为红色、新侧变化为绿色。点击步骤后将代码范围尽量居中，并在对应侧行号左边标记。

界面和插件状态提示支持中文与英文，跟随宿主语言，其他界面语言回退英文。Skill 与插件元数据使用英文。默认生成提示支持十一种语言；AI 图表内容按请求语言生成，不由界面翻译。语言表位于 `src/locales/en.json`。

提供 **1 个 Skill：review-graph；1 个 MCP 服务：review-graph；9 个工具**。工具名及权限见 [英文清单](README.md#skill-and-mcp-tools)。0.6.0 已统一流程工具命名，缓存文档继续兼容。

从 GitHub 安装：

```sh
codex plugin marketplace add huaxiaolong/codex-review-graph
codex plugin add review-graph@codex-review-graph
```

首版验证平台为 macOS，需要 Git、Node.js 22.12+ 和 Codex 桌面端。运行时已打包，安装用户无需 npm 构建。当前 `/bin/sh` 启动方式不支持 Windows。

更新：

```sh
codex plugin marketplace upgrade codex-review-graph
codex plugin add review-graph@codex-review-graph
```

更新后重启 Codex，关闭旧标签再打开工具。旧开发版属于 `review-graph@review-graph-local`，若不再使用，可在插件界面移除。

开发者本地安装：

```sh
npm ci
npm run build
codex plugin marketplace add /你的绝对路径/codex-review-graph --json
codex plugin add review-graph@codex-review-graph --json
```

需要 Node.js 22.12+。升级后完全退出并重新打开 Codex，关闭旧标签再打开工具；项目菜单显示版本号。

缓存位于 `$CODEX_HOME/storages/review-graph-flows`（默认 `~/.codex/storages/review-graph-flows`），按仓库与范围保存最后一次结果，最多二十份。仅比较 HEAD 判断过期，公开接口不提供对话摘要。待处理请求保存三十分钟、最多八份，进程重启清空。缓存写入失败仍可显示结果。

这是自建只读审核 UI，不是 Codex 原生审核组件。静态关系分析及流程匹配可能误判；步骤文案改写也会被标作变化。不支持编辑、暂存、撤销或评论。编辑器启动目前仅支持 macOS；按 Codex 配置打开当前工作区内容。Git 不进行远端 fetch。

开发命令：`npm run build`、`npm test`、`npm run preview`。本地预览仅使用临时仓库和模拟结果，不能代替原生桌面验证。

官方上架准备见 [提交检查清单](docs/SUBMISSION.md)。草稿 ZIP 不代表可提交或已获审核通过。

GitHub 发布使用 `npm run package:github`；不要求公网 MCP、官方审核网址或演示视频。提交源码时一并包含 `dist/server.mjs`，CI 会检查构建同步；本地截图、缓存、node_modules、环境文件及 ZIP 不进入 Git。官方公共目录检查与这条分发路径分开。
