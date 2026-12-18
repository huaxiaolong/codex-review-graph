import {t} from './i18n.mjs';
import {highlightLines,MAX_HIGHLIGHT_CHARS} from './highlight.mjs';
import { icon } from './icons.mjs';
import { parsePatch } from './navigation.mjs';
import { anchorScrollTop, isAnchorLine, foldContext, splitRows, snapshotLines, patchStats } from './review-model.mjs';
import { explanation } from './rationale-view.mjs';
import { revealInPane } from './pane-scroll.mjs';

const $ = id=>document.getElementById(id);
function element(tag,className,text) {
  const el=document.createElement(tag); if (className) el.className=className;
  if (text!==undefined) el.textContent=text; return el;
}
function button(label,name,action,className='review-icon') {
  const el=element('button',className); el.type='button'; el.title=label; el.setAttribute('aria-label',label);
  if (name) el.append(icon(name)); else el.textContent=label;
  el.onclick=action; return el;
}

function findExplanation(entries, key, anchor) {
  const explanations=entries.filter(entry=>entry.card.decision);
  return explanations.find(entry=>entry.key===key) || (anchor
    ? explanations.find(entry=>entry.side===anchor.side&&entry.line<=anchor.endLine&&entry.endLine>=anchor.line)
    : explanations[0]);
}

