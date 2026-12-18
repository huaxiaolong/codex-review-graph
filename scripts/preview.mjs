import { createServer } from 'node:http';
import { readFile, mkdtemp, writeFile, realpath, mkdir } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildGraph, listTargets, resolveEditorFile } from '../src/graph.mjs';
import {createFlowCache} from '../src/flow-cache.mjs';
import {repositoryHead} from '../src/graph.mjs';
import {randomUUID} from 'node:crypto';
import {parseFlow} from '../src/flow-document.mjs';
import {validateRationales} from '../src/rationale-document.mjs';
import {pullRequestMaterials} from '../src/pr-materials.mjs';
import {editorCommand} from '../src/editor-settings.mjs';
import {demoFlow,demoReasons,seedRationaleDemo} from '../docs/prototypes/change-rationale/demo.mjs';

const rationalePreview = process.argv.includes('--change-rationale');
const rationaleDirectory = new URL('../docs/prototypes/change-rationale/', import.meta.url);

const root = await realpath(await mkdtemp(join(tmpdir(), 'review-graph-preview-')));
execFileSync('git', ['init', '-q'], { cwd: root });
const seed = Array.from({length:70},(_,i)=>i===34 ? 'export const value = 1;\n' : `// Unchanged context ${i+1}\n`).join('');
const swiftLines=Array.from({length:60},(_,i)=>i===24 ? '    let title = "Before"' : `    // Review context ${i+1}`);
swiftLines[0]='import Foundation';swiftLines[1]='struct ReviewSample {';
swiftLines[2]='    /*';swiftLines[3]='    let ignored = "inside a comment"';swiftLines[4]='    */';
swiftLines[6]='    let message = """';swiftLines[7]='    <script>sample text</script>';swiftLines[8]='    """';
swiftLines[40]='    func greeting() -> String {';swiftLines[41]='        return title';swiftLines[42]='    }';swiftLines[59]='}';
const swiftSeed=swiftLines.join('\n')+'\n';
const timestamp=Math.floor(Date.now()/1000)-86400;
const committedSwift=swiftSeed.replace('Before','Committed');
execFileSync('git', ['fast-import', '--quiet'], { cwd: root, input:
  `blob\nmark :1\ndata ${Buffer.byteLength(seed)}\n${seed}\nblob\nmark :2\ndata ${Buffer.byteLength(swiftSeed)}\n${swiftSeed}\nblob\nmark :5\ndata ${Buffer.byteLength(committedSwift)}\n${committedSwift}\ncommit refs/heads/compare\nmark :3\ncommitter Test <test@example.invalid> ${timestamp} +0000\ndata 4\nbase\n\ncommit refs/heads/main\nmark :4\ncommitter Test <test@example.invalid> ${timestamp+1} +0000\ndata 4\nseed\nfrom :3\nM 100644 :1 base.js\nM 100644 :2 App/Services/ReviewSample.swift\n${Array.from({length:55},(_,i)=>`M 100644 :1 fixtures/sample${i}.js\n`).join('')}\ncommit refs/heads/main\nmark :6\ncommitter Test <test@example.invalid> ${timestamp+2} +0000\ndata 7\nfeature\nfrom :4\nM 100644 :5 App/Services/ReviewSample.swift\n\ndone\n` });
