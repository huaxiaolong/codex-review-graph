const $ = id => document.getElementById(id);
const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (label, className, action) => {
  const control = element('button', className, label);
  control.type = 'button';
  control.addEventListener('click', action);
  return control;
};

const graphPane = $('graph-pane');
const diff = $('diff');
const tablist = graphPane.querySelector('.feature-tabs');
const relationshipTab = $('relationship-tab');
const flowTab = $('flow-tab');
const otherTabs = [relationshipTab, flowTab];
const tab = button('改动理由', '', showReasons);
tab.id = 'rationale-tab';
tab.setAttribute('role', 'tab');
tab.setAttribute('aria-controls', 'rationale-panel');
tablist.append(tab);

const panel = element('section', 'rationale-panel');
panel.id = 'rationale-panel';
panel.setAttribute('role', 'tabpanel');
panel.setAttribute('aria-labelledby', tab.id);
const toolbar = element('div', 'rationale-toolbar');
const title = element('h2', '', '改动理由');
toolbar.append(title);
const status = element('div', 'rationale-status');
status.setAttribute('role', 'status');
const content = element('div', 'rationale-content');
panel.append(toolbar, status, content);
graphPane.append(panel);

const generationControl = element('div', 'rationale-generation');
const generate = button('生成评审材料', '', () => startGeneration('both'));
const generationOptions = button('▾', '', toggleGenerationMenu);
generationOptions.setAttribute('aria-label', '生成选项');
generationOptions.setAttribute('aria-haspopup', 'menu');
generationOptions.setAttribute('aria-expanded', 'false');
const generationMenu = element('div', 'picker-menu rationale-generation-menu');
generationMenu.id = 'rationale-generation-menu';
generationMenu.setAttribute('popover', 'auto');
generationMenu.setAttribute('role', 'menu');
generationMenu.setAttribute('aria-label', '生成选项');
generationOptions.setAttribute('aria-controls', generationMenu.id);
for (const [mode, label] of [['flow', '只生成流程图'], ['reasons', '只整理改动理由']]) {
  const option = button(label, 'menu-item', () => {
    generationMenu.hidePopover();
    startGeneration(mode);
  });
  option.setAttribute('role', 'menuitem');
  generationMenu.append(option);
}
generationMenu.addEventListener('toggle', event => {
  generationOptions.setAttribute('aria-expanded', String(event.newState === 'open'));
});
generationMenu.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    generationOptions.focus();
    return;
  }
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    const options = [...generationMenu.querySelectorAll('button')];
    options.find(option => option !== document.activeElement)?.focus();
  }
});
generationControl.append(generate, generationOptions, generationMenu);
$('remove-count').after(generationControl);
const generationStatus = element('output', 'rationale-generation-status');
generationStatus.setAttribute('aria-live', 'polite');

const brand = $('load').querySelector('.brand');
const logo = brand.querySelector('svg');
if (logo) brand.replaceChildren(logo);
const badge = element('span', 'rationale-demo-label', '交互原型');
badge.title = 'storefront 示例 · 基于 Review Graph a266fca';
$('load').append(generationStatus, badge);

let documentResult;
let pending;
let flowRequest;
let failed = false;
let activeRef;
let selection;
let viewedPath = '';
let explanationOpen = false;
let disclosureCount = 0;
let scopeSupported = true;

function inRelationships() {
  return relationshipTab.getAttribute('aria-selected') === 'true';
}

function showReasons() {
  for (const other of otherTabs) other.setAttribute('aria-selected', 'false');
  tab.setAttribute('aria-selected', 'true');
  $('relationship-view').hidden = true;
  $('flow-document').hidden = true;
  panel.hidden = false;
}

for (const other of otherTabs) {
  other.addEventListener('click', () => {
    tab.setAttribute('aria-selected', 'false');
    panel.hidden = true;
    if (other === relationshipTab && !selection) selectFileContext($('diff-title').textContent);
  });
}

tablist.addEventListener('keydown', event => {
  const tabs = [...tablist.querySelectorAll('[role=tab]')];
  const current = tabs.indexOf(event.target);
  if (current === -1) return;
  let next;
  if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
  if (event.key === 'ArrowLeft') next = (current + tabs.length - 1) % tabs.length;
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = tabs.length - 1;
  if (next === undefined) return;
  event.preventDefault();
  tabs[next].click();
  tabs[next].focus();
});

