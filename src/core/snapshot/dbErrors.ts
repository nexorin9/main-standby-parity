/**
 * 数据库形态失败分类（task 37）。
 *
 * 配置库只读视图的失败要分类，而不是笼统 unavailable ——
 * 权限不足、视图改名、查询超时、非 UTF-8 结果集处置完全不同。
 */

export type DbErrorClass =
  | 'connection'       // 连不上
  | 'permission'       // 只读账号权限不足 / 试图执行写语句
  | 'view_missing'     // 视图改名或不存在
  | 'timeout'          // 查询超时
  | 'encoding'         // 结果集非 UTF-8
  | 'unknown';

export interface DbFailure {
  className: DbErrorClass;
  message: string;
  /** 给运维的排查提示。 */
  hint: string;
}

const CLASS_HINTS: Record<DbErrorClass, string> = {
  connection: '检查 $DR_DB_HOST / 端口与网络连通；确认配置库在院内网可达',
  permission: '只读账号不得写库；确认账号仅授予 SELECT，或视图已授权给该账号',
  view_missing: '视图已改名或删除，需更新配置中的视图名后重跑',
  timeout: '查询超时，已取消并标 unavailable；调高超时上限或检查视图数据量',
  encoding: '结果集非 UTF-8，需按实际编码解码后再入对拍',
  unknown: '未分类的数据库错误，保留原始错误码供排查',
};

/**
 * 按驱动错误码与 SQLSTATE 归类。
 * 传入 error 对象（含 code / sqlstate / message）或字符串。
 */
export function classifyDbError(error: unknown): DbFailure {
  const obj = (error ?? {}) as { code?: string | number; sqlstate?: string; message?: string };
  const code = obj.code !== undefined ? String(obj.code) : '';
  const sqlstate = obj.sqlstate ?? '';
  const message = obj.message ?? String(error ?? '');
  const haystack = `${code} ${sqlstate} ${message}`.toUpperCase();

  let className: DbErrorClass = 'unknown';
  if (/ENOTFOUND|ECONNREFUSED|EHOSTUNREACH|CONNECTION|08006|08001|57P01/.test(haystack)) {
    className = 'connection';
  } else if (/42P01|ER_NO_SUCH_TABLE|VIEW.*(NOT EXIST|MISSING)| does not exist/.test(haystack)) {
    className = 'view_missing';
  } else if (/42501|ER_ACCESS_DENIED|PERMISSION DENIED|READ.?ONLY|42000.*WRITE|INSERT|UPDATE|DELETE/.test(haystack)) {
    className = 'permission';
  } else if (/ETIMEDOUT|QUERY CANCELED|57014|STATEMENT TIMEOUT|TIMEOUT/.test(haystack)) {
    className = 'timeout';
  } else if (/ENCODING|INVALID BYTE|CHARACTER SET|MOJIBAKE|22021/.test(haystack)) {
    className = 'encoding';
  }

  return { className, message, hint: CLASS_HINTS[className] };
}

/** 只读账号执行写语句必须被拒（安全断言）。 */
export function isWriteStatement(sql: string): boolean {
  const head = sql.trimStart().replace(/^--.*\n/gm, '').split(/\s+/)[0]?.toUpperCase() ?? '';
  return ['INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'CREATE', 'TRUNCATE', 'GRANT', 'REVOKE'].includes(head);
}
