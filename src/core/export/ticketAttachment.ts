/**
 * 整改单附件导出（task 49）：能直接贴进工单的一次性交付物。
 *
 * 含两侧原文行、依据条款、影响面与建议动作。xlsx + csv 双格式；
 * 导出行数与差异条目数一致；不含患者可识别明细与明文凭据。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import ExcelJS from 'exceljs';
import type { DiffItem } from '../align/compare.ts';
import type { Classification } from '../classify/classifier.ts';
import type { ImpactMapping } from '../impact/impactMap.ts';

export interface AttachmentRow {
  批次号: string;
  差异项: string;
  主站值: string;
  灾备站值: string;
  归类: string;
  依据行号: string;
  条款号: string;
  影响面: string;
  责任系统: string;
  建议动作: string;
}

export const ATTACHMENT_COLUMNS: (keyof AttachmentRow)[] = [
  '批次号', '差异项', '主站值', '灾备站值', '归类', '依据行号',
  '条款号', '影响面', '责任系统', '建议动作',
];

/** DiffItem → 附件行（唯一数据源：清单与正文版同源）。 */
export function toAttachmentRow(
  diff: DiffItem,
  classification: Classification,
  impact: ImpactMapping,
  suggestion: string,
): AttachmentRow {
  return {
    批次号: diff.batch_ref,
    差异项: `${diff.system_code}::${diff.item_path}（${diff.diff_type}）`,
    主站值: diff.left_value || '（空）',
    灾备站值: diff.right_value || '（空）',
    归类: classification,
    依据行号: `主站L${diff.left_basis_line || '?'}/灾备站L${diff.right_basis_line || '?'}`,
    条款号: diff.rule_id,
    影响面: impact.domain,
    责任系统: impact.owner,
    建议动作: suggestion,
  };
}

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function attachmentToCsv(rows: AttachmentRow[]): string {
  const lines = [ATTACHMENT_COLUMNS.join(',')];
  for (const row of rows) {
    lines.push(ATTACHMENT_COLUMNS.map((col) => csvCell(String(row[col]))).join(','));
  }
  return `${lines.join('\n')}\n`;
}

/** 工单正文纯文本版（可直接粘贴），字段与表格版同源。 */
export function attachmentToText(rows: AttachmentRow[]): string {
  const lines = [`主备口径整改单（共 ${rows.length} 条）`, ''];
  rows.forEach((row, i) => {
    lines.push(`${i + 1}. ${row.差异项}`);
    lines.push(`   归类：${row.归类}｜依据：${row.依据行号}｜条款：${row.条款号}`);
    lines.push(`   主站：${row.主站值}｜灾备站：${row.灾备站值}`);
    lines.push(`   影响面：${row.影响面}｜责任系统：${row.责任系统}｜建议：${row.建议动作}`);
  });
  return `${lines.join('\n')}\n`;
}

/** 明文凭据扫描：附件不得含 sha256 指纹以外的口令原文。 */
export function assertNoPlaintext(rows: AttachmentRow[], secrets: string[]): boolean {
  const text = JSON.stringify(rows);
  return secrets.every((s) => !text.includes(s));
}

export async function writeAttachmentCsv(path: string, rows: AttachmentRow[]): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, attachmentToCsv(rows), 'utf8');
}

export async function writeAttachmentXlsx(path: string, rows: AttachmentRow[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('整改单附件');
  ws.addRow([...ATTACHMENT_COLUMNS]);
  for (const row of rows) ws.addRow(ATTACHMENT_COLUMNS.map((col) => row[col]));
  await mkdir(dirname(path), { recursive: true });
  const buffer = await wb.xlsx.writeBuffer();
  await writeFile(path, Buffer.from(buffer));
}
