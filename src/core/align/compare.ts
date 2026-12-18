/**
 * 确定性对拍算子：同一对齐键上跑一遍固定优先级的算子，短路后只产出一条差异。
 *
 * 算子顺序：单侧缺失 → 版本不一致 → 取值为空 → 取值不一致。
 * 每个算子产出的结论都必须带 rule_id 与两侧依据行 —— 有结论没出处的条目
 * 进了整改单会被科室退回来。
 */
import { createHash } from 'node:crypto';
import type { ConfigDescriptor } from '../snapshot/types.ts';
import { alignByKey, type AlignedPair } from './keyMatch.ts';
import { ruleById } from './rules.ts';

export type DiffType =
  | 'missing_on_standby'
  | 'missing_on_main'
  | 'version_mismatch'
  | 'missing_value'
  | 'credential_shared'
  | 'value_mismatch'
  | 'ambiguous_key';

export interface DiffItem {
  /** 差异号：只由对齐键与差异类型决定，与批次号无关，便于跨批次复拍对照。 */
  diff_id: string;
  batch_ref: string;
  site_pair: string;
  align_key: string;
  system_code: string;
  item_path: string;
  item_name: string;
  diff_type: DiffType;
  /**
   * 三分类（漏同步 / 故意不同 / 待确认）。
   * 本档只做确定性差异检出，分类归人 —— 全部落「待确认」，
   * 绝不因为程序看见了差异就替人定性。
   */
  diff_kind: '漏同步' | '故意不同' | '待确认' | 'needs_manual_alignment';
  left_value: string;
  right_value: string;
  left_version: string;
  right_version: string;
  left_source_ref: string;
  right_source_ref: string;
  left_basis_line: number | '';
  right_basis_line: number | '';
  rule_id: string;
  /** 判定依据文本：规则号 + 标题 + 两侧依据行。 */
  basis: string;
  /** 变更说明（备注列）：人工归类时的显式依据来源。 */
  change_note: string;
  /** 差异条目状态：open → confirmed → submitted → ticketed → rechecked → closed。 */
  state: 'open' | 'confirmed' | 'submitted' | 'ticketed' | 'rechecked' | 'closed';
  /** 回执号（提交后回填，唯一销号凭据）。 */
  receipt_no?: string;
}

export function makeDiffId(alignKey: string, diffType: DiffType): string {
  const digest = createHash('sha256')
    .update(`${alignKey}|${diffType}`, 'utf8')
    .digest('hex')
    .slice(0, 12);
  return `D-${digest}`;
}

function basisText(
  ruleId: string,
  left: ConfigDescriptor | undefined,
  right: ConfigDescriptor | undefined,
  extra?: string,
): string {
  const rule = ruleById(ruleId);
  const leftLine = left ? `主站L${left.basis_line}` : '主站无此行';
  const rightLine = right ? `灾备站L${right.basis_line}` : '灾备站无此行';
  const tail = extra ? `；${extra}` : '';
  return `${rule.rule_id}｜${rule.title}｜依据行 ${leftLine} / ${rightLine}${tail}`;
}

function buildItem(
  pair: AlignedPair,
  diffType: DiffType,
  ruleId: string,
  batchRef: string,
  extra?: string,
): DiffItem {
  const left = pair.left;
  const right = pair.right;
  const anchor = left ?? right;
  const noteParts = [left?.change_note, right?.change_note].filter(
    (note): note is string => Boolean(note),
  );
  const firstNote = noteParts[0] ?? '';
  const secondNote = noteParts[1] ?? '';
  const note =
    noteParts.length === 2 && firstNote === secondNote
      ? firstNote
      : noteParts.join(' / ');
  return {
    diff_id: makeDiffId(pair.key, diffType),
    batch_ref: batchRef,
    site_pair: 'main↔standby',
    align_key: pair.key,
    system_code: anchor?.system_code ?? '',
    item_path: anchor?.item_path ?? '',
    item_name: anchor?.item_name ?? '',
    diff_type: diffType,
    diff_kind: '待确认',
    left_value: left?.value ?? '',
    right_value: right?.value ?? '',
    left_version: left?.version ?? '',
    right_version: right?.version ?? '',
    left_source_ref: left?.source_ref ?? '',
    right_source_ref: right?.source_ref ?? '',
    left_basis_line: left?.basis_line ?? '',
    right_basis_line: right?.basis_line ?? '',
    rule_id: ruleId,
    basis: basisText(ruleId, left, right, extra),
    change_note: note,
    state: 'open',
  };
}

/** 两侧描述 → 差异条目列表（按对齐键排序，结果与跑批顺序无关）。 */
export function compareSites(
  left: ConfigDescriptor[],
  right: ConfigDescriptor[],
  batchRef: string,
): DiffItem[] {
  const { pairs, ambiguous } = alignByKey(left, right);
  const diffs: DiffItem[] = [];

  for (const pair of pairs) {
    const l = pair.left;
    const r = pair.right;
    if (!l || !r) {
      diffs.push(
        buildItem(pair, l ? 'missing_on_standby' : 'missing_on_main', 'R0-MISSING', batchRef),
      );
      continue;
    }
    if (l.version !== r.version) {
      const valueAlsoDiffers = l.value !== r.value;
      diffs.push(
        buildItem(
          pair,
          'version_mismatch',
          'R0-VERSION',
          batchRef,
          valueAlsoDiffers ? '取值同时不一致' : undefined,
        ),
      );
      continue;
    }
    if (l.value === '' || r.value === '') {
      diffs.push(
        buildItem(
          pair,
          'missing_value',
          'R0-EMPTY',
          batchRef,
          l.value === '' ? '主站取值为空' : '灾备站取值为空',
        ),
      );
      continue;
    }
    if (l.kind === 'credential' || r.kind === 'credential') {
      // 凭据类：两侧服务账号应当各自独立，口令不随配置迁移。
      // 指纹**相同**才是问题（凭据被整份搬过去了）；指纹不同是正常形态，不报差异。
      if (l.value === r.value) {
        diffs.push(
          buildItem(
            pair,
            'credential_shared',
            'R0-CREDENTIAL',
            batchRef,
            '两侧凭据指纹相同，凭据疑似随配置一同迁移',
          ),
        );
      }
      continue;
    }
    if (l.value !== r.value) {
      diffs.push(buildItem(pair, 'value_mismatch', 'R0-VALUE', batchRef));
    }
  }

  for (const pair of ambiguous) {
    diffs.push(
      buildItem(
        pair,
        'ambiguous_key',
        'R0-MISSING',
        batchRef,
        '同一对齐键在站点内出现多候选，已拒绝自动配对，转人工重锚',
      ),
    );
  }

  return diffs.sort((a, b) => a.align_key.localeCompare(b.align_key));
}
