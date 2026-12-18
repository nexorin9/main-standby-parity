/**
 * 批次收口与切换演练就绪度结论单（task 42）。
 *
 * 收口三种：全部差异已处理 / 仍有未确认项 / 存在失败来源。
 * 结论必须带批次号与规则集版本；有失败来源时不得写「就绪」。
 */
import type { DiffItem } from '../align/compare.ts';
import type { SourceStatus } from '../snapshot/sourceStatus.ts';
import { resolveStopReason, type BatchState } from './batch.ts';

export type FinalizeKind = 'all_handled' | 'pending_confirmation' | 'failed_sources';

export interface ReadinessConclusion {
  kind: FinalizeKind;
  verdict: string;
  batch_ref: string;
  rule_set_version: string;
  newDiffs: number;
  pendingCount: number;
  unclosedCount: number;
  failedSources: string[];
  stopReason: string;
}

export function finalize(
  diffs: DiffItem[],
  statuses: SourceStatus[],
  batchRef: string,
  ruleSetVersion: string,
  batchState: BatchState,
): ReadinessConclusion {
  const failedSources = statuses.filter((s) => !(s.state === 'ok' || s.state === 'partial'));
  const pendingCount = diffs.filter((d) => d.state === 'open' || d.diff_kind === '待确认').length;
  const unclosedCount = diffs.filter((d) => d.state !== 'closed').length;

  let kind: FinalizeKind;
  let verdict: string;
  if (failedSources.length > 0) {
    kind = 'failed_sources';
    verdict = `存在未覆盖来源：${failedSources.map((s) => `${s.site}/${s.sourceKind}`).join('、')}，不得判就绪`;
  } else if (pendingCount > 0) {
    kind = 'pending_confirmation';
    verdict = `仍有 ${pendingCount} 条未确认差异，需人工归类后再评审切换`;
  } else {
    kind = 'all_handled';
    verdict = unclosedCount === 0
      ? `全部差异已处理并销号，可进入切换演练评审`
      : `差异已归类但仍有 ${unclosedCount} 条未销号，待回执推进`;
  }

  return {
    kind, verdict, batch_ref: batchRef, rule_set_version: ruleSetVersion,
    newDiffs: diffs.length, pendingCount, unclosedCount,
    failedSources: failedSources.map((s) => `${s.site}/${s.sourceKind}`),
    stopReason: resolveStopReason(batchState),
  };
}

/** 就绪度结论单纯文本（可直接贴进评审材料）。 */
export function conclusionToText(c: ReadinessConclusion): string {
  return [
    `切换演练就绪度结论`,
    `批次号        ${c.batch_ref}`,
    `规则集版本    ${c.rule_set_version}`,
    `结论          ${c.verdict}`,
    `新增差异      ${c.newDiffs} 条`,
    `未确认        ${c.pendingCount} 条`,
    `未销号        ${c.unclosedCount} 条`,
    `停机原因      ${c.stopReason}`,
    ...(c.failedSources.length ? [`失败来源      ${c.failedSources.join('、')}`] : []),
  ].join('\n');
}
