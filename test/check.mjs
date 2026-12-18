import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildGraph, listTargets } from '../src/graph.mjs';
import { flowRequestText } from '../src/flow-request.mjs';
import { parsePatch } from '../src/navigation.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { pathToFileURL } from 'node:url';
import { Script } from 'node:vm';
import { readFile, realpath } from 'node:fs/promises';

assert.deepEqual(parsePatch('@@ -2,1 +3,1 @@\n-old\n+<script>\n').slice(1), [{kind:'remove', old:2, text:'-old'}, {kind:'add', new:3, text:'+<script>'}]);
const root = await mkdtemp(join(tmpdir(), 'review-graph-'));
const fixtureBin=join(root,'.git','fixture-bin');
const prResponse=join(root,'.git','pr-response');
const commentsPath=join(root,'.git','comments');
const serverEnv={...process.env,CODEX_HOME:join(root,'test-codex-home'),PATH:[fixtureBin,process.env.PATH].join(delimiter),GH_REPO:'unrelated/repo'};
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
  await mkdir(fixtureBin);
  await writeFile(join(fixtureBin,'gh'),`#!/usr/bin/env node
const fs=require('node:fs');
const args=process.argv.slice(2),[verb,command,flag,value]=args;
const read=file=>JSON.parse(fs.readFileSync('.git/'+file,'utf8'));
const respond=result=>console.log(JSON.stringify(result));
if(process.env.GH_PROMPT_DISABLED!=='1'||process.env.GH_REPO)process.exit(1);
if(verb==='pr'&&command==='view'&&flag==='--json'){
  const pr=read('pr-response');
  respond(Object.fromEntries(value.split(',').map(field=>[field,pr[field]])));
}else if(verb==='api'&&command==='--hostname'&&flag==='github.com'){
  if(value==='user'){respond(7);process.exit(0);}
  const comments=read('comments');
  const method=args[args.indexOf('--method')+1];
  if(!args.includes('--method')){
    if(value!=='repos/example/repo/issues/42/comments?per_page=100')process.exit(1);
    if(args.includes('--slurp')||!args.includes('--paginate')||!args.at(-1).endsWith('| @json'))process.exit(1);
    comments.filter(comment=>comment.user.id===7&&comment.body.startsWith('<!-- codex-review-graph:materials:')).forEach(respond);
  }else{
    const {body}=JSON.parse(fs.readFileSync(args[args.indexOf('--input')+1],'utf8'));
    const id=method==='POST'?comments.length+100:Number(value.split('/').at(-1));
    if(method==='POST'&&value==='repos/example/repo/issues/42/comments')comments.push({id,user:{id:7},body});
    else if(method==='PATCH'&&value==='repos/example/repo/issues/comments/'+id)comments.find(comment=>comment.id===id).body=body;
    else process.exit(1);
    fs.writeFileSync('.git/comments',JSON.stringify(comments));
    respond(id);
  }
}else process.exit(1);
`,{mode:0o755});
  const transport = new StdioClientTransport({ command: process.execPath, args: [isolatedServer], env:serverEnv });
  try {
    await client.connect(transport);
    // Simulate plugin cache cleanup while the service is still running.
    await rm(isolatedServer);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 15);assert.ok(tools.every(tool=>!/[一-龥]/.test(tool.title||'')));assert.ok(tools.some(tool=>tool.name==='get_flow_request'));
    const prTool=tools.find(tool=>tool.name==='get_current_pull_request');
    assert.deepEqual(prTool._meta.ui.visibility,['app']);
    assert.equal(prTool.annotations.readOnlyHint,true);
    const publishTool=tools.find(tool=>tool.name==='publish_pr_materials');
    assert.deepEqual(publishTool._meta.ui.visibility,['app']);
    assert.equal(publishTool.annotations.readOnlyHint,false);
    const lookupPr=()=>client.callTool({name:prTool.name,arguments:{root}});
    assert.equal((await lookupPr()).structuredContent.pullRequest,null);
    const pullRequest={number:42,url:'https://github.com/example/repo/pull/42',title:'Example PR'};
    await writeFile(prResponse,JSON.stringify(pullRequest));
    assert.deepEqual((await lookupPr()).structuredContent.pullRequest,pullRequest);
    await writeFile(prResponse,JSON.stringify({...pullRequest,url:'https://github.com/example/repo/pull/43'}));
    assert.equal((await lookupPr()).structuredContent.pullRequest,null);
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
    const prepareBoth=await client.callTool({name:'prepare_flow',arguments:{root,scope:'staged',mode:'both',instruction:'Generate the flow.',locale:'en'}});
    const bothId=prepareBoth.structuredContent.requestId,snapshotId=prepareBoth.structuredContent.graph.snapshotId;
    assert.equal((await client.callTool({name:'get_flow_request',arguments:{requestId:bothId}})).structuredContent.mode,'both');
    const reasons={decisions:[{id:'new-value',title:'Update the value',problem:'The previous value was outdated.',choice:'Use the new configured value.',
      provenance:'inferred',refs:[{label:'Updated value',path:'base.js',side:'new',line:1}]}]};
    assert.equal((await client.callTool({name:'submit_reasons',arguments:{requestId,document:reasons}})).isError,true);
    assert.equal((await client.callTool({name:'submit_flow',arguments:{requestId:bothId,document}})).structuredContent.accepted,true);
    assert.equal((await client.callTool({name:'get_reasons',arguments:{requestId:bothId}})).structuredContent.status,'pending');
    assert.equal((await client.callTool({name:'submit_reasons',arguments:{requestId:bothId,document:reasons}})).structuredContent.accepted,true);
    assert.deepEqual((await client.callTool({name:'get_reasons',arguments:{requestId:bothId}})).structuredContent.document,reasons);
    const savedReasons=await client.callTool({name:'get_cached_reasons',arguments:{root,scope:'staged',snapshotId}});
    assert.deepEqual(savedReasons.structuredContent.entry.document,reasons);
    assert.equal(savedReasons.structuredContent.entry.prompt,flowRequestText('Generate the flow.',bothId,'both','en'));
    const currentHead=git('rev-parse','HEAD');
    const updatedBlob=execFileSync('git',['hash-object','-w','--stdin'],{cwd:root,input:'export const value = 3;\n',encoding:'utf8'}).trim();
    git('update-index','--cacheinfo',`100644,${updatedBlob},base.js`);
    const updated=await buildGraph({root,scope:'staged'});
    assert.equal(git('rev-parse','HEAD'),currentHead);
    assert.notEqual(updated.snapshotId,snapshotId);
    assert.deepEqual((await client.callTool({name:'get_cached_reasons',arguments:{root,scope:'staged',snapshotId:updated.snapshotId}})).structuredContent,{entry:null,stale:true});
    const reasonOnly=await client.callTool({name:'prepare_flow',arguments:{root,scope:'staged',mode:'reasons'}});
    assert.equal((await client.callTool({name:'submit_flow',arguments:{requestId:reasonOnly.structuredContent.requestId,document}})).isError,true);
    git('update-index','--cacheinfo',`100644,${hash},base.js`);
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
  try{await restarted.connect(new StdioClientTransport({command:process.execPath,args:[join(process.cwd(),'dist/server.mjs')],env:serverEnv}));
    const restored=await restarted.callTool({name:'get_cached_flow',arguments:{root,scope:'staged'}});assert.equal(restored.structuredContent.entry.document.flows[0].title,'示例');assert.equal(restored.structuredContent.entry.stale,false);
    const {snapshotId}=await buildGraph({root,scope:'staged'});
    const reason=await restarted.callTool({name:'get_cached_reasons',arguments:{root,scope:'staged',snapshotId}});
    assert.equal(reason.structuredContent.entry.document.decisions[0].title,'Update the value');
    assert.equal(reason.structuredContent.entry.prompt,restored.structuredContent.entry.prompt);
    const prepared=await restarted.callTool({name:'prepare_flow',arguments:{root,scope:'staged',mode:'reasons',locale:'zh-CN'}});
    const requestId=prepared.structuredContent.requestId;
    const example=reason.structuredContent.entry.document.decisions[0];
    const document={decisions:Array.from({length:45},(_,index)=>({...example,id:`reason-${index}`,choice:'因'.repeat(1600)}))};
    assert.ok(Buffer.byteLength(JSON.stringify(document))>200000);
    assert.equal((await restarted.callTool({name:'submit_reasons',arguments:{requestId,document}})).structuredContent.accepted,true);
    const saved=await restarted.callTool({name:'get_cached_reasons',arguments:{root,scope:'staged',snapshotId}});
    assert.equal(saved.structuredContent.entry.prompt,flowRequestText('',requestId,'reasons','zh-CN'));
    assert.deepEqual(saved.structuredContent.entry.document,document);

    const base=git('rev-parse','HEAD').trim(),tree=git('write-tree').trim();
    const head=execFileSync('git',['commit-tree',tree,'-p',base,'-m','PR changes'],{cwd:root,encoding:'utf8',env:{...process.env,
      GIT_AUTHOR_NAME:'Test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'Test',GIT_COMMITTER_EMAIL:'test@example.invalid'}}).trim();
    git('update-ref','refs/heads/test-pr',head);git('symbolic-ref','HEAD','refs/heads/test-pr');
    const pr={number:42,url:'https://github.com/example/repo/pull/42',title:'Example PR',state:'OPEN',baseRefOid:base,headRefOid:head};
    await writeFile(prResponse,JSON.stringify(pr));
    const originalComments=[{id:10,user:{id:7},body:'Existing human comment'},
      {id:11,user:{id:9},body:'<!-- codex-review-graph:materials:0 -->\nAnother reviewer’s material'}];
    await writeFile(commentsPath,JSON.stringify(originalComments));
    const call=(name,arguments_)=>restarted.callTool({name,arguments:arguments_});
    const scope='branch:main',snapshot=await buildGraph({root,scope});
    const target={root,scope,snapshotId:snapshot.snapshotId,prUrl:pr.url,locale:'en'};
    const remoteState=async()=> (await call('prepare_pr_materials',{...target,statusOnly:true})).structuredContent;
    assert.deepEqual(await remoteState(),{syncState:'unavailable'});
    assert.equal((await call('prepare_pr_materials',target)).isError,true);
    const generation=await call('prepare_flow',{root,scope,mode:'both',instruction:'Generate the flow.'});
    const id=generation.structuredContent.requestId;
    assert.equal((await call('submit_flow',{requestId:id,document:restored.structuredContent.entry.document})).structuredContent.accepted,true);
    assert.equal((await call('submit_reasons',{requestId:id,document:reason.structuredContent.entry.document})).structuredContent.accepted,true);
    assert.deepEqual(await remoteState(),{syncState:'new'});
    const draft=(await call('prepare_pr_materials',target)).structuredContent;
    assert.equal(draft.syncState,'new');
    assert.match(draft.parts.join('\n'),/\x60\x60\x60mermaid[\s\S]*Why this changed/);
    assert.deepEqual(JSON.parse(await readFile(commentsPath,'utf8')),originalComments);
    await writeFile(prResponse,JSON.stringify({...pr,headRefOid:base}));
    assert.deepEqual(await remoteState(),{syncState:'unavailable'});
    assert.equal((await call('publish_pr_materials',{draftId:draft.draftId})).isError,true);
    assert.deepEqual(JSON.parse(await readFile(commentsPath,'utf8')),originalComments);
    await writeFile(prResponse,JSON.stringify(pr));
    const sync=async()=>{
      const preview=await call('prepare_pr_materials',target);
      if(preview.structuredContent.syncState==='synced'){
        assert.equal(preview.structuredContent.draftId,undefined);
        return {structuredContent:{url:preview.structuredContent.url}};
      }
      return call('publish_pr_materials',{draftId:preview.structuredContent.draftId});
    };
    const posted=await sync();
    assert.match(posted.structuredContent.url,/\#issuecomment-102$/);
    assert.deepEqual(await remoteState(),{syncState:'synced',url:posted.structuredContent.url});
    const next=await call('prepare_flow',{root,scope,mode:'reasons'});
    const updated={decisions:[{...reason.structuredContent.entry.document.decisions[0],title:'Revised rationale'}]};
    assert.equal((await call('submit_reasons',{requestId:next.structuredContent.requestId,document:updated})).structuredContent.accepted,true);
    assert.deepEqual(await remoteState(),{syncState:'update'});
    assert.deepEqual((await sync()).structuredContent,posted.structuredContent);
    const comments=JSON.parse(await readFile(commentsPath,'utf8'));
    assert.deepEqual(comments.slice(0,2),originalComments);
    assert.equal(comments.length,3);
    assert.match(comments[2].body,/Revised rationale/);
    const setReasons=async document=>{
      const prepared=await call('prepare_flow',{root,scope,mode:'reasons'});
      assert.equal((await call('submit_reasons',{requestId:prepared.structuredContent.requestId,document})).structuredContent.accepted,true);
    };
    await setReasons(document);
    assert.deepEqual((await sync()).structuredContent,posted.structuredContent);
    assert.deepEqual(await remoteState(),{syncState:'synced',url:posted.structuredContent.url});
    const splitComments=JSON.parse(await readFile(commentsPath,'utf8'));
    assert.ok(splitComments.length>3);
    assert.deepEqual((await sync()).structuredContent,posted.structuredContent);
    assert.deepEqual(JSON.parse(await readFile(commentsPath,'utf8')),splitComments);
    await setReasons(updated);
    assert.deepEqual(await remoteState(),{syncState:'update'});
    assert.deepEqual((await sync()).structuredContent,posted.structuredContent);
    assert.deepEqual(await remoteState(),{syncState:'synced',url:posted.structuredContent.url});
    const compactComments=JSON.parse(await readFile(commentsPath,'utf8'));
    assert.equal(compactComments.length,splitComments.length);
    assert.ok(compactComments.slice(3).every(comment=>comment.body.includes('superseded by the latest review materials')));
    console.log('PASS sync previews matching PR materials, refuses a changed PR, and updates only the managed comment');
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
