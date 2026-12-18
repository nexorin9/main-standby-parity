/**
 * slice 入口保留命令名，但不再保留第二套对拍逻辑（task 54）。
 *
 * 具体实现全在 core/run/replay.ts，CLI replay、托盘调度、窗口注入都调同一个函数。
 * 这里只负责把旧参数翻译成 replayBatch 的输入，保证老脚本不失效。
 */
import { replayBatch } from '../core/run/replay.ts';

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token?.startsWith('--')) continue;
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) continue;
    out[token.slice(2)] = next;
    i += 1;
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const mainFile = args.main;
  const standbyFile = args.standby;
  if (!mainFile || !standbyFile) {
    console.error('用法：npm run slice -- --main <主站导出件> --standby <灾备站导出件> [--out out] [--batch-ref REF]');
    process.exit(2);
  }
  const outDir = args.out?.replace(/\/diffs\.csv$/, '') || 'out';
  const result = await replayBatch({
    mainFile, standbyFile, outDir,
    batchRef: args['batch-ref'],
    dbPath: args['db-path'],
  });
  console.log(JSON.stringify({
    code: 'I_SLICE_DONE', batch_ref: result.batchRef, diff_count: result.diffs.length,
    outputs: result.outputs, conclusion: result.conclusion,
  }));
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(JSON.stringify({
      code: 'E_SLICE_FAILED', level: 'error',
      message: error instanceof Error ? error.message : String(error),
    }));
    process.exit(1);
  });
}
