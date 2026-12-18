/**
 * 幂等键（task 11）：Idempotency-Key = sha256(batch_ref|diff_id)。
 * 同批次重复提交复用既有回执、不产生第二张单。
 */
import { createHash } from 'node:crypto';

export function idempotencyKey(batchRef: string, diffId: string): string {
  return `sha256:${createHash('sha256').update(`${batchRef}|${diffId}`, 'utf8').digest('hex')}`;
}

/** 幂等台账：键 → 回执号。进程内持久；生产落 SQLite（由调用方注入 load/save）。 */
export interface IdempotencyStore {
  load?: () => Record<string, string>;
  save?: (map: Record<string, string>) => void;
}

export class IdempotencyLedger {
  private map: Record<string, string>;
  private store: IdempotencyStore;

  constructor(store: IdempotencyStore = {}) {
    this.store = store;
    this.map = store.load?.() ?? {};
  }

  /** 已有回执 → 复用，不重复提交。 */
  existing(batchRef: string, diffId: string): string | null {
    return this.map[idempotencyKey(batchRef, diffId)] ?? null;
  }

  record(batchRef: string, diffId: string, receiptNo: string): void {
    this.map[idempotencyKey(batchRef, diffId)] = receiptNo;
    this.store.save?.(this.map);
  }

  size(): number { return Object.keys(this.map).length; }
}
