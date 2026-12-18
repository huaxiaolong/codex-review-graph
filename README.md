<h1 align="center">
  <img src="assets/logo.svg" width="36" align="absmiddle" alt="">
  Codex Review Graph
</h1>

<p align="center">
  Trace a change across files, compare execution paths, and jump to the diff in Codex desktop.
</p>

<p align="center">
  <a href="README.zh-CN.md">简体中文</a> &nbsp;·&nbsp;
  <a href="#install">Install</a> &nbsp;·&nbsp;
  <a href="#review-a-change">Review a change</a> &nbsp;·&nbsp;
  <a href="#data-and-privacy">Privacy</a> &nbsp;·&nbsp;
  <a href="#update">Update</a>
</p>

![File relationships, the selected file’s diff, and the changed files in a sample repository](assets/screenshots/relationships.png)

## Install

Use **Codex desktop on macOS** with Git and Node.js 22.12+ available to Codex. The plugin comes prebuilt. You can skip npm and server setup.

Run these commands in Terminal.

```sh
codex plugin marketplace add huaxiaolong/codex-review-graph
codex plugin add review-graph@codex-review-graph
```

Fully quit and reopen Codex. Open **Codex Review Graph** in the conversation’s **right tools panel**. If the entry is missing, try a new conversation.

## Review a change

Choose a project or enter a local Git repository path. Select unstaged, staged, or all uncommitted changes, inspect a commit, or compare against a branch.

### Which files are connected?

In **File relationships**, an arrow `A → B` means file A references file B. Click either file to see its diff. The graph covers the selected changes. Static analysis can miss references or find false matches.

| To… | Use… |
| --- | --- |
| Find a file in a large change | Search the file list and fold files you’ve reviewed. |
| Read the surrounding code | Expand unchanged lines and turn on line wrapping. |
| Compare two versions | Switch between split and unified diffs. Drag the divider to resize the panes. |

### Which paths changed?

Click **Generate review materials** next to the change totals. One request in the current Codex conversation produces the flowchart and change rationales. Use the dropdown to request either result on its own. Edit the flowchart prompt under **Sent message and raw response** in **Flowchart AI**.

> What happens when validation fails? Show the old and new paths and link each step to its code.

![Before and after diagrams with a simulated flowchart result for sample code](assets/screenshots/flowchart-diff.png)

| 🔴 Before | 🔵 Both | 🟢 After |
| --- | --- | --- |
| Removed or modified | Unchanged | Added or modified |

Choose a flow from the dropdown. Click a step to reveal its code range beside the line numbers. Hide the before chart or the diff to make room, then fit the diagram to the view.

Check the result against the code. AI can miss a branch, and changing a step’s wording alone can make it appear modified.

### Why did this code change?

Select a file or flowchart step, then click **Explain** beside the affected diff. The explanation opens above the referenced code. The **Change rationales** tab shows the full decisions, their evidence, and links to related changes.

## Data and privacy

- **Local review is read-only.** File relationships, diffs, rendering, and flow comparison run locally. The editor button opens the working-tree file in your configured editor.
- **Sync review materials** uses your authenticated GitHub CLI to post flowcharts and change rationales for the matching open PR. The panel previews the destination and content before you confirm.
- **Generate review materials** sends a request to the current Codex conversation using its model and reasoning settings. The model can access repository paths, file lists, diffs, and additional code. Your provider’s usage and data policies apply. Only generate results for code you can share with that provider.
- **Saved materials** reopen locally. Change rationales attach only to the same diff snapshot. Stopping the wait leaves an already sent message in the conversation.

## Update

```sh
codex plugin marketplace upgrade codex-review-graph
codex plugin add review-graph@codex-review-graph
```

Restart Codex, close the old tool tab, and reopen **Codex Review Graph**.

<details>
<summary>Platform and language support</summary>

macOS is the verified platform. Windows is currently unsupported. The interface follows the host language and supports English and Simplified Chinese. Flowcharts follow the request language unless you specify another in the prompt.

</details>

## Contribute

Read the [development guide](docs/DEVELOPMENT.md) for local setup, architecture, and distribution checks. To [report an issue](https://github.com/huaxiaolong/codex-review-graph/issues), remove private code, credentials, and local paths from screenshots and logs first.

An independent project by **huaxiaolong**. OpenAI does not develop or endorse it. [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
