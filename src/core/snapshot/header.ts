/**
 * 表头处理（task 35）：多级合并表头展开 + 缺列检测 + 超长字段截断。
 *
 * 解析失败要给出「缺哪几列」「哪个文件第几行」这种能照着改的提示，
 * 而不是一句「解析失败」。
 */

/** 期望列清单：两侧导出件都要有这些叶标签才能进对拍。 */
export const EXPECTED_COLUMNS = [
  '系统编码', '系统名称', '配置项路径', '配置项名称',
  '当前取值', '版本号', '生效时间',
] as const;

export interface HeaderAnalysis {
  /** 叶标签 → 完整路径。 */
  columnPaths: Record<string, string>;
  /** 相对期望列缺了哪几列。 */
  missingColumns: string[];
  /** 识别出的表头行数。 */
  headerRows: number;
  /** 无法展开的多级表头问题（如合并区跨行错位）。 */
  problems: string[];
}

/**
 * 从「叶标签 → 路径」分析表头齐备性。
 * 缺列显式列出，不静默按空串处理 —— 缺了版本列的导出件会把所有版本判成一致。
 */
export function analyzeHeader(
  columnPaths: Record<string, string>,
  headerRows: number,
  problems: string[] = [],
): HeaderAnalysis {
  const leaves = new Set(Object.keys(columnPaths));
  const missingColumns = EXPECTED_COLUMNS.filter((col) => !leaves.has(col));
  return { columnPaths, missingColumns, headerRows, problems: [...problems] };
}

/** 缺列时给可照着改的错误提示。 */
export function missingColumnsMessage(fileName: string, missing: string[]): string {
  return `${fileName} 缺列：${missing.join('、')}（请补齐这些列后重投）`;
}

export interface TruncateResult {
  text: string;
  originalLength: number;
  truncated: boolean;
  sha256?: string;
}

/** 超长字段：保留前 N 字符 + 记录原长度与哈希，不静默截断。 */
export function truncateField(value: string, max: number): TruncateResult {
  if (value.length <= max) {
    return { text: value, originalLength: value.length, truncated: false };
  }
  return {
    text: value.slice(0, max),
    originalLength: value.length,
    truncated: true,
    // 哈希在调用侧算（避免 header.ts 依赖 node:crypto 便于纯函数测试）；这里留占位由调用方填
  };
}
