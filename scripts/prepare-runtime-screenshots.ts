/**
 * 运行截图取景准备（task 55）：把真实批次 payload 注入已构建的渲染层。
 *
 * 这不是示意图：页面脚本、样式、组件全是 build:renderer 的真实产物，
 * 只是把 core 层实跑出来的 payload 按 Electron 主进程的方式挂到 window.__MSP_DATA__。
 * 生成物落在 dist/renderer/，取景后由截图工具实拍到 docs/screenshots/。
 */
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

interface Scene {
  file: string;
  state: 'full' | 'loading' | 'empty' | 'error';
  drawer?: 'main' | 'standby';
}

const SCENES: Scene[] = [
  { file: 'runtime-main.html', state: 'full' },
  { file: 'runtime-drawer.html', state: 'full', drawer: 'main' },
  { file: 'runtime-loading.html', state: 'loading' },
  { file: 'runtime-empty.html', state: 'empty' },
  { file: 'runtime-error.html', state: 'error' },
];

function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

async function main(): Promise<void> {
  const root = process.cwd();
  const outDir = join(root, 'out');
  const arg = process.argv.find((a) => a.startsWith('--batch-ref='))?.slice('--batch-ref='.length);
  const batchRef = arg ?? (await readdir(outDir)).filter((n) => n.startsWith('B-')).sort().at(-1);
  if (!batchRef) throw new Error('未找到批次产物：先跑 npm run replay 再生成取景页');
  const payloadText = await readFile(join(outDir, batchRef, 'payload.json'), 'utf8');
  const payload = JSON.parse(payloadText) as unknown;
  const template = await readFile(join(root, 'dist', 'renderer', 'index.html'), 'utf8');
  const marker = '<script type="module"';
  if (!template.includes(marker)) throw new Error('构建产物缺少 module script，无法注入');

  for (const scene of SCENES) {
    const injected = [
      '<script>',
      `window.__MSP_DATA__ = ${safeJson(payload)};`,
      `window.__MSP_STATE__ = ${JSON.stringify(scene.state)};`,
      scene.drawer ? `window.__MSP_DRAWER__ = ${JSON.stringify(scene.drawer)};` : '',
      '</script>',
    ].filter(Boolean).join('\n');
    const html = template.replace(marker, `${injected}\n  ${marker}`);
    await writeFile(join(root, 'dist', 'renderer', scene.file), html, 'utf8');
    console.log(`${scene.file} <- out/${batchRef}/payload.json (state=${scene.state}${scene.drawer ? `,drawer=${scene.drawer}` : ''})`);
  }
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