function renderPanel() {
  const loading = Boolean(pending || flowRequest?.mode === 'both' && !flowRequest.delivered);
  content.replaceChildren();
  status.textContent = '';
  if (!scopeSupported) {
    status.textContent = '切换到「未提交」范围，体验结算示例。';
    return;
  }
  if (loading) {
    status.textContent = '正在整理未提交改动的理由…';
    if (pending) content.append(button('取消', 'rationale-cancel', cancelReasons));
    return;
  }
  if (failed) status.textContent = '读取示例理由失败，可重新整理。';
  if (!documentResult) {
    const empty = element('div', 'rationale-empty');
    empty.append(
      element('h3', '', '查看这段代码为什么改'),
      element('p', '', '用顶栏的「生成评审材料」整理理由。完成后，可从理由跳到代码，或点差异旁的「解释」。'),
    );
    content.append(empty);
    return;
  }
  const { decisions, unexplained } = documentResult;
  const summary = element('p', 'rationale-count', `${decisions.length} 条理由 · ${unexplained.length} 处待解释`);
  content.append(summary);
  for (const [index, decision] of decisions.entries()) {
    content.append(decisionCard(decision, index === 0));
  }
  for (const [index, ref] of unexplained.entries()) content.append(unexplainedCard(ref, index));
}

function reasonSection(label, value) {
  const section = element('div', 'rationale-section');
  section.append(element('h4', '', label), element('p', '', value));
  return section;
}

function card(id, label, provenance, open = false) {
  const details = element('details', 'rationale-card');
  details.id = `rationale-${id}`;
  details.name = 'rationale-cards';
  details.open = open;
  const summary = element('summary', 'rationale-card-heading');
  const kind = provenance === '有记录' ? 'recorded' : 'uncertain';
  summary.append(element('span', '', label), element('span', `rationale-kind ${kind}`, provenance));
  details.append(summary);
  return details;
}

function decisionCard(decision, open) {
  const details = card(decision.id, decision.title, decision.provenance, open);
  const body = element('div', 'rationale-card-body');
  body.append(
    reasonSection('对应需求', decision.requirement),
    reasonSection('为什么改', decision.problem),
    reasonSection('为什么这么改', decision.choice),
    referenceList(decision.refs),
  );
  const evidence = element('details', 'rationale-evidence');
  evidence.append(element('summary', '', decision.source.label), element('p', '', decision.source.excerpt));
  body.append(evidence);
  details.append(body);
  return details;
}

function unexplainedCard(ref, index) {
  const details = card(`unexplained-${index}`, ref.label, '待解释');
  const body = element('div', 'rationale-card-body');
  body.append(element('p', '', '当前差异中还没有找到这项改动的理由。'), referenceList([ref]));
  details.append(body);
  return details;
}

function referenceList(refs) {
  const section = element('div', 'rationale-references');
  section.append(element('h4', '', '相关代码'));
  for (const ref of refs) {
    const link = button('', 'rationale-reference', () => jumpToReference(ref));
    link.append(element('span', '', ref.label), element('code', '', `${ref.path}:${ref.line}`));
    section.append(link);
  }
  return section;
}

function toggleGenerationMenu() {
  generationMenu.togglePopover();
  if (!generationMenu.matches(':popover-open')) return;
  const bounds = generationControl.getBoundingClientRect();
  generationMenu.style.left = `${Math.max(8, Math.min(bounds.right, innerWidth - 8) - generationMenu.offsetWidth)}px`;
  generationMenu.style.top = `${bounds.bottom + 5}px`;
  generationMenu.querySelector('button').focus();
}

function renderGeneration() {
  const busy = Boolean(pending || flowRequest);
  generate.disabled = generationOptions.disabled = busy || !scopeSupported || !diff.querySelector('.diff-card');
  generate.textContent = busy ? '生成中…' : '生成评审材料';
}

function startGeneration(mode) {
  if (generate.disabled) return;
  failed = false;
  generationStatus.textContent = mode === 'both' ? '正在生成流程图和改动理由…'
    : mode === 'flow' ? '正在生成流程图…'
    : '正在整理改动理由…';
  if (mode !== 'flow') {
    if (!selection) selection = { path: $('diff-title').textContent };
    explanationOpen = true;
  }
  if (mode === 'reasons') {
    generateReasons();
    return;
  }
  const flowButton = $('flow-document').querySelector('.flow-generate');
  if (!flowButton || flowButton.disabled || !$('flow-document').querySelector('textarea')?.value.trim()) {
    generationStatus.textContent = '请确认流程图可生成且提示词非空。';
    return;
  }
  flowRequest = { id: crypto.randomUUID(), mode, delivered: false };
  window.parent.postMessage({ type: 'review-preview:generation', generation: { id: flowRequest.id, mode } }, location.origin);
  renderGeneration();
  renderPanel();
  flowButton.click();
}

