/**
 * 数据库只读视图 adapter（task 6 / 37）。
 *
 * 配置库只读视图查询（pg / mysql2 语义）；凭据 $DR_DB_HOST / $DR_DB_USER /
 * $DR_DB_PASSWORD / $DR_DB_SITE；失败按 classifyDbError 分类：连不上 / 只读账号
 * 无权限 / 视图改名 / 编码非 UTF-8 / 查询超时 → 该站点标 unavailable，**不得判成差异**。
 *
 * 正式对接用 createPgQuery / createMysqlQuery 返回的查询函数（生产走真实驱动语义）；
 * 测试注入一个本地替身查询函数（仅测试数据层，不是最终对接方式）。
 */
import { describeRows } from '../descriptor/describe.ts';
import { classifyDbError, isWriteStatement, type DbFailure } from './dbErrors.ts';
import { failedStatus, okStatus } from './sourceStatus.ts';
import type { AdapterOptions, AdapterResult } from './adapterTypes.ts';
import type { RawRow } from './types.ts';

export interface DbAdapterConfig {
  host: string;
  user: string;
  password: string;
  database?: string;
  viewName: string;
  site: 'main' | 'standby';
  timeoutMs?: number;
}

/** 查询函数：执行只读 SELECT，返回行对象数组。生产由驱动实现，测试由替身实现。 */
export type QueryFn = (sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>;

/** 生产环境查询函数占位：驱动未安装时给明确错误，不静默用默认口令。 */
export function createDriverQuery(driver: 'pg' | 'mysql2', cfg: DbAdapterConfig): QueryFn {
  return async () => {
    throw new Error(
      `数据库驱动 ${driver} 未在本轮执行环境装载；正式对接请在部署机安装 ${driver} 并用 $DR_DB_HOST/$DR_DB_USER/$DR_DB_PASSWORD 注入凭据。` +
      `视图=${cfg.viewName} host=${cfg.host} user=${cfg.user}`,
    );
  };
}

/** 只读安全断言：任何写语句在执行前被拒。 */
export function assertReadOnly(sql: string): void {
  if (isWriteStatement(sql)) {
    throw Object.assign(new Error('只读账号禁止执行写语句'), { code: '42501', sqlstate: '42501' });
  }
}

function rowToRaw(row: Record<string, unknown>, index: number): RawRow {
  const cells: Record<string, string> = {};
  const paths: Record<string, string> = {};
  for (const [key, value] of Object.entries(row)) {
    const text = value === null || value === undefined ? '' : String(value);
    cells[key] = text;
    paths[key] = key;
  }
  return { rowNumber: index + 1, cells, paths, rawLine: Object.values(cells).join(' | ') };
}

export async function dbAdapter(
  cfg: DbAdapterConfig,
  options: AdapterOptions & { queryFn: QueryFn },
): Promise<AdapterResult> {
  const sourceId = `${cfg.host}/${cfg.viewName}`;
  const sql = `SELECT system_code, system_name, item_path, item_name, value, version, effective_at, change_note FROM ${cfg.viewName}`;
  try {
    assertReadOnly(sql);
    if (!cfg.host || !cfg.user) {
      throw Object.assign(new Error('凭据位缺失：$DR_DB_HOST / $DR_DB_USER'), { code: 'ENOTFOUND' });
    }
    const rows = await options.queryFn(sql, []);
    const rawRows = rows.map((row, i) => rowToRaw(row, i));
    const descriptors = describeRows(rawRows, cfg.site, `view:${cfg.viewName}`, cfg.site);
    return {
      site: cfg.site, sourceKind: 'db', sourceId,
      items: descriptors, status: okStatus(cfg.site, 'db', sourceId, descriptors.length),
    };
  } catch (error) {
    const failure: DbFailure = classifyDbError(error);
    return {
      site: cfg.site, sourceKind: 'db', sourceId, items: [],
      status: failedStatus(cfg.site, 'db', sourceId, 'unavailable',
        `${failure.className}：${failure.message}；${failure.hint}`),
    };
  }
}
