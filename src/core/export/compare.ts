/**
 * 复拍对比表导出（task 50）：一眼看出修了什么、没修什么、新增了什么。
 *
 * 新增 / 已修 / 仍存在 / 已销号 四种状态分开，销号的单独一组。
 * 对照表带规则集版本与批次号（可追溯）。
 */
export type CompareStatus = '新增' | '已修' | '仍存在' | '已销号';

export interface CompareRow {
  diff_id: string;
  align_key: string;
  item_path: string;
  previous_verdict: string;
  current_verdict: string;
  status: CompareStatus;
  previous_batch: string;
  current_batch: string;
}

export interface CompareInput {
  diff_id: string;
  align_key: string;
  item_path: string;
  previous?: string;
  current?: string;
  closed?: boolean;
}

/** 两批 / 三批对照：逐 diff_id 比上批与本批结论。 */
export function buildCompareRows(
  items: CompareInput[],
  previousBatch: string,
  currentBatch: string,
): { rows: CompareRow[]; groups: Record<CompareStatus, CompareRow[]> } {
  const rows: CompareRow[] = items.map((item) => {
    let status: CompareStatus;
    if (item.closed) status = '已销号';
    else if (!item.previous && item.current) status = '新增';
    else if (item.previous && !item.current) status = '已修';
    else if (item.previous && item.current) status = '仍存在';
    else status = '已修';
    return {
      diff_id: item.diff_id, align_key: item.align_key, item_path: item.item_path,
      previous_verdict: item.previous ?? '—', current_verdict: item.current ?? '—',
      status, previous_batch: previousBatch, current_batch: currentBatch,
    };
  });
  const order: CompareStatus[] = ['新增', '已修', '仍存在', '已销号'];
  const groups = {
    '新增': rows.filter((r) => r.status === '新增'),
    '已修': rows.filter((r) => r.status === '已修'),
    '仍存在': rows.filter((r) => r.status === '仍存在'),
    '已销号': rows.filter((r) => r.status === '已销号'),
  } as Record<CompareStatus, CompareRow[]>;
  // 已销号单独分组排在最后
  const sorted = order.flatMap((s) => groups[s]);
  return { rows: sorted, groups };
}

const COLUMNS: (keyof CompareRow)[] = [
  'diff_id', 'align_key', 'item_path', 'previous_verdict', 'current_verdict',
  'status', 'previous_batch', 'current_batch',
];

export function compareToCsv(rows: CompareRow[], ruleSetVersion: string): string {
  const lines = [
    `规则集版本,${ruleSetVersion}`,
    `# 状态分组：新增 / 已修 / 仍存在 / 已销号（已销号单列一组）`,
    COLUMNS.join(','),
  ];
  for (const row of rows) lines.push(COLUMNS.map((c) => String(row[c])).join(','));
  return `${lines.join('\n')}\n`;
}