async function generateReasons() {
  const request = new AbortController();
  pending = request;
  renderGeneration();
  renderPanel();
  try {
    const response = await fetch('/rationale-data', { signal: request.signal });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    const result = await response.json();
    if (pending !== request) return;
    pending = undefined;
    acceptReasons(result);
    generationStatus.textContent = `已整理 ${result.decisions.length} 条理由`;
  } catch {
    if (pending !== request) return;
    pending = undefined;
    failed = true;
    renderPanel();
    generationStatus.textContent = '改动理由生成失败，可重试。';
  }
  renderGeneration();
}

function acceptReasons(result) {
  documentResult = result;
  renderPanel();
  clearMarkers();
  syncDiff();
  keepSelectionVisible();
}

function cancelReasons() {
  pending?.abort();
  pending = undefined;
  generationStatus.textContent = '已取消整理。';
  renderPanel();
  renderGeneration();
}

window.addEventListener('message', event => {
  if (event.source !== window.parent || event.origin !== location.origin || event.data?.type !== 'review-preview:result') return;
  if (event.data.id !== flowRequest?.id) return;
  if (event.data.error) {
    finishFlowRequest(event.data.error);
    return;
  }
  flowRequest.delivered = true;
  if (event.data.reasons) acceptReasons(event.data.reasons);
  watchFlowRequest();
});

function watchFlowRequest() {
  if (!flowRequest) return;
  const flow = $('flow-document');
  const failure = flow.querySelector('.flow-error')?.textContent;
  const cancelled = [...flow.querySelectorAll('[role=status]')].some(row => row.textContent === '已停止等待。');
  if (failure || cancelled) finishFlowRequest(failure || '已停止等待。');
  else if (flowRequest.delivered && flow.querySelector('.flow-side')) finishFlowRequest();
}

function finishFlowRequest(error = '') {
  const both = flowRequest.mode === 'both';
  flowRequest = undefined;
  window.parent.postMessage({ type: 'review-preview:generation' }, location.origin);
  failed = Boolean(error && both && !documentResult);
  generationStatus.textContent = error || (both ? '流程图和改动理由已生成' : '流程图已生成');
  renderGeneration();
  renderPanel();
}

function revealDecision(id) {
  showReasons();
  const details = $(`rationale-${id}`);
  if (!details) return;
  details.open = true;
  details.scrollIntoView({ block: 'nearest' });
  details.querySelector('summary').focus({ preventScroll: true });
}

function diffLine(card, line) {
  if (!card) return null;
  return card.querySelector(`.diff-side[data-side="new"][data-line="${line}"]`)
    || [...card.querySelectorAll('.unified-line > .line-number:nth-child(2)')]
      .find(number => number.textContent === String(line))?.parentElement;
}

function diffCard(path) {
  return diff.querySelector(`.diff-card[data-path="${CSS.escape(path)}"]`);
}

