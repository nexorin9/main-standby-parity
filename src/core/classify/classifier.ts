/**
 * 三分类归类（task 9 / 27）：漏同步 / 故意不同 / 待确认。
 *
 * 判定顺序：拒判检查 → 确定性证据 → 模型候选 → 待确认。
 * 拒判优先是本产品最关键的不变量之一：模型不可达 / schema 失败 →
 * needs_manual_alignment，既不判一致也不判差异、不写回工单、不推进整改状态。
 * 「故意不同」必须有显式依据（变更说明/备注/书面说明），无依据不得判。
 */
import type { DiffItem } from '../align/compare.ts';
import type { ModelResponse } from '../model/schema.ts';

export type Classification = '漏同步' | '故意不同' | '待确认' | 'needs_manual_alignment';

export interface ClassifyInput {
  diff: DiffItem;
  /** 模型调用是否成功（false → 拒判优先）。 */
  modelOk: boolean;
  modelResponse?: ModelResponse;
}

export interface ClassifyResult {
  classification: Classification;
  /** 依据候选：终判归人，这里只给理由。 */
  reason: string;
  /** 是否来自模型候选（人工确认前不是终判）。 */
  fromModel: boolean;
  needsManual: boolean;
}

/**
 * 判定顺序固定：拒判 → 确定性证据 → 模型候选 → 待确认。
 * 三条硬约束：
 *  ① modelOk=false → needs_manual_alignment（不判一致也不判差异）；
 *  ② 「故意不同」必须有 change_note 显式依据；
 *  ③ 模型输出只是候选，不自动落终判（终判归人）。
 */
export function classify(input: ClassifyInput): ClassifyResult {
  const { diff, modelOk, modelResponse } = input;

  // ① 拒判优先
  if (!modelOk) {
    return {
      classification: 'needs_manual_alignment',
      reason: '模型不可达或 schema 校验失败，既不判一致也不判差异；转人工对齐',
      fromModel: false, needsManual: true,
    };
  }

  // ② 确定性证据：「故意不同」须有显式变更说明
  if (diff.change_note && diff.change_note.trim() !== '') {
    return {
      classification: '故意不同',
      reason: `变更说明显式依据：${diff.change_note}（模型候选仅参考，终判归人）`,
      fromModel: false, needsManual: false,
    };
  }

  // ③ 模型候选
  const candidate = modelResponse?.classification.find((c) => c.diff_id === diff.diff_id);
  if (candidate) {
    // 「故意不同」即使模型给了，也必须有显式依据才可判（二次闸门）
    if (candidate.kind === '故意不同') {
      return {
        classification: '待确认',
        reason: '模型判故意不同但无显式变更说明依据，降级待确认',
        fromModel: true, needsManual: true,
      };
    }
    return {
      classification: candidate.kind,
      reason: `模型候选：${candidate.reason}（终判归人）`,
      fromModel: true, needsManual: candidate.kind === '待确认',
    };
  }

  // ④ 无候选 → 待确认
  return {
    classification: '待确认',
    reason: '无确定性依据且模型未给候选，转人工确认',
    fromModel: false, needsManual: true,
  };
}

/** 批量分类：单条失败只降级该条，不影响同批其他项。 */
export function classifyAll(
  diffs: DiffItem[],
  modelOkByDiff: Map<string, boolean>,
  modelResponse?: ModelResponse,
): Map<string, ClassifyResult> {
  const results = new Map<string, ClassifyResult>();
  for (const diff of diffs) {
    try {
      results.set(diff.diff_id, classify({
        diff, modelOk: modelOkByDiff.get(diff.diff_id) ?? false, modelResponse,
      }));
    } catch {
      results.set(diff.diff_id, {
        classification: 'needs_manual_alignment', reason: '归类算子异常，转人工', fromModel: false, needsManual: true,
      });
    }
  }
  return results;
}
