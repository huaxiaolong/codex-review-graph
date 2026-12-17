import {t,localizedResult} from './i18n.mjs';
import {createFlowCache} from './flow-cache.mjs';
import {flowRequestText} from './flow-request.mjs';
import {randomUUID} from 'node:crypto';
import {flowSchema,parseFlow} from './flow-document.mjs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {workspaceInfo} from './workspace.mjs';
import { z } from 'zod';
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {editorCommand,launchEditor} from './editor-settings.mjs';
import { buildGraph, listTargets, resolveEditorFile, repositoryHead } from './graph.mjs';

const getWorkspace=()=>workspaceInfo(
  server.server.getClientCapabilities()?.roots?()=>server.server.listRoots({}, {timeout:3000}):undefined,
  process.env.CODEX_HOME||join(homedir(),'.codex'),
);
const version='0.6.3';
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
const flowCache=createFlowCache(join(process.env.CODEX_HOME||join(homedir(),'.codex'),'storages','review-graph-flows'));
const flowRequests=new Map();
registerTool('get_cached_flow',{
  title:'读取已保存的流程图',description:'Restore the last flow-document result for a repository and scope. HEAD changes mark it stale.',
  inputSchema:{root:z.string().min(1),scope:z.string()},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']}},
},async input=>{try{const {root,head}=await repositoryHead(input.root);return{content:[],structuredContent:{entry:await flowCache.read(root,input.scope,head)}};}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});

function flowRequest(id){const entry=flowRequests.get(id);if(!entry||Date.now()-entry.created>30*60*1000){flowRequests.delete(id);throw Error('生成请求已过期，请重新生成。');}return entry;}
registerTool('prepare_flow',{
  title:'准备流程图材料',description:'Capture a read-only Git snapshot and create a request for flow-document analysis.',
  inputSchema:{root:z.string().min(1),scope:z.string(),locale:z.string().max(80).default('en'),instruction:z.string().max(4000).default('')},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']}},
},async input=>{try{const graph=await buildGraph(input),requestId=randomUUID();if(!graph.nodes.length)throw Error('这个范围没有变更文件。');
  while(flowRequests.size>=8)flowRequests.delete(flowRequests.keys().next().value);
  const {head}=await repositoryHead(graph.root);
  flowRequests.set(requestId,{graph,head,instruction:input.instruction,locale:input.locale,created:Date.now(),document:null});
  return{content:[],structuredContent:{requestId,graph}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});
registerTool('get_flow_request',{
  title:'读取流程图请求上下文',description:'When a user asks for a flowchart with flowRequest: UUID, call this first to obtain repository, scope, output locale and file list. Read code and Git diffs yourself, or provide path to retrieve the immutable per-file diff snapshot. Generate multiple branching before/after flows in the requested language. Then call submit_flow with the same requestId and document matching its schema. Anchors must use repository-relative paths in the request, before uses old line numbers, after uses new line numbers; use line and inclusive endLine for a relevant code block, omit them if uncertain. Do not invent missing behavior. The user message is editable; follow its requested intent.',
  inputSchema:{requestId:z.string().uuid(),path:z.string().max(1000).optional()},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
},async input=>{try{const entry=flowRequest(input.requestId),graph=entry.graph;
  if(input.path){if(!Object.hasOwn(graph.patches,input.path))throw Error('文件不在本次变更范围内。');return{content:[],structuredContent:{path:input.path,...graph.patches[input.path]}};}
  return{content:[],structuredContent:{root:graph.root,scope:graph.scope,scopeLabel:graph.scopeLabel,locale:entry.locale,files:graph.nodes.map(n=>({path:n.id,status:n.status})),instructions:'Read the prepared per-file diff snapshot with this tool before assigning anchors. Additional repository code may be read for context. Return only grounded flows through submit_flow; no explanatory prose is needed in chat.'}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});
registerTool('submit_flow',{
  title:'回传流程图',description:'Submit the requested before/after flow-document JSON to the review plugin. Use the exact requestId supplied by the user request. Use line and inclusive endLine to highlight a relevant code range. Files and line anchors must match the prepared snapshot.',
  inputSchema:{requestId:z.string().uuid(),document:flowSchema},annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
},async input=>{try{const entry=flowRequest(input.requestId);if(entry.document)throw Error('此请求已完成，请勿重复提交。');entry.document=parseFlow(JSON.stringify(input.document),entry.graph);
  // shortcut: the public bridge exposes no conversation digest; compare HEAD until the host provides one.
  const saved=await flowCache.write({root:entry.graph.root,scope:entry.graph.scope,head:entry.head,document:entry.document,instruction:entry.instruction,prompt:entry.instruction?flowRequestText(entry.instruction,input.requestId):'',generatedAt:Date.now()});
  entry.warning=saved?'':'结果已生成，但无法保存到磁盘。';return{content:[{type:'text',text:'流程图已回传到Codex 审图面板。'}],structuredContent:{accepted:true}};
}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});
registerTool('get_flow',{
  title:'读取流程图结果',description:'Read the result of a specific flow-document request.',inputSchema:{requestId:z.string().uuid()},
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},_meta:{ui:{visibility:['app']}},
},async input=>{try{const entry=flowRequest(input.requestId);return{content:[],structuredContent:{status:entry.document?'ready':'pending',document:entry.document,warning:entry.warning||''}};}catch(error){return{isError:true,content:[{type:'text',text:t(error.message,input.locale)}]};}});
await server.connect(new StdioServerTransport());