function jumpToReference(ref) {
  if ($('review-layout').hidden) $('review-toggle').click();
  const tree = $('file-tree');
  const selector = `.file-entry[data-path="${CSS.escape(ref.path)}"]`;
  if (!tree.querySelector(selector) && $('file-filter').value) {
    $('file-filter').value = '';
    $('file-filter').dispatchEvent(new Event('input'));
  }
  tree.querySelector(selector)?.click();
  const entry = referenceEntries().find(item => item.ref === ref);
  selection = { path: ref.path, key: entry?.key };
  activeRef = ref;
  clearFlowMarker();
  syncDiff();
  const target = diffLine(diffCard(ref.path), ref.line);
  if (!target) {
    status.textContent = '当前差异中找不到这段代码。';
    return;
  }
  status.textContent = `已定位 ${ref.label} · ${ref.path}:${ref.line}`;
  keepSelectionVisible();
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

function referenceEntries() {
  if (!documentResult) return [];
  const { decisions, unexplained } = documentResult;
  return [
    ...decisions.flatMap(decision => decision.refs.map(ref => ({ ref, id: decision.id, title: decision.title, decision }))),
    ...unexplained.map((ref, index) => ({ ref, id: `unexplained-${index}`, title: ref.label })),
  ].map(entry => ({ ...entry, key: JSON.stringify([entry.id, entry.ref.path, entry.ref.line]) }));
}

function toggleExplanation(entry) {
  explanationOpen = !explanationOpen || selectedEntry()?.key !== entry.key;
  if (selection?.path !== entry.ref.path) clearFlowMarker();
  selection = { path: entry.ref.path, key: entry.key };
  activeRef = undefined;
  syncDiff();
  if (explanationOpen) keepSelectionVisible();
}

function explanationMarker(entry, row) {
  const { ref, title } = entry;
  const marker = element('div', 'rationale-diff-links');
  marker.dataset.reasonKey = entry.key;
  const actionRow = element('div', 'rationale-diff-actions');
  const control = button('解释', 'rationale-diff-link', () => toggleExplanation(entry));
  control.setAttribute('aria-label', `解释 ${title} · ${ref.path}:${ref.line}`);
  const body = element('section', 'rationale-explanation');
  body.id = `inline-explanation-${++disclosureCount}`;
  body.setAttribute('aria-label', title);
  body.hidden = true;
  control.setAttribute('aria-controls', body.id);
  actionRow.append(control);
  marker.append(actionRow, body);
  row.before(marker);
  return marker;
}

function syncDiff() {
  const entries = referenceEntries();
  const selected = explanationOpen ? selectedEntry(entries) : undefined;
  const markers = new Map([...diff.querySelectorAll('[data-reason-key]')].map(marker => [marker.dataset.reasonKey, marker]));
  let openMarker;
  for (const entry of entries) {
    const target = diffLine(diffCard(entry.ref.path), entry.ref.line);
    if (!target) continue;
    const row = target.closest('.split-line') || target;
    const marker = markers.get(entry.key) || explanationMarker(entry, row);
    const open = entry.key === selected?.key;
    const control = marker.querySelector('button');
    control.setAttribute('aria-expanded', String(open));
    const body = marker.querySelector('.rationale-explanation');
    body.hidden = !open;
    if (open) {
      if (!body.childElementCount) fillExplanation(body, entry);
      openMarker = marker;
    }
  }
  for (const node of diff.querySelectorAll('.rationale-line-target')) node.classList.remove('rationale-line-target');
  const ref = selected?.ref || activeRef;
  if (ref) {
    const file = diffCard(ref.path);
    for (let line = ref.line; line <= ref.endLine; line++) {
      diffLine(file, line)?.classList.add('rationale-line-target');
    }
  }
  showMissingExplanation(explanationOpen && !selected && documentResult && selection?.flow);
  return openMarker;
}

function clearMarkers() {
  for (const marker of diff.querySelectorAll('.rationale-diff-links, .rationale-missing')) marker.remove();
}

function checkScope() {
  const supported = $('range').value === 'uncommitted' && $('project-name').textContent === 'storefront';
  if (supported === scopeSupported) return;
  scopeSupported = supported;
  pending?.abort();
  pending = undefined;
  flowRequest = undefined;
  window.parent.postMessage({ type: 'review-preview:generation' }, location.origin);
  generationStatus.textContent = '';
  documentResult = undefined;
  activeRef = undefined;
  selection = undefined;
  explanationOpen = false;
  failed = false;
  clearMarkers();
  renderPanel();
  if (supported && inRelationships()) selectFileContext($('diff-title').textContent);
  renderGeneration();
}

function selectedEntry(entries = referenceEntries()) {
  if (!selection) return undefined;
  if (selection.key) return entries.find(entry => entry.key === selection.key);
  const fileEntries = entries.filter(entry => entry.ref.path === selection.path);
  if (!selection.flow) return fileEntries[0];
  const { before, start, end } = selection.flow;
  if (before) return undefined;
  return fileEntries.find(({ ref }) => ref.line <= end && ref.endLine >= start);
}

function fillExplanation(body, { ref, decision, id, title }) {
  const provenance = decision?.provenance || '待解释';
  const kind = provenance === '有记录' ? 'recorded' : 'uncertain';
  const range = ref.endLine === ref.line ? ref.line : `${ref.line}–${ref.endLine}`;
  const heading = element('div', 'rationale-explanation-heading');
  heading.append(
    element('h3', '', title),
    element('span', `rationale-kind ${kind}`, provenance),
    element('code', '', `${ref.path}:${range}`),
  );
  body.append(heading);
  if (!decision) {
    body.append(element('p', '', '当前差异中还没有找到这项改动的理由。'));
    return;
  }
  const copy = element('div', 'rationale-explanation-copy');
  copy.append(reasonSection('为什么改', decision.problem), reasonSection('为什么这么改', decision.choice));
  const actions = element('div', 'rationale-explanation-actions');
  for (const related of decision.refs) {
    if (related === ref) continue;
    const link = button(related.label, 'rationale-explanation-reference', () => jumpToReference(related));
    link.title = `${related.path}:${related.line}`;
    actions.append(link);
  }
  actions.append(button('查看完整卡片', 'rationale-explanation-open', () => revealDecision(id)));
  body.append(copy, actions);
}

function showMissingExplanation(show) {
  const existing = diff.querySelector('.rationale-missing');
  const target = show && diffCard(selection.path)?.querySelector('.anchor-target');
  const row = target && (target.closest('.split-line') || target);
  if (row && existing?.nextElementSibling === row) return;
  existing?.remove();
  if (row) row.before(element('div', 'rationale-missing', '此处暂无关联解释'));
}

function keepCodeVisible(target, end = target) {
  if (!target) return;
  const bounds = target.getBoundingClientRect();
  const pane = diff.getBoundingClientRect();
  const headerHeight = target.closest('.diff-card')?.querySelector('.file-header').offsetHeight || 0;
  if (bounds.top < pane.top + headerHeight || end.getBoundingClientRect().bottom > pane.bottom) {
    diff.scrollTop += bounds.top - pane.top - headerHeight - 12;
  }
}

function keepSelectionVisible() {
  const entry = explanationOpen && selectedEntry();
  const ref = entry?.ref || activeRef;
  if (ref) {
    const code = diffLine(diffCard(ref.path), ref.line);
    const marker = entry && diff.querySelector(`[data-reason-key="${CSS.escape(entry.key)}"]`);
    keepCodeVisible(marker || code, code || marker);
  } else if (selection?.flow) {
    keepCodeVisible(diffCard(selection.path)?.querySelector('.anchor-target'));
  }
}

function clearFlowMarker() {
  $('flow-document').querySelector('.rationale-current-node')?.classList.remove('rationale-current-node');
}

function selectFileContext(path, clicked = false) {
  if (!diffCard(path)) return;
  const sameFile = selection?.path === path;
  if (sameFile && !clicked) return;
  const key = sameFile ? selectedEntry()?.key : undefined;
  selection = { path, key };
  activeRef = undefined;
  clearFlowMarker();
  syncDiff();
  if (explanationOpen) keepSelectionVisible();
}

$('flow-document').addEventListener('click', showFlowContext);
$('flow-document').addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') showFlowContext(event);
});
function showFlowContext(event) {
  const node = event.target.closest('.flow-diagram g.node');
  if (!node) return;
  const range = /:(\d+)(?:-(\d+))?$/.exec(node.querySelector('title')?.textContent || '');
  const diagramLabel = node.closest('svg').getAttribute('aria-label');
  selection = {
    path: $('diff-title').textContent,
    flow: {
      before: diagramLabel === '改动前' || diagramLabel === 'Before',
      start: Number(range?.[1]),
      end: Number(range?.[2] || range?.[1]),
    },
  };
  activeRef = undefined;
  clearFlowMarker();
  node.classList.add('rationale-current-node');
  syncDiff();
  keepSelectionVisible();
}

$('canvas').addEventListener('click', event => {
  const file = event.target.closest('button[data-path]');
  if (file) selectFileContext(file.dataset.path, true);
});
const fileObserver = new MutationObserver(() => {
  const path = $('diff-title').textContent;
  if (path === viewedPath) return;
  viewedPath = path;
  if (selection || inRelationships()) selectFileContext(path);
});
fileObserver.observe($('diff-title'), { childList: true });

const observer = new MutationObserver(() => {
  checkScope();
  syncDiff();
  renderGeneration();
});
observer.observe(diff, { childList: true, subtree: true });
observer.observe($('project-name'), { childList: true });
observer.observe($('scope-name'), { childList: true });
new MutationObserver(watchFlowRequest).observe($('flow-document'), { childList: true, subtree: true });
checkScope();
$('flow-tab').click();
renderPanel();
renderGeneration();
