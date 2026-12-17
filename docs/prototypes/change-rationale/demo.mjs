import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const checkout = 'src/checkout.ts';
const pricing = 'src/pricing.ts';
const validation = 'src/validation.ts';
const orders = 'src/orders.ts';
const tests = 'tests/checkout.test.ts';

const before = {
  [checkout]: [
    "import { calculateTotal } from './pricing';",
    "import { saveOrder } from './orders';",
    '',
    'export async function checkout(cart: Cart) {',
    '  const total = calculateTotal(cart.items);',
    '  return saveOrder({ items: cart.items, total });',
    '}',
  ],
  [pricing]: [
    'export function calculateTotal(items: Item[]) {',
    '  return items.reduce((sum, item) => sum + item.price, 0);',
    '}',
  ],
  [orders]: [
    'export function saveOrder(order: Order) {',
    '  return orders.insert(order);',
    '}',
  ],
};

const after = {
  [checkout]: [
    ...before[checkout].slice(0, 2),
    "import { validateCart } from './validation';",
    '',
    before[checkout][3],
    '  validateCart(cart);',
    '  const total = calculateTotal(cart.items, cart.discount);',
    ...before[checkout].slice(5),
  ],
  [pricing]: [
    'export function calculateTotal(items: Item[], discount = 0) {',
    '  const subtotal = items.reduce((sum, item) => sum + item.price, 0);',
    '  return Math.max(0, subtotal - discount);',
    '}',
  ],
  [validation]: [
    'export function validateCart(cart: Cart) {',
    '  if (cart.items.length === 0) {',
    "    throw new Error('Cart is empty');",
    '  }',
    '}',
  ],
  [orders]: [
    before[orders][0],
    '  return orders.insert({ ...order, createdAt: Date.now() });',
    '}',
  ],
  [tests]: [
    "import { checkout } from '../src/checkout';",
    "import { calculateTotal } from '../src/pricing';",
    '',
    "it('rejects an empty cart', async () => {",
    "  await expect(checkout({ items: [] })).rejects.toThrow('Cart is empty');",
    '});',
    '',
    "it('does not return a negative total', () => {",
    '  expect(calculateTotal([{ price: 5 }], 10)).toBe(0);',
    '});',
  ],
};

const line = (files, path, text) => {
  const index = files[path].findIndex(value => value.includes(text));
  if (index === -1) throw Error(`Missing demo anchor: ${path} · ${text}`);
  return index + 1;
};
const ref = (label, path, text, length = 1) => {
  const start = line(after, path, text);
  return { label, path, line: start, endLine: start + length - 1 };
};
const entry = ref('结算入口', checkout, '  validateCart(cart);');
const guard = ref('校验实现', validation, 'if (cart.items.length', 3);
const emptyTest = ref('空购物车测试', tests, "it('rejects an empty cart'", 3);
const discount = ref('折扣金额入参', checkout, 'cart.discount');
const minimum = ref('总价下限', pricing, 'Math.max');
const totalTest = ref('总价回归测试', tests, "it('does not return a negative total'", 3);

export const demoReasons = {
  decisions: [
    {
      id: 'empty-cart',
      title: '拒绝空购物车',
      provenance: '有记录',
      requirement: '空购物车提交时应报错，且不创建订单。',
      problem: '旧流程直接计算总价并保存订单，空购物车也能写入订单表。',
      choice: '在结算入口先校验，再计算金额或写入订单。这样失败会停在第一次写入前，校验规则也集中在同一处。',
      source: { label: '第 2 轮交叉评审 · 示例', excerpt: '把校验放在结算入口。这样调用方都经过同一个检查，持久化层也收不到空订单。' },
      refs: [entry, guard, emptyTest],
    },
    {
      id: 'price-floor',
      title: '折扣后总价至少为零',
      provenance: '推断',
      requirement: '折扣超过商品小计时，订单总价仍须是非负数。',
      problem: '计算折后金额时，直接用小计减去折扣会产生负值。',
      choice: '差异显示计算函数将折后金额限制为至少零。测试指定小计为 5、折扣为 10，并期待总价为 0。',
      source: { label: '依据 · 金额计算和测试差异', excerpt: '根据计算逻辑和测试推断。原评审采纳理由待确认。' },
      refs: [discount, minimum, totalTest],
    },
  ],
  unexplained: [ref('记录订单创建时间', orders, 'createdAt')],
};

export const demoFlow = {
  summary: '对比空购物车校验加入前后的结算路径。',
  risks: [],
  flows: [{
    title: '结算校验',
    before: {
      nodes: [
        { id: 'total', label: '计算总价', path: checkout, line: line(before, checkout, 'const total') },
        { id: 'save', label: '保存订单', path: checkout, line: line(before, checkout, 'return saveOrder') },
      ],
      edges: [{ from: 'total', to: 'save', label: '' }],
    },
    after: {
      nodes: [
        { id: 'guard', label: '购物车为空？', kind: 'decision', path: guard.path, line: guard.line, endLine: guard.endLine },
        { id: 'reject', label: '拒绝空订单', path: guard.path, line: line(after, validation, 'throw new Error') },
        { id: 'total', label: '计算总价', path: discount.path, line: discount.line },
        { id: 'save', label: '保存订单', path: checkout, line: line(after, checkout, 'return saveOrder') },
      ],
      edges: [
        { from: 'guard', to: 'reject', label: '是' },
        { from: 'guard', to: 'total', label: '否' },
        { from: 'total', to: 'save', label: '' },
      ],
    },
  }],
};

export async function seedRationaleDemo(root) {
  await mkdir(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  const blobs = Object.entries(before);
  const imported = blobs.map(([, lines], index) => {
    const content = lines.join('\n') + '\n';
    return `blob\nmark :${index + 1}\ndata ${Buffer.byteLength(content)}\n${content}\n`;
  });
  imported.push(
    'commit refs/heads/main\ncommitter Preview <preview@example.invalid> 1730000000 +0000\ndata 8\nbaseline\n',
    ...blobs.map(([path], index) => `M 100644 :${index + 1} ${path}\n`),
    '\ndone\n',
  );
  execFileSync('git', ['fast-import', '--quiet'], { cwd: root, input: imported.join('') });
  execFileSync('git', ['reset', '--hard', '-q', 'main'], { cwd: root });
  await Promise.all(Object.entries(after).map(async ([path, lines]) => {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, lines.join('\n') + '\n');
  }));
}
