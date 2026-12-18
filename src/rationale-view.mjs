import { t } from './i18n.mjs';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(label, className, click) {
  const node = el('button', className, label);
  node.type = 'button';
  node.onclick = click;
  return node;
}

function badge(card) {
  const recorded = card.decision?.provenance === 'recorded';
  const label = t(recorded ? '有记录' : card.decision ? '推断' : '待解释');
  return el('span', `rationale-kind${recorded ? ' recorded' : ''}`, label);
}

function section(title, text) {
  const node = el('div', 'rationale-section');
  node.append(el('h4', '', t(title)), el('p', '', text));
  return node;
}

function location(entry) {
  const range = entry.line === entry.endLine ? entry.line : `${entry.line}–${entry.endLine}`;
  return `${entry.path}:${range} · ${t(entry.side === 'old' ? '改动前' : '改动后')}`;
}

function reasonText(decision) {
  return [
    section('为什么改', decision.problem),
    section('为什么这么改', decision.choice),
  ];
}

let disclosureId = 0;
export function explanation(entry, expanded, { toggle, openCard, jump }) {
  const { card } = entry;
  if (!card.decision) {
    const status = el('div', 'rationale-missing', t('待解释'));
    status.title = t('这段改动暂无可核实的理由。');
    return status;
  }
  const wrapper = el('div', 'rationale-disclosure');
  wrapper.dataset.explanation = entry.key;
  const button = action(t('解释'), 'rationale-disclosure-toggle', () => toggle(entry));
  button.setAttribute('aria-label', `${t('解释')} · ${card.title} · ${location(entry)}`);
  button.setAttribute('aria-expanded', String(expanded));
  const id = `rationale-explanation-${++disclosureId}`;
  button.setAttribute('aria-controls', id);
  const controls = el('div', 'rationale-disclosure-controls');
  controls.append(button);
  const body = el('section', 'rationale-explanation');
  body.id = id;
  body.hidden = !expanded;
  body.setAttribute('aria-label', card.title);
  wrapper.append(controls, body);
  if (!expanded) return wrapper;

  const title = el('div', 'rationale-explanation-heading');
  title.append(el('h3', '', card.title), badge(card), el('code', '', location(entry)));
  body.append(title);
  const copy = el('div', 'rationale-explanation-copy');
  copy.append(...reasonText(card.decision));
  const actions = el('div', 'rationale-explanation-actions');
  for (const ref of card.entries) {
    if (ref === entry) continue;
    const link = action(ref.label, 'rationale-code-link', () => jump(ref));
    link.title = location(ref);
    actions.append(link);
  }
  actions.append(action(t('查看完整卡片'), 'rationale-open-card', () => openCard(card.id)));
  body.append(copy, actions);
  return wrapper;
}

export function createRationaleView({ onJump }) {
  const container = document.getElementById('rationale-list');
  const sent = document.getElementById('rationale-prompt');
  const response = document.getElementById('rationale-response');
  const empty = document.getElementById('rationale-source-empty');
  const missingPrompt = document.getElementById('rationale-prompt-missing');
  let data, message = '', expandedId;
  const details = new Map();
  function render() {
    container.replaceChildren();
    details.clear();
    if (message) {
      const status = el('p', 'rationale-list-status', message);
      status.setAttribute('role', 'status');
      container.append(status);
    }
    if (!data) {
      if (!message) container.append(el('p', 'empty', t('从顶栏生成评审材料后，可在这里查看改动理由。')));
      return;
    }
    if (!data.cards.length) {
      container.append(el('p', 'empty', t('此范围没有可关联的文本差异。')));
      return;
    }
    for (const card of data.cards) {
      const node = el('details', 'rationale-card');
      node.open = card.id === expandedId;
      const title = el('summary', 'rationale-card-heading');
      title.append(el('strong', '', card.title), badge(card));
      const body = el('div', 'rationale-card-body');
      const { decision } = card;
      if (decision) {
        if (decision.requirement) body.append(section('对应需求', decision.requirement));
        body.append(...reasonText(decision));
        if (decision.evidence) {
          const source = el('details', 'rationale-evidence');
          source.append(el('summary', '', decision.evidence.label), el('p', '', decision.evidence.excerpt));
          body.append(source);
        }
      } else body.append(el('p', '', t('这段改动暂无可核实的理由。')));
      const refs = el('div', 'rationale-card-refs');
      for (const ref of card.entries) {
        const link = action('', 'rationale-reference', () => onJump(ref));
        if (ref.label) link.append(el('span', '', ref.label));
        link.append(el('code', '', location(ref)));
        refs.append(link);
      }
      body.append(refs);
      node.append(title, body);
      node.addEventListener('toggle', () => {
        if (node.open && expandedId !== card.id) {
          const previous = details.get(expandedId);
          expandedId = card.id;
          if (previous) previous.open = false;
        } else if (!node.open && expandedId === card.id) expandedId = undefined;
      });
      details.set(card.id, node);
      container.append(node);
    }
  }
  return {
    set(value, {message:status='',prompt='',raw=''}={}) {
      data = value;
      message = status;
      sent.textContent = prompt;
      sent.hidden = !prompt;
      response.textContent = raw;
      response.hidden = !raw;
      empty.hidden = Boolean(prompt || raw);
      missingPrompt.hidden = Boolean(prompt || !raw);
      render();
    },
    open(id) {
      const node = details.get(id);
      if (!node) return;
      node.open = true;
      node.scrollIntoView({block:'nearest'});
      node.querySelector('summary').focus({preventScroll:true});
    },
    refresh: render,
  };
}
