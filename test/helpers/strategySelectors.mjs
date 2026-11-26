/**
 * StrategySelector 集成测试共享选择器与判定函数。
 *
 * 浏览器集成测试（strategy-selector.browser.test.js）和
 * 单元测试（strategy-helpers.test.js）共用同一份常量，
 * 防止两边对“网格类名 / BPM 判定”的理解漂移。
 */

/** 网格的完整 class 组合（Tailwind 响应式两列）。 */
export const GRID_CLASS = 'grid-cols-1 sm:grid-cols-2';

/** querySelector 用网格选择器（冒号需转义）。 */
export const GRID_SELECTOR = '.grid.grid-cols-1.sm\\:grid-cols-2';

/** 旧版拥挤布局的 5 列类（必须不存在）。 */
export const LEGACY_GRID_CLASS = 'grid-cols-5';

/** BPM 计数正则（选中卡片 meta 区才有 BPM 文本）。 */
export const BPM_RE = /BPM/g;

/** 在 HTML 字符串中统计 BPM 出现次数。 */
export function countBpmInHtml(html) {
  return (html.match(BPM_RE) || []).length;
}

/** HTML 是否包含两列网格类（不验证 DOM 结构，仅类名存在性）。 */
export function hasTwoColGrid(html) {
  return html.includes(GRID_CLASS);
}

/** HTML 是否残留旧版 5 列网格类。 */
export function hasLegacyFiveColGrid(html) {
  return html.includes(LEGACY_GRID_CLASS);
}

/** 清除按钮文案判定（innerText 含“清除预设”）。 */
export function isClearButtonText(text) {
  return typeof text === 'string' && text.includes('清除预设');
}
