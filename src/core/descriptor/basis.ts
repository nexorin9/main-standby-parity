/**
 * 依据行回指与行号漂移校正（task 16）。
 *
 * 每条差异都要能当场翻到原文。依据行号三态：文件名+行号 / 视图行标识 / 接口字段路径。
 * 文件重排后用「规范化行文本 + 上下文哈希」重新定位；定位不到标 basis_drift
 * 并要求人工重锚 —— 指错了行比没有行更糟。
 */
import { createHash } from 'node:crypto';
import type { ConfigDescriptor } from '../snapshot/types.ts';

export type BasisRefKind = 'file_line' | 'view_row' | 'api_field';

export interface BasisRef {
  kind: BasisRefKind;
  /** 定位标识：文件行号 / 视图行键 / 接口字段路径。 */
  locator: string;
  /** 规范化行文本（漂移校正指纹）。 */
  normalized: string;
  /** 上下文哈希（±2 行）。 */
  contextHash: string;
}

/** 依据片段：原文行 + 上下文 ±2 行，保留原始解码结果不转码覆盖。 */
export interface BasisSnippet {
  locator: string;
  contextBefore: string[];
  line: string;
  contextAfter: string[];
}

/** 解析 source_ref 三态。 */
export function parseBasisRef(descriptor: ConfigDescriptor): BasisRef {
  const ref = descriptor.source_ref;
  let kind: BasisRefKind = 'file_line';
  let locator = ref;
  if (ref.startsWith('view:')) {
    kind = 'view_row';
    locator = ref;
  } else if (ref.includes('vendor-api')) {
    kind = 'api_field';
    locator = ref.split('#').at(-1) ?? ref;
  } else if (ref.includes('#L')) {
    kind = 'file_line';
    locator = ref.split('#').at(-1) ?? ref;
  }
  const normalized = normalizeLine(descriptor.item_path + '|' + descriptor.value);
  return { kind, locator, normalized, contextHash: hashText(normalized) };
}

function normalizeLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);
}

/**
 * 行号漂移校正：在重排后的文件行数组里按内容指纹重新定位。
 * 命中 → 新行号；定位不到 → null，调用方标 basis_drift 要求人工重锚。
 */
export function relocateByFingerprint(
  original: BasisRef,
  lines: string[],
): number | null {
  const target = original.normalized;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (normalizeLine(line) === target) return i + 1;
    // 指纹可能只覆盖配置项片段：包含关系也接受（避免整行文本微小差异导致漏锚）
    if (target.length > 4 && normalizeLine(line).includes(target)) return i + 1;
  }
  return null;
}

/** 抽取依据片段（原文行 + 上下文 ±2）。 */
export function extractSnippet(lines: string[], rowNumber: number): BasisSnippet | null {
  if (!Number.isInteger(rowNumber) || rowNumber < 1 || rowNumber > lines.length) return null;
  return {
    locator: `L${rowNumber}`,
    contextBefore: lines.slice(Math.max(0, rowNumber - 3), rowNumber - 1),
    line: lines[rowNumber - 1] ?? '',
    contextAfter: lines.slice(rowNumber, rowNumber + 2),
  };
}

/**越界行号被拒：返回 true 表示合法。 */
export function isLineInRange(line: number, totalLines: number): boolean {
  return Number.isInteger(line) && line >= 1 && line <= totalLines;
}
