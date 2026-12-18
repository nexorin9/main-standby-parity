/**
 * 模型调用日志（task 44）：批次号 / 对拍项 id / 模型名 / 摘要哈希 / 耗时 / token / 重试 / 错误码。
 * 只存摘要哈希，不存明文提示词（其中可能含配置片段）。
 */
import type { DatabaseSync } from 'node:sqlite';
import type { ModelCallAudit } from '../model/gateway.ts';

export function logModelCall(db: DatabaseSync, audit: ModelCallAudit): void {
  db.prepare(`INSERT INTO model_call_log
    (batch_ref, item_id, model, request_digest, response_digest, duration_ms, tokens_in, tokens_out, retries, error_code, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    audit.batch_ref, audit.item_id, audit.model, audit.request_digest, audit.response_digest,
    audit.duration_ms, audit.tokens_in ?? null, audit.tokens_out ?? null, audit.retries,
    audit.error_code ?? '', new Date().toISOString(),
  );
}

/** 按模型名与批次聚合调用量与失败率，写进批次运行摘要。 */
export function aggregateModelCalls(db: DatabaseSync): Array<{
  model: string; batch_ref: string; calls: number; failed: number; failureRate: number;
}> {
  const rows = db.prepare(`SELECT model, batch_ref, COUNT(*) AS calls,
    SUM(CASE WHEN error_code != '' THEN 1 ELSE 0 END) AS failed
    FROM model_call_log GROUP BY model, batch_ref`).all() as Array<{ model: string; batch_ref: string; calls: number; failed: number }>;
  return rows.map((r) => ({ ...r, failureRate: r.calls === 0 ? 0 : r.failed / r.calls }));
}

/** 日志中无明文凭据断言（摘要哈希前缀为 fnv:/sha256:）。 */
export function assertNoPlaintextInLogs(db: DatabaseSync, secrets: string[]): boolean {
  const rows = db.prepare('SELECT request_digest, response_digest FROM model_call_log').all() as Array<{ request_digest: string; response_digest: string }>;
  const all = rows.map((r) => `${r.request_digest} ${r.response_digest}`).join('\n');
  return secrets.every((secret) => !all.includes(secret));
}
