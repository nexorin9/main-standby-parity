/**
 * 提交预览与回执展示（task 51 / 52）：主路径最后一公里。
 *
 * 提交预览：待提交清单（未确认项标灰并标注原因）+ 影响的批次号与规则集版本。
 * 回执展示：提交后状态条显示回执号与条数，可回看该批次产生的全部工单。
 * 一屏一个主角：默认收起，只在点「提交预览」时展开，不抢差异清单。
 */
import { useState } from 'preact/hooks';
import type { InjectedPayload } from '../data/liveData.ts';
import { Icon } from './icons.tsx';

export interface SubmitPanelProps {
  payload: InjectedPayload;
}

export function SubmitPanel({ payload }: SubmitPanelProps) {
  const [open, setOpen] = useState(false);
  const confirmed = payload.submitPreview.filter((p) => p.confirmed);
  const unconfirmed = payload.submitPreview.filter((p) => !p.confirmed);

  if (!open) {
    return (
      <button type="button" class="btn btn--secondary submit-trigger" onClick={() => setOpen(true)}>
        <Icon name="file" size="sm" />
        提交预览（{confirmed.length} 条待提交）
      </button>
    );
  }

  return (
    <section class="submit-panel" aria-label="提交预览">
      <div class="submit-panel__head">
        <div>
          <h3 class="submit-panel__title">提交预览</h3>
          <p class="submit-panel__meta">
            批次 {payload.batch.batchRef} · 规则集 {payload.batch.ruleset} · 已确认 {confirmed.length} 条 · 未确认 {unconfirmed.length} 条
          </p>
        </div>
        <div class="app-header__spacer" />
        <button type="button" class="icon-btn" aria-label="关闭提交预览" onClick={() => setOpen(false)}>
          <Icon name="close" size="md" />
        </button>
      </div>

      <div class="submit-panel__body">
        <h4 class="submit-panel__section">待提交（{confirmed.length}）</h4>
        {confirmed.length === 0 ? (
          <p class="submit-panel__empty">暂无已确认条目。先在差异清单里逐条确认归类。</p>
        ) : (
          <ul class="submit-list">
            {confirmed.map((p) => (
              <li class="submit-list__item" key={p.diffId}>
                <Icon name="check" size="sm" />
                <span>{p.itemPath}</span>
              </li>
            ))}
          </ul>
        )}

        {unconfirmed.length > 0 && (
          <>
            <h4 class="submit-panel__section submit-panel__section--muted">未确认（{unconfirmed.length}，不进入提交 body）</h4>
            <ul class="submit-list">
              {unconfirmed.map((p) => (
                <li class="submit-list__item submit-list__item--blocked" key={p.diffId}>
                  <Icon name="lock" size="sm" />
                  <span>{p.itemPath}</span>
                  <span class="submit-list__reason">{p.reason}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {payload.receipts.length > 0 && (
        <div class="submit-panel__receipts">
          <h4 class="submit-panel__section">本批回执（{payload.receipts.length}）</h4>
          <ul class="receipt-list">
            {payload.receipts.map((r) => (
              <li class="receipt-list__item" key={r.diffId}>
                <code>{r.receiptNo}</code>
                <span class="receipt-list__diff">{r.diffId}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
