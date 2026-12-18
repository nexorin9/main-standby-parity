/**
 * 跑批 worker（task 13）：主进程只调度，长跑批在 worker_threads 执行。
 *
 * worker 内调用与 CLI replay 完全相同的 core/run/replay.ts；渲染进程只订阅状态，
 * 跑批期间仍可翻看上一批清单。
 */
import { parentPort, workerData } from 'node:worker_threads';
import { replayBatch, type ReplayInput, type ReplayResult } from '../core/run/replay.ts';

type WorkerReply =
  | { ok: true; result: ReplayResult }
  | { ok: false; code: string; detail: string };

if (!parentPort) {
  throw new Error('E_WORKER_CONTEXT：batchWorker 必须由 worker_threads 启动');
}

const port = parentPort;
void (async () => {
  try {
    const input = workerData as ReplayInput;
    const result = await replayBatch(input);
    const reply: WorkerReply = { ok: true, result };
    port.postMessage(reply);
  } catch (error) {
    const reply: WorkerReply = {
      ok: false,
      code: (error as { code?: string })?.code ?? 'E_WORKER_BATCH',
      detail: error instanceof Error ? error.message : String(error),
    };
    port.postMessage(reply);
  }
})();