execFileSync('git', ['reset', '--hard', '-q', 'main'], { cwd: root });
await writeFile(join(root, 'base.js'), seed.replace('value = 1','value = 2'));
await writeFile(join(root,'App/Services/ReviewSample.swift'),swiftSeed.replace('Before','After')); 
await writeFile(join(root, 'caller.js'), "import { value } from './base.js';\nexport const result = value;\n");
await writeFile(join(root, 'notes.md'), '# Review sample\n');
await writeFile(join(root,'sample.rs'),'fn main() {\n    let value = 42;\n    println!("value: {}", value);\n}\n');
await writeFile(join(root,'Dockerfile'),'FROM alpine:3.20\nRUN echo "review"\n');
await writeFile(join(root,'sample.cpp'),'#include <iostream>\nint main() { return 0; }\n');
const projectHome=await realpath(await mkdtemp(join(tmpdir(),'review-projects-preview-')));
const reviewRoot = rationalePreview ? join(projectHome, 'storefront') : root;
const projectChoices=[{label:rationalePreview ? 'storefront' : 'Demo repository',path:reviewRoot}];
if (rationalePreview) await seedRationaleDemo(reviewRoot);
else for(let i=1;i<=3;i++){const path=join(projectHome,`project-${i}`);await mkdir(path);projectChoices.push({label:`Demo project ${i}`,path});}
const graph = await buildGraph({ root: reviewRoot, scope: 'uncommitted' });
process.on('exit', () => (rmSync(root, { recursive: true, force: true }),rmSync(projectHome,{recursive:true,force:true})));
process.on('SIGINT', () => process.exit(0));
const mockFlows=new Map(),flowCache=createFlowCache(join(projectHome,'flows'));
const reasonCache = new Map();
const mockPr={number:42,url:'https://github.com/example/storefront/pull/42',title:'Storefront review preview'};
const mockPrDrafts=new Map();
const mockCommentUrl=`${mockPr.url}#issuecomment-1`;
let mockPublishedParts;
const cacheKey = ({root,scope}) => JSON.stringify([root,scope]);
const sampleReasons = { decisions: demoReasons.decisions.map(decision=>({
  ...decision,
  provenance: decision.provenance==='有记录'?'recorded':'inferred',
  evidence: decision.source,
  refs: decision.refs.map(ref=>({...ref,side:'new'})),
})) };
const previewBridge = `<script>
const frame=document.querySelector('iframe');let reject=false;
const mode=new URLSearchParams(location.search).get('mode')??'inline';
const delay=Math.min(5000,Math.max(0,Number(new URLSearchParams(location.search).get('delay'))||0));
document.getElementById('reject')?.addEventListener('click',()=>{reject=true});
window.addEventListener('message',async event=>{
 if(event.source!==frame.contentWindow||event.origin!==location.origin)return;
 const request=event.data;if(request.jsonrpc!=='2.0')return;
 const send=data=>frame.contentWindow.postMessage({jsonrpc:'2.0',...data},location.origin);
 if(request.method==='ui/initialize')send({id:request.id,result:{protocolVersion:request.params.protocolVersion,hostInfo:{name:'test-host',version:'0.1'},hostCapabilities:new URLSearchParams(location.search).get('ai')==='unsupported'?{}:new URLSearchParams(location.search).get('ai')==='chat'?{message:{}}:{message:{},sampling:{}},hostContext:{locale:new URLSearchParams(location.search).get('locale')||'zh-CN',theme:new URLSearchParams(location.search).get('theme')==='dark'?'dark':'light',displayMode:mode,availableDisplayModes:mode==='pip'?['pip']:['inline','fullscreen']}}});
 else if(request.method==='ui/notifications/initialized')send({method:'ui/notifications/tool-result',params:{content:[],structuredContent:new URLSearchParams(location.search).has('setup')?{ready:false,defaultRoot:''}:await fetch('/graph?layout='+encodeURIComponent(new URLSearchParams(location.search).get('layout')||'')).then(r=>r.json())}});
 else if(request.method==='ui/request-display-mode'){
  document.getElementById('received').textContent='收到 inline 显示请求（模拟宿主）';
  send({id:request.id,result:{mode:'inline'}});
 }else if(request.method==='tools/call'){
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  const result = reject ? {isError:true,content:[{type:'text',text:'测试宿主拒绝读取，请重试。'}]} : await fetch('/graph',{method:'POST',body:JSON.stringify({...request.params.arguments,tool:request.params.name})}).then(r=>r.json());
  send({id:request.id,result}); reject=false;
 }else if(request.method==='sampling/createMessage'){
  await new Promise(resolve=>setTimeout(resolve,1200));
  const flow=await fetch('/mock-flow').then(r=>r.json());
  send({id:request.id,result:{role:'assistant',model:'preview-mock',stopReason:'endTurn',content:{type:'text',text:JSON.stringify(flow)}}});
 }else if(request.method==='ui/open-link'){
  document.getElementById('received').textContent=request.params.url;
  send({id:request.id,result:{}});
 }else if(request.method==='ui/message'){
  document.getElementById('received').textContent=JSON.stringify(request.params,null,2);
  send({id:request.id,result:reject?{isError:true}:{}});if(reject){reject=false;return;}
  const prompt=request.params.content[0].text;
  const requestId=prompt.slice(prompt.lastIndexOf('flowRequest: ')+'flowRequest: '.length).trim();
  await fetch('/mock-submit',{method:'POST',body:JSON.stringify({requestId,prompt})});
 }else if(request.id!==undefined)send({id:request.id,result:{}});
});</script>`;
const host = rationalePreview
  ? (await readFile(new URL('index.html', rationaleDirectory), 'utf8'))
      .replace('改动理由交互原型','评审材料预览').replace('<!-- PREVIEW_BRIDGE -->', () => previewBridge)
  : `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>关系图协议验证</title><style>body{margin:0;font:13px system-ui;background:#eff2f6;color:#26364a}header{padding:12px 18px}iframe{display:block;border:0;width:100%;height:760px}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:12px 18px}button{padding:6px 10px}</style><header>测试宿主 · 测试材料；此页不代表 Codex 桌面入口已通过 <button id="reject">下一次读取：模拟拒绝</button></header><iframe title="文件关系图" src="/app"></iframe><pre id="received">节点点击在插件内切换 Diff。</pre>${previewBridge}</html>`;
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  res.setHeader('Cache-Control', 'no-store');
  if (path === '/graph') {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'POST') {
      try {
        let body = ''; for await (const chunk of req) { body += chunk; if (body.length > 8192) throw new Error('请求过大'); }
        const input = JSON.parse(body);
        if(input.tool==='get_current_pull_request'){
          const pullRequest=rationalePreview&&input.root===reviewRoot?mockPr:null;
          res.end(JSON.stringify({content:[],structuredContent:{pullRequest}}));return;
        }
        if(input.tool==='prepare_pr_materials'){
          if(input.root!==reviewRoot||input.prUrl!==mockPr.url)throw Error('当前项目没有关联的示例 PR。');
          const {head}=await repositoryHead(reviewRoot);
          const chart=await flowCache.read(reviewRoot,input.scope,head),reasons=reasonCache.get(cacheKey(input));
          const flow=chart?.snapshotId===input.snapshotId?chart.document:null;
          const rationale=reasons?.snapshotId===input.snapshotId?reasons.document:null;
          const parts=pullRequestMaterials({pr:{...mockPr,headRefOid:head},flow,reasons:rationale,locale:input.locale});
          const syncState=!parts.length?'unavailable':!mockPublishedParts?'new'
            :JSON.stringify(parts)===JSON.stringify(mockPublishedParts)?'synced':'update';
          const matching={syncState,...(syncState==='synced'?{url:mockCommentUrl}:{})};
          if(input.statusOnly){res.end(JSON.stringify({content:[],structuredContent:matching}));return;}
          if(!parts.length)throw Error('当前差异还没有可同步的评审材料。');
          const preview={pr:mockPr,parts,...matching};
          if(syncState!=='synced'){
            preview.draftId=randomUUID();
            mockPrDrafts.set(preview.draftId,parts);
          }
          res.end(JSON.stringify({content:[],structuredContent:preview}));return;
        }
        if(input.tool==='publish_pr_materials'){
          const parts=mockPrDrafts.get(input.draftId);
          if(!parts)throw Error('同步预览已过期，请重新打开。');
          mockPrDrafts.delete(input.draftId);
          mockPublishedParts=parts;
          res.end(JSON.stringify({content:[],structuredContent:{url:mockCommentUrl}}));return;
        }
        if(input.tool==='get_cached_reasons'){
          const entry=reasonCache.get(cacheKey(input)),stale=Boolean(entry&&entry.snapshotId!==input.snapshotId);
          res.end(JSON.stringify({content:[],structuredContent:{entry:stale?null:entry||null,stale}}));return;
        }
        if(input.tool==='get_reasons'){
          const entry=mockFlows.get(input.requestId);
          if(!entry)throw Error('请求不存在');
          res.end(JSON.stringify({content:[],structuredContent:{status:entry.reasons?'ready':'pending',document:entry.reasons}}));return;
        }
        if(input.tool==='get_workspace'){res.end(JSON.stringify({content:[],structuredContent:{defaultRoot:reviewRoot,projects:projectChoices}}));return;} if(input.tool==='get_cached_flow'){const info=await repositoryHead(reviewRoot);res.end(JSON.stringify({content:[],structuredContent:{entry:await flowCache.read(reviewRoot,input.scope,info.head)}}));return;} if(input.tool==='get_flow_request'){const entry=mockFlows.get(input.requestId);res.end(JSON.stringify({content:[],structuredContent:input.path?entry.graph.patches[input.path]:{root:entry.graph.root,scope:entry.graph.scope,locale:entry.locale,files:entry.graph.nodes.map(n=>n.id)}}));return;}if(input.tool==='get_flow'){const entry=mockFlows.get(input.requestId);if(!entry)throw Error('请求不存在');res.end(JSON.stringify({content:[],structuredContent:{status:entry.document?'ready':'pending',document:entry.document}}));return;}if(input.tool==='submit_flow'){const entry=mockFlows.get(input.requestId);entry.document=parseFlow(JSON.stringify(input.document),entry.graph);res.end(JSON.stringify({content:[],structuredContent:{accepted:true}}));return;}if(input.tool==='prepare_flow'){const snapshot=await buildGraph(input),requestId=randomUUID();mockFlows.set(requestId,{graph:snapshot,locale:input.locale,instruction:input.instruction,mode:input.mode||'flow',requestId,document:null,reasons:null});res.end(JSON.stringify({content:[],structuredContent:{requestId,graph:snapshot}}));return;} if (!projectChoices.some(project=>project.path===input.root)) throw new Error('预览只允许读取测试目录。');
        res.end(JSON.stringify({ content: [], structuredContent: await (input.tool === 'open_in_editor' ? resolveEditorFile(input).then(path=>({opened:true,editor:editorCommand('[desktop.open-in-target-preferences]\nglobal="xcode"',input.root,path).label,simulated:true})) : input.tool === 'list_targets' ? listTargets(input) : buildGraph(input)) }));
      } catch (error) { res.end(JSON.stringify({ isError: true, content: [{ type: 'text', text: error.message }] })); }
    } else {
      const isolated=new URL(req.url,'http://localhost').searchParams.get('layout')==='isolated';
      res.end(JSON.stringify(isolated?{...graph,nodes:graph.nodes.filter(node=>['App/Services/ReviewSample.swift','Dockerfile','notes.md','sample.cpp'].includes(node.id)).map(node=>({...node,component:node.id,degree:0})),edges:[]}:graph));
    }
  }
  else if(path==='/mock-flow'||path==='/mock-submit'){
    const document=rationalePreview ? structuredClone(demoFlow) : {summary:'模拟模型测试结果',flows:[{title:'标题显示流程',before:{nodes:[{id:'before',label:'读取旧标题',path:'App/Services/ReviewSample.swift',line:25},{id:'old-condition',kind:'decision',label:'变化已确认，宝宝与请求仍一致且已有内容？',path:'App/Services/ReviewSample.swift',line:41,endLine:43},{id:'old-yes',label:'分支一',path:'App/Services/ReviewSample.swift',line:42},{id:'removed',label:'旧处理方式',path:'App/Services/ReviewSample.swift',line:43}],edges:[{from:'before',to:'old-condition',label:''},{from:'old-condition',to:'old-yes',label:'是'},{from:'old-condition',to:'removed',label:'否'}]},after:{nodes:[{id:'after',label:'读取新标题',path:'App/Services/ReviewSample.swift',line:25},{id:'condition',kind:'decision',label:'变化已确认，宝宝与请求仍一致且已有内容？',path:'App/Services/ReviewSample.swift',line:41,endLine:43},{id:'yes',label:'分支一',path:'App/Services/ReviewSample.swift',line:42},{id:'no',label:'分支二',path:'App/Services/ReviewSample.swift',line:43}],edges:[{from:'after',to:'condition',label:''},{from:'condition',to:'yes',label:'是'},{from:'condition',to:'no',label:'否'}]}},{title:'新增流程示例',before:{nodes:[],edges:[]},after:{nodes:[{id:'value',label:'更新数值',path:'base.js',line:35}],edges:[]}}],risks:[]};
    let output = document;
    if (path === '/mock-submit') {
      try {
        let body = '';
        for await (const part of req) {
          body += part;
          if (body.length > 8192) throw Error('请求过大。');
        }
        const submission = JSON.parse(body);
        const entry = mockFlows.get(submission.requestId);
        if (!entry) throw Error('生成请求不存在。');
        if (!entry.locale?.startsWith('zh')) {
          const labels = {'标题显示流程':'Record update flow','读取旧标题':'Read stored record','变化已确认，宝宝与请求仍一致且已有内容？':'Remote change confirmed for the current record?','分支一':'Keep current content','旧处理方式':'Reload immediately','读取新标题':'Read updated record','分支二':'Show update prompt','新增流程示例':'New update flow','更新数值':'Update record value','是':'Yes','否':'No'};
          for (const flow of document.flows) {
            flow.title = labels[flow.title] || flow.title;
            for (const side of [flow.before, flow.after]) {
              for (const node of side.nodes) node.label = labels[node.label] || node.label;
              for (const edge of side.edges) edge.label = labels[edge.label] || edge.label;
            }
          }
        }
        if (entry.mode!=='reasons') {
          entry.document = document;
          const info = await repositoryHead(entry.graph.root);
          await flowCache.write({
            root: entry.graph.root, scope: entry.graph.scope, head: info.head, snapshotId:entry.graph.snapshotId, document,
            instruction: entry.instruction, prompt: submission.prompt || entry.instruction + '\nflowRequest: ' + entry.requestId,
            generatedAt: Date.now(),
          });
        }
        if (entry.mode!=='flow') {
          await new Promise(resolve => setTimeout(resolve, 500));
          entry.reasons=validateRationales(rationalePreview?sampleReasons:{decisions:[]},entry.graph);
          reasonCache.set(cacheKey(entry.graph),{document:entry.reasons,snapshotId:entry.graph.snapshotId,prompt:submission.prompt});
          output={flow:entry.document,reasons:entry.reasons};
        }
      } catch (error) {
        res.statusCode = 400;
        output = { error: error.message };
      }
    }
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify(output));
  }
  else if (path === '/app') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(await readFile('dist/app.html')); }
  else if (path === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(host); }
  else { res.statusCode = 404; res.end(); }
});
const port = rationalePreview ? 4323 : 4318;
server.listen(port, '127.0.0.1', () => console.log(
  `${rationalePreview ? 'Review materials preview' : 'Protocol test host'}: http://127.0.0.1:${port}`,
));
