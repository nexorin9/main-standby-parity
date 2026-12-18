/**
 * 主进程跑批代理（task 13）：把 replayBatch 放进 worker_threads。
 *
 * 重试/幂等不在这里做：重叠由 scheduler.decideTrigger 拒绝，幂等由
 * core/run/replay.ts 的稳定 batch_ref 与 SQLite upsert 保证。
 */
import { Worker } from 'node:worker_threads';
import type { ReplayInput, ReplayResult } from '../core/run/replay.ts';

type WorkerReply =
  | { ok: true; result: ReplayResult }
  | { ok: false; code: string; detail: string };

export function runBatchInWorker(input: ReplayInput): Promise<ReplayResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./batchWorker.ts', import.meta.url), { workerData: input });
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    worker.once('message', (message: WorkerReply) => {
      if (settled) return;
      settled = true;
      if (message.ok) resolve(message.result);
      else fail(Object.assign(new Error(message.detail), { code: message.code }));
    });
    worker.once('error', fail);
    worker.once('exit', (code) => {
      if (code === 0 || settled) return;
      fail(new Error(`跑批 worker 异常退出（code=${code}）`));
    });
  });
}
