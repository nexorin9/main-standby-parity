/**
 * 来源可观测性与「失败不判差异」硬不变量（task 39）。
 *
 * 取数失败的站点绝不能被判成「差异」（那会凭空造出整改单），
 * 也绝不能被判成「一致」（那会掩盖问题）—— 失败来源的条目一律不参与对拍。
 */

export type SourceState = 'ok' | 'unavailable' | 'unparseable' | 'partial';

export interface SourceStatus {
  site: 'main' | 'standby';
  sourceKind: 'db' | 'file' | 'vendor';
  sourceId: string;
  state: SourceState;
  reason: string;
  observedAt: string;
  /** 失败影响范围（条目数或阶段），ok 时为 undefined。 */
  failureScope?: string;
}

export function okStatus(site: SourceStatus['site'], sourceKind: SourceStatus['sourceKind'], sourceId: string, count: number): SourceStatus {
  return {
    site, sourceKind, sourceId, state: 'ok', reason: '',
    observedAt: new Date().toISOString(), failureScope: `${count} 条`,
  };
}

export function failedStatus(
  site: SourceStatus['site'],
  sourceKind: SourceStatus['sourceKind'],
  sourceId: string,
  state: 'unavailable' | 'unparseable' | 'partial',
  reason: string,
): SourceStatus {
  return { site, sourceKind, sourceId, state, reason, observedAt: new Date().toISOString(), failureScope: '全部条目' };
}

/** 失败来源条目不得参与对拍：返回 true 表示该来源可用。 */
export function isComparable(status: SourceStatus): boolean {
  return status.state === 'ok' || status.state === 'partial';
}

/** 产物头部覆盖度文本。 */
export function coverageHeader(statuses: SourceStatus[]): string {
  const ok = statuses.filter((s) => s.state === 'ok');
  const failed = statuses.filter((s) => !isComparable(s));
  const lines = [
    `本次对拍覆盖度：可用来源 ${ok.length} / ${statuses.length}`,
  ];
  for (const s of statuses) {
    lines.push(`  · ${s.site}/${s.sourceKind}/${s.sourceId} = ${s.state}${s.reason ? `（${s.reason}）` : ''}`);
  }
  if (failed.length > 0) {
    lines.push(`失败来源清单：${failed.map((s) => `${s.site}/${s.sourceKind}`).join('、')}（未参与对拍，不判一致也不判差异）`);
  }
  return lines.join('\n');
}
