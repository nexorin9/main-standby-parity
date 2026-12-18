/**
 * 批次编排（task 40）：adapter → 描述 → 对拍 → 归类 串成批次，逐项记录轨迹。
 * 逐项失败只标该项，不中断整批。
 */
import { compareSites, type DiffItem } from '../align/compare.ts';
import type { ConfigDescriptor } from '../snapshot/types.ts';
import { createRun, startItem, stepItem, finishItem, trajectorySummary, type RunContext } from './trajectory.ts';

export interface OrchestrateInput {
  batchRef: string;
  mainItems: ConfigDescriptor[];
  standbyItems: ConfigDescriptor[];
}

export interface OrchestrateResult {
  diffs: DiffItem[];
  ctx: RunContext;
  summary: ReturnType<typeof trajectorySummary>;
}

/** 主路径编排：对拍拆成逐项轨迹（每个对齐键一项）。 */
export function orchestrate(input: OrchestrateInput): OrchestrateResult {
  const diffs = compareSites(input.mainItems, input.standbyItems, input.batchRef);
  const itemIds = [...new Set(diffs.map((d) => d.align_key))].sort();
  const ctx = createRun(itemIds);
  ctx.batchRef = input.batchRef;

  for (const diff of diffs) {
    const id = diff.align_key;
    const started = Date.now();
    try {
      startItem(ctx, id);
      stepItem(ctx, id, 'describe');
      stepItem(ctx, id, `detect:${diff.diff_type}`);
      stepItem(ctx, id, `basis:${diff.rule_id}`);
      finishItem(ctx, id, true, '', Date.now() - started);
    } catch (error) {
      finishItem(ctx, id, false, error instanceof Error ? error.message : 'E_ORCHESTRATE', Date.now() - started);
    }
  }
  return { diffs, ctx, summary: trajectorySummary(ctx) };
}
