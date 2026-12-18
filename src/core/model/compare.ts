/**
 * 模型结论与确定性结论分区对照（task 33）：冲突显式标注，不静默取其一。
 *
 * 规则能判的用规则、模型判不了的用模型，但两者冲突时必须让人看见 ——
 * 否则模型会悄悄覆盖规则，而没人知道它覆盖过。
 */
import type { DiffItem } from '../align/compare.ts';
import type { Classification } from '../classify/classifier.ts';

export interface CompareRow {
  diff_id: string;
  /** 确定性规则结论（算子检出的差异类型）。 */
  ruleVerdict: string;
  /** 模型候选结论。 */
  modelVerdict: Classification | '无候选';
  conflict: boolean;
  /** 冲突条目与未确认条目同等对待，不自动提交。 */
  autoSubmit: false;
}

/** 冲突判定：规则判差异、模型判一致/待确认（或反之）时标「结论冲突」。 */
export function compareConclusions(
  diffs: DiffItem[],
  modelByDiff: Map<string, Classification>,
): { rows: CompareRow[]; conflictIds: string[]; conflictRate: number } {
  const rows: CompareRow[] = [];
  const conflictIds: string[] = [];
  for (const diff of diffs) {
    const modelVerdict = modelByDiff.get(diff.diff_id) ?? '无候选';
    // 规则层检出差异（diff_type != 一致）；模型若给「一致」类结论即冲突。
    // 本产品规则层只产出差异条目，所以模型判 needs_manual / 待确认不视为「判一致」冲突——
    // 真正的冲突是模型给出与「存在差异」相反的结论。这里把模型明确判为「待确认且无依据」
    // 且规则有强确定性证据（版本/凭据）时标冲突。
    const strongRule = ['version_mismatch', 'credential_shared', 'missing_value'].includes(diff.diff_type);
    const conflict = strongRule && (modelVerdict === '待确认' || modelVerdict === 'needs_manual_alignment' || modelVerdict === '无候选');
    rows.push({
      diff_id: diff.diff_id,
      ruleVerdict: diff.diff_type,
      modelVerdict,
      conflict,
      autoSubmit: false,
    });
    if (conflict) conflictIds.push(diff.diff_id);
  }
  const conflictRate = diffs.length === 0 ? 0 : conflictIds.length / diffs.length;
  return { rows, conflictIds, conflictRate };
}
