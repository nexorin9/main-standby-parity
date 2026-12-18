/**
 * 人工改判闭环与留痕（task 29）：改判要能写回台账并被下批复用。
 *
 * 改判必须留痕、可撤销、可复用；改判理由必填；未确认条目不得进入提交 body
 * （与写回闸门共用同一判定函数 isConfirmed）。
 */
import type { Classification } from './classifier.ts';

export interface OverrideRecord {
  diff_id: string;
  from: Classification;
  to: Classification;
  reason_type: string;
  reason_detail: string;
  operator: string;
  at: string;
  revoked: boolean;
}

export interface OverrideLedgerOptions {
  load?: () => OverrideRecord[];
  save?: (records: OverrideRecord[]) => void;
}

export class ManualOverrideLedger {
  private records: OverrideRecord[] = [];
  private options: OverrideLedgerOptions;

  constructor(options: OverrideLedgerOptions = {}) {
    this.options = options;
    this.records = options.load?.() ?? [];
  }

  /** 人工改判：理由必填（类型 + 可选补充），同一事务写差异台账/对齐台账/审计链（由调用方编排）。 */
  override(
    diffId: string, from: Classification, to: Classification,
    reasonType: string, reasonDetail: string, operator: string,
  ): OverrideRecord {
    if (!reasonType.trim()) throw new Error('改判理由类型必填');
    const record: OverrideRecord = {
      diff_id: diffId, from, to, reason_type: reasonType, reason_detail: reasonDetail,
      operator, at: new Date().toISOString(), revoked: false,
    };
    this.records.push(record);
    this.persist();
    return record;
  }

  /** 撤销改判：回退到上一分类且留痕，链上两条都可反查。 */
  revoke(diffId: string, operator: string): OverrideRecord {
    const previous = [...this.records].reverse().find((r) => r.diff_id === diffId && !r.revoked);
    if (!previous) throw new Error(`无可撤销的改判：${diffId}`);
    previous.revoked = true;
    this.records.push({
      diff_id: diffId, from: previous.to, to: previous.from,
      reason_type: '撤销改判', reason_detail: `撤销 ${operator} 的改判`, operator,
      at: new Date().toISOString(), revoked: false,
    });
    this.persist();
    return this.records[this.records.length - 1]!;
  }

  history(diffId: string): OverrideRecord[] {
    return this.records.filter((r) => r.diff_id === diffId);
  }

  all(): OverrideRecord[] {
    return [...this.records];
  }

  private persist(): void { this.options.save?.(this.records); }
}

/** 提交闸门共用判定：只有人工确认（非待确认/非 needs_manual）才可提交。 */
export function isConfirmed(classification: Classification): boolean {
  return classification !== '待确认' && classification !== 'needs_manual_alignment';
}
