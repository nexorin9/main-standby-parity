/**
 * 单一 ModelGateway（task 8 / 32 / 34）：OpenAI-compatible 一种协议。
 *
 * 业务层只调本网关，不直接耦合任何厂商 SDK；base_url / api_key / model / timeout /
 * max_retries 全部从环境变量读。院内自建端点与云服务共用同一配置面。
 * 模型不可达时该对拍项落 needs_manual_alignment，既不判一致也不判差异。
 */
import { RESPONSE_JSON_SCHEMA, validateModelResponse, type ModelResponse } from './schema.ts';

export interface ModelGatewayConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
}

/** 从环境变量读配置；缺失给明确启动错误，不静默用默认 key。 */
export function configFromEnv(env: Record<string, string | undefined> = process.env): ModelGatewayConfig {
  const missing = ['MODEL_BASE_URL', 'MODEL_API_KEY', 'MODEL_NAME'].filter((k) => !env[k]);
  if (missing.length > 0) {
    throw new Error(`模型网关配置缺失：${missing.join('、')}（请检查 .env 与环境变量注入）`);
  }
  return {
    baseUrl: (env.MODEL_BASE_URL ?? '').replace(/\/$/, ''),
    apiKey: env.MODEL_API_KEY ?? '',
    model: env.MODEL_NAME ?? '',
    timeoutMs: Number(env.MODEL_TIMEOUT_MS ?? 20000),
    maxRetries: Math.min(2, Number(env.MODEL_MAX_RETRIES ?? 2)),
  };
}

export type ModelErrorCode =
  | 'model_rejected'      // 4xx（含 schema 拒绝），不重试
  | 'model_unparseable'   // 响应不可解析
  | 'model_timeout'
  | 'model_unavailable'
  | 'model_schema_invalid';

export interface ModelCallResult {
  ok: boolean;
  response?: ModelResponse;
  errorCode?: ModelErrorCode;
  rawError?: string;
  retries: number;
  durationMs: number;
  /** 调用审计元数据（摘要哈希，不存明文提示词）。 */
  audit: ModelCallAudit;
}

export interface ModelCallAudit {
  batch_ref: string;
  item_id: string;
  model: string;
  request_digest: string;
  response_digest: string;
  duration_ms: number;
  tokens_in?: number;
  tokens_out?: number;
  retries: number;
  error_code?: ModelErrorCode;
}

export type ModelFetch = typeof fetch;

function digest(text: string): string {
  // 轻量摘要（避免 gateway 依赖 node:crypto 便于协议替身测试；摘要只用于审计去重）
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv:${(h >>> 0).toString(16)}`;
}

export class ModelGateway {
  private readonly cfg: ModelGatewayConfig;
  private readonly fetchImpl: ModelFetch;

  constructor(cfg: ModelGatewayConfig, fetchImpl: ModelFetch = fetch) {
    this.cfg = cfg;
    this.fetchImpl = fetchImpl;
  }

  /** 单次结构化调用：成功/4xx拒绝/不可解析/超时/5xx退避全覆盖。 */
  async complete(
    prompt: string,
    batchRef: string,
    itemId: string,
  ): Promise<ModelCallResult> {
    const started = Date.now();
    const requestDigest = digest(prompt);
    let retries = 0;
    let lastError = '';
    let lastCode: ModelErrorCode = 'model_unavailable';

    const body = JSON.stringify({
      model: this.cfg.model,
      messages: [
        { role: 'system', content: '你是院内主备配置对拍的对齐候选助手。只输出 JSON，不做业务终判。' },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object', json_schema: { name: 'alignment', schema: RESPONSE_JSON_SCHEMA } },
      temperature: 0,
    });

    for (let attempt = 0; attempt <= this.cfg.maxRetries; attempt += 1) {
      try {
        const resp = await this.fetchImpl(`${this.cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.cfg.apiKey}` },
          body,
          signal: AbortSignal.timeout(this.cfg.timeoutMs),
        });
        if (resp.status >= 400 && resp.status < 500) {
          lastCode = 'model_rejected';
          lastError = `HTTP ${resp.status}`;
          break; // 4xx 不重试
        }
        if (resp.status >= 500) {
          lastCode = 'model_unavailable';
          lastError = `HTTP ${resp.status}`;
          retries = attempt;
          await new Promise((r) => setTimeout(r, 20 * 2 ** attempt));
          continue;
        }
        const payload = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { prompt_tokens?: number; completion_tokens?: number } };
        const content = payload.choices?.[0]?.message?.content;
        if (!content) {
          lastCode = 'model_unparseable';
          lastError = '响应无 choices[0].message.content';
          break;
        }
        let parsed: unknown;
        try { parsed = JSON.parse(content); } catch {
          lastCode = 'model_unparseable';
          lastError = '响应不是合法 JSON';
          break;
        }
        const validation = validateModelResponse(parsed);
        if (!validation.ok) {
          lastCode = 'model_rejected';
          lastError = `schema 校验失败：${validation.errors.join('；')}`;
          break; // schema 拒绝不重试
        }
        const responseDigest = digest(content);
        return {
          ok: true,
          response: parsed as ModelResponse,
          retries,
          durationMs: Date.now() - started,
          audit: {
            batch_ref: batchRef, item_id: itemId, model: this.cfg.model,
            request_digest: requestDigest, response_digest: responseDigest,
            duration_ms: Date.now() - started,
            tokens_in: payload.usage?.prompt_tokens, tokens_out: payload.usage?.completion_tokens,
            retries,
          },
        };
      } catch (error) {
        lastCode = error instanceof DOMException && error.name === 'TimeoutError' ? 'model_timeout' : 'model_unavailable';
        lastError = error instanceof Error ? error.message : String(error);
        retries = attempt;
        await new Promise((r) => setTimeout(r, 20 * 2 ** attempt));
      }
    }
    return {
      ok: false, errorCode: lastCode, rawError: lastError, retries, durationMs: Date.now() - started,
      audit: {
        batch_ref: batchRef, item_id: itemId, model: this.cfg.model,
        request_digest: requestDigest, response_digest: '',
        duration_ms: Date.now() - started, retries, error_code: lastCode,
      },
    };
  }

  /** 端点可达性自检（task 34）：连通 + 协议握手。 */
  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    try {
      const resp = await this.fetchImpl(`${this.cfg.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${this.cfg.apiKey}` },
        signal: AbortSignal.timeout(4000),
      });
      return { ok: resp.ok, detail: `HTTP ${resp.status}` };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
  }
}
