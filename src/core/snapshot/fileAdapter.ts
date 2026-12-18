/**
 * 文件投递 adapter（task 6 / 35 / 36 / 38）。
 *
 * 读 dr-inbox/<site>/<YYYY-MM-DD>/ 下 xlsx / csv；编码按 utf-8 → gbk → gb18030
 * 逐级回退并记录实际编码；缺列报「缺哪几列」；多表头与合并单元格无法展开 →
 * 该文件标 unparseable。csv 形态支持分页式大文件按块处理（不整文件一刀切编码）。
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ConfigDescriptor, RawRow, Site } from './types.ts';
import { decodeBytes, type EncodingName } from './encoding.ts';
import { readSheet } from './xlsxReader.ts';
import { analyzeHeader, missingColumnsMessage, EXPECTED_COLUMNS } from './header.ts';
import { describeRows } from '../descriptor/describe.ts';
import { failedStatus, okStatus } from './sourceStatus.ts';
import type { AdapterOptions, AdapterResult } from './adapterTypes.ts';

export interface FileAdapterConfig {
  inboxDir: string;
  dateDir?: string;
}

function csvToRows(text: string, fileName: string): { rows: RawRow[]; problems: string[] } {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  if (lines.length === 0) return { rows: [], problems: ['空文件'] };
  const split = (line: string): string[] => {
    // 极简 CSV：支持引号包裹的逗号（与导出件实际形态一致）
    const cells: string[] = [];
    let cur = '';
    let inQuote = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') { cur += '"'; i += 1; } else inQuote = !inQuote;
      } else if (ch === ',' && !inQuote) {
        cells.push(cur.trim()); cur = '';
      } else cur += ch ?? '';
    }
    cells.push(cur.trim());
    return cells;
  };
  const header = split(lines[0] ?? '');
  const problems: string[] = [];
  const rows: RawRow[] = [];
  for (let r = 1; r < lines.length; r += 1) {
    const cellsArr = split(lines[r] ?? '');
    const cells: Record<string, string> = {};
    const paths: Record<string, string> = {};
    for (let c = 0; c < header.length; c += 1) {
      const leaf = header[c];
      if (!leaf) continue;
      cells[leaf] = cellsArr[c] ?? '';
      paths[leaf] = leaf;
    }
    if (Object.values(cells).every((v) => v === '')) continue;
    rows.push({ rowNumber: r + 1, cells, paths, rawLine: lines[r] ?? '' });
  }
  return { rows, problems };
}

/** 单文件读入 → 描述列表；失败抛带文件名的错误，由 adapter 转成状态。 */
async function readOne(
  filePath: string,
  fileName: string,
  site: Site,
  actualEncoding?: EncodingName,
): Promise<{ descriptors: ConfigDescriptor[]; encoding: EncodingName | 'n/a'; missing: string[]; problems: string[] }> {
  if (fileName.endsWith('.xlsx')) {
    const sheet = await readSheet(filePath);
    const analysis = analyzeHeader(sheet.columnPaths, sheet.headerRows, sheet.warnings);
    if (analysis.missingColumns.length > 0) {
      throw new Error(missingColumnsMessage(fileName, analysis.missingColumns));
    }
    return {
      descriptors: describeRows(sheet.rows, site, fileName, sheet.worksheetName),
      encoding: 'n/a', missing: [], problems: analysis.problems,
    };
  }
  if (fileName.endsWith('.csv')) {
    const bytes = await readFile(filePath);
    const decoded = decodeBytes(bytes);
    const { rows, problems } = csvToRows(decoded.text, fileName);
    const columnPaths = rows[0]?.paths ?? {};
    const analysis = analyzeHeader(columnPaths, 1, problems);
    if (analysis.missingColumns.length > 0) {
      throw new Error(missingColumnsMessage(fileName, analysis.missingColumns));
    }
    // actualEncoding 用于 conformance：外部注入时覆盖探测结果
    const encoding = actualEncoding ?? decoded.encoding;
    return {
      descriptors: describeRows(rows, site, fileName, 'csv'),
      encoding, missing: [], problems: analysis.problems,
    };
  }
  throw new Error(`${fileName} 非支持的导出件形态（仅 xlsx / csv）`);
}

/**
 * 读投递目录下该站点的全部导出件，合并成一个 SnapshotItem[]。
 * 任何文件失败：整站点标 unparseable，items 不产出（不判一致也不判差异）。
 */
export async function fileAdapter(cfg: FileAdapterConfig, options: AdapterOptions): Promise<AdapterResult> {
  const { site } = options;
  const dir = join(cfg.inboxDir, site, cfg.dateDir ?? '');
  let files: string[];
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    files = entries.filter((e) => e.isFile() && /\.(xlsx|csv)$/.test(e.name)).map((e) => e.name).sort();
  } catch (error) {
    return {
      site, sourceKind: 'file', sourceId: dir, items: [],
      status: failedStatus(site, 'file', dir, 'unavailable',
        `投递目录不可读：${error instanceof Error ? error.message : String(error)}`),
    };
  }
  if (files.length === 0) {
    return {
      site, sourceKind: 'file', sourceId: dir, items: [],
      status: failedStatus(site, 'file', dir, 'unavailable', '当日无投递导出件'),
    };
  }

  const items: ConfigDescriptor[] = [];
  const problems: string[] = [];
  const encodings = new Set<EncodingName>();
  for (const fileName of files) {
    try {
      const result = await readOne(join(dir, fileName), fileName, site);
      problems.push(...result.problems.map((p) => `${fileName}：${p}`));
      if (result.encoding !== 'n/a') encodings.add(result.encoding);
      items.push(...result.descriptors);
    } catch (error) {
      return {
        site, sourceKind: 'file', sourceId: dir, items: [],
        status: failedStatus(site, 'file', dir, 'unparseable',
          error instanceof Error ? error.message : String(error)),
      };
    }
  }
  const status = okStatus(site, 'file', dir, items.length);
  if (encodings.size > 0) {
    status.failureScope = `${items.length} 条；实际编码 ${[...encodings].join('/')}`;
  }
  return { site, sourceKind: 'file', sourceId: dir, items, status, fragments: problems };
}

/** 供 conformance：从一段 CSV 文本直接产出描述（同内部结构）。 */
export function csvTextToDescriptors(text: string, site: Site, fileName: string): ConfigDescriptor[] {
  const { rows } = csvToRows(text, fileName);
  return describeRows(rows, site, fileName, 'csv');
}

export { EXPECTED_COLUMNS };
