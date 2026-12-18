/**
 * 影响面聚合视图与同谓词导出（task 31）：清单与写回 body 必须逐条相等。
 *
 * 影响面清单是切换演练评审要看的口径，但它与写回 body 若不是同一谓词，
 * 就会出现「清单 12 条、提交 9 条」的说不清。这里把谓词收敛到一个函数：
 * eligibleForSubmission —— 已确认 + 未销号 + 有依据，清单与 body 都用它。
 */
import type { DiffItem } from '../align/compare.ts';
import type { Classification } from '../classify/classifier.ts';
import { isConfirmed } from '../classify/manualOverride.ts';
import { mapImpacts, type ImpactRule } from './impactMap.ts';

export interface AggregatedRow {
  key: string;
  domain: string;
  interface: string;
  owner: string;
  total: number;
  open: number;
}

/** 提交谓词（唯一事实源）：已人工确认 + 未销号 + 有依据行。 */
export function eligibleForSubmission(
  diff: DiffItem,
  classification: Classification,
): boolean {
  return isConfirmed(classification)
    && diff.state !== 'closed'
    && diff.basis.trim() !== '';
}

/** 同谓词自检 R7：清单条数 == body 条数且集合相等，不等即拒绝提交并报错码。 */
export function samePredicateCheck(
  listDiffs: DiffItem[],
  bodyDiffIds: string[],
  classifications: Map<string, Classification>,
): { ok: boolean; errorCode?: string; detail: string } {
  const expected = listDiffs.filter((d) => eligibleForSubmission(d, classifications.get(d.diff_id) ?? '待确认'));
  const expectedIds = new Set(expected.map((d) => d.diff_id));
  const bodyIds = new Set(bodyDiffIds);
  const listEqBody = expectedIds.size === bodyIds.size && [...expectedIds].every((id) => bodyIds.has(id));
  if (!listEqBody) {
    return {
      ok: false, errorCode: 'E_R7_PREDICATE_MISMATCH',
      detail: `清单可提交 ${expectedIds.size} 条，body ${bodyIds.size} 条；差集 ${[...expectedIds].filter((id) => !bodyIds.has(id)).join('、') || '无'}`,
    };
  }
  return { ok: true, detail: `清单与 body 逐条相等（${expectedIds.size} 条）` };
}

/** 按业务域 / 接口 / 责任系统聚合差异条目。 */
export function aggregateImpacts(
  diffs: DiffItem[],
  rules?: ImpactRule[],
): { rows: AggregatedRow[]; uncovered: DiffItem[]; coverageRate: number } {
  const { mapped, uncovered, coverageRate } = mapImpacts(diffs, rules);
  const buckets = new Map<string, AggregatedRow>();
  for (const { impact } of mapped) {
    const key = `${impact.domain}|${impact.interface}|${impact.owner}`;
    const row = buckets.get(key) ?? { key, domain: impact.domain, interface: impact.interface, owner: impact.owner, total: 0, open: 0 };
    row.total += 1;
    buckets.set(key, row);
  }
  for (const diff of diffs) {
    if (diff.state === 'open') {
      const hit = mapped.find((m) => m.diff.diff_id === diff.diff_id);
      if (hit) {
        const key = `${hit.impact.domain}|${hit.impact.interface}|${hit.impact.owner}`;
        const row = buckets.get(key);
        if (row) row.open += 1;
      }
    }
  }
  return { rows: [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)), uncovered, coverageRate };
}
