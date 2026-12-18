/**
 * 差异台账状态机与复拍历史（task 45）：非法跃迁拒绝并记错误码。
 *
 * 差异状态生命周期：open → confirmed → submitted → ticketed → rechecked → closed。
 * 销号条件：回执号存在且复拍确认两侧已一致（两者缺一不可）。
 */
import type { DatabaseSync } from 'node:sqlite';
import { appendAudit } from './db.ts';

export type DiffState = 'open' | 'confirmed' | 'submitted' | 'ticketed' | 'rechecked' | 'closed';

const LEGAL_TRANSITIONS: Record<DiffState, DiffState[]> = {
  open: ['confirmed'],
  confirmed: ['submitted', 'open'],
  submitted: ['ticketed', 'confirmed'],
  ticketed: ['rechecked'],
  rechecked: ['closed', 'ticketed'],
  closed: [],
};

export function isLegalTransition(from: DiffState, to: DiffState): boolean {
  return (LEGAL_TRANSITIONS[from] ?? []).includes(to);
}

export class DiffLedger {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) { this.db = db; }

  upsert(entry: {
    diff_id: string; batch_ref: string; align_key: string; item_path: string;
    state?: DiffState; classification?: string; basis: string; rule_id: string;
  }): void {
    this.db.prepare(`INSERT INTO diff_ledger (diff_id, batch_ref, align_key, item_path, state, classification, receipt_no, basis, rule_id, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?)
      ON CONFLICT(diff_id) DO UPDATE SET
        batch_ref=excluded.batch_ref, state=excluded.state,
        classification=COALESCE(excluded.classification, diff_ledger.classification),
        basis=excluded.basis, rule_id=excluded.rule_id, updated_at=excluded.updated_at`).run(
      entry.diff_id, entry.batch_ref, entry.align_key, entry.item_path,
      entry.state ?? 'open', entry.classification ?? '', entry.basis, entry.rule_id,
      new Date().toISOString(),
    );
  }

  get(diffId: string): Record<string, unknown> | undefined {
    return this.db.prepare('SELECT * FROM diff_ledger WHERE diff_id = ?').get(diffId) as Record<string, unknown> | undefined;
  }

  /** 状态跃迁：非法跃迁抛错并记错误码（不静默改状态）。 */
  transition(diffId: string, to: DiffState, operator: string, batchRef: string, receiptNo?: string): void {
    const current = this.get(diffId);
    if (!current) throw Object.assign(new Error(`差异条目不存在：${diffId}`), { code: 'E_DIFF_NOT_FOUND' });
    const from = String(current.state) as DiffState;
    if (!isLegalTransition(from, to)) {
      const code = `E_ILLEGAL_TRANSITION_${from.toUpperCase()}_${to.toUpperCase()}`;
      appendAudit(this.db, { diff_id: diffId, batch_ref: batchRef, operator, action: `transition:${from}->${to}`, object_id: diffId, error_code: code });
      throw Object.assign(new Error(`非法状态跃迁 ${from}→${to}`), { code });
    }
    // 销号必须同时有回执号 + 复拍一致（rechecked 状态）
    if (to === 'closed' && (!current.receipt_no && !receiptNo)) {
      appendAudit(this.db, { diff_id: diffId, batch_ref: batchRef, operator, action: 'transition:rechecked->closed', object_id: diffId, error_code: 'E_CLOSE_WITHOUT_RECEIPT' });
      throw Object.assign(new Error('缺回执号不得销号'), { code: 'E_CLOSE_WITHOUT_RECEIPT' });
    }
    if (receiptNo) {
      this.db.prepare('UPDATE diff_ledger SET state = ?, receipt_no = ?, updated_at = ? WHERE diff_id = ?')
        .run(to, receiptNo, new Date().toISOString(), diffId);
    } else {
      this.db.prepare('UPDATE diff_ledger SET state = ?, updated_at = ? WHERE diff_id = ?')
        .run(to, new Date().toISOString(), diffId);
    }
    appendAudit(this.db, { diff_id: diffId, batch_ref: batchRef, operator, action: `transition:${from}->${to}`, object_id: diffId });
  }

  /** 复拍历史：每批每条的复拍结果。 */
  recordRecheck(diffId: string, batchRef: string, previous: string, current: string, closed: boolean): void {
    this.db.prepare(`INSERT INTO recheck_history (diff_id, batch_ref, previous_verdict, current_verdict, closed, at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(diffId, batchRef, previous, current, closed ? 1 : 0, new Date().toISOString());
  }

  recheckHistory(diffId: string): Array<Record<string, unknown>> {
    return this.db.prepare('SELECT * FROM recheck_history WHERE diff_id = ? ORDER BY seq').all(diffId) as Array<Record<string, unknown>>;
  }
}

/** 全合法路径 + 非法跃迁拒绝。 */
export const FULL_LEGAL_PATH: DiffState[] = ['open', 'confirmed', 'submitted', 'ticketed', 'rechecked', 'closed'];
