import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, realpath, lstat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { analyze, SOURCE_EXT, IGNORED_DIRS, MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES } from './vendor/analyze-core.mjs';
import { lookupPullRequest } from './github.mjs';

const run = promisify(execFile);
const split = text => text.split('\0').filter(Boolean);
function inside(root, path) {
  const rel = relative(root, path);
  return rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel);
}

async function repository(root) {
  if (!isAbsolute(root)) throw new Error('工作区必须使用绝对路径。');
  root = await realpath(root);
  const git = async args => (await run('git', ['--no-pager', ...args], {
    cwd: root, timeout: 30_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_CONFIG_COUNT: '0', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
  })).stdout;
  try { root = (await git(['rev-parse', '--show-toplevel'])).trim(); }
  catch (error) {
    if (error.stderr?.includes('not a git repository')) throw new Error(`目录不是 Git 仓库：${root}。请选择要审核的项目仓库。`);
    throw error;
  }
  return { root, git };
}

export async function repositoryHead(root){
  const repo=await repository(root);
  return {root:repo.root,head:(await repo.git(['rev-parse','--verify','HEAD']).catch(()=>'')).trim()};
}

export async function currentPullRequest(root,options) {
  const repo = await repository(root);
  return lookupPullRequest(repo.root,options);
}

export async function pullRequestMergeBase(root,base,head) {
  const {git}=await repository(root);
  return (await git(['merge-base',base,head]).catch(()=>'' )).trim();
}

export async function resolveEditorFile({root,path}) {
  const repo=await repository(root);
  if (!path || isAbsolute(path) || path.includes('\0')) throw new Error('无效的文件路径。');
  const target=resolve(repo.root,path);
  if (!inside(repo.root,target)) throw new Error('文件必须位于审核仓库内。');
  const files=split(await repo.git(['ls-files','--cached','--others','--exclude-standard','-z','--',`:(literal)${path}`]));
  if (!files.includes(path)) throw new Error('此文件不属于当前仓库文件列表。');
  const stat=await lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('只能打开当前工作区的普通文件。');
  const real=await realpath(target);
  if (!inside(repo.root,real)) throw new Error('文件链接指向仓库外部。');
  return real;
}

export async function listTargets({root, kind, offset = 0, baseBranch}) {
  if (!['commit', 'branch'].includes(kind) || !Number.isSafeInteger(offset) || offset < 0) throw new Error('无效的列表参数。');
  const repo = await repository(root);
  if (kind === 'branch') {
    const raw = await repo.git(['for-each-ref', '--sort=refname', '--format=%(refname)%09%(refname:short)%09%(symref)', 'refs/heads', 'refs/remotes']);
    const items = raw.trim().split('\n').filter(Boolean).map(line => line.split('\t')).filter(parts => !parts[2]).map(([value,label]) => ({value,label}));
    const currentBranch = (await repo.git(['symbolic-ref','--short','-q','HEAD']).catch(() => '')).trim();
    return { root: repo.root, kind, items, hasMore: false, currentBranch };
  }
  const head = await repo.git(['rev-parse', '--verify', 'HEAD']).catch(() => '');
  if (!head) return {root:repo.root, kind, items:[], hasMore:false};
  let revisions = ['--all', head.trim()];
  if (baseBranch !== undefined) {
    if (!baseBranch || baseBranch.startsWith('-') || /[\x00-\x20]/.test(baseBranch)) throw new Error('无效的对比分支。');
    const base = (await repo.git(['rev-parse', '--verify', `${baseBranch}^{commit}`])).trim();
    revisions = [`${base}..${head.trim()}`];
  }
  const raw = await repo.git(['log', '--date-order', '-101', `--skip=${offset}`, '--format=%H%x09%ct%x09%s', ...revisions, '--']);
  const rows = raw.trimEnd().split('\n').filter(Boolean);
  return {root:repo.root, kind, items:rows.slice(0,100).map(line => ({value:line.slice(0,40),timestamp:Number(line.split('\t')[1]),label:line.split('\t').slice(2).join('\t')})), hasMore: rows.length > 100};
}

