// Parse Git unified patches; metadata and code remain plain text in the UI.
export function parsePatch(text) {
  let old = 0, next = 0, hunk = false;
  return text.split('\n').filter((line, i, lines) => i < lines.length - 1 || line).map(line => {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (header) { old = Number(header[1]); next = Number(header[2]); hunk = true; return { kind: 'hunk', text: line }; }
    if (line.startsWith('diff --git')) hunk = false;
    if (hunk && line.startsWith('+')) return { kind: 'add', new: next++, text: line };
    if (hunk && line.startsWith('-')) return { kind: 'remove', old: old++, text: line };
    if (hunk && line.startsWith(' ')) return { kind: 'context', old: old++, new: next++, text: line };
    return { kind: 'meta', text: line };
  });
}
