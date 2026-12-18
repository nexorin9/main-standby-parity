/**
 * 统一描述生成器：把两侧站点的导出行折成同一形状的可比描述。
 *
 * 取值形态判定规则显式可读；认不出来的形态走 `unknown` 兜底 —— **不抛错、不丢条目**，
 * 认不出来只说明这一条待人工辨认，不代表可以扔掉。
 */
import { createHash } from 'node:crypto';
import type { ConfigDescriptor, DescriptorKind, RawRow, Site } from '../snapshot/types.ts';

/** 凭据类路径特征：命中即只留 sha256 指纹，明文不入描述、不入产物、不进导出件。 */
const CREDENTIAL_PATH_RE =
  /(pass(word)?|pwd|secret|token|credential|private[._-]?key|api[._-]?key|access[._-]?key)/i;

/** sha256 指纹；只出前 16 位十六进制，足够区分又不至于把口令长度暴露出去。 */
export function fingerprint(value: string): string {
  return `sha256:${createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 16)}`;
}

/** 取值形态判定：凭据 → 数值 → 列表 → 标量；路径缺失判 unknown。 */
export function classifyKind(itemPath: string, value: string): DescriptorKind {
  if (!itemPath) return 'unknown';
  if (CREDENTIAL_PATH_RE.test(itemPath)) return 'credential';
  if (value !== '' && Number.isFinite(Number(value))) return 'numeric';
  const listParts = value.split(/[;|]/).map((part) => part.trim()).filter(Boolean);
  if (listParts.length > 1) return 'list';
  return 'scalar';
}

/** 从一行里取字段；表头叶标签没命中就退到路径尾部匹配。 */
function pick(row: RawRow, leaf: string): string {
  const direct = row.cells[leaf];
  if (direct !== undefined) return direct;
  for (const [label, value] of Object.entries(row.cells)) {
    if (label.split('|').at(-1) === leaf) return value;
  }
  return '';
}

/** 变更说明在不同厂商导出件里叫法不一，挨个试。 */
function pickNote(row: RawRow): string {
  for (const label of ['变更说明', '备注', '说明']) {
    const text = pick(row, label);
    if (text) return text;
  }
  return '';
}

/** 一行 → 一条统一描述。 */
export function describeRow(
  row: RawRow,
  site: Site,
  fileName: string,
  worksheetName: string,
): ConfigDescriptor {
  const systemCode = pick(row, '系统编码');
  const itemPath = pick(row, '配置项路径');
  const rawValue = pick(row, '当前取值');
  const kind = classifyKind(itemPath, rawValue);
  const value = kind === 'credential' && rawValue !== '' ? fingerprint(rawValue) : rawValue;

  return {
    site,
    system_code: systemCode,
    system_name: pick(row, '系统名称'),
    item_path: itemPath,
    item_name: pick(row, '配置项名称'),
    value,
    version: pick(row, '版本号'),
    effective_at: pick(row, '生效时间'),
    change_note: pickNote(row),
    kind,
    basis_line: row.rowNumber,
    source_ref: `${fileName}/${worksheetName}#L${row.rowNumber}`,
  };
}

/** 一批行 → 一批描述（顺序保持导出件顺序，便于依据行人工回看）。 */
export function describeRows(
  rows: RawRow[],
  site: Site,
  fileName: string,
  worksheetName: string,
): ConfigDescriptor[] {
  return rows.map((row) => describeRow(row, site, fileName, worksheetName));
}
