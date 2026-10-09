import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { listTargets } from '../src/graph.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = await mkdtemp(join(tmpdir(), 'review-branch-targets-'));
const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
try {
  git('init', '-q');
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  assert.equal((await listTargets({root,kind:'commit'})).items.length, 0);
  let history = 'commit refs/heads/base\nmark :1\ncommitter Test <test@example.invalid> 0 +0000\ndata 6\nshared\n\n';
  history += 'commit refs/heads/base\nmark :2\ncommitter Test <test@example.invalid> 1 +0000\ndata 9\nbase only\nfrom :1\n\n';
  for (let i=0;i<101;i++) {
    const subject = `feature ${i}`;
    history += `commit refs/heads/main\ncommitter Test <test@example.invalid> ${i+2} +0000\ndata ${Buffer.byteLength(subject)}\n${subject}\n${i===0?'from :1\n':''}\n`;
  }
  execFileSync('git',['fast-import','--quiet'],{cwd:root,input:history+'done\n'});
  git('update-ref','refs/remotes/origin/base',git('rev-parse','base'));
  const baseBranch = 'refs/heads/base';
  const first = await listTargets({root,kind:'commit',baseBranch});
  const last = await listTargets({root,kind:'commit',baseBranch,offset:100});
  assert.equal(first.items.length,100); assert.equal(first.hasMore,true);
  assert.equal(last.items.length,1); assert.equal(last.hasMore,false);
  assert.equal(last.items[0].label,'feature 0');
  assert.ok(first.items.every(item => item.label.startsWith('feature ')));
  assert.ok(!first.items.some(item => item.value === last.items[0].value));
  assert.deepEqual((await listTargets({root,kind:'commit',baseBranch:'refs/remotes/origin/base'})).items,first.items);
  assert.equal((await listTargets({root,kind:'commit',baseBranch:'refs/heads/main'})).items.length,0);
  await assert.rejects(listTargets({root,kind:'commit',baseBranch:'--all'}), /分支/);
  await assert.rejects(listTargets({root,kind:'commit',baseBranch:'refs/heads/missing'}));
  const all = await listTargets({root,kind:'commit',offset:100});
  assert.ok(all.items.some(item => item.label==='shared'));
  assert.ok(all.items.some(item => item.label==='base only'));
  git('update-ref','--no-deref','HEAD',first.items[0].value);
  assert.deepEqual((await listTargets({root,kind:'commit',baseBranch})).items,first.items);
  const client = new Client({name:'branch-target-test',version:'1'});
  try {
    await client.connect(new StdioClientTransport({command:process.execPath,args:['dist/server.mjs']}));
    const result = await client.callTool({name:'list_targets',arguments:{root,kind:'commit',baseBranch,offset:100}});
    assert.equal(result.isError,undefined);
    assert.deepEqual(result.structuredContent.items,last.items);
  } finally { await client.close(); }
  console.log('PASS branch-exclusive commits, divergent history, remote refs, empty range, pagination, detached HEAD and MCP filter');
} finally { await rm(root,{recursive:true,force:true}); }
