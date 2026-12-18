/**
 * 导出件读取：把一张带多级合并表头的 xlsx 摊平成「叶标签 → 文本」的行序列。
 *
 * 摊平的规则只有一条：**两侧站点必须得到同一形状**。表头怎么合并、列叫什么，
 * 读出来之后都不该再影响对拍。
 */
import ExcelJS from 'exceljs';
import type { SheetReadResult } from './types.ts';

/** 单元格取值 → 纯文本。日期按本地日历日截断，不带时区漂移。 */
export function cellToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.error === 'string') return `#${obj.error}`;
    if ('result' in obj) return cellToText(obj.result);
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((run) => String((run as { text?: string }).text ?? '')).join('').trim();
    }
    if (typeof obj.text === 'string') return obj.text.trim();
    if (typeof obj.hyperlink === 'string') return obj.hyperlink;
  }
  return String(value);
}

/**
 * 表头块行数。
 *
 * 判定依据：顶行（第 1 行）上的合并区 —— 合并区最末行就是表头块的末行。
 * 只有横向分组表头（合并区止于第 1 行）时，叶表头在第 2 行，故至少取 2 行。
 * 完全无合并的导出件按单行表头处理。
 * 读不出表头块就报错，不静默按「第一行是表头」处理 —— 那会把分组行当列名。
 */
export function detectHeaderRows(sheet: ExcelJS.Worksheet): number {
  const merges = sheet.model.merges ?? [];
  let maxBottom = 0;
  for (const merge of merges) {
    const [top, bottom] = merge.split(':');
    if (!top || !bottom) continue;
    const topRow = Number(top.replace(/[A-Z]/g, ''));
    const bottomRow = Number(bottom.replace(/[A-Z]/g, ''));
    // 只看顶行落在第 1 行的合并区：那是表头分组，不是数据区合并
    if (topRow === 1 && bottomRow > maxBottom) maxBottom = bottomRow;
  }
  if (maxBottom === 0) return 1;
  return Math.max(2, maxBottom);
}

/** 叶标签 → 列号；与 columnPaths 配套使用，避免按位置反查列号。 */
type ColumnIndex = Record<string, number>;

/** 一行的表头路径：逐层取单元格值（合并从属格取主格值），跳过空值与连续重复。 */
function buildColumnPaths(
  sheet: ExcelJS.Worksheet,
  headerRows: number,
): { paths: Record<string, string>; index: ColumnIndex } {
  const paths: Record<string, string> = {};
  const index: ColumnIndex = {};
  const columnCount = sheet.columnCount;
  for (let col = 1; col <= columnCount; col += 1) {
    const parts: string[] = [];
    for (let row = 1; row <= headerRows; row += 1) {
      const text = cellToText(sheet.getRow(row).getCell(col).value);
      if (!text) continue;
      if (parts.length > 0 && parts[parts.length - 1] === text) continue;
      parts.push(text);
    }
    if (parts.length === 0) continue;
    const leaf = parts[parts.length - 1];
    if (leaf !== undefined && !(leaf in paths)) {
      paths[leaf] = parts.join('|');
      index[leaf] = col;
    }
  }
  return { paths, index };
}

/**
 * 读一张工作表。
 * @param filePath 导出件路径
 * @param worksheetName 指定工作表；缺省取第一张
 */
export async function readSheet(
  filePath: string,
  worksheetName?: string,
): Promise<SheetReadResult> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const sheet = worksheetName
    ? workbook.getWorksheet(worksheetName)
    : workbook.worksheets[0];
  if (!sheet) {
    throw new Error(`导出件读不出工作表：${filePath}${worksheetName ? ` / ${worksheetName}` : ''}`);
  }

  const headerRows = detectHeaderRows(sheet);
  const { paths: columnPaths, index: columnIndex } = buildColumnPaths(sheet, headerRows);
  const warnings: string[] = [];

  const leaves = Object.keys(columnPaths);
  if (leaves.length === 0) {
    throw new Error(`导出件读不出表头：${filePath}`);
  }
  const seen = new Set<string>();
  for (const leaf of leaves) {
    if (seen.has(leaf)) {
      warnings.push(`表头叶标签重复：${leaf}（以首个为准）`);
    }
    seen.add(leaf);
  }
  const leafIndex: number[] = leaves.map((leaf) => columnIndex[leaf] ?? 1);

  const rows: SheetReadResult['rows'] = [];
  const lastRow = sheet.rowCount;
  for (let r = headerRows + 1; r <= lastRow; r += 1) {
    const row = sheet.getRow(r);
    const cells: Record<string, string> = {};
    let rawParts: string[] = [];
    let nonEmpty = 0;
    for (const [leafPos, leaf] of leaves.entries()) {
      const text = cellToText(row.getCell(leafIndex[leafPos] ?? 1).value);
      cells[leaf] = text;
      if (text) {
        nonEmpty += 1;
        rawParts.push(text);
      }
    }
    if (nonEmpty === 0) continue; // 全空行：不是数据行
    rows.push({
      rowNumber: r,
      cells,
      paths: columnPaths,
      rawLine: rawParts.join(' | '),
    });
  }

  if (rows.length === 0) {
    warnings.push(`导出件表头块之后没有数据行：${filePath}`);
  }

  return {
    rows,
    headerRows,
    columnPaths,
    worksheetName: sheet.name,
    warnings,
  };
}
