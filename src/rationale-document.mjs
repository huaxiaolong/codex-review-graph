import { z } from 'zod';
import { parsePatch } from './navigation.mjs';
import { t } from './i18n.mjs';

const text = max => z.string().trim().min(1).max(max);
const reference = z.object({
  label: text(160), path: z.string().min(1).max(1000), side: z.enum(['old', 'new']),
  line: z.number().int().positive(), endLine: z.number().int().positive().optional(),
});
const decision = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
  title: text(180), requirement: text(800).optional(), problem: text(1400), choice: text(1800),
  provenance: z.enum(['recorded', 'inferred']),
  evidence: z.object({ label: text(180), excerpt: text(1200) }).optional(),
  refs: z.array(reference).min(1).max(20),
});
export const rationaleSchema = z.object({ decisions: z.array(decision).max(80) });

export function validateRationales(input, graph) {
  if (!input || JSON.stringify(input).length > 160000) throw Error(t('模型结果为空或超过大小上限。'));
  const document = rationaleSchema.parse(input);
  const files = new Map();
  const ids = new Set();
  for (const item of document.decisions) {
    if (ids.has(item.id)) throw Error(t('改动理由 ID 重复。'));
    ids.add(item.id);
    if (item.provenance === 'recorded' && !item.evidence) throw Error(t('有记录的理由必须提供来源。'));
    const refs = new Set();
    for (const ref of item.refs) {
      const { path, side, line, endLine = line } = ref;
      const patch = Object.hasOwn(graph.patches, path) && graph.patches[path];
      if (!patch || patch.error) throw Error(t('理由引用了不可读取或不在范围内的差异。'));
      if (!files.has(path)) {
        const rows = parsePatch(patch.text);
        files.set(path, {
          old: new Map(rows.filter(row => row.old).map(row => [row.old, row.kind])),
          new: new Map(rows.filter(row => row.new).map(row => [row.new, row.kind])),
        });
      }
      const lines = files.get(path)[side];
      if (lines.get(line) !== (side === 'old' ? 'remove' : 'add') ||
          endLine < line || endLine - line >= 100 || !lines.has(endLine)) {
        throw Error(t('理由必须从当前差异中实际改动的行开始，范围最多为 100 行。'));
      }
      const key = `${path}\0${side}\0${line}`;
      if (refs.has(key)) throw Error(t('同一理由中的代码位置重复。'));
      refs.add(key);
    }
  }
  return document;
}

export function indexRationales(document, patches) {
  const entries = new Map();
  const cards = [];
  function addCard(id, title, refs, decision) {
    const card = { id, title, decision, entries: refs.map((ref, index) => ({
      ...ref, endLine: ref.endLine ?? ref.line, key: JSON.stringify([id, index]),
    })) };
    cards.push(card);
    for (const entry of card.entries) {
      entry.card = card;
      if (!entries.has(entry.path)) entries.set(entry.path, []);
      entries.get(entry.path).push(entry);
    }
  }
  for (const item of document.decisions) addCard(item.id, item.title, item.refs, item);
  for (const [path, patch] of Object.entries(patches)) {
    if (patch.error) continue;
    const known = entries.get(path) || [];
    const refs = [];
    let block = [];
    function finishBlock() {
      if (!block.length) return;
      const covered = known.some(ref => block.some(row => row[ref.side] >= ref.line && row[ref.side] <= ref.endLine));
      if (!covered) {
        const side = block.some(row => row.new) ? 'new' : 'old';
        const change = block.filter(row => row[side]);
        refs.push({ path, side, line: change[0][side], endLine: change.at(-1)[side] });
      }
      block = [];
    }
    for (const row of parsePatch(patch.text)) {
      if (row.kind === 'add' || row.kind === 'remove') block.push(row);
      else if (row.kind !== 'meta') finishBlock();
    }
    finishBlock();
    if (refs.length) addCard(`missing:${path}`, path, refs);
  }
  for (const list of entries.values()) list.sort((a, b) => a.line - b.line);
  return { cards, entries };
}
