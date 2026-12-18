/**
 * 模型结构化契约（task 8）。
 *
 * 请求走 chat/completions + response_format JSON Schema 约束；
 * 响应 { aligned_pairs[], classification, basis_row_refs[], impact_domains[] }，
 * 落地前做 schema 校验，校验失败按协议错误处理。
 */

export interface ModelResponse {
  aligned_pairs: Array<{ left: string; right: string; confidence: number; basis: string }>;
  classification: Array<{ diff_id: string; kind: '漏同步' | '故意不同' | '待确认'; reason: string }>;
  basis_row_refs: string[];
  impact_domains: Array<{ diff_id: string; systems: string[]; interfaces: string[]; domains: string[] }>;
}

/** 请求体的 JSON Schema（response_format）。 */
export const RESPONSE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    aligned_pairs: {
      type: 'array',
      items: {
        type: 'object',
        properties: { left: { type: 'string' }, right: { type: 'string' }, confidence: { type: 'number' }, basis: { type: 'string' } },
        required: ['left', 'right', 'confidence', 'basis'],
      },
    },
    classification: {
      type: 'array',
      items: {
        type: 'object',
        properties: { diff_id: { type: 'string' }, kind: { enum: ['漏同步', '故意不同', '待确认'] }, reason: { type: 'string' } },
        required: ['diff_id', 'kind', 'reason'],
      },
    },
    basis_row_refs: { type: 'array', items: { type: 'string' } },
    impact_domains: {
      type: 'array',
      items: {
        type: 'object',
        properties: { diff_id: { type: 'string' }, systems: { type: 'array', items: { type: 'string' } }, interfaces: { type: 'array', items: { type: 'string' } }, domains: { type: 'array', items: { type: 'string' } } },
        required: ['diff_id', 'systems', 'interfaces', 'domains'],
      },
    },
  },
  required: ['aligned_pairs', 'classification', 'basis_row_refs', 'impact_domains'],
} as const;

/** 轻量 schema 校验：四字段齐全且类型正确。 */
export function validateModelResponse(value: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (typeof value !== 'object' || value === null) {
    return { ok: false, errors: ['响应不是对象'] };
  }
  const obj = value as Record<string, unknown>;
  for (const key of ['aligned_pairs', 'classification', 'basis_row_refs', 'impact_domains'] as const) {
    if (!Array.isArray(obj[key])) errors.push(`缺字段或类型错误：${key}`);
  }
  for (const pair of (obj.aligned_pairs as unknown[]) ?? []) {
    if (typeof pair !== 'object' || pair === null) { errors.push('aligned_pairs 元素非对象'); continue; }
    const p = pair as Record<string, unknown>;
    if (typeof p.left !== 'string' || typeof p.right !== 'string' || typeof p.confidence !== 'number') {
      errors.push('aligned_pairs 元素字段类型错误');
    }
  }
  for (const c of (obj.classification as unknown[]) ?? []) {
    if (typeof c !== 'object' || c === null) { errors.push('classification 元素非对象'); continue; }
    const item = c as Record<string, unknown>;
    if (!['漏同步', '故意不同', '待确认'].includes(String(item.kind))) {
      errors.push(`classification.kind 非法：${String(item.kind)}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/** 模型不可达时返回的安全空响应（不判一致也不判差异）。 */
export function emptyModelResponse(): ModelResponse {
  return { aligned_pairs: [], classification: [], basis_row_refs: [], impact_domains: [] };
}
