import assert from 'node:assert/strict';
import{mkdtemp,mkdir,writeFile,rm}from'node:fs/promises';
import{join,resolve}from'node:path';import{tmpdir}from'node:os';import{pathToFileURL}from'node:url';
import{workspaceRoot,workspaceInfo}from'../src/workspace.mjs';
import{Client}from'@modelcontextprotocol/sdk/client/index.js';import{StdioClientTransport}from'@modelcontextprotocol/sdk/client/stdio.js';
const home=await mkdtemp(join(tmpdir(),'review-workspace-')),first=join(home,'first'),second=join(home,'second');
const save=state=>writeFile(join(home,'.codex-global-state.json'),JSON.stringify(state));
try {
 await mkdir(first);await mkdir(second);await save({'active-workspace-roots':[first]});
 assert.equal(await workspaceRoot(undefined,home),first);
 assert.equal(await workspaceRoot(async()=>({roots:[{uri:pathToFileURL(second).href}]}),home),second,'MCP context wins over desktop state');
 assert.equal(await workspaceRoot(async()=>({roots:[]}),home),first,'an empty MCP list should use the active desktop workspace');
 assert.equal(await workspaceRoot(async()=>null,home),'');
 assert.equal(await workspaceRoot(async()=>({roots:[{uri:pathToFileURL(first).href},{uri:pathToFileURL(second).href}]}),home),'');
 assert.equal(await workspaceRoot(async()=>{throw Error('roots unavailable');},home),first);
 assert.equal(await workspaceRoot(async()=>({roots:[{uri:'https://example.invalid'}]}),home),'');
 await save({'active-workspace-roots':[],'electron-saved-workspace-roots':[first]});assert.equal(await workspaceRoot(undefined,home),'','saved history is not the current workspace');
 await save({'active-workspace-roots':[first,second]});assert.equal(await workspaceRoot(undefined,home),'');
 await save({'active-workspace-roots':['relative']});assert.equal(await workspaceRoot(undefined,home),'');
 await save({'active-workspace-roots':[join(home,'missing')]});assert.equal(await workspaceRoot(undefined,home),'');
 await writeFile(join(home,'.codex-global-state.json'),'broken');assert.equal(await workspaceRoot(undefined,home),'');
 const third=join(home,'third'),fourth=join(home,'fourth'),cloud=join(home,'cloud');
 await mkdir(third);await mkdir(fourth);await mkdir(cloud);
 const projects={a:{name:'First',rootPaths:[first]},b:{name:'Second',rootPaths:[second]},c:{name:'Third',rootPaths:[third]},d:{name:'Fourth',rootPaths:[fourth]},'g-p-cloud':{name:'Cloud',rootPaths:[cloud]}};
 const state={'local-projects':projects,'project-order':['c','a','b','d','g-p-cloud'],'selected-project':{type:'local',projectId:'b'},'active-workspace-roots':[first]};
 await save(state);
 const info=await workspaceInfo(undefined,home);
 assert.equal(info.defaultRoot,second,'selected project wins over legacy active roots');
 assert.deepEqual(info.projects.map(project=>project.label),['Third','First','Second','Fourth']);
 assert.equal((await workspaceInfo(async()=>({roots:[{uri:pathToFileURL(first).href}]}),home)).defaultRoot,first);
 assert.equal((await workspaceInfo(async()=>({roots:[{uri:pathToFileURL(first).href},{uri:pathToFileURL(second).href}]}),home)).defaultRoot,second,'current selected project disambiguates supplied roots');
 projects.d.rootPaths.push(first,join(home,'missing'));await save(state);
 assert.equal((await workspaceInfo(undefined,home)).projects.length,4,'duplicate and missing directories must not add choices');
 const owner='current-owner',ownerActive=`electron-owner-value:active-workspace-roots:${owner}`;
 const scoped={...state,'electron-renderer-content-owner':owner,
  [ownerActive]:[first],'electron-owner-value:active-workspace-roots:other-owner':[third],
  [`electron-owner-value:selected-project:${owner}`]:{type:'local',projectId:'b'},
 };
 await save(scoped);
 const roots=(...paths)=>async()=>({roots:paths.map(path=>({uri:pathToFileURL(path).href}))});
 assert.equal(await workspaceRoot(undefined,home),first,'the current desktop workspace wins over a different sidebar selection');
 assert.equal(await workspaceRoot(roots(second),home),second,'a single MCP root still wins over owner-scoped state');
 assert.equal(await workspaceRoot(roots(first,second),home),first,'the active workspace disambiguates MCP roots');
 assert.equal(await workspaceRoot(roots(second,third),home),'','a desktop project outside the MCP roots must not be selected');
 await save({...scoped,[ownerActive]:[]});
 assert.equal(await workspaceRoot(undefined,home),'','an empty current workspace must not reuse stale selections');
 await save({'electron-renderer-content-owner':owner,[ownerActive]:[second],
  [`electron-owner-value:electron-saved-workspace-roots:${owner}`]:[first]});
 assert.deepEqual((await workspaceInfo(undefined,home)).projects.map(project=>project.path),[first,second]);
 state['selected-project'].projectId='a';await save(state);
 const client=new Client({name:'workspace-check',version:'1'}, {capabilities:{}});
 const transport=new StdioClientTransport({command:process.execPath,args:[resolve('dist/server.mjs')],env:{...process.env,CODEX_HOME:home}});
 try {
  await client.connect(transport);
  const unavailable=await client.callTool({name:'show_graph',arguments:{}});
  assert.equal(unavailable.structuredContent.ready,false);
  assert.equal(unavailable.structuredContent.defaultRoot,first);
  assert.match(unavailable.structuredContent.warning,/not a Git repository/i,'a detected directory without Git still opens setup');
  assert.equal((await client.callTool({name:'get_workspace',arguments:{}})).structuredContent.defaultRoot,first);
  assert.equal((await client.callTool({name:'get_workspace',arguments:{}})).structuredContent.projects.length,4);
  await save({...scoped,[ownerActive]:[second]});
  assert.equal((await client.callTool({name:'get_workspace',arguments:{}})).structuredContent.defaultRoot,second,'reopening must use fresh workspace state');
 }finally{await client.close();}
 console.log('PASS workspace defaults: MCP priority, desktop fallback, empty/multiple/invalid paths and fresh state through MCP');
}finally{await rm(home,{recursive:true,force:true});}
