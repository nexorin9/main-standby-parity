/**
 * 分页表格包装（task 51）：>200 行分页，粘性表头与行悬停保持。
 * 每页只渲染一页行数，不一次渲染全量。
 */
import { useState } from 'preact/hooks';
import type { SkeletonDiffRow } from '../data/skeletonFixtures.ts';
import { DiffTable } from './diffTable.tsx';
import { Icon } from './icons.tsx';

const PAGE_SIZE = 200;

export interface PaginatedDiffTableProps {
  rows: SkeletonDiffRow[];
  selectedDiffId: string | null;
  onSelect: (diffId: string) => void;
  onOpenBasis: (diffId: string, site: 'main' | 'standby') => void;
}

export function PaginatedDiffTable(props: PaginatedDiffTableProps) {
  const [page, setPage] = useState(0);
  const { rows } = props;
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages - 1);
  const slice = rows.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  return (
    <div>
      <DiffTable
        rows={slice}
        selectedDiffId={props.selectedDiffId}
        onSelect={props.onSelect}
        onOpenBasis={props.onOpenBasis}
      />
      {rows.length > PAGE_SIZE && (
        <nav class="pagination" aria-label="差异清单分页">
          <button type="button" class="btn btn--ghost" disabled={current === 0} onClick={() => setPage(current - 1)}>
            <Icon name="compare" size="sm" />
            上一页
          </button>
          <span class="pagination__info">
            第 {current + 1} / {totalPages} 页 · 共 {rows.length} 条（每页 {PAGE_SIZE}）
          </span>
          <button type="button" class="btn btn--ghost" disabled={current >= totalPages - 1} onClick={() => setPage(current + 1)}>
            下一页
            <Icon name="compare" size="sm" />
          </button>
        </nav>
      )}
    </div>
  );
}
