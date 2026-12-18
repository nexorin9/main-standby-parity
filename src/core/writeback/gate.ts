/**
 * 写回前闸门（task 46）：未确认条目不得进入提交 body。
 *
 * 这是本产品唯一一次真正改变外部业务状态的地方 —— 闸门失守就会把没确认的
 * 差异变成科室要办的整改单。提交前逐条校验，结果写审计链。
 */
import type { DiffItem } from '../align/compare.ts';
import type { Classification } from '../classify/classifier.ts';
import { isConfirmed } from '../classify/manualOverride.ts';

export interface GateCheck {
  diff_id: string;
  ok: boolean;
  reasons: string[];
}

export interface GateResult {
  passed: DiffItem[];
  blocked: GateCheck[];
  bodyDiffIds: string[];
}

/** 提交前逐条校验：已人工确认 / 有依据行 / 有归类 / 未复拍销号。 */
export function preSubmitGate(
  diffs: DiffItem[],
  classifications: Map<string, Classification>,
): GateResult {
  const passed: DiffItem[] = [];
  const blocked: GateCheck[] = [];
  for (const diff of diffs) {
    const reasons: string[] = [];
    const cls = classifications.get(diff.diff_id);
    if (!cls || !isConfirmed(cls)) reasons.push('未人工确认归类');
    if (!diff.basis || diff.basis.trim() === '') reasons.push('缺依据行');
    if (diff.state === 'closed') reasons.push('已复拍销号');
    if (reasons.length === 0) passed.push(diff);
    else blocked.push({ diff_id: diff.diff_id, ok: false, reasons });
  }
  return { passed, blocked, bodyDiffIds: passed.map((d) => d.diff_id) };
}
