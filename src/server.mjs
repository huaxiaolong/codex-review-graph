import {t,localizedResult} from './i18n.mjs';
import {createFlowCache} from './flow-cache.mjs';
import {flowRequestText} from './flow-request.mjs';
import {randomUUID} from 'node:crypto';
import {flowSchema,parseFlow} from './flow-document.mjs';
import {rationaleSchema,validateRationales} from './rationale-document.mjs';
import manifest from '../.codex-plugin/plugin.json' with {type:'json'};
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {workspaceInfo} from './workspace.mjs';
import { z } from 'zod';
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {editorCommand,launchEditor} from './editor-settings.mjs';
import { buildGraph, currentPullRequest, pullRequestMergeBase, listTargets, resolveEditorFile, repositoryHead } from './graph.mjs';
import { pullRequestCommentState, syncPullRequestComments } from './github.mjs';
import { pullRequestMaterials } from './pr-materials.mjs';

const getWorkspace=()=>workspaceInfo(
  server.server.getClientCapabilities()?.roots?()=>server.server.listRoots({}, {timeout:3000}):undefined,
  process.env.CODEX_HOME||join(homedir(),'.codex'),
);
const {version}=manifest;
// Give each release a distinct resource identity so restored tabs cannot share old HTML.
const uri = `ui://review-graph/${version}/app.html`;
const server = new McpServer({ name: 'review-graph', version });
const registerTool=(name,definition,callback)=>server.registerTool(name,{...definition,title:t(definition.title,'en'),inputSchema:{...definition.inputSchema,locale:definition.inputSchema.locale||z.string().default('en')}},async input=>localizedResult(await callback(input),input.locale));
server.registerResource('review-graph', uri, { mimeType: 'text/html;profile=mcp-app' }, async () => ({
  contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: REVIEW_GRAPH_HTML, _meta:{ui:{permissions:{clipboardWrite:{}}}} }],
}));
registerTool('show_graph', {
  title: 'Codex 审图',
  description: 'Open the file relationship review tool for the specified repository or current workspace. Opens the project picker when a repository cannot be determined. scope: unstaged, staged, uncommitted, commit:<sha>, branch:<ref>.',
  inputSchema: { root: z.string().min(1).optional(), scope: z.string().default('unstaged') },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  _meta: { ui: { resourceUri: uri }, 'openai/ui': { entrypoints: [{ type: 'thread' }] } },
}, async input => {
  let workspace;
  try {
    if(!input.root)workspace=await getWorkspace();
    const root=input.root||workspace?.defaultRoot;
    if (!root) {
      return { content: [{ type: 'text', text: '请在工具面板中输入仓库路径。' }], structuredContent: { ready: false, ...workspace } };
    }
    const graph = await buildGraph({...input,root});
    return { content: [{ type: 'text', text: `${graph.scopeLabel}：${graph.nodes.length} 个文件，${graph.edges.length} 条静态引用。点击节点显示插件内的文件差异。` }], structuredContent: graph };
  } catch (error) {
    const message=`无法生成关系图：${t(error.message,input.locale)}`;
    const content=[{type:'text',text:message}];
    if(workspace?.defaultRoot)return {content,structuredContent:{ready:false,...workspace,warning:message}};
    return {isError:true,content};
  }
});
registerTool('get_workspace', {
  title:'读取当前工作区',
  description:'List local project directories and the current default workspace. Prefer a unique MCP root, then use the active desktop workspace when it identifies a single project. Does not analyze a repository.',
  inputSchema:{},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
  _meta:{ui:{visibility:['app']}},
},async()=>({content:[],structuredContent:await getWorkspace()}));
registerTool('list_targets', {
  title: '读取提交和分支选项',
  description: 'List local repository commits or local and remote branch references for the review dropdown. Optional baseBranch limits commits to baseBranch..HEAD. Does not fetch from remotes. Commit history is paginated by offset in batches of 100.',
  inputSchema: {root:z.string().min(1), kind:z.enum(['commit','branch']), offset:z.number().int().min(0).default(0), baseBranch:z.string().min(1).optional()},
  annotations: {readOnlyHint:true, destructiveHint:false, openWorldHint:false},
  _meta: {ui:{visibility:['app']}},
}, async input => {
  try { return {content:[],structuredContent:await listTargets(input)}; }
  catch(error) {return {isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}
});
registerTool('get_current_pull_request', {
  title:'查找当前分支的 PR',
  description:'Look up the current checkout’s associated pull request with the local GitHub CLI.',
  inputSchema:{root:z.string().min(1)},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:true},
  _meta:{ui:{visibility:['app']}},
},async input=>{
  try{return {content:[],structuredContent:{pullRequest:await currentPullRequest(input.root)}};}
  catch(error){return {isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}
});
registerTool('open_in_editor', {
  title:'在编辑器中打开文件',
  description:'Open a regular file in the reviewed repository using the Codex configured editor, with project preferences taking precedence over the global preference. Opens current working-tree content, not a historical snapshot. Only invoked by an explicit file button click.',
  inputSchema:{root:z.string().min(1),path:z.string().min(1)},
  annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
  _meta:{ui:{visibility:['app']}},
},async input=>{
  try {
    if(process.platform!=='darwin') throw new Error('当前编辑器启动仅支持 macOS。');
    const path=await resolveEditorFile(input);
    const settings=await readFile(join(process.env.CODEX_HOME||join(homedir(),'.codex'),'config.toml'),'utf8');
    const plan=editorCommand(settings,input.root,path);
    await launchEditor(plan);
    return {content:[],structuredContent:{opened:true,editor:plan.label,target:plan.target}};
  } catch(error) {return {isError:true,content:[{type:'text',text:`无法打开文件：${t(error.message,input.locale)}`}]};}
});
const storage=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'storages');
const flowCache=createFlowCache(join(storage,'review-graph-flows'));
const rationaleCache=createFlowCache(join(storage,'review-graph-rationales'),{
  schema:rationaleSchema,revisionField:'snapshotId',maxBytes:512*1024,
});
const flowRequests=new Map();
const prDrafts=new Map(),activePrWrites=new Set();
const samePatches=(a,b)=>Object.keys(a.patches).length===Object.keys(b.patches).length&&Object.entries(a.patches)
  .every(([path,patch])=>!patch.error&&b.patches[path]?.text===patch.text&&!b.patches[path]?.error);
