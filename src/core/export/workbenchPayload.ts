/**
 * 界面数据接口（task 12 / 51 / 52）：core 层 DiffItem[] → 渲染层工作台 payload。
 *
 * 渲染进程不 import node: 模块（ExcelJS / node:sqlite），主进程把本 payload 序列化后
 * 注入 window.__MSP_DATA__。这样窗口与 CLI 共用同一套 core 结论，不写两套逻辑。
 * 所有字段脱敏：凭据类 value 已是 sha256 指纹，不出现明文。
 */
import type { DiffItem } from '../align/compare.ts';
import type { Classification } from '../classify/classifier.ts';
import type { SourceStatus } from '../snapshot/sourceStatus.ts';
import type { ReadinessConclusion } from '../run/finalize.ts';
import { mapImpacts, type ImpactRule } from '../impact/impactMap.ts';

export interface WorkbenchRow {
  diffId: string;
  systemCode: string;
  systemName: string;
  itemPath: string;
  mainValue: string;
  standbyValue: string;
  kind: '漏同步' | '故意不同' | '待确认';
  impact: string;
  ruleId: string;
  clause: string;
  mainLine: number;
  standbyLine: number;
  state: 'open' | 'confirmed' | 'submitted' | 'ticketed' | 'closed';
  recheckCount: number;
  mainRaw: string;
  standbyRaw: string;
  /** 回执号（提交后展示）。 */
  receiptNo: string;
  /** 依据来源引用（抽屉用真实 source_ref 而非占位）。 */
  mainSourceRef: string;
  standbySourceRef: string;
}

export interface WorkbenchPayload {
  batch: {
    batchRef: string;
    state: 'done' | 'running' | 'error';
    startedAt: string;
    ruleset: string;
    newDiffCount: number;
    pendingCount: number;
    failedSourceCount: number;
    closedCount: number;
    /** 单一停机原因（R8：界面/导出/审计同源）。 */
    stopReason: string;
  };
  rows: WorkbenchRow[];
  /** 提交预览：已确认可提交项 + 未确认标灰项。 */
  submitPreview: Array<{ diffId: string; itemPath: string; confirmed: boolean; reason: string }>;
  /** 回执展示：批次产生的全部回执。 */
  receipts: Array<{ diffId: string; receiptNo: string }>;
  /** 失败来源清单（托盘气泡与错态同源）。 */
  failedSources: string[];
  conclusion: string;
}

function toKind(kind: DiffItem['diff_kind']): WorkbenchRow['kind'] {
  if (kind === '漏同步' || kind === '故意不同') return kind;
  return '待确认';
}

function toState(state: DiffItem['state']): WorkbenchRow['state'] {
  // rechecked 在界面上并入「待销号」档（ticketed），其余一一对应
  return state === 'rechecked' ? 'ticketed' : state;
}

/** DiffItem[] → 渲染层 payload（唯一转换点）。 */
export function buildWorkbenchPayload(input: {
  diffs: DiffItem[];
  statuses: SourceStatus[];
  conclusion: ReadinessConclusion;
  classifications: Map<string, Classification>;
  ruleSetVersion: string;
  impactRules?: ImpactRule[];
  now?: Date;
}): WorkbenchPayload {
  const { diffs, statuses, conclusion, classifications, ruleSetVersion, impactRules } = input;
  const impacts = new Map(mapImpacts(diffs, impactRules).mapped.map((m) => [m.diff.diff_id, m.impact]));
  const now = input.now ?? new Date();
  const startedAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const rows: WorkbenchRow[] = diffs.map((d) => {
    const impact = impacts.get(d.diff_id);
    return {
      diffId: d.diff_id,
      systemCode: d.system_code,
      systemName: d.item_name || d.system_code,
      itemPath: d.item_path,
      mainValue: d.left_value || '（空）',
      standbyValue: d.right_value || '（空）',
      kind: toKind(classifications.get(d.diff_id) ?? d.diff_kind),
      impact: impact?.domain ?? '未覆盖',
      ruleId: d.rule_id,
      clause: d.basis,
      mainLine: typeof d.left_basis_line === 'number' ? d.left_basis_line : 0,
      standbyLine: typeof d.right_basis_line === 'number' ? d.right_basis_line : 0,
      state: toState(d.state),
      recheckCount: 0,
      mainRaw: `${d.item_path} | ${d.left_value} | ${d.left_version}`,
      standbyRaw: `${d.item_path} | ${d.right_value} | ${d.right_version}`,
      receiptNo: d.receipt_no ?? '',
      mainSourceRef: d.left_source_ref,
      standbySourceRef: d.right_source_ref,
    };
  });

  const submitPreview = diffs.map((d) => {
    const cls = classifications.get(d.diff_id) ?? '待确认';
    const confirmed = cls !== '待确认' && cls !== 'needs_manual_alignment';
    return {
      diffId: d.diff_id, itemPath: d.item_path, confirmed,
      reason: confirmed ? '' : '未人工确认归类，不进入提交 body',
    };
  });

  const receipts = diffs.filter((d) => d.receipt_no).map((d) => ({ diffId: d.diff_id, receiptNo: d.receipt_no! }));
  const failedSources = statuses
    .filter((s) => s.state !== 'ok' && s.state !== 'partial')
    .map((s) => `${s.site}/${s.sourceKind}`);

  const batchState = failedSources.length > 0 ? 'error' as const
    : conclusion.kind === 'pending_confirmation' ? 'running' as const : 'done' as const;

  return {
    batch: {
      batchRef: conclusion.batch_ref, state: batchState,
      startedAt, ruleset: ruleSetVersion,
      newDiffCount: conclusion.newDiffs,
      pendingCount: conclusion.pendingCount,
      failedSourceCount: failedSources.length,
      closedCount: conclusion.unclosedCount === 0 ? rows.length : rows.filter((r) => r.state === 'closed').length,
      stopReason: conclusion.stopReason,
    },
    rows,
    submitPreview,
    receipts,
    failedSources,
    conclusion: conclusion.verdict,
  };
}
