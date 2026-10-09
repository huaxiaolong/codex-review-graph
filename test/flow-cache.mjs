import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,readdir,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFlowCache} from '../src/flow-cache.mjs';
const dir=await mkdtemp(join(tmpdir(),'flow-cache-'));
const document={flows:[{title:'流程',before:{nodes:[],edges:[]},after:{nodes:[{id:'a',label:'读取',path:'a.js',line:1}],edges:[]}}]};
try{
  const cache=createFlowCache(dir),entry={root:'/repo',scope:'unstaged',head:'abc',document,instruction:'生成流程',prompt:'发送内容',generatedAt:1};
  assert.equal(await cache.read('/repo','unstaged','abc'),null);
  assert.equal(await cache.write(entry),true);
  const restored=await createFlowCache(dir).read('/repo','unstaged','abc');
  assert.equal(restored.stale,false);assert.equal(restored.document.flows[0].title,'流程');assert.equal(restored.prompt,'发送内容');
  assert.equal((await cache.read('/repo','unstaged','changed')).stale,true);
  assert.equal(await cache.read('/other','unstaged','abc'),null);assert.equal(await cache.read('/repo','staged','abc'),null);
  const [name]=await readdir(dir);assert.equal((await stat(join(dir,name))).mode&0o777,0o600);
  await writeFile(join(dir,name),'broken');assert.equal(await cache.read('/repo','unstaged','abc'),null);
  for(let i=0;i<22;i++)await cache.write({...entry,root:'/repo'+i});
  assert.equal((await readdir(dir)).length,20);
  const blocked=join(dir,'not-directory');await writeFile(blocked,'x');
  assert.equal(await createFlowCache(blocked).write(entry),false);
  console.log('PASS persistent flow restore, HEAD staleness, source isolation, invalid cache, permissions, retention and write failure');
}finally{await rm(dir,{recursive:true,force:true});}
