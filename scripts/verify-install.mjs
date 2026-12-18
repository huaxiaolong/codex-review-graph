import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const version=JSON.parse(fs.readFileSync('package.json')).version,zip=path.resolve(`artifacts/codex-review-graph-${version}-github.zip`);
const base=fs.mkdtempSync(path.join(os.tmpdir(),'review-github-install-')),repo=path.join(base,'source'),clone=path.join(base,'clone'),home=path.join(base,'codex-home');
const cli=process.env.REVIEW_GRAPH_CODEX_CLI||'codex',env={...process.env,CODEX_HOME:home};fs.mkdirSync(repo);fs.mkdirSync(home);
try{
  execFileSync('unzip',['-q',zip,'-d',repo]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(repo,'.agents/plugins/marketplace.json'))).name,'codex-review-graph');
  execFileSync('git',['init','-q','-b','main'],{cwd:repo});
  const files=execFileSync('unzip',['-Z1',zip],{encoding:'utf8'}).trim().split('\n').filter(p=>!p.endsWith('/')),chunks=[],commands=[];
  // Disposable history only; never stages, commits, or pushes the user's repository.
  for(const [i,file]of files.entries()){const bytes=fs.readFileSync(path.join(repo,file));chunks.push(Buffer.from(`blob\nmark :${i+1}\ndata ${bytes.length}\n`),bytes,Buffer.from('\n'));commands.push(`M 100644 :${i+1} ${file}`);}
  chunks.push(Buffer.from('commit refs/heads/main\ncommitter Test <test@example.invalid> 0 +0000\ndata 4\nseed\n'+commands.join('\n')+'\n\ndone\n'));
  execFileSync('git',['fast-import','--quiet'],{cwd:repo,input:Buffer.concat(chunks)});
  execFileSync('git',['reset','--hard','-q','main'],{cwd:repo});execFileSync('git',['clone','-q',repo,clone]);
  execFileSync(cli,['plugin','marketplace','add',clone,'--json'],{env,encoding:'utf8'});
  const installed=JSON.parse(execFileSync(cli,['plugin','add','review-graph@codex-review-graph','--json'],{env,encoding:'utf8'}));
  assert.equal(installed.version,version);assert.ok(!fs.existsSync(path.join(installed.installedPath,'node_modules')));
  const client=new Client({name:'clean-install-check',version:'1'});
  try{await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(installed.installedPath,'dist/server.mjs')],env}));assert.equal((await client.listTools()).tools.length,15);}finally{await client.close();}
  console.log('PASS clean Git clone, isolated marketplace install, packaged version and fifteen MCP tools without node_modules');
}finally{fs.rmSync(base,{recursive:true,force:true});}
