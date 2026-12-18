/**
 * 差异算子编排（task 22）：注册表 + 优先级短路 + 统一 DiffItem 输出。
 *
 * 多个确定性算子按固定优先级编排并短路，产出统一 DiffItem ——
 * 不允许每个算子各写一套输出格式，否则清单、导出与写回三处会对不上。
 * 单个算子抛错只标该算子失败并记错误码，不影响其余算子出结果。
 */
import type { ConfigDescriptor } from '../snapshot/types.ts';
import { alignByKey, type AlignedPair } from './keyMatch.ts';
import {
  type DiffItem, type DiffType, makeDiffId,
} from './compare.ts';
import { ruleById } from './rules.ts';

export interface OperatorContext {
  pair: AlignedPair;
  batchRef: string;
}

export interface OperatorResult {
  diffType: DiffType;
  ruleId: string;
  extra?: string;
}

export interface Operator {
  id: string;
  /** 适用形态。 */
  appliesTo: ConfigDescriptor['kind'][];
  priority: number;
  run(ctx: OperatorContext): OperatorResult | null;
}

/** 算子注册表（版本类优先级高于值类）。 */
export const OPERATORS: Operator[] = [
  { id: 'presence', appliesTo: ['scalar', 'numeric', 'list', 'credential', 'unknown'], priority: 10,
    run: ({ pair }) => {
      if (!pair.left) return { diffType: 'missing_on_main', ruleId: 'R0-MISSING' };
      if (!pair.right) return { diffType: 'missing_on_standby', ruleId: 'R0-MISSING' };
      return null;
    } },
  { id: 'version', appliesTo: ['scalar', 'numeric', 'list', 'credential', 'unknown'], priority: 20,
    run: ({ pair }) => {
      if (pair.left && pair.right && pair.left.version !== pair.right.version) {
        return { diffType: 'version_mismatch', ruleId: 'R0-VERSION',
          extra: pair.left.value !== pair.right.value ? '取值同时不一致' : undefined };
      }
      return null;
    } },
  { id: 'integrity', appliesTo: ['scalar', 'numeric', 'list', 'credential', 'unknown'], priority: 30,
    run: ({ pair }) => {
      if (pair.left && pair.right && (pair.left.value === '' || pair.right.value === '')) {
        return { diffType: 'missing_value', ruleId: 'R0-EMPTY',
          extra: pair.left.value === '' ? '主站取值为空' : '灾备站取值为空' };
      }
      return null;
    } },
  { id: 'credential', appliesTo: ['credential'], priority: 35,
    run: ({ pair }) => {
      if (pair.left && pair.right && pair.left.kind === 'credential' && pair.left.value === pair.right.value) {
        return { diffType: 'credential_shared', ruleId: 'R0-CREDENTIAL', extra: '两侧凭据指纹相同' };
      }
      return null;
    } },
  { id: 'value', appliesTo: ['scalar', 'numeric', 'list', 'credential', 'unknown'], priority: 40,
    run: ({ pair }) => {
      if (pair.left && pair.right && pair.left.value !== pair.right.value) {
        return { diffType: 'value_mismatch', ruleId: 'R0-VALUE' };
      }
      return null;
    } },
];

export interface OperatorRunSummary {
  diffs: DiffItem[];
  /** 每个 pair 命中的算子（被短路的算子名附在 diff 上便于排查）。 */
  shortCircuited: Record<string, string[]>;
  /** 算子级错误（单算子失败不影响其余）。 */
  errors: Array<{ pairKey: string; operatorId: string; code: string }>;
}