export async function buildGraph({ root, scope = 'unstaged' }) {
  const repo = await repository(root); root = repo.root; const git = repo.git;
  const warnings = [];
  let revision = null, mergeBase, args, label;
  if (scope === 'unstaged') {
    args = ['diff']; label = '未暂存变更';
  } else if (scope === 'staged') {
    args = ['diff', '--cached']; revision = ':'; label = '已暂存变更';
  } else if (scope === 'uncommitted') {
    const head = await git(['rev-parse', '--verify', 'HEAD']).catch(() => '');
    args = head ? ['diff', 'HEAD'] : ['diff', '--cached']; label = '未提交变更';
  } else if (/^commit:[0-9a-f]{4,40}$/i.test(scope)) {
    revision = (await git(['rev-parse', '--verify', `${scope.slice(7)}^{commit}`])).trim();
    args = ['diff-tree', '--root', '--no-commit-id', '-r', '--first-parent', revision];
    const parent = await git(['rev-parse', '--verify', `${revision}^1`]).catch(() => '');
    if (parent) args = ['diff', parent.trim(), revision];
    label = `提交 ${revision.slice(0, 8)}`;
  } else if (scope.startsWith('branch:') && scope.length > 7) {
    const ref = scope.slice(7);
    if (ref.startsWith('-') || /[\x00-\x20]/.test(ref)) throw new Error('无效的分支范围。');
    const base = (await git(['rev-parse', '--verify', `${ref}^{commit}`])).trim();
    revision = (await git(['rev-parse', 'HEAD'])).trim();
    const ancestor = (await git(['merge-base', base, revision])).trim();
    mergeBase = ancestor;
    args = ['diff', ancestor, revision]; label = `${ref}...HEAD`;
  } else throw new Error('不支持的审查范围。');

  const raw = split(await git([...args, '--no-ext-diff', '--name-status', '-z', '-M', '--']));
  const changed = new Map();
  for (let i = 0; i < raw.length;) {
    const status = raw[i++];
    const oldPath = /^[RC]/.test(status) ? raw[i++] : undefined;
    const path = raw[i++];
    if (path) changed.set(path, { status: status[0], oldPath });
  }
  if (scope === 'uncommitted') {
    for (const path of split(await git(['ls-files', '--others', '--exclude-standard', '-z']))) {
      changed.set(path, { status: 'A' });
    }
    // Before the first commit, include both index and worktree modifications.
    if (args.length === 2 && args[1] === '--cached') {
      const working = split(await git(['diff', '--name-only', '-z', '--']));
      for (const path of working) if (!changed.has(path)) changed.set(path, { status: 'M' });
    }
  }
  const paths = revision && revision !== ':'
    ? split(await git(['ls-tree', '-r', '--name-only', '-z', revision]))
    : split(await git(['ls-files', '--cached', '-z', ...(revision === ':' ? [] : ['--others', '--exclude-standard'])]));
  const contents = new Map();
  const indexed = new Set(changed.keys());
  let bytes = 0, count = 0;
  for (const path of new Set(paths)) {
    if (!SOURCE_EXT.has(extname(path)) || path.split('/').some(p => IGNORED_DIRS.has(p))) continue;
    if (!inside(root, resolve(root, path))) throw new Error('文件路径超出工作区。');
    if (count >= MAX_FILES || bytes >= MAX_TOTAL_BYTES) { warnings.push('分析达到扫描上限，部分关系未检出。'); break; }
    count++;
    indexed.add(path);
    try {
      let text;
      if (revision) {
        // Git symlink blobs contain only their target path; they are never followed.
        text = await git(['show', revision === ':' ? `:${path}` : `${revision}:${path}`]);
      } else {
        const absolute = resolve(root, path);
        const info = await lstat(absolute);
        if (!info.isFile() || info.size > MAX_FILE_BYTES || !inside(root, await realpath(absolute))) {
          warnings.push(`未读取 ${path}：符号链接、非普通文件或文件过大。`); continue;
        }
        text = await readFile(absolute, 'utf8');
      }
      const size = Buffer.byteLength(text);
      if (size > MAX_FILE_BYTES || bytes + size > MAX_TOTAL_BYTES) { warnings.push(`未读取 ${path}：达到大小上限。`); continue; }
      bytes += size; contents.set(path, text);
    } catch { warnings.push(`未读取 ${path}：文件不存在或读取失败。`); }
  }
  // The upstream analyzer interprets an empty focus as "all files".
  const graph = analyze({ root, changed: [...changed.keys()], files: changed.size ? [...indexed] : [], contents });
  graph.nodes = graph.nodes.filter(n => changed.has(n.id)).map(n => ({
    ...n, ...changed.get(n.id),
    analysis: changed.get(n.id).status === 'D' ? 'deleted' : !SOURCE_EXT.has(extname(n.id)) ? 'unsupported' : contents.has(n.id) ? 'indexed' : 'unreadable',
  }));
  graph.edges = graph.edges.filter(e => changed.has(e.from) && changed.has(e.to));
  graph.patches = Object.create(null);
  let patchBytes = 0;
  // ponytail: snapshot patches are capped at 8 MiB; use lazy versioned loading for larger reviews.
  for (const node of graph.nodes) {
    let text = '', error = '';
    try {
      if (patchBytes >= 8 * 1024 * 1024) throw new Error('差异达到总大小上限，请缩小审查范围。');
      const untracked = scope === 'uncommitted' && node.status === 'A' &&
        !(await git(['ls-files', '--error-unmatch', '--', node.id]).catch(() => ''));
      if (untracked) {
        const absolute = resolve(root, node.id);
        const info = await lstat(absolute);
        if (!info.isFile() || info.size > MAX_FILE_BYTES || !inside(root, await realpath(absolute)))
          throw new Error('无法显示符号链接、非普通文件或过大文件。');
        const content = await readFile(absolute, 'utf8');
        if (content.includes('\0')) text = '二进制文件，无法显示文本差异。';
        else {
          const lines = content.split('\n');
          if (content.endsWith('\n')) lines.pop();
          text = `--- /dev/null\n+++ b/${node.id}\n@@ -0,0 +1,${lines.length} @@\n` + lines.map(line => '+' + line).join('\n');
        }
      } else {
        text = await git([...args, '--no-ext-diff', '--no-textconv', '--no-color', '--patch', '--unified=2147483647', '-M', '--',
          ...[node.oldPath, node.id].filter(Boolean).map(path => `:(literal)${path}`)]);
      }
      patchBytes += Buffer.byteLength(text);
      if (Buffer.byteLength(text) > 1024 * 1024 || patchBytes > 8 * 1024 * 1024)
        throw new Error('文件差异过大，未显示。');
    } catch (cause) { text = ''; error = cause.message; }
    graph.patches[node.id] = { text, error, fullContext: !error };
  }
  graph.scope = scope; graph.scopeLabel = label; graph.revision = revision;
  if(mergeBase)graph.mergeBase=mergeBase;
  const snapshot = createHash('sha256').update(JSON.stringify([root, scope, revision]));
  for (const path of Object.keys(graph.patches).sort()) {
    snapshot.update(JSON.stringify([path, changed.get(path), graph.patches[path]]));
  }
  graph.snapshotId = snapshot.digest('hex');
  graph.scan = { filesIndexed: count, bytesRead: bytes, truncated: warnings.length > 0 };
  graph.warnings.push(...warnings);
  return graph;
}
