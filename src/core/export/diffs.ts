/**
 * 差异清单导出：CSV。
 *
 * 清单与写回 body 必须逐条相等（同一谓词），所以导出列是后续整改单附件与
 * 提交 body 的唯一数据源 —— 这里多写一列，提交时就多一列的说不清。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { DiffItem } from '../align/compare.ts';

export const DIFF_CSV_COLUMNS = [
  'diff_id',
  'batch_ref',
  'site_pair',
  'align_key',
  'system_code',
  'item_path',
  'item_name',
  'diff_type',
  'diff_kind',
  'left_value',
  'right_value',
  'left_version',
  'right_version',
  'left_source_ref',
  'right_source_ref',
  'left_basis_line',
  'right_basis_line',
  'rule_id',
  'basis',
  'change_note',
  'state',
] as const;

function csvCell(value: string | number): string {
  const text = String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** 差异条目 → CSV 文本。 */
export function diffsToCsv(diffs: DiffItem[]): string {
  const lines = [DIFF_CSV_COLUMNS.join(',')];
  for (const diff of diffs) {
    lines.push(DIFF_CSV_COLUMNS.map((column) => csvCell(diff[column])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

/** 落盘差异清单；目录不存在就建。 */
export async function writeDiffsCsv(outPath: string, diffs: DiffItem[]): Promise<void> {
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, diffsToCsv(diffs), 'utf8');
}
