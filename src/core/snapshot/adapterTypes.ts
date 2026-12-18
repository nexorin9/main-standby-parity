/**
 * 三种真实形态 → 同一内部结构的统一接口（task 6）。
 *
 * 内部结构 SnapshotItem 就是既有 ConfigDescriptor —— 凭据类 value 已是 sha256 指纹，
 * source_ref 与 basis_line 已带依据行。三种 adapter 必须对同一份样例产出逐字段相等的
 * SnapshotItem[]（conformance 测试守）。
 */
import type { ConfigDescriptor, Site } from './types.ts';
import type { SourceStatus } from './sourceStatus.ts';

export type SnapshotItem = ConfigDescriptor;

export interface AdapterResult {
  site: Site;
  sourceKind: 'db' | 'file' | 'vendor';
  sourceId: string;
  items: SnapshotItem[];
  status: SourceStatus;
  /** 字段漂移等保留的原始片段（脱敏后）。 */
  fragments?: string[];
}

export interface AdapterOptions {
  site: Site;
  signal?: AbortSignal;
}

/**  adapters 之间共享：把「读失败」变成状态而不是抛给对拍层。 */
export function emptyResult(
  site: Site,
  sourceKind: AdapterResult['sourceKind'],
  sourceId: string,
  status: SourceStatus,
): AdapterResult {
  return { site, sourceKind, sourceId, items: [], status };
}

/**
 * conformance 的业务字段：三形态必须逐字段相等的部分。
 * source_ref 与 basis_line 是来源形态各自的依据指纹（视图名 / 文件名+行号 / 接口字段路径），
 * 按 spec 的 SnapshotItem 定义本就因形态而异，故不纳入「同一形状」的相等比较。
 */
export const CONFORMANCE_FIELDS = [
  'site', 'system_code', 'system_name', 'item_path', 'item_name',
  'value', 'version', 'effective_at', 'change_note', 'kind',
] as const;

/** conformance 比较：业务字段逐字段相等。 */
export function itemsEqual(a: SnapshotItem[], b: SnapshotItem[]): boolean {
  if (a.length !== b.length) return false;
  const keys: readonly (keyof SnapshotItem)[] = CONFORMANCE_FIELDS;
  const sorted = (items: SnapshotItem[]) => [...items].sort((x, y) => x.item_path.localeCompare(y.item_path));
  const sa = sorted(a);
  const sb = sorted(b);
  for (let i = 0; i < sa.length; i += 1) {
    const left = sa[i];
    const right = sb[i];
    if (!left || !right) return false;
    for (const key of keys) {
      if (left[key] !== right[key]) return false;
    }
  }
  return true;
}
