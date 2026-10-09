# Codex Review Graph

[简体中文](README.zh-CN.md) · MIT · Version 0.6.3

A Codex desktop plugin with file relationships, **Flowchart AI**, and a read-only diff in one resizable view. Open **Codex Review Graph** from the current conversation's right tools panel.

- Select a registered local project or enter a repository path. Browse unstaged, staged, uncommitted, committed, and branch changes.
- Inspect static references between changed files and navigate to their diffs.
- Use split/unified diffs, line wrapping, file folding, incremental context expansion, reviewed marks, and a searchable file tree.
- Generate before/after flowcharts through the current conversation's model and reasoning settings. The prompt is short and editable; the model retrieves code snapshots through MCP.
- Render with bundled Mermaid; zoom, structural diff, and code navigation run locally. Unchanged nodes/edges are blue; old changes are red; new changes are green.
- Click a flow step to reveal and mark its code range near the center of the review pane. Open working-tree files with the editor configured in Codex.

## Languages

The UI and plugin status messages support English and Simplified Chinese, following the host locale. Other UI locales fall back to English. The skill and marketplace metadata are written in English. Prompt defaults support eleven languages; generated flowchart text follows the request locale and is not translated by the UI. Translation strings live in `src/locales/en.json` with Chinese source keys.

## Install from GitHub

The first verified target is Codex desktop on macOS. Git and Node.js 22.12+ must be available to the non-interactive MCP process. Windows is not supported by the current `/bin/sh` launcher.

```sh
codex plugin marketplace add huaxiaolong/codex-review-graph
codex plugin add review-graph@codex-review-graph
```

The repository includes `dist/server.mjs`; users do not need to run npm or build the plugin. Restart Codex, open the current conversation’s right tools panel, and select Codex Review Graph.

To update:

```sh
codex plugin marketplace upgrade codex-review-graph
codex plugin add review-graph@codex-review-graph
```

Restart Codex and reopen the plugin tab. The old development install uses `review-graph@review-graph-local`, a separate marketplace identity; remove it through the plugin UI if you no longer need it.

## Develop locally

Requires Node.js 22.12 or newer and the Codex desktop plugin runtime.

```sh
npm ci
npm run build
codex plugin marketplace add /absolute/path/to/codex-review-graph --json
codex plugin add review-graph@codex-review-graph --json
```

After upgrading, fully restart Codex and reopen the tool tab. The project menu shows the UI version.

## Skill and MCP tools

One skill: [`review-graph`](skills/review-graph/SKILL.md).

One MCP server: `review-graph`, exposing nine tools:

| Tool | Available to | Purpose |
|---|---|---|
| `show_graph` | Model and app | Open setup or build a Git relationship/diff snapshot |
| `get_workspace` | App | List local projects and the current default directory |
| `list_targets` | App | List commits or local/remote branch references |
| `open_in_editor` | App | Open a repository file with the configured editor |
| `prepare_flow` | App | Capture a snapshot and create a flowchart request |
| `get_flow_request` | Model and app | Retrieve request metadata or a file's immutable diff |
| `submit_flow` | Model and app | Validate and return the flowchart result |
| `get_flow` | App | Poll the result of a pending request |
| `get_cached_flow` | App | Restore the last completed flowchart for a repository/scope |

Flow tools were renamed in 0.6.0; saved flowchart documents remain compatible.

## Cache and limits

Completed results are stored in `$CODEX_HOME/storages/review-graph-flows` (default `~/.codex/storages/review-graph-flows`), one result per repository/scope, up to twenty files. Directory/file modes are 0700/0600. HEAD changes mark a result outdated; conversation digests are unavailable through the public bridge. Pending requests last thirty minutes, at most eight, and do not survive process restarts. Cache write failures do not prevent result display.

Static relationships and flow diffs are heuristics. This is a custom UI, not native Codex review components. It does not edit, stage, revert, or comment. Editor launching currently supports macOS. Code highlighting uses Prism and Linguist metadata. Large diffs and source scans have bounded sizes; see visible warnings. No remote Git fetch is performed.

## Development

```sh
npm run build
npm test
npm run preview
```

The localhost preview at `http://127.0.0.1:4318` uses disposable repositories and explicitly simulated model results. It does not prove native desktop integration. The distributable server embeds the UI and Mermaid and needs no runtime CDN. Dependencies retain their bundled licenses/notices.

Public directory preparation: see [submission readiness](docs/SUBMISSION.md). A draft ZIP is not a publishable or approved package.

## GitHub distribution

Run `npm run build`, the affected tests, and `npm run package:github` before releasing. Commit the marketplace manifest, plugin metadata, `.mcp.json`, `dist/server.mjs`, skills, assets, source, tests, documentation, lockfile, and licenses. Keep node_modules, caches, local screenshots, environment files, and generated ZIPs out of Git. CI rebuilds the embedded server and fails if the checked-in runtime differs from source. `package:github` does not require official directory URLs, a hosted MCP server, or a review video. `submission:check` and `package:release` are separate public-directory checks.
