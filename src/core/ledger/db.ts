/**
 * SQLite 台账（task 10 / 18 / 43 / 44 / 45）：~/.msp/state.db。
 *
 * 承载对齐台账、差异台账、复拍历史、只追加审计链、模型调用日志；跨重启留存。
 * 使用 Node 内置 node:sqlite（Node ≥22），无第三方驱动。凭据只存 sha256 指纹。
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';

export interface OpenDbOptions {
  /** 传 ':memory:' 用内存库（测试）；缺省落 ~/.msp/state.db。 */
  path?: string;
}

export function defaultDbPath(): string {
  const dir = process.env.MSP_STATE_DIR ?? join(homedir(), '.msp');
  return join(resolve(dir), 'state.db');
}

/** 打开数据库并建表；目录不存在则建。 */
export function openDb(options: OpenDbOptions = {}): DatabaseSync {
  const path = options.path ?? defaultDbPath();
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS alignment_ledger (
      left_key TEXT, right_key TEXT, basis TEXT, confirmed_by TEXT, confirmed_at TEXT,
      hit_count INTEGER DEFAULT 0, revoked INTEGER DEFAULT 0,
      PRIMARY KEY (left_key, right_key)
    );
    CREATE TABLE IF NOT EXISTS diff_ledger (
      diff_id TEXT PRIMARY KEY, batch_ref TEXT, align_key TEXT, item_path TEXT,
      state TEXT, classification TEXT, receipt_no TEXT, basis TEXT,
      rule_id TEXT, updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS batch_runs (
      batch_ref TEXT PRIMARY KEY, started_at TEXT, state TEXT, stop_reason TEXT,
      rule_set_version TEXT, finished_at TEXT, summary TEXT
    );
    CREATE TABLE IF NOT EXISTS trajectories (
      batch_ref TEXT, item_id TEXT, status TEXT, steps TEXT, duration_ms INTEGER,
      error_code TEXT, PRIMARY KEY (batch_ref, item_id)
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, diff_id TEXT, batch_ref TEXT,
      operator TEXT, action TEXT, object_id TEXT, error_code TEXT, at TEXT
    );
    CREATE TABLE IF NOT EXISTS model_call_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, batch_ref TEXT, item_id TEXT, model TEXT,
      request_digest TEXT, response_digest TEXT, duration_ms INTEGER, tokens_in INTEGER,
      tokens_out INTEGER, retries INTEGER, error_code TEXT, at TEXT
    );
    CREATE TABLE IF NOT EXISTS recheck_history (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, diff_id TEXT, batch_ref TEXT,
      previous_verdict TEXT, current_verdict TEXT, closed INTEGER, at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_audit_diff ON audit_log(diff_id);
    CREATE INDEX IF NOT EXISTS idx_audit_batch ON audit_log(batch_ref);
    CREATE INDEX IF NOT EXISTS idx_diff_batch ON diff_ledger(batch_ref);
  `);
}

/** 只追加审计写入（不提供 update / delete 接口）。 */
export function appendAudit(
  db: DatabaseSync,
  entry: { diff_id: string; batch_ref: string; operator: string; action: string; object_id: string; error_code?: string },
): void {
  db.prepare(`INSERT INTO audit_log (diff_id, batch_ref, operator, action, object_id, error_code, at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    entry.diff_id, entry.batch_ref, entry.operator, entry.action, entry.object_id,
    entry.error_code ?? '', new Date().toISOString(),
  );
}

/** 按 diff_id / batch_ref / 操作者三类反查。 */
export function queryAudit(
  db: DatabaseSync,
  by: { diff_id?: string; batch_ref?: string; operator?: string },
): Array<Record<string, unknown>> {
  const clause = by.diff_id ? 'diff_id = ?' : by.batch_ref ? 'batch_ref = ?' : by.operator ? 'operator = ?' : '1=1';
  const value = by.diff_id ?? by.batch_ref ?? by.operator ?? '';
  return db.prepare(`SELECT * FROM audit_log WHERE ${clause} ORDER BY seq`).all(value) as Array<Record<string, unknown>>;
}
