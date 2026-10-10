<p align="center">
  <img src="assets/logo.svg" width="88" alt="Codex 审图图标">
</p>

<h1 align="center">Codex 审图</h1>

<p align="center"><strong>看清改动，读懂关联。</strong></p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="#安装">安装</a> ·
  <a href="#开始使用">开始使用</a> ·
  <a href="https://github.com/huaxiaolong/codex-review-graph/issues">反馈</a> ·
  <a href="LICENSE">MIT</a>
</p>

在一个 Codex 面板里审核相互关联的代码改动。看文件关系、对比改动前后的流程图，再从图中直接回到对应代码。

![文件关系图、代码差异和文件列表并排展示](assets/screenshots/relationships.png)

*使用示例仓库截取的插件预览，不包含私人源码。*

## 安装

适用于 **macOS 上的 Codex 桌面端**。需要 Codex 能访问 Git 和 Node.js 22.12+。插件已预构建，无需运行 npm，也无需部署服务器。

在终端执行：

```sh
codex plugin marketplace add huaxiaolong/codex-review-graph
codex plugin add review-graph@codex-review-graph
```

完全退出并重新打开 Codex，在当前对话的**右侧工具面板**打开 **Codex Review Graph（Codex 审图）**。

## 开始使用

1. **选项目。** 从项目下拉框选择，也可以输入 Git 仓库路径。
2. **选范围。** 查看未暂存、已暂存、未提交、指定提交或对比分支的改动。
3. **看关联。** 点击文件节点查看差异，拖动中间竖线调整图与代码的宽度。
4. **看流程。** 切到**流程图 AI**，点击**生成流程图**。用下拉框选择一条流程，点击步骤回到对应代码。

在底部的**发送内容与原始回答**里可以修改提示词。例如：“展示这些改动前后的错误处理分支。”

## 顺着文件关系审核

查看变更文件之间的引用，再直接进入对应 Diff。文件列表便于定位较大的改动；支持左右／统一视图、自动换行、折叠文件，以及逐步展开未修改代码。

箭头从引用方指向被引用方。关系只覆盖所选变更范围，不代表整个仓库的完整调用图。

## 对比流程变化

流程图 AI 把所选改动整理为有分支的前后流程图，使用**当前对话的模型与推理设置**。

![改动前后流程图的红绿蓝差异标识](assets/screenshots/flowchart-diff.png)

*使用示例代码和模拟流程结果截取的插件预览，用于展示差异对比界面。*

- **蓝色：**未变化的步骤和连线。
- **改动前的红色：**被删除或修改的步骤和连线。
- **改动后的绿色：**新增或修改的步骤和连线。

用下拉框专注于一条流程，隐藏改动前的图，或隐藏审核区让图表占满面板。可以放大、缩小和适应窗口。点击步骤后，对应代码范围会进入视野，并在行号旁显示标识。

## 本地处理，需要时才调用 AI

文件关系、代码差异、图表绘制、缩放和流程对比都在本地运行，不调用模型。

点击**生成／重新生成**才会向当前 Codex 对话发送请求，并向模型提供代码上下文，使用你当前模型服务的额度与数据设置。已完成的流程图保存在本机，重新打开缓存不会再发送生成消息。

界面支持**中文和英文**，跟随宿主语言。图表内容按请求语言生成，也可以在提示词里指定语言。

## 更新

```sh
codex plugin marketplace upgrade codex-review-graph
codex plugin add review-graph@codex-review-graph
```

更新后重启 Codex，关闭旧工具标签，再打开入口。

## 常见问题

**入口在哪？** 当前对话的右侧工具面板。安装后找不到时，完全重启 Codex，再尝试新建对话。

**会修改代码吗？** 审核是只读的，不执行编辑、暂存、撤销或评论。编辑器按钮按 Codex 设置打开当前工作区文件。

**分析结果一定准确吗？** 静态引用可能漏检或误判，AI 流程需要对照代码确认。流程 diff 比较结构与文案，步骤换一种说法也可能被标为变化。

**支持 Windows 吗？** 暂不支持，首个验证平台是 macOS。

遇到问题或有建议，可以[提交 Issue](https://github.com/huaxiaolong/codex-review-graph/issues)。请先从截图和日志中移除私人代码与本地路径。

## 参与开发

本地开发、架构、工具与分发检查见[开发指南](docs/DEVELOPMENT.md)。

由 **huaxiaolong** 独立开发，非 OpenAI 官方产品。使用 [MIT 许可证](LICENSE)，第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
