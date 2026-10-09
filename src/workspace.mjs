import{readFile,stat}from'node:fs/promises';
import{isAbsolute,join,basename}from'node:path';
import{fileURLToPath}from'node:url';
async function directory(path) {
  if(typeof path!=='string'||!isAbsolute(path)||path.includes('\0'))return '';
  try {return (await stat(path)).isDirectory()?path:'';}catch{return '';}
}
export async function workspaceInfo(listRoots,codexHome) {
  let roots,invalidContext=false;
  if(listRoots) {
    try {
      const response=await listRoots();
      if(!response||!Array.isArray(response.roots))invalidContext=true;
      else roots=response.roots;
    }catch { /* Desktop fallback when the MCP roots request is unavailable. */ }
  }
  // shortcut: desktop project state is internal, use official project APIs when exposed to widgets.
  let state={};
  try {state=JSON.parse(await readFile(join(codexHome,'.codex-global-state.json'),'utf8'))||{};}catch { /* Keep MCP roots and manual entry available. */ }
  const local=state['local-projects']||{},order=Array.isArray(state['project-order'])?state['project-order']:Object.keys(local);
  const projects=[],seen=new Set();
  async function add(path,label) {
    path=await directory(path);
    if(path&&!seen.has(path)) {seen.add(path);projects.push({path,label:typeof label==='string'&&label?label:basename(path)||path});}
  }
  for(const id of order) {
    if(typeof id!=='string'||id.startsWith('g-p-'))continue;
    const project=local[id];
    if(!Array.isArray(project?.rootPaths))continue;
    for(const path of project.rootPaths)await add(path,project.name);
  }
  if(!order.length&&Array.isArray(state['electron-saved-workspace-roots']))for(const path of state['electron-saved-workspace-roots'])await add(path);
  const selected=state['selected-project'],selectedPaths=selected?.type==='local'?local[selected.projectId]?.rootPaths:undefined;
  const selectedRoot=Array.isArray(selectedPaths)&&selectedPaths.length===1?await directory(selectedPaths[0]):'';
  const active=state['active-workspace-roots'];
  const activeRoot=Array.isArray(active)&&active.length===1?await directory(active[0]):'';
  const supplied=[];
  for(const root of roots||[]) {
    let path='';try {path=fileURLToPath(root.uri);}catch { /* Unsupported remote or malformed URI. */ }
    supplied.push(await directory(path));
    await add(path,root?.name);
  }
  const defaultRoot=invalidContext?'':roots?.length===1?supplied[0]:roots?.length>1?(supplied.includes(selectedRoot)?selectedRoot:''):selectedRoot||activeRoot;
  await add(defaultRoot);
  return {defaultRoot,projects};
}
export async function workspaceRoot(listRoots,codexHome) {
  return (await workspaceInfo(listRoots,codexHome)).defaultRoot;
}
