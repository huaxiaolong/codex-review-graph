<h1 align="center">
  <img src="assets/logo.svg" width="36" align="absmiddle" alt="">
  Codex Review Graph · 审图
</h1>

<p align="center">
  在 Codex 桌面端追踪跨文件改动，对比执行路径，从图中直接跳到代码差异。
</p>

<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp;
  <a href="#安装">安装</a> &nbsp;·&nbsp;
  <a href="#审核改动">审核改动</a> &nbsp;·&nbsp;
  <a href="#数据与隐私">数据与隐私</a> &nbsp;·&nbsp;
  <a href="#更新">更新</a>
</p>

![示例仓库的文件关系图、当前文件的代码差异和变更文件列表](assets/screenshots/relationships.zh-CN.png)

## 安装

适用于 **macOS 上的 Codex 桌面端**。请确保 Codex 能访问 Git 和 Node.js 22.12+。插件已预构建，无需运行 npm 或部署服务器。

在终端执行以下命令。

```sh
codex plugin marketplace add huaxiaolong/codex-review-graph
codex plugin add review-graph@codex-review-graph
```

完全退出并重新打开 Codex，在当前对话的**右侧工具面板**打开 **Codex Review Graph（Codex 审图）**。如果找不到入口，试试新建对话。

## 审核改动

选择项目或输入本地 Git 仓库路径。可以查看未暂存、已暂存或全部未提交的改动，也可以查看某次提交，或选择分支进行对比。

### 哪些文件存在引用关系？

在**文件关系**中，箭头 `A → B` 表示文件 A 引用了文件 B。点击任一文件即可查看代码差异。关系图只覆盖所选改动，静态分析可能漏检或误判。

| 目标 | 操作 |
| --- | --- |
| 在大量改动中找文件 | 筛选文件列表，折叠已审核的文件。 |
| 阅读上下文 | 展开未修改的代码，开启自动换行。 |
| 对比两个版本 | 切换左右或统一视图，拖动分隔线调整宽度。 |

### 哪些执行路径变了？

点顶栏增删统计旁的**生成评审材料**，在当前 Codex 对话中发起一次请求。流程图和改动理由各自回传。下拉菜单可以单独生成其中一项。在**流程图 AI**的**发送内容与原始回答**里，可以按需修改流程图提示词。

> 校验失败后会发生什么？请对比改动前后的处理路径，并标出每一步对应的代码。

![示例代码的改动前后流程图，使用模拟生成结果](assets/screenshots/flowchart-diff.zh-CN.png)

| 🔴 改动前 | 🔵 前后共有 | 🟢 改动后 |
| --- | --- | --- |
| 删除或修改 | 保持不变 | 新增或修改 |

从下拉框选择一条流程，点击步骤即可定位对应代码，行号旁会标出范围。想看清全图，可以隐藏改动前的图或代码差异区，再让图表适应窗口。

请对照代码核实结果。AI 可能遗漏分支，仅改写步骤名称也可能让该步骤被标为已修改。

### 为什么改这段代码？

在**文件关系**或**流程图 AI**中点选代码对应的文件或节点，再点 diff 里的**解释**。解释在对应代码块上方展开，显示原因、实现取舍和相关位置。**改动理由**标签可以按决策查看完整卡片。来源分为**有记录**、**推断**和**待解释**。

## 数据与隐私

- **本地审核只读。** 文件关系分析、代码差异、图表绘制和流程对比都在本地完成。编辑器按钮会用你配置的编辑器打开工作区文件。
- **同步评审材料**通过已登录的 GitHub CLI，把与开放 PR 的差异匹配的流程图和改动理由发到该 PR 的评论区。面板会先展示目标和正文，确认后发布。
- **生成评审材料**会向当前 Codex 对话发送请求，沿用对话的模型与推理设置。模型可以读取仓库路径、文件列表、代码差异和其他相关代码。服务商的用量规则和数据政策适用。请只为获准与该服务商共享的代码生成评审材料。
- **已保存的评审材料**可以在本地重新打开。改动理由只会关联到相同的差异快照。取消等待不会撤回已发送的对话消息。

## 更新

```sh
codex plugin marketplace upgrade codex-review-graph
codex plugin add review-graph@codex-review-graph
```

重启 Codex，关闭旧工具标签页，再打开 **Codex 审图**。

<details>
<summary>平台和语言支持</summary>

目前已验证 macOS，暂不支持 Windows。界面跟随宿主语言，支持简体中文和英文。流程图默认使用请求语言，也可以在提示词里指定其他语言。

</details>

## 参与开发

本地开发、架构和分发检查见[开发指南](docs/DEVELOPMENT.md)。[提交 Issue](https://github.com/huaxiaolong/codex-review-graph/issues) 前，请从截图和日志中移除私人代码、凭据和本地路径。

由 **huaxiaolong** 独立开发，非 OpenAI 官方产品，未获 OpenAI 背书。[MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