function buildDiff(pair: AlignedPair, result: OperatorResult, batchRef: string, shortList: string[]): DiffItem {
  const left = pair.left;
  const right = pair.right;
  const anchor = left ?? right;
  const rule = ruleById(result.ruleId);
  const leftLine = left ? `主站L${left.basis_line}` : '主站无此行';
  const rightLine = right ? `灾备站L${right.basis_line}` : '灾备站无此行';
  const noteParts = [left?.change_note, right?.change_note].filter((n): n is string => Boolean(n));
  const note = noteParts[0] ?? '';
  return {
    diff_id: makeDiffId(pair.key, result.diffType),
    batch_ref: batchRef,
    site_pair: 'main↔standby',
    align_key: pair.key,
    system_code: anchor?.system_code ?? '',
    item_path: anchor?.item_path ?? '',
    item_name: anchor?.item_name ?? '',
    diff_type: result.diffType,
    diff_kind: '待确认',
    left_value: left?.value ?? '',
    right_value: right?.value ?? '',
    left_version: left?.version ?? '',
    right_version: right?.version ?? '',
    left_source_ref: left?.source_ref ?? '',
    right_source_ref: right?.source_ref ?? '',
    left_basis_line: left?.basis_line ?? '',
    right_basis_line: right?.basis_line ?? '',
    rule_id: rule.rule_id,
    basis: `${rule.rule_id}｜${rule.title}｜依据行 ${leftLine} / ${rightLine}${result.extra ? `；${result.extra}` : ''}${shortList.length ? `；短路算子 ${shortList.join('>')}` : ''}`,
    change_note: note,
    state: 'open',
  };
}

/** 编排：按优先级短路，同一对键只产出一条差异；算子异常隔离。 */
export function runOperators(
  left: ConfigDescriptor[],
  right: ConfigDescriptor[],
  batchRef: string,
): OperatorRunSummary {
  const { pairs, ambiguous } = alignByKey(left, right);
  const diffs: DiffItem[] = [];
  const shortCircuited: Record<string, string[]> = {};
  const errors: OperatorRunSummary['errors'] = [];
  const sortedOps = [...OPERATORS].sort((a, b) => a.priority - b.priority);

  for (const pair of pairs) {
    const kinds = [pair.left?.kind, pair.right?.kind].filter((k): k is ConfigDescriptor['kind'] => Boolean(k));
    const shortList: string[] = [];
    let hit: OperatorResult | null = null;
    let hitIndex = -1;
    for (let opIndex = 0; opIndex < sortedOps.length; opIndex += 1) {
      const op = sortedOps[opIndex];
      if (!op) continue;
      if (!op.appliesTo.some((k) => kinds.includes(k))) {
        shortList.push(`${op.id}(不适用)`);
        continue;
      }
      try {
        const result = op.run({ pair, batchRef });
        if (result) { hit = result; hitIndex = opIndex; break; }
        shortList.push(`${op.id}(未命中)`);
      } catch (error) {
        errors.push({ pairKey: pair.key, operatorId: op.id, code: `E_OP_${op.id.toUpperCase()}` });
        shortList.push(`${op.id}(异常:${error instanceof Error ? error.message : '?'})`);
      }
    }
    // 命中之后优先级更低的算子被短路：显式记名，便于排查为何只出这一条
    if (hit) {
      for (let i = hitIndex + 1; i < sortedOps.length; i += 1) {
        const skipped = sortedOps[i];
        if (skipped) shortList.push(`${skipped.id}(短路)`);
      }
    }
    shortCircuited[pair.key] = shortList;
    if (hit) diffs.push(buildDiff(pair, hit, batchRef, shortList.filter((s) => s.includes('未命中'))));
  }

  for (const pair of ambiguous) {
    diffs.push({
      diff_id: makeDiffId(pair.key, 'ambiguous_key'),
      batch_ref: batchRef, site_pair: 'main↔standby', align_key: pair.key,
      system_code: pair.left?.system_code ?? '', item_path: pair.left?.item_path ?? '', item_name: '',
      diff_type: 'ambiguous_key', diff_kind: '待确认',
      left_value: pair.left?.value ?? '', right_value: pair.right?.value ?? '',
      left_version: '', right_version: '', left_source_ref: '', right_source_ref: '',
      left_basis_line: '', right_basis_line: '', rule_id: 'R0-MISSING',
      basis: '同键多候选，拒绝自动配对转人工重锚', change_note: '', state: 'open',
    });
  }

  return { diffs: diffs.sort((a, b) => a.align_key.localeCompare(b.align_key)), shortCircuited, errors };
}
