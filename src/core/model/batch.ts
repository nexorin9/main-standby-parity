/**
 * 模型调用批量并发与限流（task 32）：只对候选差异集调模型。
 *
 * 模型是最贵的一等能力 —— 只对确定性算子判出的候选差异集发起请求，不调全量。
 * 单项失败只降级该项（needs_manual_alignment），不影响同批其他项。
 * 协议替身只在测试层。
 */
import type { DiffItem } from '../align/compare.ts';
import { diffForModel } from '../descriptor/render.ts';
import { ModelGateway, type ModelCallResult } from './gateway.ts';

export interface ModelBatchOptions {
  concurrency: number;
  maxCalls: number;
  itemTimeoutMs?: number;
}

export interface ModelBatchResult {
  /** diff_id → 调用结果（成功或降级）。 */
  results: Map<string, ModelCallResult>;
  stats: { requested: number; succeeded: number; degraded: number; rejected: number };
}

/** 只调候选差异集：入参已经是候选集，这里再按 maxCalls 截断。 */
export async function callModelBatch(
  diffs: DiffItem[],
  gateway: ModelGateway,
  batchRef: string,
  options: ModelBatchOptions,
): Promise<ModelBatchResult> {
  const targets = diffs.slice(0, Math.min(options.maxCalls, diffs.length));
  const results = new Map<string, ModelCallResult>();
  const stats = { requested: targets.length, succeeded: 0, degraded: 0, rejected: 0 };
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < targets.length) {
      const index = cursor;
      cursor += 1;
      const diff = targets[index];
      if (!diff) continue;
      try {
        const prompt = JSON.stringify(diffForModel(diff));
        const result = await gateway.complete(prompt, batchRef, diff.diff_id);
        results.set(diff.diff_id, result);
        if (result.ok) stats.succeeded += 1;
        else if (result.errorCode === 'model_rejected') stats.rejected += 1;
        else stats.degraded += 1;
      } catch {
        // 单项失败只降级该项
        stats.degraded += 1;
      }
    }
  }

  const workerCount = Math.max(1, Math.min(options.concurrency, targets.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { results, stats };
}
