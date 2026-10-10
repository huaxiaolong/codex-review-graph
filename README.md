<p align="center">
  <img src="assets/logo.svg" width="88" alt="Codex Review Graph logo">
</p>

<h1 align="center">Codex Review Graph</h1>

<p align="center"><strong>See what changed. Understand how it connects.</strong></p>

<p align="center">
  <a href="README.zh-CN.md">简体中文</a> ·
  <a href="#install">Install</a> ·
  <a href="#get-started">Get started</a> ·
  <a href="https://github.com/huaxiaolong/codex-review-graph/issues">Feedback</a> ·
  <a href="LICENSE">MIT</a>
</p>

Review connected code changes in one Codex panel. Explore file relationships, compare before/after flowcharts, and jump from a diagram to the code behind it.

![File relationships alongside code diffs and the file list](assets/screenshots/relationships.png)

*Plugin preview with a sample repository. No private source code is shown.*

## Install

For **Codex desktop on macOS**. Requires Git and Node.js 22.12+ available to Codex. The plugin is prebuilt; you do not need npm or a separate server.

Run these in your terminal:

```sh
codex plugin marketplace add huaxiaolong/codex-review-graph
codex plugin add review-graph@codex-review-graph
```

Fully quit and reopen Codex. In your conversation's **right tools panel**, open **Codex Review Graph**.

## Get started

1. **Choose a project.** Use the project picker or enter a Git repository path.
2. **Choose what to review.** Select unstaged, staged, uncommitted, a commit, or a comparison branch.
3. **Follow the files.** Click a relationship node to view that file's diff. Drag the divider to give the graph or code more room.
4. **Explore the flow.** Open **Flowchart AI** and click **Generate flowchart**. Switch between flows with the dropdown, then click a step to see its code.

You can edit the generation prompt under **Sent message and raw response**. For example: “Show the error-handling paths before and after these changes.”

## Follow the files

See references between the changed files and move directly into their diffs. The file list helps you navigate larger changes. Switch between split and unified diffs, wrap long lines, fold files, and reveal unchanged code a few lines at a time.

The arrows point from the referencing file to the referenced file. Relationships cover the selected change set; they are not a complete call graph of the repository.

## Compare the flow

Flowchart AI turns the selected changes into branching before/after diagrams. It uses the **model and reasoning settings of your current conversation**.

![Before and after flowcharts with red, green and blue changes](assets/screenshots/flowchart-diff.png)

*Plugin preview with sample code and a simulated flowchart result, illustrating the comparison UI.*

- **Blue:** unchanged steps and connections.
- **Red, before:** removed or modified steps and connections.
- **Green, after:** added or modified steps and connections.

Focus on one flow with the dropdown, hide the before chart, or hide code review to give the diagrams the whole panel. Zoom in or fit the visible chart to the view. Clicking a step brings its code range into view and marks it beside the line numbers.

## Local work, AI when you ask

File relationships, diffs, diagram rendering, zoom, and flow comparison run locally. These actions do not call the model.

**Generate** and **Regenerate** send a request to your current Codex conversation and make code context available to its model. Your conversation provider's usage and data settings apply. Completed flowcharts are cached on your computer, so reopening a saved result does not generate another message.

The interface supports **English and Simplified Chinese**, following the host language. Generated chart text follows the request language; you can also specify a language in the prompt.

## Update

```sh
codex plugin marketplace upgrade codex-review-graph
codex plugin add review-graph@codex-review-graph
```

Restart Codex and reopen the tool tab after updating.

## Questions

**Where is the entry?** In the current conversation's right tools panel. If it is missing after installation, fully restart Codex and try a new conversation.

**Can it change my files?** Review is read-only. It does not edit, stage, revert, or comment. The editor button opens the working-tree file with the editor configured in Codex.

**Is the analysis exact?** Static references can miss or misidentify connections. AI flowcharts need verification against the code. Flow diff compares structure and labels, so a label rewrite can appear as a change.

**Does it work on Windows?** Not yet. macOS is the first verified platform.

Found a problem or have an idea? [Open an issue](https://github.com/huaxiaolong/codex-review-graph/issues). Please remove private code and local paths from screenshots and logs.

## Contribute

See the [development guide](docs/DEVELOPMENT.md) for local setup, architecture, tools, and distribution checks.

An independent project by **huaxiaolong**, not made or endorsed by OpenAI. Licensed under [MIT](LICENSE); dependency notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
