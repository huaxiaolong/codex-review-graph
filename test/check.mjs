import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildGraph, listTargets } from '../src/graph.mjs';
import { parsePatch } from '../src/navigation.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { pathToFileURL } from 'node:url';
import { Script } from 'node:vm';
import { readFile, realpath } from 'node:fs/promises';

assert.deepEqual(parsePatch('@@ -2,1 +3,1 @@\n-old\n+<script>\n').slice(1), [{kind:'remove', old:2, text:'-old'}, {kind:'add', new:3, text:'+<script>'}]);
const root = await mkdtemp(join(tmpdir(), 'review-graph-'));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
try {
  git('init', '-q');
  // A disposable history without git add / commit / push.
  const seed = 'export const value = 1;\n';
  execFileSync('git', ['fast-import', '--quiet'], { cwd: root, input:
    `blob\nmark :1\ndata ${Buffer.byteLength(seed)}\n${seed}\ncommit refs/heads/main\ncommitter Test <test@example.invalid> 0 +0000\ndata 4\nseed\nM 100644 :1 base.js\n\ndone\n` });
  git('reset', '--hard', '-q', 'main');
  const targets = await listTargets({root, kind:'commit'});
  assert.equal(targets.items[0].label, 'seed');
  assert.equal(targets.items[0].timestamp, 0);
  assert.equal(targets.items[0].value, git('rev-parse','HEAD').trim());
  assert.equal((await listTargets({root,kind:'commit',offset:1})).items.length, 0);
  assert.ok((await listTargets({root,kind:'branch'})).items.some(item => item.value === 'refs/heads/main'));
  await assert.rejects(listTargets({root,kind:'commit',offset:-1}), /参数/);
  const empty = await buildGraph({ root, scope: 'unstaged' });
  assert.equal(empty.nodes.length, 0, 'an empty change set must not become a whole-repo graph');
  await writeFile(join(root, 'base.js'), 'export const value = 2;\n');
  await writeFile(join(root, 'caller.js'), "import { value } from './base.js';\nexport const result = value;\n");
  await writeFile(join(root, 'notes.md'), '# Notes\n');
  const graph = await buildGraph({ root, scope: 'uncommitted' });
  assert.equal(graph.nodes.length, 3);
  assert.equal(graph.nodes.find(n => n.id === 'base.js').analysis, 'indexed');
  assert.match(graph.patches['base.js'].text, /-export const value = 1/);
  assert.match(graph.patches['caller.js'].text, /\+import/);
  assert.ok(graph.edges.some(e => e.from === 'caller.js' && e.to === 'base.js'));
  assert.ok(graph.nodes.some(n => n.id === 'notes.md' && n.analysis === 'unsupported'));
  assert.equal(graph.nodes.find(n => n.id === 'base.js').status, 'M');
  await assert.rejects(buildGraph({ root, scope: 'commit:--help' }), /范围/);
  const historical = await buildGraph({ root, scope: `commit:${git('rev-parse', 'HEAD').trim()}` });
  assert.equal(historical.nodes.length, 1);
  assert.equal(historical.edges.length, 0, 'history must not read dirty working-tree files');
  // Stage with plumbing, then change disk: the index remains authoritative.
  const hash = git('hash-object', '-w', 'base.js').trim();
  git('update-index', '--cacheinfo', `100644,${hash},base.js`);
  await writeFile(join(root, 'base.js'), "import { result } from './caller.js';\nexport const value = result;\n");
  const staged = await buildGraph({ root, scope: 'staged' });
  assert.equal(staged.nodes.length, 1);
  assert.match(staged.patches['base.js'].text, /\+export const value = 2/);
  assert.ok(!staged.patches['base.js'].text.includes('result'));
  assert.match(historical.patches['base.js'].text, /\+export const value = 1/);
  assert.equal(staged.edges.length, 0);
  await rm(join(root, 'base.js'));
  const deleted = await buildGraph({ root, scope: 'unstaged' });
  assert.equal(deleted.nodes[0].status, 'D');
  assert.equal(deleted.nodes[0].analysis, 'deleted');
  await symlink('/etc/hosts', join(root, 'escape.js'));
  const safe = await buildGraph({ root, scope: 'uncommitted' });
  assert.ok(safe.warnings.some(w => w.includes('escape.js')));
  assert.ok(!safe.patches['escape.js'].text.includes('localhost'));
  await mkdir(join(root, 'space directory'));
  await writeFile(join(root, 'space directory', 'x#?.js'), 'export const extra = 1;\n');
  const unusual = await buildGraph({ root, scope: 'uncommitted' });
  assert.ok(unusual.nodes.some(n => n.id === 'space directory/x#?.js'));
  let workspaceRoots = [{ uri: pathToFileURL(root).href }];
  const client = new Client({ name: 'review-graph-check', version: '0.1' }, { capabilities: { roots: {} } });
  client.setRequestHandler(ListRootsRequestSchema, async () => ({ roots: workspaceRoots }));
  const isolatedServer = join(root, 'server.mjs');
  await copyFile('dist/server.mjs', isolatedServer);
  const transport = new StdioClientTransport({ command: process.execPath, args: [isolatedServer], env:{...process.env,CODEX_HOME:join(root,'test-codex-home')} });
  try {
    await client.connect(transport);
    // Simulate plugin cache cleanup while the service is still running.
    await rm(isolatedServer);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 9);assert.ok(tools.every(tool=>!/[一-龥]/.test(tool.title||'')));assert.ok(tools.some(tool=>tool.name==='get_flow_request'));
    const englishScope=await client.callTool({name:'show_graph',arguments:{root,scope:'staged',locale:'en-US'}});assert.equal(englishScope.structuredContent.scopeLabel,'Staged changes');
    const chineseScope=await client.callTool({name:'show_graph',arguments:{root,scope:'staged',locale:'zh-CN'}});assert.equal(chineseScope.structuredContent.scopeLabel,'已暂存变更');
    const editor=tools.find(tool=>tool.name==='open_in_editor');
    assert.deepEqual(editor._meta.ui.visibility,['app']);
    assert.equal(editor.annotations.destructiveHint,false);
    const refused=await client.callTool({name:'open_in_editor',arguments:{root,path:'.git/config'}});
    assert.equal(refused.isError,true,'opening Git metadata must fail without launching an editor');
    const uiUri=tools[0]._meta.ui.resourceUri;
    assert.equal(uiUri, `ui://review-graph/${JSON.parse(await readFile('package.json','utf8')).version}/app.html`);
    assert.deepEqual(tools[0]._meta['openai/ui'].entrypoints, [{ type: 'thread' }]);
    const choices = await client.callTool({name:'list_targets',arguments:{root,kind:'commit'}});
    assert.equal(choices.structuredContent.items[0].label, 'seed');
    const launch = await client.callTool({ name: 'show_graph', arguments: {} });
    assert.equal(launch.isError, undefined);
    assert.equal(launch.structuredContent.root, await realpath(root));
    assert.equal(launch.structuredContent.scope, 'unstaged');
    assert.ok(Array.isArray(launch.structuredContent.nodes), 'a known workspace opens its graph directly');
    workspaceRoots = [];
    const noWorkspace = await client.callTool({ name: 'show_graph', arguments: {} });
    assert.equal(noWorkspace.structuredContent.defaultRoot, '');
    workspaceRoots = [{uri: pathToFileURL(root).href}, {uri: pathToFileURL(join(root, 'space directory')).href}];
    const ambiguous = await client.callTool({ name: 'show_graph', arguments: {} });
    assert.equal(ambiguous.structuredContent.defaultRoot, '');
    const result = await client.callTool({ name: 'show_graph', arguments: { root, scope: 'uncommitted' } });
    assert.equal(result.isError, undefined);
    assert.equal(result.structuredContent.nodes.length, unusual.nodes.length);
    const prepared=await client.callTool({name:'prepare_flow',arguments:{root,scope:'staged'}});
    assert.ok(prepared.structuredContent.requestId);const requestId=prepared.structuredContent.requestId;
    assert.equal((await client.callTool({name:'get_flow',arguments:{requestId}})).structuredContent.status,'pending');
    const flowContext=await client.callTool({name:'get_flow_request',arguments:{requestId}});assert.equal(flowContext.structuredContent.root,await realpath(root));assert.ok(!flowContext.structuredContent.patches);
    assert.ok((await client.callTool({name:'get_flow_request',arguments:{requestId,path:'base.js'}})).structuredContent.text.includes('@@'));
    assert.equal((await client.callTool({name:'get_flow_request',arguments:{requestId,path:'../secret'}})).isError,true);
    const invalidFlow=await client.callTool({name:'submit_flow',arguments:{requestId,document:{summary:'示例',flows:[{title:'示例',before:{nodes:[],edges:[]},after:{nodes:[{id:'a',label:'更新',path:'not-present.js'}],edges:[]}}]}}});
    assert.equal(invalidFlow.isError,true);
    const document={summary:'示例',flows:[{title:'示例',before:{nodes:[],edges:[]},after:{nodes:[{id:'a',label:'更新',path:'base.js',line:1}],edges:[]}}]};
    assert.equal((await client.callTool({name:'submit_flow',arguments:{requestId,document}})).structuredContent.accepted,true);
    assert.equal((await client.callTool({name:'get_flow',arguments:{requestId}})).structuredContent.status,'ready');
    const cached=await client.callTool({name:'get_cached_flow',arguments:{root,scope:'staged'}});assert.equal(cached.structuredContent.entry.stale,false);assert.equal(cached.structuredContent.entry.document.flows[0].title,'示例');
    assert.equal((await client.callTool({name:'submit_flow',arguments:{requestId,document}})).isError,true);
    const resource = await client.readResource({ uri: uiUri });
    const html = resource.contents[0].text;
    assert.deepEqual(resource.contents[0]._meta.ui.permissions,{clipboardWrite:{}});
    assert.ok(html.includes('文件关系图'));
    assert.ok(html.includes('id="pane-divider"'));
    assert.ok(html.includes(`界面版本 ${JSON.parse(await readFile('package.json','utf8')).version}`));
    assert.ok(!html.includes('/* APP_SCRIPT */'));
    // Catch HTML replacement-string expansion corrupting a bundled script.
    for(const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Script(match[1]);
    const bad = await client.callTool({ name: 'show_graph', arguments: { root, scope: 'commit:--help' } });
    assert.equal(bad.isError, true);
  } finally { await client.close(); }
  const restarted=new Client({name:'cache-restart-check',version:'1'});
  try{await restarted.connect(new StdioClientTransport({command:process.execPath,args:[join(process.cwd(),'dist/server.mjs')],env:{...process.env,CODEX_HOME:join(root,'test-codex-home')}}));
    const restored=await restarted.callTool({name:'get_cached_flow',arguments:{root,scope:'staged'}});assert.equal(restored.structuredContent.entry.document.flows[0].title,'示例');assert.equal(restored.structuredContent.entry.stale,false);
  }finally{await restarted.close();}
  const historyRoot = await mkdtemp(join(tmpdir(), 'review-targets-'));
  try {
    execFileSync('git', ['init', '-q'], {cwd:historyRoot});
    execFileSync('git', ['symbolic-ref','HEAD','refs/heads/main'], {cwd:historyRoot});
    let history = '';
    for (let i=0;i<101;i++) {
      const subject = `entry ${i}`;
      history += `commit refs/heads/main\ncommitter Test <test@example.invalid> ${i} +0000\ndata ${Buffer.byteLength(subject)}\n${subject}\n\n`;
    }
    execFileSync('git',['fast-import','--quiet'], {cwd:historyRoot,input:history+'done\n'});
    const first = await listTargets({root:historyRoot,kind:'commit'});
    const last = await listTargets({root:historyRoot,kind:'commit',offset:100});
    assert.equal(first.items.length,100); assert.equal(first.hasMore,true);
    assert.equal(last.items.length,1); assert.equal(last.hasMore,false);
    assert.ok(!first.items.some(item => item.value === last.items[0].value));
  } finally { await rm(historyRoot,{recursive:true,force:true}); }
  const manifest = JSON.parse(await readFile('.codex-plugin/plugin.json', 'utf8'));
  assert.equal(manifest.name, 'review-graph');
  assert.ok(await readFile('skills/review-graph/SKILL.md', 'utf8'));
  console.log('PASS graph scopes, empty sets, references, deleted/unsupported files, symlinks, snapshot patches and diff line numbers');
  console.log('PASS MCP stdio handshake, tool metadata/results/errors, HTML resource and bundled script syntax');
} finally {
  await rm(root, { recursive: true, force: true });
}