export function createReview({onSelect,onStatus,onOpenEditor,onOpenRationale}) {
  let graph, selected='', mode='split', wrap=true, showFiles=false, large=false;
  const models=new Map(), cards=new Map(), collapsed=new Set(), reviewed=new Set(), expanded=new Map(), closedFolders=new Set(), limits=new Map();
  let actionPath='',anchor=null;
  let reasons = new Map(), openExplanation = null, followExplanation = false;
  function status(text) { onStatus(text); }
  function toolbar() {
    for (const [id,name,label,pressed] of [
      ['wrap-toggle','wrap',t('自动换行'),wrap], ['collapse-all',collapsed.size ? 'expand':'collapse',collapsed.size ? t('展开全部差异'):t('折叠全部差异'),false],
      ['view-toggle',mode==='split'?'split':'unified',mode==='split'?t('切换为统一 Diff'):t('切换为左右 Diff'),mode==='split'],
      ['files-toggle','files',showFiles?t('隐藏文件列表'):t('显示文件列表'),showFiles],
    ]) {
      const el=$(id); el.replaceChildren(icon(name)); el.title=label; el.setAttribute('aria-label',label);
      if (['wrap-toggle','view-toggle','files-toggle'].includes(id)) el.setAttribute('aria-pressed',String(pressed));
    }
    $('review-layout').classList.toggle('with-files',showFiles); $('file-sidebar').hidden=!showFiles;
    $('diff').classList.toggle('wrap-code',wrap);
  }
  async function copy(text) {
    let timer;
    status(t('正在复制…'));
    try {
      await Promise.race([navigator.clipboard.writeText(text),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Clipboard timeout')),2000);})]);
      status(t('已复制。'));
    }
    catch {
      $('copy-text').value=text; $('copy-dialog').showModal(); $('copy-text').focus(); $('copy-text').select();
      status(t('自动复制不可用，请按 ⌘C 或 Ctrl+C 复制已选内容。'));
    }
    finally { clearTimeout(timer); }
  }
  function fileStats(path) {
    const stats=models.get(path)?.stats || {add:0,remove:0};
    const el=element('span','file-stats');
    if (stats.add) el.append(element('span','stat-add',`+${stats.add}`));
    if (stats.remove) el.append(element('span','stat-remove',`−${stats.remove}`));
    return el;
  }
  function visibleNodes() { return graph?.nodes || []; }
  function setSelected(path) {
    selected=path;
    const parts=path.split('/');
    for(let i=1;i<parts.length;i++)closedFolders.delete(parts.slice(0,i).join('/'));
    $('diff-title').textContent=path;
  }
  function revealTreeSelection() {
    const tree=$('file-tree');
    revealInPane(tree,tree.querySelector('.file-entry[aria-current=true]'));
  }
  function syncSelection() {
    renderTree();
    revealTreeSelection();
    onSelect(selected);
  }
  function select(path,scroll=true,focus=null,reason=null) {
    if (!models.has(path)) return;
    const entries = reasons.get(path) || [];
    if (reason) openExplanation = reason.card.decision ? reason : null;
    else if (followExplanation) {
      openExplanation = findExplanation(entries,focus ? undefined : openExplanation?.key,focus);
    }
    anchor=focus;collapsed.delete(path);setSelected(path);
    renderDiff();toolbar();syncSelection();
    if (scroll) $('diff').scrollTop=cards.get(path)?.offsetTop||0;
    if (scroll && openExplanation?.path===path) revealAnchor(path);
  }
  function renderTree() {
    const tree=$('file-tree');
    const scrollTop=tree.scrollTop,focused=document.activeElement?.closest('.file-entry')?.dataset.path;
    tree.replaceChildren();
    let focusTarget;
    const query=$('file-filter').value.toLowerCase().trim();
    const root={children:new Map()};
    for (const node of visibleNodes().filter(node=>node.id.toLowerCase().includes(query))) {
      const parts=node.id.split('/'); let branch=root;
      parts.forEach((part,i)=>{
        if (!branch.children.has(part)) branch.children.set(part,{children:new Map(),path:parts.slice(0,i+1).join('/')});
        branch=branch.children.get(part); if (i===parts.length-1) branch.node=node;
      });
    }
    function append(parent,branch) {
      for (const [first,entry] of [...branch.children].sort((a,b)=>Number(!!a[1].node)-Number(!!b[1].node)||a[0].localeCompare(b[0]))) {
        let name=first,item=entry;
        while(!item.node && item.children.size===1) {
          const [childName,child]=item.children.entries().next().value;if(child.node)break;
          name+='/'+childName;item=child;
        }
        if (item.node) {
          const el=button(t(`查看差异 ${item.node.id}`),null,()=>select(item.node.id),'file-entry'); el.replaceChildren(element('span','file-label',name),fileStats(item.node.id));
          el.title=item.node.id; el.dataset.path=item.node.id;
          if (selected===item.node.id) el.setAttribute('aria-current','true');
          if (focused===item.node.id) focusTarget=el;
          el.classList.toggle('is-reviewed',reviewed.has(item.node.id)); parent.append(el);
        } else {
          const details=element('details','file-directory'); details.open=!!query || !closedFolders.has(item.path);
          const summary=element('summary'); summary.append(icon('right'),element('span','',name)); details.append(summary);
          details.ontoggle=()=>{ if (!query) details.open ? closedFolders.delete(item.path) : closedFolders.add(item.path); };
          const children=element('div','directory-children'); append(children,item); details.append(children); parent.append(details);
        }
      }
    }
    append(tree,root);
    if (!tree.childNodes.length) tree.append(element('p','review-empty',query?t('没有匹配文件。'):t('没有可显示的文件。')));
    tree.scrollTop=scrollTop;
    focusTarget?.focus({preventScroll:true});
  }
  function showActions(path,trigger) {
    actionPath=path; const menu=$('file-actions'); menu.showPopover();
    const rect=trigger.getBoundingClientRect(); menu.style.left=`${Math.max(8,Math.min(rect.right-menu.offsetWidth,innerWidth-menu.offsetWidth-8))}px`;
    menu.style.top=`${Math.max(8,Math.min(rect.bottom+4,innerHeight-menu.offsetHeight-8))}px`;
    $('file-copy-path').focus({preventScroll:true});
  }
  function prepareHighlight(model) {
    if(model.highlights)return;
    model.highlights={};
    for(const side of ['old','new']) {
      const lines=snapshotLines(model.rows,side);
      if(!lines)continue;
      const text=lines.map(row=>row.text).join('\n');
      if(text.length>MAX_HIGHLIGHT_CHARS)model.plainReason=t('此文件较大，代码显示为纯文本。');
      model.highlights[side]=highlightLines(text,side==='old'?model.node.oldPath||model.node.id:model.node.id);
    }
  }
  function codeText(model,side,number,text,prefix='') {
    const el=element('span','code-text'),parts=model.highlights[side]?.[number-1];
    if(!parts) {el.textContent=prefix+text;return el;}
    if(prefix)el.append(document.createTextNode(prefix));
    for(const part of parts)el.append(part.types.length?element('span',`token ${part.types.join(' ')}`,part.text):document.createTextNode(part.text));
    return el;
  }
  function renderBody(body,path) {
    const model=models.get(path), patch=graph.patches[path]; body.replaceChildren();
    body.className=`file-body ${mode}`;
    if (patch?.error || !patch?.text) { body.append(element('p','review-empty',patch?.error||t('此文件没有可显示的文本差异。'))); return; }
    prepareHighlight(model);
    if(model.plainReason)body.append(element('p','patch-notice',model.plainReason));
    const open = openExplanation?.path===path ? openExplanation : null;
    const focus = anchor?.path===path ? anchor : open;
    let rows=foldContext(model.rows,expanded.get(path),focus);
    // Git headers belong in the file header; keep binary/rename notices when there is no hunk.
    if (rows.some(row=>row.kind==='hunk')) rows=rows.filter(row=>row.kind!=='hunk' && (row.kind!=='meta'||row.text.startsWith('\\')));
    if (mode==='split') rows=splitRows(rows);
    const targetIndex=focus?rows.findLastIndex(row=>isAnchorLine(focus,focus.side,mode==='split'?row[focus.side==='old'?'left':'right']?.[focus.side]:row[focus.side])):-1;
    const limit=Math.max(limits.get(path)||2000,targetIndex+5);
    const fragment=document.createDocumentFragment();
    const byLine = new Map();
    for (const entry of reasons.get(path) || []) {
      const key = `${entry.side}:${entry.line}`;
      if (!byLine.has(key)) byLine.set(key, []);
      byLine.get(key).push(entry);
    }
    function appendExplanations(side, number) {
      const entries = byLine.get(`${side}:${number}`) || [];
      if(!entries.length&&followExplanation&&!open&&reasons.size&&anchor?.path===path&&anchor.side===side&&anchor.line===number){
        fragment.append(element('div','rationale-missing',t('此处暂无关联解释')));
      }
      for (const entry of entries) {
        fragment.append(explanation(entry,entry.key===open?.key,{toggle:toggleExplanation,openCard:onOpenRationale,jump:selectReason}));
      }
    }
    for (const row of rows.slice(0,limit)) {
      if (row.kind==='gap') {
        const toggle=button(t(`${row.count} 行未修改代码`),null,()=>{
          if (!expanded.has(path)) expanded.set(path,new Map());
          expanded.get(path).set(row.id,(expanded.get(path).get(row.id)||0)+10);
          renderBody(body,path);
        },'context-gap');
        toggle.setAttribute('aria-label',t(`展开未修改代码（剩余 ${row.count} 行，每次最多 10 行）`));
        toggle.title=t('每次最多展开 10 行');toggle.dataset.remaining=String(row.count);
        toggle.prepend(icon('expand')); fragment.append(toggle);
      } else if (row.kind==='pair') {
        appendExplanations('old',row.left?.old);
        appendExplanations('new',row.right?.new);
        const line=element('div','split-line');
        for (const [item,side] of [[row.left,'old'],[row.right,'new']]) {
          const cell=element('div',`diff-side ${item?.kind||'missing'}`);
          if(item?.[side]){cell.dataset.side=side;cell.dataset.line=item[side];}
          if(anchor?.path===path&&isAnchorLine(anchor,side,item?.[side]))cell.classList.add('anchor-target');
          if(isAnchorLine(open,side,item?.[side]))cell.classList.add('rationale-target');
          cell.append(element('span','line-number',item?.[side]??''),codeText(model,side,item?.[side],item?.text.slice(1)??'')); line.append(cell);
        }
        fragment.append(line);
      } else if (['context','add','remove'].includes(row.kind)) {
        const line=element('div',`unified-line ${row.kind}`);
        if(anchor?.path===path&&isAnchorLine(anchor,anchor.side,row[anchor.side]))line.classList.add('anchor-target');
        appendExplanations('old',row.old);
        appendExplanations('new',row.new);
        if(open&&isAnchorLine(open,open.side,row[open.side]))line.classList.add('rationale-target');
        line.append(element('span','line-number',row.old??''),element('span','line-number',row.new??''),codeText(model,row.kind==='remove'?'old':'new',row.kind==='remove'?row.old:row.new,row.text.slice(1),row.text[0])); fragment.append(line);
      } else fragment.append(element('div','patch-notice',row.text));
    }
    body.append(fragment);
    if (rows.length>limit) body.append(button(t(`继续显示代码（还有 ${rows.length-limit} 行）`),null,()=>{limits.set(path,limit+2000);renderBody(body,path);},'context-gap'));
  }
  function revealAnchor(path) {
    const card=cards.get(path);
    if(!card)return;
    const targets=[...card.querySelectorAll('.anchor-target,.rationale-target')];
    const disclosure=card.querySelector('.rationale-disclosure:has(button[aria-expanded=true])');
    const first=disclosure||targets[0],last=targets.at(-1)||disclosure;
    if(!first)return;
    const diff=$('diff'),top=diff.getBoundingClientRect().top;
    diff.scrollTop=anchorScrollTop(diff.scrollTop,diff.clientHeight,first.getBoundingClientRect().top-top,last.getBoundingClientRect().bottom-top,card.querySelector('.file-header').offsetHeight);
  }
  function toggleExplanation(entry) {
    const previous=openExplanation;
    followExplanation=previous?.key!==entry.key;
    openExplanation=followExplanation?entry:null;
    for (const path of new Set([previous?.path,entry.path])) {
      const body=cards.get(path)?.querySelector('.file-body');
      if(body)renderBody(body,path);
    }
    if(openExplanation)revealAnchor(entry.path);
    cards.get(entry.path)?.querySelector(`[data-explanation="${CSS.escape(entry.key)}"] button`)?.focus({preventScroll:true});
  }
  function selectReason(entry) {
    followExplanation=true;
    select(entry.path,false,entry,entry);
    revealAnchor(entry.path);
  }
  function toggleFile(path) {
    const focused=cards.get(path)?.querySelector('.file-toggle')===document.activeElement;
    if(path!==selected)anchor=null;
    setSelected(path);
    collapsed.has(path) ? collapsed.delete(path) : collapsed.add(path); renderDiff(); toolbar();
    syncSelection();
    if(focused)cards.get(path)?.querySelector('.file-toggle').focus({preventScroll:true});
  }
  function renderDiff() {
    const container=$('diff'); const scrollTop=container.scrollTop; container.replaceChildren(); cards.clear();
    const nodes=visibleNodes();
    $('file-count').textContent=nodes.length;
    const progress=$('review-progress');
    progress.parentElement.hidden=!nodes.length;
    progress.max=nodes.length||1;
    progress.value=reviewed.size;
    const label=t(`已审阅 ${reviewed.size}/${nodes.length}`);
    progress.setAttribute('aria-label',label);
    $('review-count').textContent=label;
    $('review-banner').hidden=!large||!nodes.length;
    $('review-banner-label').textContent=t(`此差异较大，每次显示一个文件 · ${Math.max(0,nodes.findIndex(n=>n.id===selected))+1}/${nodes.length}`);
    const index=nodes.findIndex(node=>node.id===selected);
    $('previous-file').disabled=index<=0; $('next-file').disabled=index<0||index>=nodes.length-1;
    for (const node of large ? nodes.filter(node=>node.id===selected) : nodes) {
      const path=node.id, card=element('article','diff-card'); card.dataset.path=path;
      card.classList.toggle('current',selected===path);
      card.classList.toggle('is-reviewed',reviewed.has(path));
      const header=element('div','file-header');
      const toggle=button(t(`${t(collapsed.has(path)?'展开':'折叠')}文件差异 ${path}`),null,()=>toggleFile(path),'file-toggle');
      toggle.replaceChildren();toggle.setAttribute('aria-expanded',String(!collapsed.has(path)));
      const title=element('span','file-title'),slash=path.lastIndexOf('/');
      if(slash>=0)title.append(element('span','file-parent',path.slice(0,slash+1)));
      title.append(element('span','',path.slice(slash+1)));title.title=path;
      toggle.append(icon(collapsed.has(path)?'right':'down','file-chevron'),title);
      const actions=element('div','file-controls');
      const viewed=element('label','review-icon file-reviewed');
      const checkbox=element('input');
      checkbox.type='checkbox';
      checkbox.checked=reviewed.has(path);
      const reviewLabel=t(`标记${t('已审阅')} ${path}`);
      checkbox.setAttribute('aria-label',reviewLabel);
      viewed.title=checkbox.checked?t(`标记${t('未审阅')} ${path}`):reviewLabel;
      checkbox.onchange=()=>{
        const focused=document.activeElement===checkbox;
        checkbox.checked?reviewed.add(path):reviewed.delete(path);
        renderDiff();renderTree();
        if(focused)cards.get(path)?.querySelector('.file-reviewed input').focus({preventScroll:true});
      };
      viewed.append(checkbox);
      const editor=button(t(`在编辑器中打开文件 ${path}`),'code',async()=>{
        editor.disabled=true;status(t('正在打开编辑器…'));
        try {const editorName=await onOpenEditor({root:graph.root,path});status(t(`已请求使用 ${editorName} 打开文件。`));}
        catch(error){status(error.message);}finally{editor.disabled=node.status==='D';}
      });editor.title=t('按 Codex 设置的打开方式打开当前工作区文件');editor.disabled=node.status==='D';
      const more=button(t(`文件操作 ${path}`),'more',()=>showActions(path,more));more.setAttribute('aria-haspopup','menu');
      actions.append(fileStats(path),viewed,editor,more);
      header.append(toggle,actions);
      header.onclick=event=>{if(!event.target.closest('button,.file-reviewed'))toggleFile(path);};
      card.append(header);
      if (!collapsed.has(path)) { const body=element('div','file-body'); renderBody(body,path); card.append(body); }
      container.append(card); cards.set(path,card);
    }
    if (!nodes.length) container.append(element('p','review-empty',t('此范围没有变更文件。')));
    container.scrollTop=scrollTop;
  }
  function refreshView() { renderDiff(); renderTree(); toolbar(); }
  $('wrap-toggle').onclick=()=>{wrap=!wrap;toolbar();};
  $('collapse-all').onclick=()=>{ if (collapsed.size) collapsed.clear(); else for(const node of graph?.nodes||[]) collapsed.add(node.id);renderDiff();toolbar();};
  $('view-toggle').onclick=()=>{mode=mode==='split'?'unified':'split';renderDiff();toolbar();};
  $('files-toggle').onclick=()=>{showFiles=!showFiles;toolbar();if(showFiles)revealTreeSelection();};
  $('file-filter').oninput=()=>{renderTree();revealTreeSelection();};
  $('file-filter').onkeydown=event=>{if (event.key==='Enter') event.preventDefault();};
  $('file-copy-path').onclick=()=>{copy(actionPath);$('file-actions').hidePopover();};
  $('copy-close').onclick=()=>{$('copy-dialog').close();status('');};
  $('copy-dialog').oncancel=()=>status('');
  $('file-actions').onkeydown=event=>{
    const buttons=[...$('file-actions').querySelectorAll('button:not(:disabled)')];
    if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();const i=buttons.indexOf(document.activeElement);buttons[(i+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();}
    if(event.key==='Escape'){$('file-actions').hidePopover();cards.get(actionPath)?.querySelector('[aria-haspopup=menu]')?.focus();}
  };
  for (const [id,delta] of [['previous-file',-1],['next-file',1]]) {
    $(id).replaceChildren(icon(delta<0?'prev':'next'));
    $(id).onclick=()=>{const nodes=visibleNodes(),i=nodes.findIndex(node=>node.id===selected);if(nodes[i+delta])select(nodes[i+delta].id);};
  }
  window.addEventListener('resize',()=>{if($('file-actions').matches(':popover-open'))$('file-actions').hidePopover();});
  toolbar();
  return {
    refresh:refreshView,
    select,
    selectReason,
    setReasons(entries,open=false) {
      reasons=entries;
      const keepOpen=open||followExplanation;
      followExplanation=keepOpen;
      const list=reasons.get(selected)||[];
      openExplanation=keepOpen ? findExplanation(list,openExplanation?.key,anchor) : null;
      renderDiff();
      if(openExplanation)revealAnchor(selected);
    },
    selectAnchor(path,side,line,endLine=line){
      if(!Number.isInteger(line)){select(path);return;}
      select(path,false,{path,side,line,endLine});
      revealAnchor(path);
    },
    setGraph(value) {
      if($('file-actions').matches(':popover-open')) $('file-actions').hidePopover();
      anchor=null;openExplanation=null;reasons=new Map();graph=value; models.clear();cards.clear();collapsed.clear();reviewed.clear();expanded.clear();limits.clear();closedFolders.clear();
      $('file-filter').value=''; selected=graph.nodes[0]?.id||'';
      for(const node of graph.nodes){const rows=parsePatch(graph.patches[node.id]?.text||'');models.set(node.id,{node,rows,stats:patchStats(rows)});}
      // ponytail: cap initial DOM work; large reviews switch files instead of virtualizing every card.
      large=graph.nodes.length>50 || [...models.values()].reduce((sum,item)=>sum+item.rows.length,0)>20000;
      $('diff-title').textContent=selected||t('选择文件');
      refreshView();
      if(selected){revealTreeSelection();onSelect(selected);}
    },
  };
}
