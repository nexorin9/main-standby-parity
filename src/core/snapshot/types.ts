/**
 * 统一描述与原始行的类型定义。
 *
 * 这一层的核心主张：主站与灾备站是两个异构来源，导出件形态各不相同
 * （多级合并表头、缺列脏行、非 UTF-8 编码），但对拍之前必须先被压成
 * **同一个形状**，否则后面对不齐、依据行也指不回去。
 */

/** 站点标识：主站 / 灾备站。 */
export type Site = 'main' | 'standby';

/**
 * 配置项取值形态。
 * `unknown` 是刻意保留的一档：识别不出来的条目照样进产物、照样留依据行，
 * 只是形态待人工辨认 —— 认不出来不等于可以扔掉。
 */
export type DescriptorKind = 'scalar' | 'numeric' | 'list' | 'credential' | 'unknown';

/** 导出件里的原始行：单元格按展开后的表头索引，行号保留导出件里的真实行号。 */
export interface RawRow {
  /** 导出件中的真实行号（1 起）。差异依据行就指回这里。 */
  rowNumber: number;
  /** 表头叶标签 → 单元格文本；空单元格一律给 ''，不留 undefined。 */
  cells: Record<string, string>;
  /** 表头叶标签 → 完整表头路径（如 `业务系统|系统编码`）。 */
  paths: Record<string, string>;
  /** 该行的原始文本，用于依据行回指时展示上下文。 */
  rawLine: string;
}

/** 一行读出来的东西 + 读取过程中的可见问题。 */
export interface SheetReadResult {
  rows: RawRow[];
  /** 表头块占的行数（1 起，最末一行是叶表头）。 */
  headerRows: number;
  /** 叶标签 → 完整表头路径。 */
  columnPaths: Record<string, string>;
  /** 工作表名，进 source_ref。 */
  worksheetName: string;
  /** 读取期发现的问题（缺列、重名叶标签等），显式列出不静默吞掉。 */
  warnings: string[];
}

/**
 * 统一描述：两侧站点的配置项折成同一形状，供逐项对照。
 * 凭据类条目的 `value` 只保留 sha256 指纹，明文不出现在描述里。
 */
export interface ConfigDescriptor {
  site: Site;
  system_code: string;
  system_name: string;
  item_path: string;
  item_name: string;
  value: string;
  version: string;
  effective_at: string;
  /** 变更说明（备注列）：归类「故意不同」时的显式依据来源。 */
  change_note: string;
  kind: DescriptorKind;
  /** 依据行：导出件中的真实行号。 */
  basis_line: number;
  /** 来源引用：文件名 + 工作表名 + 行号。 */
  source_ref: string;
}
