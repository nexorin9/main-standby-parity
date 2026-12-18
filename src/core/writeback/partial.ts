/**
 * 写回失败与部分成功（task 48）：逐条记账，草稿保留，断点续提。
 *
 * 一批 12 条整改单提交，第 7 条超时 —— 整批失败会让科室白等，部分成功却无人
 * 记账更糟。逐条记账 + 同幂等键续提，才能既不重复也不丢。
 */
import type { TicketPayload, ItsMConfig, SubmitResult, ItsMFetch } from './itsmClient.ts';
import { submitTicket } from './itsmClient.ts';
import type { IdempotencyLedger } from './idempotency.ts';

export interface PartialResult {
  results: SubmitResult[];
  successCount: number;
  failedCount: number;
  /** 失败条目的 payload 草稿保留（供排查与续提）。 */
  drafts: TicketPayload[];
}

/** 逐条提交：成功记回执、失败保留草稿，不中断同批其余条目。 */
export async function submitPartial(
  cfg: ItsMConfig,
  payloads: TicketPayload[],
  idem: IdempotencyLedger,
  fetchImpl: ItsMFetch = fetch,
): Promise<PartialResult> {
  const results: SubmitResult[] = [];
  const drafts: TicketPayload[] = [];
  for (const payload of payloads) {
    try {
      const result = await submitTicket(cfg, payload, idem, fetchImpl);
      results.push(result);
      if (!result.ok) drafts.push(payload);
    } catch (error) {
      results.push({
        diff_id: payload.diff_id, ok: false, error_code: 'E_SUBMIT_EXCEPTION',
        reason: error instanceof Error ? error.message : String(error), reused: false,
      });
      drafts.push(payload);
    }
  }
  return {
    results,
    successCount: results.filter((r) => r.ok).length,
    failedCount: results.filter((r) => !r.ok).length,
    drafts,
  };
}

/** 断点续提：只补未成功的条目（同幂等键复用既有回执）。 */
export function resumeDrafts(previous: PartialResult): TicketPayload[] {
  const failedIds = new Set(previous.results.filter((r) => !r.ok).map((r) => r.diff_id));
  return previous.drafts.filter((d) => failedIds.has(d.diff_id));
}
