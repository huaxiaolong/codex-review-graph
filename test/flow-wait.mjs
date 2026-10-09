import assert from 'node:assert/strict';import{waitForFlow}from'../src/flow-wait.mjs';
const clock=Date.now,start=clock();let elapsed=0,reads=0;Date.now=()=>start+elapsed;
try{const document={flows:[]};const result=await waitForFlow(async()=>++reads<4?{status:'pending'}:{status:'ready',document},{pause:async()=>{elapsed+=180000;}});assert.equal(result,document);assert.ok(elapsed>300000);assert.equal(reads,4);}finally{Date.now=clock;}
const cancel=new AbortController();reads=0;assert.equal(await waitForFlow(async()=>{reads++;return{status:'pending'};},{signal:cancel.signal,pause:async()=>cancel.abort()}),null);assert.equal(reads,1);
await assert.rejects(waitForFlow(async()=>{throw Error('生成请求已过期');}),/已过期/);
await assert.rejects(waitForFlow(async()=>({status:'unknown'})),/status/);
let calls=0;const fetch=async()=>{if(++calls===1)throw Error('连接中断');return{status:'ready',document:'已有结果'};};await assert.rejects(waitForFlow(fetch),/连接中断/);assert.equal(await waitForFlow(fetch),'已有结果');
console.log('PASS late result after five minutes, cancellation, server expiry, malformed state and same-request recovery after connection failure');
