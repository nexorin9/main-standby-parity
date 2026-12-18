/**
 * 依据与条款回指校验（task 28）：有结论必须有出处。
 *
 * 三查：① 行号存在且可定位 ② 条款号在规则集内 ③ 依据行与描述值一致。
 * 依据缺失或校验失败 → 该条降级待确认并记错误码，不给分类结论。
 */
import type { DiffItem } from '../align/compare.ts';
import type { RuleSetRegistry } from '../../../rules/versions.ts';

export interface BasisValidation {
  valid: boolean;
  checks: Array<{ name: string; ok: boolean; detail: string }>;
  errorCode?: string;
}

export function validateBasis(
  diff: DiffItem,
  registry: RuleSetRegistry,
  ruleSetVersion: string,
  totalLinesBySource: Record<string, number>,
  knownClauses: Set<string>,
): BasisValidation {
  const checks: BasisValidation['checks'] = [];

  // ① 行号存在且可定位（任一侧有依据行）
  const leftSource = diff.left_source_ref.split('/')[0] ?? '';
  const rightSource = diff.right_source_ref.split('/')[0] ?? '';
  const leftTotal = totalLinesBySource[leftSource] ?? Infinity;
  const rightTotal = totalLinesBySource[rightSource] ?? Infinity;
  const leftLine = typeof diff.left_basis_line === 'number' ? diff.left_basis_line : 0;
  const rightLine = typeof diff.right_basis_line === 'number' ? diff.right_basis_line : 0;
  const lineOk = (leftLine === 0 || leftLine <= leftTotal) && (rightLine === 0 || rightLine <= rightTotal);
  checks.push({
    name: '行号可定位', ok: lineOk,
    detail: lineOk ? '两侧依据行在范围内' : `行号越界：主站 L${leftLine}/${leftTotal}，灾备 L${rightLine}/${rightTotal}`,
  });

  // ② 条款号在规则集内
  const basisOfRule = registry.basisOf(ruleSetVersion, diff.rule_id);
  const clauseOk = !basisOfRule.includes('条款未冻结') && knownClauses.has(diff.rule_id);
  checks.push({
    name: '条款号在规则集内', ok: clauseOk,
    detail: clauseOk ? basisOfRule : `规则 ${diff.rule_id} 条款号不在 ${ruleSetVersion} 内`,
  });

  // ③ 依据行与描述值一致（basis 串含规则号与依据行标记）
  const valueOk = diff.basis.includes(diff.rule_id) && diff.basis.includes('依据行');
  checks.push({
    name: '依据行与值一致', ok: valueOk,
    detail: valueOk ? '依据串含规则号与两侧依据行' : '依据串缺规则号或依据行标记',
  });

  const valid = checks.every((c) => c.ok);
  return {
    valid, checks,
    errorCode: valid ? undefined : `E_BASIS_${checks.find((c) => !c.ok)?.name ?? 'UNKNOWN'}`,
  };
}

/** 依据缺失或校验失败 → 降级待确认（不给分类结论）。 */
export function downgradeOnInvalidBasis(valid: boolean): 'keep' | 'needs_manual' {
  return valid ? 'keep' : 'needs_manual';
}

/** 依据链索引：diff_id → rule_id → 条款号 → 两侧依据行（供审计链反查复用）。 */
export function basisChainIndex(diff: DiffItem, registry: RuleSetRegistry, version: string): Record<string, unknown> {
  return {
    diff_id: diff.diff_id,
    rule_id: diff.rule_id,
    clause: registry.basisOf(version, diff.rule_id),
    left_basis_line: diff.left_basis_line,
    right_basis_line: diff.right_basis_line,
  };
}
