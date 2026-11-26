/**
 * StrategySelector 左侧面板布局 — 单元测试
 *
 * 走 SSR（react-dom/server.renderToStaticMarkup）渲染组件为 HTML 字符串后断言布局结构。
 * 不依赖浏览器 / jsdom；JSX 通过 esbuild 即时编译，全部离线可跑。
 *
 * 验证 7.9.1 的布局修复：
 *   1. 窄面板最多 2 列（grid-cols-1 sm:grid-cols-2），不再出现 5 列
 *   2. 未选中卡片不展开 BPM/时长/复杂度（渐进披露）
 *   3. 选中卡片才展开参数行
 *   4. 卡片为横向行：图标 + 名称 + 标签同行
 *   5. 标题、清除按钮的出现/隐藏与文案正确
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import esbuild from 'esbuild';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CREATIVE_STRATEGIES } from '../src/data/creativePresets.js';

// 把 StrategySelector.jsx 用 esbuild 打包成纯 ESM（解析所有 import），再动态 import。
// 输出文件必须放在项目内（这里 test/ 目录），这样 Node 才能解析到项目的 node_modules/react。
const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const outFile = join(projectRoot, 'test', `_StrategySelector-${process.pid}.mjs`);

await esbuild.build({
  entryPoints: [join(projectRoot, 'src', 'components', 'StrategySelector.jsx')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  jsx: 'transform',
  loader: { '.js': 'jsx' },
  // React / react-dom / lucide-react 必须 external，
  // 否则打包出的副本与 renderToStaticMarkup 用的不是同一个 React 实例，
  // 会导致 "Cannot read properties of null (reading 'useState')"。
  external: ['react', 'react-dom', 'react-dom/server', 'lucide-react'],
  outfile: outFile,
  logLevel: 'silent',
});

const { default: StrategySelector } = await import('file://' + outFile.replace(/\\/g, '/'));

const render = (props) =>
  renderToStaticMarkup(React.createElement(StrategySelector, props));

test('面板标题始终显示「创作策略预设」', () => {
  const html = render({ selectedId: null, collapsed: false });
  assert.ok(html.includes('创作策略预设'), 'title missing');
});

test('折叠时不渲染卡片网格', () => {
  const html = render({ selectedId: null, collapsed: true });
  assert.ok(!html.includes('先锋实验'), 'cards should not render when collapsed');
});

test('未选中时：清除按钮不出现', () => {
  const html = render({ selectedId: null, collapsed: false });
  assert.ok(!html.includes('清除预设'), 'clear button hidden when nothing selected');
});

test('未选中时：所有卡片都不展开 BPM/时长/复杂度细节（渐进披露）', () => {
  const html = render({ selectedId: null, collapsed: false });
  // BPM 标签仅出现在选中卡片的 meta 区
  assert.equal(
    (html.match(/BPM/g) || []).length,
    0,
    'BPM text should not appear when no card selected (unselected cards keep single line)',
  );
});

test('选中卡片时：BPM/时长/复杂度只出现在该卡片', () => {
  const html = render({ selectedId: 'experimental', collapsed: false });
  assert.ok(html.includes('BPM'), 'selected card should show BPM');
  // 只有 experimental 被选中 — BPM 字符串出现次数应恰好为 1（选中卡片唯一展开）
  assert.equal((html.match(/BPM/g) || []).length, 1, 'only the selected card expands meta');
});

test('选中卡片时：清除按钮文案带上预设名称', () => {
  const html = render({ selectedId: 'experimental', collapsed: false });
  assert.ok(html.includes('先锋实验'), 'selected preset name shown in header');
  assert.ok(html.includes('清除预设'), 'clear button present when selected');
});

test('网格最多 2 列：含 grid-cols-1 sm:grid-cols-2，不含 5 列', () => {
  const html = render({ selectedId: null, collapsed: false });
  assert.ok(html.includes('grid-cols-1 sm:grid-cols-2'), 'expected 2-col responsive grid');
  assert.ok(!html.includes('grid-cols-5'), 'must not use 5-col grid (was the crowded layout)');
});

test('每张卡片是横向行：含 flex items-center gap-2 行容器', () => {
  const html = render({ selectedId: null, collapsed: false });
  // 行容器 class 同时被顶部标题区和每张卡片使用，所以出现次数 = 1（标题）+ 策略数
  const rowCount = (html.match(/flex items-center gap-2 min-w-0/g) || []).length;
  assert.equal(
    rowCount,
    CREATIVE_STRATEGIES.length + 1,
    'each card plus the header should have one horizontal row',
  );
});

test('所有 10 张策略卡片都渲染', () => {
  const html = render({ selectedId: null, collapsed: false });
  const names = CREATIVE_STRATEGIES.map((s) => s.name.zh);
  for (const name of names) {
    assert.ok(html.includes(name), `card for "${name}" not rendered`);
  }
});

test('未选中卡片使用紧凑内边距 p-2，选中卡片 p-2.5', () => {
  const html = render({ selectedId: 'radio_friendly', collapsed: false });
  assert.ok(html.includes('p-2.5'), 'selected card uses p-2.5');
  assert.ok(html.includes('p-2'), 'unselected cards use p-2');
});

// 清理临时打包产物
rmSync(outFile, { force: true });
