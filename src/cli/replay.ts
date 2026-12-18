/**
 * CLI 排障通道：replay（task 54）。
 *
 * 按 batch_ref 重放整批或指定对拍项。输入文件路径从批次产物 batch.json 取回，
 * 真正计算仍调 core/run/replay.ts —— 与窗口、托盘是同一套内核，diff_id 不会分叉。
 * 输出结构化 JSON 行 + 非 0 错误码。
 */
import { loadBatchArtifact, replayBatch, type ReplayResult } from '../core/run/replay.ts';

export interface ReplayArgs {
  mainFile?: string;
  standbyFile?: string;
  batchRef?: string;
  outDir: string;
  itemId?: string;
  dbPath?: string;
}

export function parseReplayArgs(argv: string[]): ReplayArgs {
  const args: ReplayArgs = { outDir: 'out' };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const next = argv[i + 1];
    if (!token?.startsWith('--') || !next || next.startsWith('--')) continue;
    switch (token.slice(2)) {
      case 'main': args.mainFile = next; break;
      case 'standby': args.standbyFile = next; break;
      case 'batch-ref': args.batchRef = next; break;
      case 'out-dir': args.outDir = next; break;
      case 'item': args.itemId = next; break;
      case 'db-path': args.dbPath = next; break;
      default: break;
    }
    i += 1;
  }
  return args;
}

function log(code: string, detail: string, extra: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ level: code.startsWith('E_') ? 'error' : 'info', code, detail, ...extra }));
}

/** 解析输入：显式文件路径优先；否则按 batch_ref 从产物里取回。 */
export async function resolveReplayInput(args: ReplayArgs): Promise<{
  mainFile: string; standbyFile: string; batchRef?: string;
}> {
  if (args.mainFile && args.standbyFile) {
    return { mainFile: args.mainFile, standbyFile: args.standbyFile, batchRef: args.batchRef };
  }
  if (!args.batchRef) {
    throw Object.assign(new Error('缺参数：需 --main + --standby，或 --batch-ref'), { code: 'E_REPLAY_ARGS' });
  }
  const artifact = await loadBatchArtifact(args.batchRef, args.outDir);
  return { mainFile: artifact.main_file, standbyFile: artifact.standby_file, batchRef: args.batchRef };
}

/** 可复用命令入口：测试与 CLI 共用，返回同一份 ReplayResult。 */
export async function runReplayCommand(args: ReplayArgs, emit: (code: string, detail: string, extra?: Record<string, unknown>) => void = log): Promise<ReplayResult> {
  const resolved = await resolveReplayInput(args);
  emit('I_REPLAY_START', `开始重放：${resolved.mainFile} ↔ ${resolved.standbyFile}`);
  const result = await replayBatch({
    mainFile: resolved.mainFile,
    standbyFile: resolved.standbyFile,
    batchRef: resolved.batchRef,
    outDir: args.outDir,
    itemId: args.itemId,
    dbPath: args.dbPath,
  });
  emit('I_REPLAY_COMPARE', '对拍完成', {
    batch_ref: result.batchRef, diff_count: result.diffs.length,
    summary: result.summary, rule_set_version: result.ruleSetVersion,
  });
  emit('I_REPLAY_EXPORT', '产物已落盘', { outputs: result.outputs });
  if (args.itemId) {
    const ids = result.diffs.map((d) => d.diff_id);
    emit('I_REPLAY_ITEM', `指定对拍项 ${args.itemId}`, { diff_ids: ids });
  }
  emit('I_REPLAY_DONE', result.conclusion, { status: 'done' });
  return result;
}

async function main(): Promise<void> {
  const args = parseReplayArgs(process.argv.slice(2));
  await runReplayCommand(args);
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    const code = (error as { code?: string })?.code ?? 'E_REPLAY_FAILED';
    console.log(JSON.stringify({
      level: 'error', code,
      detail: error instanceof Error ? error.message : String(error),
    }));
    process.exit(1);
  });
}
