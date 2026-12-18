/**
 * 对齐台账（task 18）：人工确认过的跨站点同义对齐持久化与复用。
 *
 * 人工确认过的同义项沉淀下来，下一批优先命中，命中率随批次单调提升。
 * 台账只存指纹与依据行，不存凭据明文。本文件实现内存态 + 可注入持久化，
 * 与 id 10 的 SQLite 连接共用接口（由 ledger 层注入 load/save）。
 */

export interface AlignmentEntry {
  left_key: string;
  right_key: string;
  basis: string;
  confirmed_by: string;
  confirmed_at: string;
  hit_count: number;
  revoked: boolean;
}

export interface AlignmentLedgerOptions {
  /** 持久化钩子（由 ledger/db.ts 注入；内存态缺省）。 */
  load?: () => AlignmentEntry[];
  save?: (entries: AlignmentEntry[]) => void;
}

function entryKey(left: string, right: string): string {
  return `${left}=>${right}`;
}

export class AlignmentLedger {
  private entries = new Map<string, AlignmentEntry>();
  private options: AlignmentLedgerOptions;

  constructor(options: AlignmentLedgerOptions = {}) {
    this.options = options;
    for (const entry of options.load?.() ?? []) {
      this.entries.set(entryKey(entry.left_key, entry.right_key), entry);
    }
  }

  /** 查找顺序：台账精确命中 → 未命中才走模型候选（模型只给候选，终判归人）。 */
  lookup(left: string, right: string): AlignmentEntry | null {
    const entry = this.entries.get(entryKey(left, right));
    if (!entry || entry.revoked) return null;
    entry.hit_count += 1;
    this.persist();
    return entry;
  }

  /** 人工确认写入（同义对齐终判归人）。 */
  confirm(left: string, right: string, basis: string, confirmedBy: string): AlignmentEntry {
    const key = entryKey(left, right);
    const existing = this.entries.get(key);
    const entry: AlignmentEntry = existing
      ? { ...existing, basis, confirmed_by: confirmedBy, confirmed_at: new Date().toISOString(), revoked: false }
      : { left_key: left, right_key: right, basis, confirmed_by: confirmedBy, confirmed_at: new Date().toISOString(), hit_count: 0, revoked: false };
    this.entries.set(key, entry);
    this.persist();
    return entry;
  }

  /** 撤销后下一批不再命中（回退路径）。 */
  revoke(left: string, right: string): void {
    const entry = this.entries.get(entryKey(left, right));
    if (entry) { entry.revoked = true; this.persist(); }
  }

  /** 命中率：给定 pairs 里命中台账的比例。 */
  hitRate(pairs: Array<{ left: string; right: string }>): number {
    if (pairs.length === 0) return 0;
    const hits = pairs.filter((p) => {
      const entry = this.entries.get(entryKey(p.left, p.right));
      return entry && !entry.revoked;
    }).length;
    return hits / pairs.length;
  }

  all(): AlignmentEntry[] {
    return [...this.entries.values()];
  }

  private persist(): void {
    this.options.save?.(this.all());
  }
}
