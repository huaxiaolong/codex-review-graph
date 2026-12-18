# Development guide

[User guide](../README.md) · [中文使用说明](../README.zh-CN.md)

## Local setup

Requires Node.js 22.12+, Git, and a compatible Codex desktop runtime.

```sh
npm ci
npm run build
codex plugin marketplace add /absolute/path/to/codex-review-graph
codex plugin add review-graph@codex-review-graph
```

Restart Codex and reopen the plugin after changes to its embedded UI or MCP process. The project menu shows the UI version. The original development marketplace identity was `review-graph@review-graph-local`; it is separate from the current GitHub distribution.

```sh
npm test
npm run preview
```

The preview at `http://127.0.0.1:4318` uses disposable repositories and simulated model results. Add `?locale=en-US` or `?locale=zh-CN` to check the UI language. Screenshots in the user guides come from this preview, not the native desktop shell.

Run `npm run preview -- --change-rationale` for the storefront fixture at `http://127.0.0.1:4323`. It exercises the bundled plugin UI with simulated model results for both materials.

## Architecture

- `.codex-plugin/plugin.json`: plugin metadata and bundled components.
- `.agents/plugins/marketplace.json`: GitHub/local marketplace entry.
- `.mcp.json`: local stdio server launcher.
- `src/server.mjs`: Git snapshot and flowchart request tools.
- `src/app.mjs`, `review.mjs`, `flow-view.jsx`: the custom graph, diff, and flowchart interface.
- `src/locales/en.json`: English translations with Chinese source keys.
- `skills/review-graph/SKILL.md`: model workflow for opening the tool and returning flowcharts.

The UI is embedded in `dist/server.mjs`. End users do not need node_modules or a build step. `dist/app.html` is a generated browser preview and is not committed. Mermaid is bundled, syntax highlighting uses Prism with Linguist metadata, and static relationship analysis is heuristic. This is not a native Codex review component.

## Skill and MCP tools

One skill: [`review-graph`](../skills/review-graph/SKILL.md). One local MCP server: `review-graph`.

| Tool | Available to | Purpose |
|---|---|---|
| `show_graph` | Model and app | Open setup or build a relationship/diff snapshot |
| `get_workspace` | App | List local projects and the default directory |
| `list_targets` | App | List commits and known branch references |
| `get_current_pull_request` | App | Look up the current checkout’s PR with the authenticated local GitHub CLI |
| `open_in_editor` | App | Open a working-tree file with the configured editor |
| `prepare_flow` | App | Capture one snapshot for a flowchart, change rationales, or both |
| `get_flow_request` | Model and app | Read the requested mode, request metadata, or an immutable file diff |
| `submit_flow` | Model and app | Validate and return a flowchart result |
| `get_flow` | App | Poll a pending result |
| `get_cached_flow` | App | Restore a completed result |
| `submit_reasons` | Model | Validate and return change rationales for the same request |
| `get_reasons` | App | Poll the rationale result independently of the flowchart |
| `get_cached_reasons` | App | Restore rationales for the exact diff snapshot |
| `prepare_pr_materials` | App | Verify the PR comparison and preview generated materials as Markdown comments |
| `publish_pr_materials` | App | Publish the confirmed preview through the local GitHub CLI |

## Cache and boundaries

Completed results are stored under `$CODEX_HOME/storages` (default `~/.codex/storages`) in `review-graph-flows` and `review-graph-rationales`. Each cache retains up to twenty repository/scope entries. New directories and files use modes 0700 and 0600. A diff change marks saved materials outdated, including edits that leave HEAD unchanged. Older flowchart entries use HEAD until regenerated. Requests expire after thirty minutes. Up to eight snapshots remain in process memory, and a restart clears pending requests. Cache write failures do not prevent result display.

Source scans and diffs have size limits and show warnings when reached. Repository reads are not atomic against concurrent edits. No remote Git fetch is performed. Editor launching supports macOS and opens current working-tree content rather than a historical snapshot.

## GitHub distribution

```sh
npm run build
npm run package:github
```

Run the affected tests before release. Commit `dist/server.mjs` with source changes. CI rebuilds it and fails if the checked-in runtime differs from source. Keep node_modules, caches, private screenshots, environment files, and generated ZIPs out of Git. Documentation screenshots use sample data and are stored under `assets/screenshots/`.

For an isolated clean-install check after packaging:

```sh
node scripts/verify-install.mjs
```

Set `REVIEW_GRAPH_CODEX_CLI` if the `codex` executable is not on PATH. The check builds a disposable Git history, clones it, installs using an isolated Codex home, and starts the bundled server. It does not commit or push the working repository. It does not verify the native desktop panel.

## Official public directory

GitHub marketplace distribution does not require a hosted MCP endpoint or public-directory review materials. The separate `submission:check`, `package:draft`, and `package:release` commands relate to that review route. See [submission readiness](SUBMISSION.md); draft policies and unresolved requirements do not represent official approval.
