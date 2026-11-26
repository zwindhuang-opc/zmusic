/**
 * 离线 SSR 渲染工具：esbuild 编译 JSX → react-dom/server 渲染为 HTML 字符串。
 * 供 strategy 系列单元测试复用（无浏览器、无 jsdom）。
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import esbuild from 'esbuild';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('../..', import.meta.url));

/**
 * 渲染指定组件为静态 HTML。
 * @param {string} componentRelPath 相对项目根目录的组件路径
 * @param {object} props 传给组件的 props
 * @returns {Promise<string>} 静态 HTML
 */
export async function renderComponent(componentRelPath, props = {}) {
  const outFile = join(projectRoot, 'test', `_ssr-${process.pid}-${Date.now()}.mjs`);
  try {
    await esbuild.build({
      entryPoints: [join(projectRoot, componentRelPath)],
      bundle: true,
      format: 'esm',
      platform: 'node',
      jsx: 'transform',
      loader: { '.js': 'jsx' },
      // React 必须 external，否则与 renderToStaticMarkup 不是同一实例
      external: ['react', 'react-dom', 'react-dom/server', 'lucide-react'],
      outfile: outFile,
      logLevel: 'silent',
    });
    const { default: Component } = await import('file://' + outFile.replace(/\\/g, '/'));
    return renderToStaticMarkup(React.createElement(Component, props));
  } finally {
    rmSync(outFile, { force: true });
  }
}
