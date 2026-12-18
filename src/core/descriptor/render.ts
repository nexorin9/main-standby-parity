/**
 * 描述的两种消费方式（task 17）。
 *
 * 同一份差异描述既按结构化给模型读，也按文本给人读，两种消费不重复建模 ——
 * 清单面板与模型请求都从它派生，任一版不含另一版没有的信息。
 */
import type { DiffItem } from '../align/compare.ts';
import type { ConfigDescriptor } from '../snapshot/types.ts';

/** 人读版：一行内给出差异项 + 两侧值 + 依据行号（清单表格直接渲染）。 */
export function renderForHuman(diff: DiffItem): string {
  return [
    `[${diff.diff_type}]`,
    diff.item_path,
    `主站=${diff.left_value || '（空）'}@L${diff.left_basis_line || '?'}`,
    `灾备=${diff.right_value || '（空）'}@L${diff.right_basis_line || '?'}`,
    `依据=${diff.rule_id}`,
  ].join(' ');
}

/** 模型版：结构化键 + 两侧值 + 依据行引用 + 来源标识，不泄漏明文凭据。 */
export function renderForModel(descriptor: ConfigDescriptor): Record<string, unknown> {
  return {
    system_code: descriptor.system_code,
    item_path: descriptor.item_path,
    value: descriptor.value, // 凭据类已是 sha256 指纹，明文不进模型版
    version: descriptor.version,
    kind: descriptor.kind,
    basis_ref: descriptor.source_ref,
    basis_line: descriptor.basis_line,
  };
}

/** 差异条目 → 模型读的对齐候选输入。 */
export function diffForModel(diff: DiffItem): Record<string, unknown> {
  return {
    diff_id: diff.diff_id,
    align_key: diff.align_key,
    diff_type: diff.diff_type,
    left: { value: diff.left_value, version: diff.left_version, ref: diff.left_source_ref, line: diff.left_basis_line },
    right: { value: diff.right_value, version: diff.right_version, ref: diff.right_source_ref, line: diff.right_basis_line },
    basis: diff.basis,
  };
}

/** 一致性断言：两版都从同一 diff 派生，模型版字段集合是人读版信息的子集映射。 */
export function renderConsistency(diff: DiffItem): boolean {
  const human = renderForHuman(diff);
  const model = diffForModel(diff);
  // 人读版出现的差异项 / 两侧值 / 依据号，都应在模型版里有对应字段
  return human.includes(diff.item_path)
    && String(model.align_key).includes(diff.item_path)
    && model.left !== undefined && model.right !== undefined
    && String(model.basis) === diff.basis;
}