const prError=(error,locale)=>({isError:true,content:[{type:'text',text:t(error.message,locale)}]});

registerTool('prepare_pr_materials',{
  title:'预览同步到 PR 的评审材料',description:'Check the sync state or prepare an exact-snapshot preview for the associated GitHub PR.',
  inputSchema:{root:z.string().min(1),scope:z.string(),snapshotId:z.string().regex(/^[0-9a-f]{64}$/),prUrl:z.string(),statusOnly:z.boolean().default(false)},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:true},_meta:{ui:{visibility:['app']}},
},async input=>{try{
  const graph=input.statusOnly?null:await buildGraph(input);
  if(graph&&graph.snapshotId!==input.snapshotId)throw Error('当前差异已更新，请刷新后重新同步。');
  const {root,head:localHead}=await repositoryHead(graph?.root||input.root);
  const [chart,reasons]=await Promise.all([flowCache.read(root,input.scope,localHead),rationaleCache.read(root,input.scope,input.snapshotId)]);
  const flow=chart?.snapshotId===input.snapshotId?chart.document:null;
  const rationale=reasons?.stale===false?reasons.document:null;
  if(!flow&&!rationale){
    if(input.statusOnly)return {content:[],structuredContent:{syncState:'unavailable'}};
    throw Error('当前差异还没有可同步的评审材料。');
  }
  const pr=await currentPullRequest(root,{details:true});
  if(pr?.url!==input.prUrl||pr.state!=='OPEN')throw Error('当前分支的开放 PR 已变化，请刷新后重试。');
  const {baseRefOid:base,headRefOid:head}=pr,sha=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
  if(!sha.test(base)||!sha.test(head))throw Error('无法确认 PR 的提交版本。');
  if(input.statusOnly&&localHead!==head)return {content:[],structuredContent:{syncState:'unavailable'}};
  if(graph){
    const mergeBase=await pullRequestMergeBase(root,base,head);
    if(!mergeBase)throw Error('本地缺少 PR 的提交，请先拉取目标分支和 PR 分支。');
    if(graph.mergeBase!==mergeBase||graph.revision!==head){
      const comparison=await buildGraph({root,scope:`branch:${base}`});
      if(comparison.revision!==head||comparison.mergeBase!==mergeBase||!samePatches(graph,comparison)){
        throw Error('当前差异与 PR 不一致。请选择与 PR 目标分支对应的对比分支，再生成评审材料。');
      }
    }
  }
  const parts=pullRequestMaterials({pr,flow,reasons:rationale,locale:input.locale});
  let commentState;
  try{commentState=await pullRequestCommentState(root,pr,parts,t('此分段已并入最新评审材料',input.locale));}
  catch{throw Error('无法读取 PR 同步状态。请检查 gh 的登录状态和仓库权限。');}
  if(input.statusOnly)return {content:[],structuredContent:commentState};
  const preview={pr:{number:pr.number,title:pr.title,url:pr.url},parts,...commentState};
  if(commentState.syncState==='synced')return {content:[],structuredContent:preview};
  while(prDrafts.size>=8)prDrafts.delete(prDrafts.keys().next().value);
  const draftId=randomUUID();
  prDrafts.set(draftId,{root,pr,parts,created:Date.now()});
  return {content:[],structuredContent:{draftId,...preview}};
}catch(error){return prError(error,input.locale);}});

