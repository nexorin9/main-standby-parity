/**
 * ITSM 出站写回（task 11）：本轮唯一真实外发写路径。
 *
 * POST {itsm_base_url}/api/v1/tickets（bearer $ITSM_TOKEN + Idempotency-Key 头），
 * body 字段规范 = batch_ref / diff_id / site_pair / 归类 / 依据行号 / 影响面 /
 * 责任系统 / 建议动作。替身只出现在测试数据层。
 */
import type { DiffItem } from '../align/compare.ts';
import type { Classification } from '../classify/classifier.ts';
import { idempotencyKey, type IdempotencyLedger } from './idempotency.ts';
import { parseReceipt } from './receipt.ts';

export interface TicketPayload {
  batch_ref: string;
  diff_id: string;
  site_pair: string;
  归类: string;
  依据行号: string;
  影响面: string;
  责任系统: string;
  建议动作: string;
}

export interface ItsMConfig {
  baseUrl: string;
  token: string;
  timeoutMs: number;
  maxRetries: number;
}

export interface SubmitResult {
  diff_id: string;
  ok: boolean;
  receipt_no?: string;
  error_code?: string;
  reason?: string;
  reused: boolean;
}

/** 从环境变量读 ITSM 配置；缺失给明确错误。 */
export function configFromEnv(env: Record<string, string | undefined> = process.env): ItsMConfig {
  const missing = ['ITSM_BASE_URL', 'ITSM_TOKEN'].filter((k) => !env[k]);
  if (missing.length > 0) throw new Error(`ITSM 配置缺失：${missing.join('、')}`);
  return {
    baseUrl: (env.ITSM_BASE_URL ?? '').replace(/\/$/, ''),
    token: env.ITSM_TOKEN ?? '',
    timeoutMs: Number(env.ITSM_TIMEOUT_MS ?? 15000),
    maxRetries: 2,
  };
}

/** DiffItem + 归类 + 影响面 → 出站 body（字段规范唯一来源）。 */
export function buildTicketPayload(
  diff: DiffItem,
  classification: Classification,
  impact: { domain: string; owner: string },
  suggestion: string,
): TicketPayload {
  return {
    batch_ref: diff.batch_ref,
    diff_id: diff.diff_id,
    site_pair: diff.site_pair,
    归类: classification,
    依据行号: `主站L${diff.left_basis_line || '?'}/灾备站L${diff.right_basis_line || '?'}`,
    影响面: impact.domain,
    责任系统: impact.owner,
    建议动作: suggestion,
  };
}

export type ItsMFetch = typeof fetch;

/** 单条提交：幂等键复用 → 成功后解析回执并登记。 */
export async function submitTicket(
  cfg: ItsMConfig,
  payload: TicketPayload,
  idem: IdempotencyLedger,
  fetchImpl: ItsMFetch = fetch,
): Promise<SubmitResult> {
  const existing = idem.existing(payload.batch_ref, payload.diff_id);
  if (existing) {
    return { diff_id: payload.diff_id, ok: true, receipt_no: existing, reused: true };
  }
  const key = idempotencyKey(payload.batch_ref, payload.diff_id);
  let lastError = '';
  let lastCode = 'E_ITSM_UNAVAILABLE';
  for (let attempt = 0; attempt <= cfg.maxRetries; attempt += 1) {
    try {
      const resp = await fetchImpl(`${cfg.baseUrl}/api/v1/tickets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.token}`,
          'Idempotency-Key': key,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (resp.status >= 400 && resp.status < 500) {
        const frag = (await resp.text()).slice(0, 200);
        return {
          diff_id: payload.diff_id, ok: false, error_code: 'E_ITSM_REJECTED',
          reason: `HTTP ${resp.status}：${frag}`, reused: false,
        };
      }
      if (resp.status >= 500) {
        lastError = `HTTP ${resp.status}`;
        lastCode = 'E_ITSM_5XX';
        await new Promise((r) => setTimeout(r, 20 * 2 ** attempt));
        continue;
      }
      const body = (await resp.json()) as Record<string, unknown>;
      const parsed = parseReceipt(body);
      if (!parsed.ok || !parsed.receipt_no) {
        return {
          diff_id: payload.diff_id, ok: false, error_code: 'E_ITSM_NO_RECEIPT',
          reason: parsed.reason, reused: false,
        };
      }
      idem.record(payload.batch_ref, payload.diff_id, parsed.receipt_no);
      return { diff_id: payload.diff_id, ok: true, receipt_no: parsed.receipt_no, reused: false };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      lastCode = 'E_ITSM_UNAVAILABLE';
      await new Promise((r) => setTimeout(r, 20 * 2 ** attempt));
    }
  }
  return { diff_id: payload.diff_id, ok: false, error_code: lastCode, reason: lastError, reused: false };
}
