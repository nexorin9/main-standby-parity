/**
 * 批次状态条。
 *
 * 层级定位：这是**配角**。差异清单才是主角，所以状态条用小号数字 + 单行标签，
 * 不做色块，不抢主区的视觉权重。
 */

import type { SkeletonBatch } from '../data/skeletonFixtures.ts';
import { Icon } from './icons.tsx';

export interface BatchBarProps {
  batch: SkeletonBatch;
}

export function BatchBar({ batch }: BatchBarProps) {
  return (
    <section class="batch-bar" aria-label="批次状态条">
      <div class="batch-bar__stat">
        <span class="batch-bar__label">批次</span>
        <span class="batch-bar__value batch-bar__value--muted">
          <Icon name="compare" size="sm" />
          {batch.batchRef}
        </span>
      </div>

      <div class="batch-bar__stat">
        <span class="batch-bar__label">新增差异</span>
        <span class="batch-bar__value">{batch.newDiffCount}</span>
      </div>

      <div class="batch-bar__stat">
        <span class="batch-bar__label">待确认</span>
        <span class="batch-bar__value">{batch.pendingCount}</span>
      </div>

      <div class="batch-bar__stat">
        <span class="batch-bar__label">失败来源</span>
        <span class="batch-bar__value">{batch.failedSourceCount}</span>
      </div>

      <div class="batch-bar__stat">
        <span class="batch-bar__label">已销号</span>
        <span class="batch-bar__value">{batch.closedCount}</span>
      </div>

      <div class="batch-bar__meta">
        <span class="chip chip--danger">
          <span class="chip__dot" />
          灾备站配置库未覆盖
        </span>
        <span>
          跑批时间 <code>{batch.startedAt}</code>
        </span>
        <span>
          规则集 <code>{batch.ruleset}</code>
        </span>
      </div>
    </section>
  );
}
