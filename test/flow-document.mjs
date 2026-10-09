import assert from 'node:assert/strict';
import {parseFlow} from '../src/flow-document.mjs';
const graph={scopeLabel:'未暂存',nodes:[{id:'sample.js',status:'M'}],patches:{'sample.js':{text:'@@ -1,2 +1,2 @@\n-old\n+new\n same\n'}}};
const value={summary:'更新行为',flows:[{title:'示例',before:{nodes:[{id:'a',label:'原行为',path:'sample.js',line:1}],edges:[]},after:{nodes:[{id:'b',label:'新行为',path:'sample.js',line:1},{id:'c',label:'继续',path:'sample.js',line:2,kind:'decision'}],edges:[{from:'b',to:'c',label:'成功'}]}}]};
assert.equal(parseFlow(JSON.stringify(value),graph).flows[0].after.nodes[1].kind,'decision');
assert.equal(parseFlow('```json\n'+JSON.stringify(value)+'\n```',graph).summary,'更新行为');
assert.throws(()=>parseFlow('{bad}',graph));
for(const mutate of [v=>v.flows[0].after.nodes[0].path='../secret',v=>v.flows[0].after.nodes[0].line=90,v=>v.flows[0].after.edges[0].to='missing',v=>v.flows[0].after.nodes[1].id='b']){const copy=structuredClone(value);mutate(copy);assert.throws(()=>parseFlow(JSON.stringify(copy),graph));}
console.log('PASS flowchart schema, fenced JSON, file/line anchors and dangling/duplicate nodes');
const ranged=structuredClone(value);ranged.flows[0].after.nodes[0].endLine=2;
assert.equal(parseFlow(JSON.stringify(ranged),graph).flows[0].after.nodes[0].endLine,2);
for(const mutate of [v=>v.flows[0].after.nodes[0].endLine=3,v=>{v.flows[0].after.nodes[0].line=2;v.flows[0].after.nodes[0].endLine=1;},v=>{delete v.flows[0].after.nodes[0].line;v.flows[0].after.nodes[0].endLine=2;}]){const copy=structuredClone(ranged);mutate(copy);assert.throws(()=>parseFlow(JSON.stringify(copy),graph));}
console.log('PASS inclusive multi-line anchors and missing/reversed/out-of-snapshot ranges');