registerTool('publish_pr_materials',{
  title:'同步评审材料到 PR',description:'Publish an explicitly confirmed preview to its GitHub PR as managed conversation comments.',
  inputSchema:{draftId:z.string().uuid()},
  annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:true},_meta:{ui:{visibility:['app']}},
},async input=>{
  const draft=prDrafts.get(input.draftId);
  if(!draft||Date.now()-draft.created>15*60*1000)return prError(Error('同步预览已过期，请重新打开。'),input.locale);
  const {root,pr,parts}=draft;
  if(activePrWrites.has(pr.url))return prError(Error('此 PR 正在同步，请稍后重试。'),input.locale);
  activePrWrites.add(pr.url);
  try{
    const current=await currentPullRequest(root,{details:true});
    if(current?.url!==pr.url||current.state!=='OPEN'||current.headRefOid!==pr.headRefOid||current.baseRefOid!==pr.baseRefOid){
      prDrafts.delete(input.draftId);
      throw Error('PR 在预览后已变化，请刷新并重新生成评审材料。');
    }
    let url;
    try{url=await syncPullRequestComments(root,pr,parts,t('此分段已并入最新评审材料',input.locale));}
    catch{throw Error('同步到 GitHub 失败。请检查 gh 的登录状态和评论权限。');}
    prDrafts.delete(input.draftId);
    return {content:[],structuredContent:{url}};
  }catch(error){return prError(error,input.locale);}
  finally{activePrWrites.delete(pr.url);}
});

