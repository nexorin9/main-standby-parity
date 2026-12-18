/**
 * 渲染层构建配置。
 *
 * 源主路径：渲染层是 Electron 的渲染进程产物 —— 本地 Web 界面 + 令牌层，
 * 构建输出交给 Electron 主进程加载（id 13 接入托盘常驻时挂上）。
 *
 * 本轮（骨架任务）只用它做两件事：
 *   1. `npm run build:renderer` 出静态产物，供真实浏览器渲染与截图留证；
 *   2. `npm run dev:renderer` 起本地服务，供开发期快速看骨架。
 */

import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/renderer',
  // Electron 以 file:// 加载产物，资源路径必须是相对路径
  base: './',
  plugins: [preact()],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
  server: {
    port: 5183,
    strictPort: true,
  },
  preview: {
    port: 4183,
    strictPort: true,
  },
});
