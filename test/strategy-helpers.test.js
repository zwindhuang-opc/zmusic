/**
 * strategySelectors 共享选择器/判定函数 — 单元测试
 *
 * 这些常量和纯函数是浏览器集成测试（strategy-selector.browser.test.js）
 * 的“地基”：如果 GRID_SELECTOR 与真实组件类名漂移，集成测试会假阴性/假阳性。
 * 这里离线 SSR 渲染真实组件，逐项钉死它们仍然成立。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import {
  GRID_CLASS,
  GRID_SELECTOR,
  LEGACY_GRID_CLASS,
  BPM_RE,
  countBpmInHtml,
  hasTwoColGrid,
  hasLegacyFiveColGrid,
  isClearButtonText,
} from './helpers/strategySelectors.mjs';
import { renderComponent } from './helpers/ssrRender.mjs';

const COMPONENT = 'src/components/StrategySelector.jsx';

/** JSDOM 实例本身没有 querySelector，需取 window.document */
const docOf = (html) => new JSDOM(html).window.document;

// ---------------------------------------------------------------------------
// 纯函数行为（不依赖组件）
// ---------------------------------------------------------------------------

test('countBpmInHtml：0/1/多次计数正确', () => {
  assert.equal(countBpmInHtml('<div>没有</div>'), 0);
  assert.equal(countBpmInHtml('<span>BPM 115</span>'), 1);
  assert.equal(countBpmInHtml('BPM 90 BPM 120 BPM 60'), 3);
});

test('countBpmInHtml：大小写敏感，bpm 小写不计', () => {
  assert.equal(countBpmInHtml('<span>bpm 115</span>'), 0);
});

test('hasTwoColGrid / hasLegacyFiveColGrid：类名存在性判定', () => {
  assert.equal(hasTwoColGrid(`<div class="grid ${GRID_CLASS}"></div>`), true);
  assert.equal(hasTwoColGrid('<div class="grid grid-cols-3"></div>'), false);
  assert.equal(hasLegacyFiveColGrid('<div class="grid grid-cols-5"></div>'), true);
  assert.equal(hasLegacyFiveColGrid(`<div class="grid ${GRID_CLASS}"></div>`), false);
});

test('isClearButtonText：匹配“清除预设”', () => {
  assert.equal(isClearButtonText('× 先锋实验（清除预设）'), true);
  assert.equal(isClearButtonText('先锋实验'), false);
  assert.equal(isClearButtonText(null), false);
  assert.equal(isClearButtonText(undefined), false);
});

test('GRID_SELECTOR：冒号正确转义，可被 querySelector 使用', () => {
  // 未转义的 "sm:grid-cols-2" 在 CSS 里是伪类语法会抛错；
  // 这里用 mini DOM 验证选择器语法有效且能命中元素
  const doc = docOf(`<div class="grid ${GRID_CLASS}"><button>a</button></div>`);
  const el = doc.querySelector(GRID_SELECTOR);
  assert.ok(el, 'selector should match the grid element');
  assert.equal(el.querySelectorAll(':scope > button').length, 1);
});

// ---------------------------------------------------------------------------
// 与真实组件输出的对齐（钉死集成测试假设）
// ---------------------------------------------------------------------------

test('真实组件：未选中时 GRID_SELECTOR 命中网格，BPM=0', async () => {
  const html = await renderComponent(COMPONENT, { selectedId: null, collapsed: false });
  const doc = docOf(html);
  const grid = doc.querySelector(GRID_SELECTOR);
  assert.ok(grid, 'GRID_SELECTOR must match real component grid');
  assert.ok(hasTwoColGrid(html));
  assert.equal(hasLegacyFiveColGrid(html), false);
  assert.equal(countBpmInHtml(grid.textContent), 0, 'no BPM when nothing selected');
});

test('真实组件：网格直接子按钮 = 10（集成测试 cardCount 断言的前提）', async () => {
  const html = await renderComponent(COMPONENT, { selectedId: null, collapsed: false });
  const doc = docOf(html);
  const grid = doc.querySelector(GRID_SELECTOR);
  assert.equal(grid.querySelectorAll(':scope > button').length, 10);
});

test('真实组件：选中卡片 BPM=1（集成测试 bpmCount 断言的前提）', async () => {
  const html = await renderComponent(COMPONENT, { selectedId: 'experimental', collapsed: false });
  const doc = docOf(html);
  const grid = doc.querySelector(GRID_SELECTOR);
  assert.equal(countBpmInHtml(grid.textContent), 1);
});

test('真实组件：折叠时 GRID_SELECTOR 不命中（集成测试 collapsed 前提）', async () => {
  const html = await renderComponent(COMPONENT, { selectedId: null, collapsed: true });
  const doc = docOf(html);
  assert.equal(doc.querySelector(GRID_SELECTOR), null);
});

test('真实组件：选中时存在 isClearButtonText 命中的按钮文案', async () => {
  const html = await renderComponent(COMPONENT, { selectedId: 'experimental', collapsed: false });
  const doc = docOf(html);
  const texts = [...doc.querySelectorAll('button')].map((b) => b.textContent);
  assert.ok(texts.some(isClearButtonText), 'clear button text should exist when selected');
});