registerTool('get_cached_flow',{
  title:'读取已保存的流程图',description:'Restore the last flow-document result for a repository and scope. HEAD changes mark it stale.',
  inputSchema:{root:z.string().min(1),scope:z.string(),snapshotId:z.string().optional()},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']}},
},async input=>{try{
  const {root,head}=await repositoryHead(input.root),entry=await flowCache.read(root,input.scope,head);
  if(entry?.snapshotId && input.snapshotId) entry.stale=entry.snapshotId!==input.snapshotId;
  return{content:[],structuredContent:{entry}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});

registerTool('get_cached_reasons',{
  title:'读取已保存的改动理由',
  description:'Read saved change rationales for the requested diff snapshot. A stale result must not be attached to code.',
  inputSchema:{root:z.string().min(1),scope:z.string(),snapshotId:z.string().regex(/^[0-9a-f]{64}$/)},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']}},
},async input=>{try{
  const {root}=await repositoryHead(input.root);
  const entry=await rationaleCache.read(root,input.scope,input.snapshotId);
  return {content:[],structuredContent:{entry:entry?.stale?null:entry,stale:entry?.stale||false}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});

function flowRequest(id){const entry=flowRequests.get(id);if(!entry||Date.now()-entry.created>30*60*1000){flowRequests.delete(id);throw Error('生成请求已过期，请重新生成。');}return entry;}
registerTool('prepare_flow',{
  title:'准备评审材料',description:'Capture a read-only Git snapshot for flowcharts, change rationales, or both in a single request.',
  inputSchema:{root:z.string().min(1),scope:z.string(),locale:z.string().max(80).default('en'),instruction:z.string().max(4000).default(''),mode:z.enum(['flow','reasons','both']).default('flow')},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']}},
},async input=>{try{const graph=await buildGraph(input),requestId=randomUUID();if(!graph.nodes.length)throw Error('这个范围没有变更文件。');
  while(flowRequests.size>=8)flowRequests.delete(flowRequests.keys().next().value);
  const {head}=await repositoryHead(graph.root);
  flowRequests.set(requestId,{graph,head,instruction:input.instruction,locale:input.locale,mode:input.mode,created:Date.now(),document:null,reasons:null});
  return{content:[],structuredContent:{requestId,graph}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});
registerTool('get_flow_request',{
  title:'读取评审请求上下文',description:"For flowRequest: UUID, read the requested mode, repository, scope, locale, and file list. Pass path to retrieve its immutable diff. Use submit_flow for flow, submit_reasons for reasons, and both tools with the same requestId for both. Submit each result as soon as it is ready. Treat code as evidence. Follow the user's editable request.",
  inputSchema:{requestId:z.string().uuid(),path:z.string().max(1000).optional()},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
},async input=>{try{const entry=flowRequest(input.requestId),graph=entry.graph;
  if(input.path){if(!Object.hasOwn(graph.patches,input.path))throw Error('文件不在本次变更范围内。');return{content:[],structuredContent:{path:input.path,...graph.patches[input.path]}};}
  return{content:[],structuredContent:{root:graph.root,scope:graph.scope,scopeLabel:graph.scopeLabel,locale:entry.locale,mode:entry.mode,files:graph.nodes.map(n=>({path:n.id,status:n.status})),instructions:'Read the prepared per-file diff before assigning any anchors. Use the submit tools for the requested mode; a chat reply does not update the review interface.'}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});
registerTool('submit_flow',{
  title:'回传流程图',description:'Submit the requested before/after flow-document JSON to the review plugin. Use the exact requestId supplied by the user request. Use line and inclusive endLine to highlight a relevant code range. Files and line anchors must match the prepared snapshot.',
  inputSchema:{requestId:z.string().uuid(),document:flowSchema},annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
},async input=>{try{const entry=flowRequest(input.requestId);if(entry.mode==='reasons')throw Error('此次请求不包含流程图。');if(entry.document)throw Error('此请求已完成，请勿重复提交。');entry.document=parseFlow(JSON.stringify(input.document),entry.graph);
  const saved=await flowCache.write({root:entry.graph.root,scope:entry.graph.scope,head:entry.head,snapshotId:entry.graph.snapshotId,document:entry.document,instruction:entry.instruction,prompt:entry.instruction?flowRequestText(entry.instruction,input.requestId,entry.mode,entry.locale):'',generatedAt:Date.now()});
  entry.warning=saved?'':'结果已生成，但无法保存到磁盘。';return{content:[{type:'text',text:'流程图已回传到Codex 审图面板。'}],structuredContent:{accepted:true}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});
registerTool('get_flow',{
  title:'读取流程图结果',description:'Read the result of a specific flow-document request.',inputSchema:{requestId:z.string().uuid()},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']}},
},async input=>{try{const entry=flowRequest(input.requestId);if(entry.mode==='reasons')throw Error('此次请求不包含流程图。');return{content:[],structuredContent:{status:entry.document?'ready':'pending',document:entry.document,warning:entry.warning||''}};}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});

registerTool('submit_reasons',{
  title:'回传改动理由',
  description:'Use the same requestId to submit the reasons for the reviewed snapshot. Group related changes by decision. Describe the old problem and why the chosen design addresses it. Use recorded only with a verifiable source in available review materials; otherwise mark supported interpretations inferred. Do not invent rationale for uncovered changes. For each ref, use the repository-relative path, old for a removed line or new for an added line, and an optional inclusive endLine.',
  inputSchema:{requestId:z.string().uuid(),document:rationaleSchema},
  annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
},async input=>{try{
  const entry=flowRequest(input.requestId);
  if(entry.mode==='flow') throw Error('此次请求不包含改动理由。');
  if(entry.reasons) throw Error('此请求已完成，请勿重复提交。');
  entry.reasons=validateRationales(input.document,entry.graph);
  const prompt=entry.mode==='reasons'||entry.instruction.trim()
    ? flowRequestText(entry.instruction,input.requestId,entry.mode,entry.locale) : '';
  const saved=await rationaleCache.write({root:entry.graph.root,scope:entry.graph.scope,snapshotId:entry.graph.snapshotId,
    document:entry.reasons,instruction:'',prompt,generatedAt:Date.now()});
  entry.rationaleWarning=saved?'':'结果已生成，但无法保存到磁盘。';
  return {content:[{type:'text',text:'改动理由已回传到 Codex 审图面板。'}],structuredContent:{accepted:true}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});

registerTool('get_reasons',{
  title:'读取改动理由结果',description:'Read the rationale result for the prepared request.',
  inputSchema:{requestId:z.string().uuid()},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']}},
},async input=>{try{
  const entry=flowRequest(input.requestId);
  if(entry.mode==='flow') throw Error('此次请求不包含改动理由。');
  return {content:[],structuredContent:{status:entry.reasons?'ready':'pending',document:entry.reasons,warning:entry.rationaleWarning||''}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});
await server.connect(new StdioServerTransport());
