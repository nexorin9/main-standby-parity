/**
 * 差异清单表格 —— 主屏主角。
 *
 * 视觉北极星：每条差异行左侧挂两枚角标（主站 / 灾备站），
 * 点开就是带行号的原始片段 —— 这一下是产品存在的理由。
 *
 * 表格纪律（uis/UI_BASELINE.md §核查类主界面）：
 *   粘性表头、行悬停、数值列右对齐 + tabular-nums、超长文本截断。
 */

import type { DiffState, SkeletonDiffRow } from '../data/skeletonFixtures.ts';
import { Icon } from './icons.tsx';

export interface DiffTableProps {
  rows: SkeletonDiffRow[];
  /** 当前选中的差异条目（骨架阶段只做选中态高亮）。 */
  selectedDiffId: string | null;
  onSelect: (diffId: string) => void;
  /** 点角标：打开某一侧的依据行。 */
  onOpenBasis: (diffId: string, site: 'main' | 'standby') => void;
}

const KIND_TONE: Record<string, 'danger' | 'warning' | 'info'> = {
  漏同步: 'danger',
  故意不同: 'warning',
  待确认: 'info',
};

const STATE_TEXT: Record<DiffState, string> = {
  open: '待确认',
  confirmed: '已确认',
  submitted: '已提交',
  ticketed: '待销号',
  closed: '已销号',
};

const STATE_TONE: Record<DiffState, string> = {
  open: 'info',
  confirmed: '',
  submitted: 'info',
  ticketed: 'warning',
  closed: 'success',
};

export function DiffTable({ rows, selectedDiffId, onSelect, onOpenBasis }: DiffTableProps) {
  return (
    <table class="diff-table" aria-label="主备配置差异清单">
      <thead>
        <tr>
          <th scope="col">依据行</th>
          <th scope="col">差异项</th>
          <th scope="col">主站值</th>
          <th scope="col">灾备站值</th>
          <th scope="col">归类</th>
          <th scope="col">影响面</th>
          <th scope="col">依据</th>
          <th scope="col">状态</th>
          <th scope="col" data-numeric="true">
            复拍次数
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.diffId}
            class="diff-row"
            data-kind={row.kind}
            data-selected={selectedDiffId === row.diffId ? 'true' : 'false'}
            onClick={() => onSelect(row.diffId)}
          >
            <td>
              <span class="basis-badges">
                <button
                  type="button"
                  class="basis-badge"
                  aria-pressed={selectedDiffId === row.diffId ? 'true' : 'false'}
                  title={`主站原文行 L${row.mainLine}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenBasis(row.diffId, 'main');
                  }}
                >
                  主 L{row.mainLine}
                </button>
                <button
                  type="button"
                  class="basis-badge"
                  aria-pressed={selectedDiffId === row.diffId ? 'true' : 'false'}
                  title={`灾备站原文行 L${row.standbyLine}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenBasis(row.diffId, 'standby');
                  }}
                >
                  备 L{row.standbyLine}
                </button>
              </span>
            </td>
            <td class="diff-cell--path">
              <div>{row.itemPath}</div>
              <div class="diff-cell--system">
                {row.systemCode} · {row.systemName}
              </div>
            </td>
            <td class="diff-cell--value">{row.mainValue}</td>
            <td class="diff-cell--value">{row.standbyValue}</td>
            <td>
              <span class={`chip chip--${KIND_TONE[row.kind] ?? 'info'}`}>
                <span class="chip__dot" />
                {row.kind}
              </span>
            </td>
            <td>{row.impact}</td>
            <td>
              <span class="diff-cell--system">
                {row.ruleId} · {row.clause}
              </span>
            </td>
            <td>
              <span class={STATE_TONE[row.state] ? `chip chip--${STATE_TONE[row.state]}` : 'chip'}>
                <span class="chip__dot" />
                {STATE_TEXT[row.state]}
              </span>
            </td>
            <td data-numeric="true">{row.recheckCount}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 表格头部的工具区（筛选与导出占位，骨架阶段只有结构）。 */
export function TableToolbar({ diffCount, pendingCount }: { diffCount: number; pendingCount: number }) {
  return (
    <div class="panel__head">
      <h2 class="panel__title">差异清单</h2>
      <span class="panel__count">
        共 {diffCount} 条 · 待确认 {pendingCount} 条
      </span>
      <div class="app-header__spacer" />
      <button type="button" class="btn btn--secondary">
        <Icon name="sliders" size="sm" />
        归类筛选
      </button>
      <button type="button" class="btn btn--secondary" disabled>
        <Icon name="file" size="sm" />
        导出整改单附件
      </button>
    </div>
  );
}
