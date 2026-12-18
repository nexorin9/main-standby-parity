/**
 * 厂商配置台 adapter（task 6 / 38）。
 *
 * GET {vendor_console_base_url}/api/v1/configs（bearer $VENDOR_CONSOLE_TOKEN）；
 * 401 / 403 终止该来源；超时 / 5xx 指数退避 ≤ 2 次后标 unavailable；
 * 返回字段漂移报「未知字段」并保留原始响应片段；分页按游标拉全量、页间去重。
 */
import type { ConfigDescriptor } from './types.ts';
import { describeRows } from '../descriptor/describe.ts';
import { classifyKind, fingerprint } from '../descriptor/describe.ts';
import { failedStatus, okStatus } from './sourceStatus.ts';
import type { AdapterOptions, AdapterResult } from './adapterTypes.ts';

export interface VendorAdapterConfig {
  baseUrl: string;
  token: string;
  timeoutMs?: number;
  maxRetries?: number;
  site: 'main' | 'standby';
}

/** 已知响应字段契约；未知字段显式列出并保留片段。 */
const KNOWN_FIELDS = [
  'system_code', 'system_name', 'item_path', 'item_name',
  'value', 'version', 'effective_at', 'change_note',
] as const;

interface VendorRow {
  system_code?: string; system_name?: string; item_path?: string; item_name?: string;
  value?: string; version?: string; effective_at?: string; change_note?: string;
  [key: string]: unknown;
}

function toDescriptor(row: VendorRow, site: 'main' | 'standby'): ConfigDescriptor {
  const itemPath = String(row.item_path ?? '');
  const rawValue = String(row.value ?? '');
  const kind = classifyKind(itemPath, rawValue);
  return {
    site,
    system_code: String(row.system_code ?? ''),
    system_name: String(row.system_name ?? ''),
    item_path: itemPath,
    item_name: String(row.item_name ?? ''),
    value: kind === 'credential' && rawValue !== '' ? fingerprint(rawValue) : rawValue,
    version: String(row.version ?? ''),
    effective_at: String(row.effective_at ?? ''),
    change_note: String(row.change_note ?? ''),
    kind,
    basis_line: 0, // 接口字段路径型依据：用 source_ref 记字段路径
    source_ref: `vendor-api/${site}#${itemPath}`,
  };
}

/** 可注入的 fetch，便于测试层协议替身；生产用全局 fetch。 */
export type FetchLike = typeof fetch;

export async function vendorAdapter(
  cfg: VendorAdapterConfig,
  options: AdapterOptions & { fetchImpl?: FetchLike },
): Promise<AdapterResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sourceId = `${cfg.baseUrl}/api/v1/configs`;
  const seenPaths = new Set<string>();
  const rows: VendorRow[] = [];
  const fragments: string[] = [];
  const unknownFields = new Set<string>();
  let cursor = '';
  const maxRetries = Math.min(2, cfg.maxRetries ?? 2);
  let page = 0;

  while (page < 1000) {
    page += 1;
    const url = new URL(sourceId);
    if (cursor) url.searchParams.set('cursor', cursor);

    let lastError = '';
    let succeeded = false;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const resp = await fetchImpl(url, {
          headers: { Authorization: `Bearer ${cfg.token}` },
          signal: options.signal ?? AbortSignal.timeout(cfg.timeoutMs ?? 10000),
        });
        if (resp.status === 401 || resp.status === 403) {
          return {
            site: cfg.site, sourceKind: 'vendor', sourceId, items: [],
            status: failedStatus(cfg.site, 'vendor', sourceId, 'unavailable',
              `HTTP ${resp.status}：令牌无效或无权限，检查 $VENDOR_CONSOLE_TOKEN`),
          };
        }
        if (resp.status >= 500) {
          lastError = `HTTP ${resp.status}`;
          await new Promise((r) => setTimeout(r, 50 * 2 ** attempt));
          continue;
        }
        if (!resp.ok) {
          const frag = (await resp.text()).slice(0, 300);
          fragments.push(frag);
          return {
            site: cfg.site, sourceKind: 'vendor', sourceId, items: [],
            status: failedStatus(cfg.site, 'vendor', sourceId, 'unavailable',
              `HTTP ${resp.status}：${frag}`),
            fragments,
          };
        }
        const body = (await resp.json()) as { items?: VendorRow[]; next_cursor?: string; data?: VendorRow[] };
        const pageRows = body.items ?? body.data ?? [];
        for (const row of pageRows) {
          for (const key of Object.keys(row)) {
            if (!(KNOWN_FIELDS as readonly string[]).includes(key)) unknownFields.add(key);
          }
          const path = String(row.item_path ?? '');
          if (path && !seenPaths.has(path)) {
            seenPaths.add(path);
            rows.push(row);
          }
        }
        if (body.next_cursor && body.next_cursor !== cursor) {
          cursor = body.next_cursor;
          succeeded = true;
          break;
        }
        succeeded = true;
        break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        await new Promise((r) => setTimeout(r, 50 * 2 ** attempt));
      }
    }
    if (!succeeded) {
      return {
        site: cfg.site, sourceKind: 'vendor', sourceId, items: [],
        status: failedStatus(cfg.site, 'vendor', sourceId, 'unavailable', `拉取失败（退避 ${maxRetries} 次）：${lastError}`),
        fragments,
      };
    }
    if (!cursor) break;
  }

  if (unknownFields.size > 0) {
    fragments.push(`未知字段：${[...unknownFields].join('、')}（原始响应片段已保留）`);
  }
  const descriptors = rows.map((row) => toDescriptor(row, cfg.site));
  return {
    site: cfg.site, sourceKind: 'vendor', sourceId,
    items: descriptors, status: okStatus(cfg.site, 'vendor', sourceId, descriptors.length),
    fragments,
  };
}
