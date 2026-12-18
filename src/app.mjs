import {t,setLocale,getLocale,localizeDOM,callTool} from './i18n.mjs';
import {createFlowView} from './flow-view.jsx';
import {layoutGraph,graphMetrics,connectorPath,graphView,GRAPH_OVERVIEW_EDGE_LIMIT} from './graph-layout.mjs';
import { App } from '@modelcontextprotocol/ext-apps';
import { parsePatch } from './navigation.mjs';
import { createReview } from './review.mjs';
import { icon } from './icons.mjs';
import manifest from '../.codex-plugin/plugin.json' with {type:'json'};
import { indexRationales } from './rationale-document.mjs';
import { createRationaleView } from './rationale-view.mjs';
import { bindPrSync } from './pr-sync-view.mjs';
import { revealInPane } from './pane-scroll.mjs';

setLocale(navigator.language);localizeDOM();
const app = new App({ name: manifest.name, version: manifest.version });
const $ = id => document.getElementById(id);
const workspace=$('workspace'),divider=$('pane-divider');
let reviewVisible=true;
let paneRatio=.3,dragOffset=0,dragPointer=null;
function resizePanes(ratio=paneRatio) {
  const available=workspace.clientWidth-divider.offsetWidth;
  if(available<=0||!reviewVisible)return;
  // Keep both panes usable; shrink their minimum widths together in narrow hosts.
  const factor=Math.min(1,available/350),min=150*factor,max=available-200*factor;
  const left=Math.max(min,Math.min(max,ratio*available));
  paneRatio=ratio;
  workspace.style.setProperty('--graph-width',left+'px');
  divider.setAttribute('aria-valuemin',String(Math.round(min/available*100)));
  divider.setAttribute('aria-valuemax',String(Math.round(max/available*100)));
  divider.setAttribute('aria-valuenow',String(Math.round(left/available*100)));
}
divider.onpointerdown=event=>{
  if(event.button!==0||dragPointer!==null)return;
  event.preventDefault();
  dragOffset=event.clientX-divider.getBoundingClientRect().left;
  dragPointer=event.pointerId;
  // Document handlers still work if the embedded browser cannot capture the pointer.
  try{divider.setPointerCapture(event.pointerId);}catch{}
  workspace.classList.add('resizing');
};
document.addEventListener('pointermove',event=>{
  if(event.pointerId!==dragPointer)return;
  if(!event.buttons){stopResizing();return;}
  const available=workspace.clientWidth-divider.offsetWidth;
  if(available<=0)return;
  resizePanes((event.clientX-workspace.getBoundingClientRect().left-dragOffset)/available);
  paneRatio=$('graph-pane').getBoundingClientRect().width/available;
});
function stopResizing(){
  const pointer=dragPointer;dragPointer=null;
  workspace.classList.remove('resizing');
  if(pointer!==null&&divider.hasPointerCapture(pointer))divider.releasePointerCapture(pointer);
}
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,event=>{
  if(event.pointerId===dragPointer)stopResizing();
});
divider.onlostpointercapture=stopResizing;
window.addEventListener('blur',stopResizing);
divider.ondblclick=()=>resizePanes(.3);
divider.onkeydown=event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const current=$('graph-pane').getBoundingClientRect().width/(workspace.clientWidth-divider.offsetWidth);
  resizePanes(event.key==='Home'?0:event.key==='End'?1:current+(event.key==='ArrowLeft'?-1:1)*(event.shiftKey ? .1 : .02));
  paneRatio=$('graph-pane').getBoundingClientRect().width/(workspace.clientWidth-divider.offsetWidth);
};
new ResizeObserver(()=>resizePanes()).observe(workspace);
const targetMeta = new Map();
let workspaceProjects=[],defaultWorkspaceRoot='',rootEdited=false,workspaceRequest=0;
const pending = new Map();
let generationState = {};
let graph, zoom = 1, width = 0, height = 0;
let pullRequestLookup;
function hidePullRequest() {
  pullRequestLookup?.abort();
  const button=$('open-pr');
  button.hidden=true;
  $('sync-pr').hidden=true;
  delete button.dataset.url;
  prSync.reset();
}
async function findPullRequest({root,scope}) {
  hidePullRequest();
  if (scope.startsWith('commit:')) return;
  const lookup=pullRequestLookup=new AbortController();
  try {
    const result=await callTool(app,{name:'get_current_pull_request',arguments:{root}},{signal:lookup.signal});
    const pr=result.structuredContent?.pullRequest;
    if (lookup.signal.aborted||result.isError||!pr) return;
    const button=$('open-pr');
    button.dataset.url=pr.url;
    button.title=pr.title;
    $('open-pr-number').textContent=`#${pr.number}`;
    button.hidden=false;
    $('sync-pr').hidden=false;
    prSync.refresh();
  } catch { /* PR lookup is optional for local reviews. */ }
}
$('open-pr').onclick=async ()=>{
  const url=$('open-pr').dataset.url;
  if (!url) return;
  try {
    const result=await app.openLink({url});
    if (!result.isError) return;
  } catch { /* The host may decline external links. */ }
  if ($('open-pr').dataset.url===url) $('status').textContent=t(`无法打开 PR。链接为 ${url}`);
};
const prSync=bindPrSync(app,()=>{
  const prUrl=$('open-pr').dataset.url;
  if(prUrl&&graph)return {root:graph.root,scope:graph.scope,snapshotId:graph.snapshotId,prUrl};
});
function setLoading(key, label) {
  if (label && (key==='graph'||key==='host')) {
    hidePullRequest();
    if (generationState.busy) flowView.cancel();
  }
  if (label) pending.set(key, label); else pending.delete(key);
  const text = [...pending.values()].at(-1) || '';
  $('loading-indicator').hidden = !text;
  $('loading-label').textContent = text;
  const reading = pending.has('graph') || pending.has('host');
  $('loading-overlay').hidden = !reading;
  $('workspace').setAttribute('aria-busy', String(reading));
  for (const pane of ['graph-pane','review-layout']) $(pane).inert = reading;
  $('refresh').classList.toggle('is-loading', Boolean(text));
  updateGeneration();
}
setLoading('connect', t('正在连接…'));
let currentBranch = 'HEAD', graphRequest = 0;
let comparisonBranch = '', comparisonRoot = '';
let targetRequest = 0, targetOffset = 0, targetRoot = '', targetKind = '';
let graphFocus = '';
const graphHistory = [];
const svgNS = 'http://www.w3.org/2000/svg';
for (const [id,name] of [['refresh','refresh'],['in','plus'],['out','minus'],['fit','fit']]) $(id).replaceChildren(icon(name));
$('open-pr').prepend(icon('branch'));
for (const chevron of document.querySelectorAll('.pill .chevron')) chevron.replaceWith(icon('down','chevron'));
$('branch-trigger').querySelector('.arrow').replaceChildren(icon('arrow'));
const rationaleView = createRationaleView({onJump:entry=>{showReview(true);review.selectReason(entry);}});
const review = createReview({onSelect:selectGraphFile,onStatus:text=>{ $('status').textContent=text; },
  onOpenRationale:id=>{showFeature('rationale-tab');rationaleView.open(id);},onOpenEditor:async input=>{
  const result=await callTool(app,{name:'open_in_editor',arguments:input});
  if(result.isError) throw new Error(result.content?.find(item=>item.type==='text')?.text||t('无法打开编辑器。'));
  if(!result.structuredContent?.opened) throw new Error(t('宿主未确认打开请求。'));
  return result.structuredContent.editor;
}});
function showReview(visible){
  reviewVisible=visible;stopResizing();workspace.classList.toggle('review-hidden',!visible);
  $('review-layout').hidden=!visible;divider.hidden=!visible;
  const button=$('review-toggle');button.setAttribute('aria-pressed',String(visible));button.setAttribute('aria-label',visible?t('隐藏代码审核'):t('显示代码审核'));button.title=button.getAttribute('aria-label');button.replaceChildren(icon(visible?'review-hide':'review-show'));
  resizePanes();
}
$('review-toggle').onclick=()=>showReview(!reviewVisible);showReview(true);
const flowView=createFlowView({
  app,onSnapshot:value=>render(value,true),
  onSelect:(path,side,line,endLine)=>{showReview(true);review.selectAnchor(path,side,line,endLine);},
  onReasons:(document,{open=false,message,prompt}={})=>{
    const result=document&&indexRationales(document,graph.patches);
    rationaleView.set(result,{message,prompt,raw:document?JSON.stringify(document,null,2):''});
    if(result)review.setReasons(result.entries,open);
  },
  onGeneration:state=>{
    const finished=generationState.busy&&!state.busy;
    generationState=state;updateGeneration();
    if(finished)prSync.refresh();
  },
});
const features = ['relationship-tab','flow-tab','rationale-tab'];
function showFeature(id) {
  if(id!=='relationship-tab'&&$('graph-node-menu').matches(':popover-open'))$('graph-node-menu').hidePopover();
  for(const name of features){
    const tab=$(name),selected=id===name;
    tab.setAttribute('aria-selected',String(selected));
    tab.tabIndex=selected?0:-1;
    $(tab.getAttribute('aria-controls')).hidden=!selected;
  }
  if(id==='relationship-tab'&&graph?.nodes.length){
    drawGraph();
    revealGraphSelection();
  }
  if(id==='flow-tab')flowView.refresh();
}
for(const id of features)$(id).onclick=()=>showFeature(id);
document.querySelector('.feature-tabs').addEventListener('keydown',event=>{
  const current=features.indexOf(event.target.id);
  if(current<0||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  event.preventDefault();
  const index=event.key==='Home'?0:event.key==='End'?features.length-1:
    (current+(event.key==='ArrowRight'?1:-1)+features.length)%features.length;
  showFeature(features[index]);
  $(features[index]).focus();
});
function updateGeneration() {
  const kind=$('range').value;
  const scope=['commit','branch'].includes(kind)?`${kind}:${$('ref').value}`:kind;
  const busy=Boolean(generationState.busy);
  const usable=graph?.nodes.length&&graph.scope===scope&&graph.root===$('root').value.trim()&&workspace.getAttribute('aria-busy')==='false';
  $('generate-materials').disabled=$('generation-options').disabled=busy||!usable;
  $('generate-materials').textContent=t(busy?'生成中…':'生成评审材料');
  $('generation-status').textContent=t(generationState.message)||'';
  $('generation-status').title=$('generation-status').textContent;
  $('generation-cancel').hidden=!busy;
  $('generation-resume').hidden=!usable||!generationState.canResume;
}
$('generate-materials').onclick=()=>flowView.generate('both');
$('generation-cancel').onclick=()=>flowView.cancel();
$('generation-resume').onclick=()=>flowView.resume();
$('generation-options').replaceChildren(icon('down','chevron'));
$('generation-options').onclick=()=>{
  const menu=$('generation-menu');
  if(menu.matches(':popover-open')){menu.hidePopover();return;}
  showMenu('generation-menu',$('generation-control'));
  menu.querySelector('button').focus();
};
$('generation-menu').ontoggle=event=>$('generation-options').setAttribute('aria-expanded',String(event.newState==='open'));
$('generation-menu').addEventListener('click',event=>{
  const option=event.target.closest('[data-mode]');
  if(!option||$('generation-options').disabled)return;
  $('generation-menu').hidePopover();
  flowView.generate(option.dataset.mode);
});
const graphMenu = $('graph-node-menu');
let graphMenuTrigger;
function showGraphMenu(trigger, x, y) {
  const path = trigger?.dataset.path;
  closeMenus();
  graphMenuTrigger = trigger;
  $('focus-graph').hidden = !path || path === graphFocus;
  $('back-graph').hidden = graphHistory.length < 2;
  $('restore-graph').hidden = !graphFocus;
  graphMenu.showPopover();
  positionMenuAt(graphMenu,x,y);
  graphMenu.querySelector('button:not([hidden])').focus({preventScroll:true});
}
function closeGraphMenu() {
  graphMenu.hidePopover();
  graphMenuTrigger?.focus({preventScroll:true});
}
$('viewport').oncontextmenu = event => {
  const trigger = event.target.closest('button.node');
  if (!trigger && !graphFocus) return;
  event.preventDefault();
  showGraphMenu(trigger,event.clientX,event.clientY);
};
$('viewport').onkeydown = event => {
  const trigger = event.target.closest('button.node');
  if (!trigger || !(event.key==='ContextMenu' || (event.shiftKey && event.key==='F10'))) return;
  event.preventDefault();
  const rect = trigger.getBoundingClientRect();
  showGraphMenu(trigger,rect.left,rect.bottom);
};
graphMenu.onkeydown = event => {
  if (event.key==='Escape' || event.key==='Tab') {
    if (event.key==='Escape') event.preventDefault();
    closeGraphMenu();
    return;
  }
  if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
  event.preventDefault();
  const items = [...graphMenu.querySelectorAll('button:not([hidden])')];
  const index = items.indexOf(document.activeElement);
  const next = event.key==='Home' ? 0 : event.key==='End' ? items.length-1 :
    (index + (event.key==='ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[next].focus({preventScroll:true});
};
$('focus-graph').onclick = () => {
  const path = graphMenuTrigger.dataset.path;
  closeGraphMenu();
  const viewport = $('viewport');
  graphHistory.push({path:graphFocus, zoom, left:viewport.scrollLeft, top:viewport.scrollTop});
  graphFocus = path;
  if ($('diff-title').textContent !== path) review.select(path);
  drawGraph();
};
$('back-graph').onclick = () => {
  closeGraphMenu();
  restoreGraphLayout(graphHistory.pop());
};
$('restore-graph').onclick = () => {
  closeGraphMenu();
  restoreOverview();
};
function restoreOverview() {
  const overview = graphHistory[0];
  graphHistory.length = 0;
  restoreGraphLayout(overview);
}
function restoreGraphLayout(view) {
  graphFocus = view.path;
  drawGraph();
  scale(view.zoom,0);
  $('viewport').scrollTo(view.left,view.top);
}
function svg(tag, attrs) {
  const element = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
}
function scale(value, minimum=.25) {
  if(!width||!height)return;
  zoom = Math.max(minimum, Math.min(2, value));
  $('canvas').style.transform = `scale(${zoom})`;
  $('canvas').style.width = `${width}px`; $('canvas').style.height = `${height}px`;
  $('graph-size').style.width = `${width*zoom}px`; $('graph-size').style.height = `${height*zoom}px`;
  $('scale').textContent = `${Math.round(zoom * 100)}%`;
}
function syncProjects() {
  const root=$('root').value.trim(),selected=workspaceProjects.find(project=>project.path===root);
  $('project-name').textContent=selected?selected.label:root?root.split('/').filter(Boolean).at(-1):t('选择项目');
  $('repo-trigger').title=selected?.path||t('手动输入其他目录');
  renderProjects();
}
function renderProjects() {
  const root=$('root').value.trim(),query=$('project-search').value.trim().toLowerCase(),container=$('project-options');
  container.replaceChildren();
  for(const project of workspaceProjects.filter(project=>(project.label+' '+project.path).toLowerCase().includes(query))) {
    const button=menuItem(project.label,project.path,project.path===root,()=>selectProject(project.path));
    const label=button.querySelector('.target-label');label.classList.add('project-info');
    const name=document.createElement('span');name.textContent=project.label;
    if(project.path===defaultWorkspaceRoot){const current=document.createElement('span');current.className='project-current';current.textContent=t('当前项目');name.append(current);}
    const path=document.createElement('span');path.className='project-path';path.textContent=project.path;
    label.replaceChildren(name,path);button.title=project.path;container.append(button);
  }
  if(!container.children.length){const empty=document.createElement('div');empty.className='menu-empty';empty.textContent=query?t('没有匹配的项目'):t('没有可用的本地项目');container.append(empty);}
}
function selectProject(path) {
  $('root').value=path;$('root').oninput();
  if(path){$('project-menu').hidePopover();$('repo-trigger').focus({preventScroll:true});$('apply-root').click();}
  else $('root').focus({preventScroll:true});
}
async function loadWorkspaces() {
  const request=++workspaceRequest;setLoading('workspace',t('正在读取项目…'));
  try {
    const result=await callTool(app,{name:'get_workspace',arguments:{}});
    if(request===workspaceRequest&&!result.isError)render({ready:false,...result.structuredContent});
  }catch {if(request===workspaceRequest&&!$('root').value)render({ready:false,defaultRoot:''});}
  finally{if(request===workspaceRequest)setLoading('workspace');}
}
function render(value, prepared=false) {
  if (value?.ready === false) {
    if(Array.isArray(value.projects))workspaceProjects=value.projects.filter(project=>project&&typeof project.path==='string'&&typeof project.label==='string');
    if(typeof value.defaultRoot==='string')defaultWorkspaceRoot=value.defaultRoot;
    if (!rootEdited&&!$('root').value && value.defaultRoot) $('root').value = value.defaultRoot;
    syncProjects();
    if (value.warning) $('status').textContent = value.warning;
    if (!rootEdited&&!$('root').value) showMenu('project-menu',$('repo-trigger'));
    else $('repo-trigger').title = $('root').value;
    return;
  }
  if (!value || !Array.isArray(value.nodes) || !Array.isArray(value.edges)) return;
  graph = value;
  if (comparisonRoot !== graph.root) comparisonBranch = '';
  comparisonRoot = graph.root;
  if (graph.scope.startsWith('branch:')) comparisonBranch = graph.scope.slice(7);
  if ($('project-menu').matches(':popover-open')) $('project-menu').hidePopover();
  $('repo-trigger').title = graph.root;
  $('root').value = graph.root;syncProjects();
  $('range').value = graph.scope.split(':')[0];
  const selectedRef = graph.scope.includes(':') ? graph.scope.slice(graph.scope.indexOf(':') + 1) : '';
  if (selectedRef && targetRoot === graph.root && targetKind === $('range').value) $('ref').value = selectedRef;
  else loadTargets(false, selectedRef);
  graphFocus = '';
  graphHistory.length = 0;
  if(graphMenu.matches(':popover-open'))graphMenu.hidePopover();
  $('canvas').replaceChildren();
  review.setGraph(graph);
  if(!prepared){flowView.setGraph(graph);findPullRequest(graph);}
  syncPicker();
  $('warnings').textContent = graph.warnings.join(' ');
  $('status').textContent = '';
  if (!graph.nodes.length) {
    $('graph-summary').textContent = '';
    $('details').textContent = '';
    const empty = document.createElement('div'); empty.className = 'empty';
    empty.textContent = t('这个范围没有变更文件。'); $('canvas').append(empty);
    width = $('viewport').clientWidth; height = 240; scale(1); return;
  }
  drawGraph();
  revealGraphSelection();
  $('diff').scrollTop=0;
}
function drawGraph() {
  const path = $('diff-title').textContent;
  const {nodes,edges} = graphView(graph, graphFocus);
  const viewportWidth = $('viewport').clientWidth;
  const metrics=graphMetrics(viewportWidth);
  $('canvas').style.setProperty('--node-width',metrics.nodeWidth+'px');
  const layout=layoutGraph(nodes,viewportWidth,graphFocus),positions=layout.positions;
  const keyboardPath = document.activeElement?.closest('#canvas .node')?.dataset.path;
  $('canvas').replaceChildren();
  width=layout.width;height=layout.height;
  const lines = svg('svg', { width, height, 'aria-hidden': 'true' });
  const defs = svg('defs', {}), marker = svg('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
  for (const [id,fill] of [['arrow','var(--wire)'],['active-arrow','var(--blue)']]) {
    const head=marker.cloneNode();
    head.id=id;
    head.append(svg('path',{d:'M0 0 L10 5 L0 10 Z',style:`fill:${fill};stroke:none;opacity:1`}));
    defs.append(head);
  }
  lines.append(defs);
  for (const {from,to} of edges) {
    const a = positions.get(from), b = positions.get(to);
    if (!a || !b) continue;
    lines.append(svg('path',{d:connectorPath(a,b,metrics),'data-from':from,'data-to':to}));
  }
  const degree = new Set((graphFocus ? edges : graph.edges).flatMap(e => [e.from, e.to]));
  $('canvas').append(lines);
  for (const node of nodes) {
    const button = document.createElement('button'); const pos = positions.get(node.id);
    button.className = `node${degree.has(node.id) ? '' : ' isolated'}`;
    button.style.left = `${pos.x}px`; button.style.top = `${pos.y}px`;
    button.dataset.path = node.id; button.setAttribute('aria-label', t(`查看差异 ${node.id}`));
    button.setAttribute('aria-haspopup','menu');
    const name = document.createElement('strong'); name.textContent = node.label || node.id;
    const badge=document.createElement('span');
    badge.className='change-kind'; badge.textContent=node.status; badge.dataset.kind=node.status;
    const note = document.createElement('small');
    const analysis = { deleted: t('已删除'), unsupported: t('未解析此类型'), unreadable: t('未读取'), indexed: degree.has(node.id) ? t('检出引用') : t('未检出引用') };
    note.textContent = node.dir || analysis[node.analysis];
    button.title = node.id+' · '+analysis[node.analysis];
    button.append(badge,name,note);
    button.onclick = () => openReview(node.id);
    $('canvas').append(button);
    if (node.id === keyboardPath) button.focus({preventScroll:true});
  }
  if (keyboardPath && !positions.has(keyboardPath)) $('canvas').querySelector('button.node')?.focus({preventScroll:true});
  $('graph-summary').textContent = t(`${nodes.length} 个文件 · ${graphFocus ? edges.length : graph.edges.length} 条引用`);
  const warnings = [...graph.warnings];
  if (!graphFocus && graph.edges.length > GRAPH_OVERVIEW_EDGE_LIMIT) {
    warnings.push(t(`全图显示前 ${GRAPH_OVERVIEW_EDGE_LIMIT} 条引用，共 ${graph.edges.length} 条。`));
  }
  $('warnings').textContent = warnings.join(' ');
  highlightGraph(path);
  fitGraph();
}
function highlightGraph(path) {
  for (const button of $('canvas').querySelectorAll('.node')) {
    button.setAttribute('aria-current', String(button.dataset.path === path));
  }
  for (const edge of $('canvas').querySelectorAll('path[data-from]')) {
    const active = edge.dataset.from === path || edge.dataset.to === path;
    edge.classList.toggle('active', active);
    edge.setAttribute('marker-end',active ? 'url(#active-arrow)' : 'url(#arrow)');
  }
}
function revealGraphSelection() {
  if ($('relationship-view').hidden) return;
  const viewport = $('viewport');
  let active = viewport.querySelector('.node[aria-current=true]');
  if (!active && graphFocus) {
    restoreOverview();
    active = viewport.querySelector('.node[aria-current=true]');
  }
  revealInPane(viewport,active);
}
function selectGraphFile(path) {
  highlightGraph(path);
  revealGraphSelection();
  $('details').textContent = path ? t(`${path} · 变更文件内：引用 ${graph.edges.filter(e => e.from === path).length} 个文件 · 被 ${graph.edges.filter(e => e.to === path).length} 个文件引用`) : t('没有可显示的文件。');
}
function openReview(path) {
  if (!reviewVisible) showReview(true);
  review.select(path);
}
async function loadTargets(append = false, selected = '') {
  const request = ++targetRequest;
  if (!append) { ++graphRequest; setLoading('graph'); }
  const kind = $('range').value, root = $('root').value.trim();
  const baseBranch = kind === 'commit' && comparisonRoot === root ? comparisonBranch : '';
  if (!selected && kind === 'branch' && comparisonRoot === root) selected = comparisonBranch;
  const needed = ['commit', 'branch'].includes(kind);
  $('ref').hidden = !needed; $('more').hidden = true;
  if (!append) targetMeta.clear();
  syncPicker();
  if (!needed) { setLoading('targets'); $('refresh').disabled = false; return; }
  if (!append) { $('ref').replaceChildren(new Option(t('正在读取选项…'), '')); targetOffset = 0; }
  $('ref').disabled = true; $('refresh').disabled = true;
  setLoading('targets', kind === 'commit' ? t('正在读取提交…') : t('正在读取分支…'));
  renderTargets();
  try {
    if (!root) throw new Error(t('请先选择仓库目录。'));
    const result = await callTool(app,{name:'list_targets', arguments:{root,kind,offset:append ? targetOffset : 0,...(baseBranch ? {baseBranch} : {})}});
    if (request !== targetRequest || root !== $('root').value.trim() || kind !== $('range').value) return;
    if (result.isError) throw new Error(result.content?.find(item => item.type === 'text')?.text || t('选项读取失败'));
    const list = result.structuredContent;
    if (!append) $('ref').replaceChildren();
    for (const item of list.items) { targetMeta.set(item.value,item); $('ref').append(new Option(kind === 'commit' ? `${item.value.slice(0,8)} · ${item.label}` : item.label, item.value)); }
    if (kind === 'branch') currentBranch = list.currentBranch || 'HEAD';
    if (!$('ref').options.length) $('ref').append(new Option(kind === 'commit' ? baseBranch ? t('与对比分支没有相差的提交') : t('仓库没有提交记录') : t('仓库没有分支'), ''));
    if (selected && [...$('ref').options].some(option => option.value === selected)) $('ref').value = selected;
    else if (!append && kind === 'branch') {
      const base = ['refs/remotes/origin/main','refs/remotes/origin/master','refs/heads/main','refs/heads/master'].map(ref => list.items.find(item => item.value === ref && item.label !== currentBranch)).find(Boolean) || list.items.find(item => item.label !== currentBranch);
      if (base) $('ref').value = base.value;
    }
    targetOffset = (append ? targetOffset : 0) + list.items.length; targetRoot = list.root; targetKind = kind;
    $('more').hidden = !list.hasMore; $('status').textContent = '';
  } catch (error) {
    if (request !== targetRequest) return;
    if (!append) $('ref').replaceChildren(new Option(t('无法读取选项'), ''));
    $('status').textContent = error.message;
  } finally {
    if (request === targetRequest) { setLoading('targets'); $('ref').disabled = false; $('refresh').disabled = !$('ref').value; syncPicker(); }
  }
}
$('range').onchange = () => loadTargets();
$('root').oninput = () => {
  rootEdited=true;syncProjects();
  hidePullRequest();
  comparisonBranch = ''; comparisonRoot = '';
  ++targetRequest; ++graphRequest; setLoading('targets'); setLoading('graph'); $('ref').disabled = false; $('ref').replaceChildren(); $('more').hidden = true;
  $('refresh').disabled = ['commit', 'branch'].includes($('range').value);
  targetMeta.clear(); syncPicker();
};
$('root').onchange = () => loadTargets();
$('more').onclick = () => loadTargets(true);
$('ref').onchange = () => { $('refresh').disabled = !$('ref').value; syncPicker(); };

$('load').onsubmit = async event => {
  event.preventDefault(); const request = ++graphRequest; $('refresh').disabled = true; $('status').textContent = '';
  setLoading('graph', t('正在生成关系图和差异…'));
  try {
    if (['commit', 'branch'].includes($('range').value) && !$('ref').value) throw new Error(t('请先选择提交或分支。'));
    const scope = ['commit', 'branch'].includes($('range').value) ? `${$('range').value}:${$('ref').value.trim()}` : $('range').value;
    const result = await callTool(app,{ name: 'show_graph', arguments: { root: $('root').value.trim(), scope } });
    if (request !== graphRequest) return;
    if (result.isError) throw new Error(result.content?.find(item => item.type === 'text')?.text || t('读取失败'));
    render(result.structuredContent);
    setLoading('graph');
  } catch (error) { if (request === graphRequest) $('status').textContent = error.message; }
  finally { if (request === graphRequest) { setLoading('graph'); $('refresh').disabled = false; } }
};
$('in').onclick = () => scale(zoom + .1);
$('out').onclick = () => scale(zoom - .1);
function fitGraph(minimumHeightScale=.75) {
  const viewport=$('viewport');
  if(!graph?.nodes.length||!width||!viewport.clientWidth)return;
  const heightScale = graphFocus ? Math.max(minimumHeightScale, viewport.clientHeight/height) : 1;
  scale(Math.min(1,viewport.clientWidth/width,heightScale),0);
  viewport.scrollTo(0,0);
}
$('fit').onclick=()=>fitGraph(0);
let lastGraphWidth=0;
new ResizeObserver(([entry])=>{
  if(entry.contentRect.width===lastGraphWidth)return;
  const before=graphMetrics(lastGraphWidth), after=graphMetrics(entry.contentRect.width);
  const changed=before.columns!==after.columns || before.nodeWidth!==after.nodeWidth;
  lastGraphWidth=entry.contentRect.width;
  if (changed && graph?.nodes.length && !$('relationship-view').hidden) drawGraph();
  else fitGraph();
  revealGraphSelection();
}).observe($('graph-pane'));
app.ontoolinput = params => {
  if(!$('root').value&&typeof params.arguments?.root==='string')$('root').value=params.arguments.root;
  setLoading('host',t('正在读取仓库变更…'));
};
app.ontoolcancelled = () => { setLoading('host'); $('status').textContent = t('读取已取消。'); };
app.ontoolresult = result => {
  try {
    if (result.isError) $('status').textContent = result.content?.find(item => item.type === 'text')?.text || t('读取失败，请重试。');
    else render(result.structuredContent);
  } finally { setLoading('host'); }
};
app.onhostcontextchanged = context => { if(context.locale){setLocale(context.locale);localizeDOM();syncProjects();syncPicker();review.refresh();showReview(reviewVisible);prSync.paint();prSync.refresh();} if (context.theme) document.documentElement.dataset.theme = context.theme; flowView.refresh(); rationaleView.refresh(); updateGeneration(); };
app.connect().then(async () => {
  setLocale(app.getHostContext()?.locale||navigator.language);localizeDOM();syncProjects();syncPicker();review.refresh();showReview(reviewVisible);prSync.paint();
  const theme=app.getHostContext()?.theme; if(theme)document.documentElement.dataset.theme=theme;
  setLoading('connect');
  flowView.refresh();
  await loadWorkspaces();
}).catch(error => { setLoading('connect'); setLoading('host'); $('status').textContent = t(`无法连接宿主：${error.message}`); });

const rangeNames = {uncommitted:'未提交',unstaged:'未暂存',staged:'已暂存',commit:'已提交',branch:'分支'};
function menuItem(label, value, selected, action) {
  const button = document.createElement('button'); button.type = 'button'; button.className = 'menu-item';
  button.setAttribute('role','menuitemradio'); button.setAttribute('aria-checked',String(selected));
  const text = document.createElement('span'); text.className = 'target-label'; text.textContent = label;
  const check = document.createElement('span'); check.className = 'check'; check.textContent = selected ? '✓' : '';
  button.append(text,check); button.onclick = action; button.dataset.value = value;
  return button;
}
function positionMenu(menu, trigger) {
  const rect = trigger.getBoundingClientRect();
  positionMenuAt(menu,rect.left,rect.bottom+4);
}
function positionMenuAt(menu, left, top) {
  menu.style.left = `${Math.max(8,Math.min(left,innerWidth-menu.offsetWidth-8))}px`;
  menu.style.top = `${Math.max(8,Math.min(top,innerHeight-menu.offsetHeight-8))}px`;
}
function closeMenus() { for (const id of ['project-menu','scope-menu','branch-menu','generation-menu','graph-node-menu']) if ($(id).matches(':popover-open')) $(id).hidePopover(); }
function showMenu(id, trigger) {
  closeMenus(); $(id).showPopover(); positionMenu($(id),trigger);
}
function syncPicker() {
  const kind = $('range').value;
  $('scope-name').textContent = t(rangeNames[kind]);
  const selected = targetMeta.get($('ref').value);
  $('commit-name').textContent = kind === 'commit' ? selected?.label || '' : '';
  $('branch-trigger').hidden = kind !== 'branch';
  $('current-branch').textContent = currentBranch;
  $('base-branch').textContent = kind === 'branch' ? selected?.label || t('选择分支') : '';
  $('commit-menu').hidden = kind !== 'commit';
  const list = $('scope-menu').querySelector('.range-list'); list.replaceChildren();
  for (const [value,label] of Object.entries(rangeNames)) {
    if (value === 'commit') { const separator = document.createElement('div'); separator.className='menu-separator'; list.append(separator); }
    const item = menuItem(t(label),value,kind===value,async () => {
      $('range').value = value;
      if (['commit','branch'].includes(value)) {
        if (value === 'commit') { $('commit-search').value = ''; await loadTargets(); $('commit-search').focus({preventScroll:true}); positionMenu($('scope-menu'),$('scope-trigger')); }
        else { $('branch-trigger').hidden = false; $('branch-search').value = ''; showMenu('branch-menu',$('branch-trigger')); await loadTargets(); positionMenu($('branch-menu'),$('branch-trigger')); $('branch-search').focus({preventScroll:true}); }
      } else { closeMenus(); await loadTargets(); $('load').requestSubmit(); }
    });
    if (value === 'commit') item.querySelector('.check').textContent = '›';
    list.append(item);
  }
  const counts = {add:0,remove:0};
  if (graph && graph.root === $('root').value.trim() && graph.scope.split(':')[0] === kind && (!['commit','branch'].includes(kind) || graph.scope === `${kind}:${$('ref').value}`)) {
    for (const patch of Object.values(graph.patches || {})) for (const row of parsePatch(patch.text)) if (row.kind in counts) counts[row.kind]++;
  }
  $('add-count').textContent = counts.add ? `+${counts.add.toLocaleString()}` : '';
  $('remove-count').textContent = counts.remove ? `−${counts.remove.toLocaleString()}` : '';
  updateGeneration();
  renderTargets();
}
function renderTargets() {
  const kind = $('range').value, container = kind === 'branch' ? $('branch-options') : $('commit-options');
  const query = $(kind === 'branch' ? 'branch-search' : 'commit-search').value.trim().toLowerCase();
  container.replaceChildren();
  const items = [...targetMeta.values()].filter(item => `${item.label} ${item.value}`.toLowerCase().includes(query));
  for (const item of items) {
    const button = menuItem(item.label,item.value,item.value === $('ref').value,() => {
      if (kind === 'branch') { comparisonBranch = item.value; comparisonRoot = $('root').value.trim(); }
      $('ref').value = item.value; syncPicker(); closeMenus();
      $('refresh').disabled = false; $('load').requestSubmit();
    });
    if (kind === 'commit' && Number.isFinite(item.timestamp)) {
      const seconds = Math.max(0,Math.floor(Date.now()/1000)-item.timestamp);
      const time = document.createElement('span'); time.className = 'target-time';
      time.textContent = seconds < 60 ? t('刚刚') : seconds < 3600 ? t(`${Math.floor(seconds/60)}分钟前`) : seconds < 86400 ? t(`${Math.floor(seconds/3600)}小时前`) : t(`${Math.floor(seconds/86400)}天前`);
      time.title = new Date(item.timestamp*1000).toLocaleString(); button.insertBefore(time,button.lastChild);
      button.title = `${item.label} · ${item.value}`;
    } else if (kind === 'branch') {
      button.prepend(icon('branch','branch-icon'));
    }
    button.disabled = $('ref').disabled; container.append(button);
  }
  if ($('ref').disabled) { const loading = document.createElement('div'); loading.className = 'menu-empty menu-loading'; loading.textContent = t('正在读取…'); container.append(loading); }
  if (!items.length && !$('ref').disabled) { const empty=document.createElement('div'); empty.className='menu-empty'; empty.textContent=$('ref').disabled ? t('正在读取…') : query ? t('没有匹配项') : kind === 'commit' && comparisonBranch && comparisonRoot === $('root').value.trim() ? t('与对比分支没有相差的提交') : t('没有可选项'); container.append(empty); }
  $('commit-more').hidden = kind !== 'commit' || $('more').hidden;
  $('commit-more').disabled = $('ref').disabled;
}
$('scope-trigger').onclick = () => {
  if ($('scope-menu').matches(':popover-open')) { closeMenus(); return; }
  syncPicker(); showMenu('scope-menu',$('scope-trigger'));
};
$('branch-trigger').onclick = async () => {
  if ($('branch-menu').matches(':popover-open')) { closeMenus(); return; }
  $('branch-search').value = ''; showMenu('branch-menu',$('branch-trigger'));
  if (!targetMeta.size) await loadTargets(); else renderTargets();
  positionMenu($('branch-menu'),$('branch-trigger')); $('branch-search').focus({preventScroll:true});
};
$('commit-search').oninput = renderTargets; $('branch-search').oninput = renderTargets;
$('commit-more').onclick = () => loadTargets(true);
for (const [id,trigger] of [['scope-menu','scope-trigger'],['branch-menu','branch-trigger'],['project-menu','repo-trigger']]) {
  $(id).addEventListener('toggle',event => $(trigger).setAttribute('aria-expanded',String(event.newState === 'open')));
  $(id).addEventListener('keydown',event => {
    if(id==='project-menu')event.stopPropagation();
    if(event.target===$('root')&&event.key!=='Escape')return;
    const keyboardArea = document.activeElement?.closest('#commit-menu') || $(id);
    const buttons = [...keyboardArea.querySelectorAll('.menu-item')].filter(button => button.getClientRects().length);
    if (['ArrowDown','ArrowUp','Home','End'].includes(event.key) && buttons.length) {
      event.preventDefault(); const index=buttons.indexOf(document.activeElement);
      const next=event.key==='Home' ? 0 : event.key==='End' ? buttons.length-1 : (index+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
      buttons[next].focus();
    }
    if (event.key==='ArrowRight' && document.activeElement?.dataset.value === 'commit') { event.preventDefault(); document.activeElement.click(); }
    if (event.key==='ArrowLeft' && document.activeElement?.closest('#commit-menu')) { event.preventDefault(); $('scope-menu').querySelector('[data-value=commit]').focus(); }
    if (event.key==='Escape') { event.preventDefault(); if(id==='project-menu')$(id).hidePopover();else closeMenus(); $(trigger).focus({preventScroll:true}); }
  });
}
window.addEventListener('resize',closeMenus);
syncPicker();

$('repo-trigger').onclick=()=>{
  if($('project-menu').matches(':popover-open')){closeMenus();return;}
  $('project-search').value='';renderProjects();showMenu('project-menu',$('repo-trigger'));
  loadWorkspaces();$('project-search').focus({preventScroll:true});
};
$('project-search').oninput=renderProjects;
$('project-manual').onclick=()=>selectProject('');
$('apply-root').onclick = async () => {
  if (!$('root').reportValidity()) return;
  await loadTargets();
  if (!$('refresh').disabled) $('load').requestSubmit();
};
$('root').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();$('apply-root').click();}});
$('refresh').addEventListener('click',event => { if (!$('root').value.trim()) { event.preventDefault(); showMenu('project-menu',$('repo-trigger')); $('root').focus(); } });
