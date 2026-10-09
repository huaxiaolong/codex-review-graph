# Privacy notice — publication draft

Publisher: huaxiaolong. This draft describes version 0.6.2. Publish it at an accessible HTTPS URL and supply the publisher's support contact before submitting the plugin.

Codex Review Graph runs a local MCP process to read repositories selected by the user. It reads Git metadata, file names, text contents, diffs, and the local Codex project/editor configuration needed for project selection and editor launch. It does not modify repository files, stage or revert changes, or fetch Git remotes.

Relationship analysis, syntax highlighting, Mermaid rendering, structural flow comparison, and code navigation run locally. The publisher does not operate a data collection endpoint or add analytics, advertising, or tracking to this version.

When the user chooses Generate or Regenerate, the plugin sends the editable prompt and a request identifier to the current Codex conversation. The model can obtain repository paths, file lists, and code diffs through MCP and read additional code for context. That material is processed by the configured conversation provider under its own terms and data settings. Local rendering does not itself call an inference API. Avoid generating flowcharts for code that you are not authorized to share with that provider.

Completed flowcharts are stored locally in `$CODEX_HOME/storages/review-graph-flows` (default `~/.codex/storages/review-graph-flows`). Entries contain the selected repository/scope, HEAD, prompt, generated flowchart, and generation time. At most twenty results are retained, with file permissions 0600 and directory mode 0700 when created. Deleting this directory clears the saved results. At most eight request snapshots are retained in process memory. Requests expire after thirty minutes; expired snapshots may remain in memory until evicted, accessed, or the process restarts. Restarting clears them. Cancelling the panel's wait does not retract a conversation message already sent.

Copy-path and editor actions occur only when selected by the user. Opening an editor may invoke the configured external application or custom handler. The publisher receives no copy of that file through this action.

Support reports are voluntary. Reports posted to public issue trackers are visible to other users. Do not include credentials, proprietary code, full repository paths, or personal data in a public report. The publisher must add a private contact channel if private reports are to be accepted.
