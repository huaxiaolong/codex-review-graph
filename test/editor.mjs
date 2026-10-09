import assert from 'node:assert/strict';
import {mkdtemp,writeFile,symlink,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {resolveEditorFile} from '../src/graph.mjs';
const root=await mkdtemp(join(tmpdir(),'review-editor-'));
try {
  execFileSync('git',['init','-q'],{cwd:root});
  await writeFile(join(root,'safe file.swift'),'let value = 1\n');
  assert.equal(await resolveEditorFile({root,path:'safe file.swift'}),join(await realpath(root),'safe file.swift'));
  for(const path of ['../outside','/tmp/outside','.git/config','missing.swift','\0bad']) await assert.rejects(resolveEditorFile({root,path}));
  await symlink('/etc/passwd',join(root,'linked.swift'));
  await assert.rejects(resolveEditorFile({root,path:'linked.swift'}));
  await symlink('/etc',join(root,'external'));
  await assert.rejects(resolveEditorFile({root,path:'external/passwd'}));
  console.log('PASS editor path: normal file, spaces, traversal, absolute path, Git metadata, missing file and symlinks');
} finally {await rm(root,{recursive:true,force:true});}
