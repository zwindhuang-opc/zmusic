/**
 * StrategySelector 左侧面板布局 — 浏览器集成测试
 *
 * 用 puppeteer 驱动运行中的真实前端（http://localhost:4720），
 * 在真实 DOM + Tailwind 环境下验证 7.9.1 布局修复的实际行为。
 * 前提：前端已启动（npm run dev / dev:dynamic）。
 *
 * 与 test/strategy-selector.test.js（SSR 静态断言）互补：
 * 这里验证的是真实浏览器里“点击 → 状态变化 → DOM 更新”的交互链路。
 */
import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
// 选择器与判定逻辑与单元测试共用同一模块，防止两边漂移
import { GRID_SELECTOR, BPM_RE } from './helpers/strategySelectors.mjs';

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer');

const BASE = process.env.ZM_BASE_URL || 'http://localhost:4720';
const tmpDir = mkdtempSync(join(tmpdir(), 'zm-strategy-it-'));

let browser;
let page;

/** 在页面里点第一个 innerText 包含 text 的可点击元素，返回是否点到 */
const clickByText = (text) =>
  page.evaluate((t) => {
    const els = [...document.querySelectorAll('button, a, div.cursor-pointer')];
    const el = els.find((x) => x.innerText && x.innerText.trim().includes(t));
    if (el) { el.click(); return true; }
    return false;
  }, text);

/** 只在策略网格内点卡片（面板 header 也含预设名，全页搜索会误点到 header 导致折叠） */
const clickCard = (name) =>
  page.evaluate((n, sel) => {
    const grid = document.querySelector(sel);
    if (!grid) return 'no-grid';
    const card = [...grid.querySelectorAll(':scope > button')].find((x) => x.innerText.includes(n));
    if (!card) return 'no-card';
    card.click();
    return 'ok';
  }, name, GRID_SELECTOR);

/** 返回策略卡片网格元素信息（className + 卡片数） */
const gridInfo = () =>
  page.evaluate((sel) => {
    const grid = document.querySelector(sel);
    if (!grid) return null;
    return {
      className: grid.className,
      cardCount: grid.querySelectorAll(':scope > button').length,
    };
  }, GRID_SELECTOR);

/** 统计页面内 BPM 文本出现次数（仅选中卡片 meta 区才有） */
const bpmCount = () =>
  page.evaluate((sel, reSrc) => {
    const grid = document.querySelector(sel);
    if (!grid) return 0;
    return (grid.innerText.match(new RegExp(reSrc, 'g')) || []).length;
  }, GRID_SELECTOR, BPM_RE.source);

before(async () => {
  // 前置校验：前端必须在跑，否则直接给出明确报错而不是一堆超时
  try {
    const res = await fetch(BASE, { signal: AbortSignal.timeout(5000) });
    assert.ok(res.ok, `frontend responded ${res.status}`);
  } catch (e) {
    throw new Error(`前端未运行（${BASE}）— 请先 npm run dev:dynamic 再跑集成测试。${e.message}`);
  }

  browser = await puppeteer.launch({
    headless: 'new',
    userDataDir: tmpDir,
    args: ['--no-sandbox'],
  });
  page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1100 });
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 60000 });
  await new Promise((r) => setTimeout(r, 2500));

  // 免登录进入
  await page.evaluate(() => {
    const n = [...document.querySelectorAll('button, a')].find((x) => x.innerText.trim().includes('无需账号'));
    if (n) n.click();
  });
  await new Promise((r) => setTimeout(r, 2500));

  // 工作室 → 批量生成（StrategySelector 直接内嵌于此页）
  await clickByText('批量生成');
  await new Promise((r) => setTimeout(r, 3000));

  // 展开「创作策略预设」面板
  const expanded = await page.evaluate(() => {
    const headers = [...document.querySelectorAll('div.cursor-pointer')];
    const h = headers.find((x) => x.innerText.includes('创作策略预设'));
    if (h) { h.click(); return true; }
    return false;
  });
  if (!expanded) throw new Error('创作策略预设面板 header 未找到');
  await new Promise((r) => setTimeout(r, 1000));
});

after(async () => {
  await browser?.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

test('真实 DOM：网格最多 2 列，无 5 列布局', async () => {
  const grid = await gridInfo();
  assert.ok(grid, 'strategy grid not found — 面板可能没展开');
  assert.match(grid.className, /grid-cols-1 sm:grid-cols-2/);
  assert.ok(!grid.className.includes('grid-cols-5'), 'must not use 5-col grid');
});

test('真实 DOM：10 张策略卡片全部渲染', async () => {
  const grid = await gridInfo();
  assert.equal(grid.cardCount, 10, `expected 10 cards, got ${grid.cardCount}`);
});

test('交互：页面默认选中「流行金曲」→ 仅该卡片展开 BPM（渐进披露）', async () => {
  // BatchGenerationPage 默认 selectedStrategy='radio_friendly'（流行金曲），
  // 所以初始应有且仅有 1 处 BPM —— 这正是渐进披露：未选中卡片不展开
  assert.equal(await bpmCount(), 1, 'default-selected card should expand BPM exactly once');
});

test('交互：取消选中 → BPM 消失、清除按钮隐藏', async () => {
  assert.equal(await clickCard('流行金曲'), 'ok', '流行金曲 card not found for deselect');
  await new Promise((r) => setTimeout(r, 600));
  // 取消选中后面板保持展开（网格仍在），只是不再有卡片展开细节
  assert.ok(await gridInfo(), 'grid should stay expanded after deselect');
  assert.equal(await bpmCount(), 0, 'BPM should disappear after deselect');
  const hasClear = await page.evaluate(() =>
    [...document.querySelectorAll('button')].some((x) => x.innerText.includes('清除预设')),
  );
  assert.equal(hasClear, false, 'clear button hidden after deselect');
});

test('交互：点击「先锋实验」→ 仅该卡片展开 BPM，清除按钮带预设名', async () => {
  assert.equal(await clickCard('先锋实验'), 'ok', '先锋实验 card not found');
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(await bpmCount(), 1, 'exactly one card should expand BPM after selection');
  const clearText = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes('清除预设'));
    return b ? b.innerText : null;
  });
  assert.ok(clearText, 'clear button should exist after selection');
  assert.match(clearText, /先锋实验/);
});

test('交互：切换到「流行金曲」→ BPM 仍只有 1 处', async () => {
  assert.equal(await clickCard('流行金曲'), 'ok', '流行金曲 card not found for switch');
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(await bpmCount(), 1, 'switching selection keeps exactly one expanded card');
});
