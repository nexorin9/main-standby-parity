/**
 * 主屏工作台（接业务 + 保留骨架回退）。
 *
 * 一屏一个主角：差异清单。批次状态条是配角，依据行抽屉是配角，页头只保留一个 primary 按钮。
 * 有 window.__MSP_DATA__ 注入时渲染真实批次结论；无注入时回退骨架夹具（保留截图能力）。
 */
import { useState } from 'preact/hooks';
import { BatchBar } from '../components/batchBar.tsx';
import { BasisDrawer } from '../components/basisDrawer.tsx';
import { DiffTable, TableToolbar } from '../components/diffTable.tsx';
import { PaginatedDiffTable } from '../components/paginatedTable.tsx';
import { SubmitPanel } from '../components/submitPanel.tsx';
import { Icon } from '../components/icons.tsx';
import { EmptyPanel, ErrorPanel, LoadingPanel } from '../components/states.tsx';
import {
  SKELETON_BATCH,
  SKELETON_DIFF_ROWS,
  SKELETON_ERROR,
  type SkeletonBatch,
  type SkeletonDiffRow,
} from '../data/skeletonFixtures.ts';
import {
  readInjected, injectedToBatch, injectedToRow, closedGroupRows, type InjectedPayload,
} from '../data/liveData.ts';

export type WorkbenchState = 'full' | 'loading' | 'empty' | 'error';

export interface WorkbenchProps {
  state: WorkbenchState;
  drawer?: 'main' | 'standby' | null;
}

interface ViewData {
  batch: SkeletonBatch;
  rows: SkeletonDiffRow[];
  sourceMain: string;
  sourceStandby: string;
  payload: InjectedPayload | null;
}

function resolveData(state: WorkbenchState): ViewData {
  const injected = readInjected();
  if (injected) {
    return {
      batch: injectedToBatch(injected),
      rows: state === 'full' ? injected.rows.map(injectedToRow) : [],
      sourceMain: injected.rows[0]?.mainSourceRef ?? '—',
      sourceStandby: injected.rows[0]?.standbySourceRef ?? '—',
      payload: injected,
    };
  }
  return {
    batch: SKELETON_BATCH,
    rows: state === 'full' ? SKELETON_DIFF_ROWS : [],
    sourceMain: 'export-main.xlsx › 结算清单',
    sourceStandby: 'export-standby.xlsx › 结算清单',
    payload: null,
  };
}

export function Workbench({ state, drawer = null }: WorkbenchProps) {
  const data = resolveData(state);
  const displayRows = data.rows;
  const [selectedDiffId, setSelectedDiffId] = useState<string | null>(
    drawer ? displayRows[0]?.diffId ?? null : null,
  );
  const [basisSide, setBasisSide] = useState<'main' | 'standby'>(drawer ?? 'main');
  const [drawerOpen, setDrawerOpen] = useState(drawer !== null);
  const [showClosed, setShowClosed] = useState(false);

  const selectedRow = displayRows.find((row) => row.diffId === selectedDiffId) ?? null;
  const closedRows = data.payload ? closedGroupRows(data.payload) : displayRows.filter((r) => r.state === 'closed');

  const openBasis = (diffId: string, side: 'main' | 'standby') => {
    setSelectedDiffId(diffId);
    setBasisSide(side);
    setDrawerOpen(true);
  };

  return (
    <div class="app-shell">
      <header class="app-header">
        <div class="app-header__brand">
          <span class="app-header__title">主备配置对照系统</span>
          <span class="app-header__env">灾备就绪度 · 每日跑批</span>
        </div>
        <div class="app-header__spacer" />
        {data.payload && <SubmitPanel payload={data.payload} />}
        <button type="button" class="btn btn--primary" onClick={() => undefined}>
          <Icon name="play" size="sm" />
          立即跑批
        </button>
        <button type="button" class="icon-btn" aria-label="运行设置">
          <Icon name="sliders" size="md" />
        </button>
      </header>

      <BatchBar batch={data.batch} />
      {data.payload && data.payload.conclusion && (
        <div class="conclusion-bar" role="status">
          <Icon name="shield" size="sm" />
          <span>{data.payload.conclusion}</span>
        </div>
      )}

      <main class={drawerOpen ? 'workbench workbench--drawer-open' : 'workbench'}>
        <section class="panel panel--table">
          {state === 'full' && (
            <>
              <TableToolbar diffCount={displayRows.length} pendingCount={data.batch.pendingCount} />
              {closedRows.length > 0 && (
                <button type="button" class="closed-toggle" aria-pressed={showClosed} onClick={() => setShowClosed(!showClosed)}>
                  <Icon name="layers" size="sm" />
                  {showClosed ? '收起已销号分组' : `展开已销号分组（${closedRows.length} 条）`}
                </button>
              )}
              <div class="panel__body">
                {showClosed ? (
                  <>
                    <div class="group-label">已销号（复拍确认后自动进入本组）</div>
                    <DiffTable
                      rows={closedRows}
                      selectedDiffId={selectedDiffId}
                      onSelect={setSelectedDiffId}
                      onOpenBasis={openBasis}
                    />
                  </>
                ) : (
                  <PaginatedDiffTable
                    rows={displayRows}
                    selectedDiffId={selectedDiffId}
                    onSelect={setSelectedDiffId}
                    onOpenBasis={openBasis}
                  />
                )}
              </div>
            </>
          )}

          {state === 'loading' && (
            <>
              <TableToolbar diffCount={0} pendingCount={0} />
              <div class="panel__body"><LoadingPanel done={1180} total={2044} /></div>
            </>
          )}

          {state === 'empty' && (
            <>
              <TableToolbar diffCount={0} pendingCount={0} />
              <div class="panel__body"><EmptyPanel onRun={() => undefined} /></div>
            </>
          )}

          {state === 'error' && (
            <>
              <TableToolbar diffCount={0} pendingCount={0} />
              <div class="panel__body">
                <ErrorPanel
                  code={SKELETON_ERROR.code}
                  title={data.payload?.failedSources.length ? `${data.payload.failedSources.length} 个来源未覆盖，本轮未参与对拍` : SKELETON_ERROR.title}
                  desc={SKELETON_ERROR.desc}
                  hints={SKELETON_ERROR.hints}
                  onRetry={() => undefined}
                />
              </div>
            </>
          )}
        </section>

        {state === 'full' && drawerOpen && (
          <BasisDrawer row={selectedRow} site={basisSide} onClose={() => setDrawerOpen(false)}
            sourceMain={data.sourceMain} sourceStandby={data.sourceStandby} />
        )}
      </main>
    </div>
  );
}
