/**
 * 内置调度器（task 13 / 53）：每日跑批 + 事件触发重跑 + 崩溃恢复。
 *
 * 调度逻辑做成纯函数，便于测试；Electron 主进程只负责定时调用与时钟驱动。
 * 调度幂等：同一时刻重复触发只跑一批（重叠时拒绝并记日志，不并发跑批）。
 * 事件触发：投递目录新增文件 → 防抖 + 合并短时间多次变更 → 触发一次增量对拍。
 */

export interface SchedulerConfig {
  /** 每日跑批时刻 HH:mm。 */
  dailyAt: string;
  /** 事件触发防抖窗口（毫秒）。 */
  debounceMs: number;
}

export type TriggerReason = 'scheduled' | 'event' | 'manual' | 'recovery';

export interface TriggerDecision {
  accept: boolean;
  reason: TriggerReason;
  code?: string;
  detail: string;
}

/** 重叠拒绝：同一时刻或上一批未收口时拒绝并发跑批。 */
export function decideTrigger(
  reason: TriggerReason,
  running: boolean,
  lastKey: string,
  thisKey: string,
): TriggerDecision {
  if (running) {
    return { accept: false, reason, code: 'E_OVERLAP_RUN', detail: '上一批未收口，拒绝并发跑批（不并发）' };
  }
  if (reason === 'scheduled' && lastKey === thisKey) {
    return { accept: false, reason, code: 'E_DUPLICATE_SCHEDULE', detail: '同一时刻已触发过，调度幂等拒绝' };
  }
  return { accept: true, reason, detail: `接受触发：${reason}` };
}

/** 当日调度键：日期 + 时刻（用于幂等判重）。 */
export function scheduleKey(at: Date, dailyAt: string): string {
  const y = at.getFullYear();
  const m = String(at.getMonth() + 1).padStart(2, '0');
  const d = String(at.getDate()).padStart(2, '0');
  return `${y}${m}${d}@${dailyAt}`;
}

/** 是否到点：当前 HH:mm >= dailyAt 且尚未跑过。 */
export function isDue(now: Date, dailyAt: string, lastKey: string): boolean {
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return hhmm >= dailyAt && lastKey !== scheduleKey(now, dailyAt);
}

/**
 * 防抖：短时间内多次目录变更合并成一次触发。
 * 返回是否应当触发（距上次变更 >= debounceMs）。
 */
export function shouldTriggerOnChange(nowMs: number, lastChangeMs: number | null, debounceMs: number): boolean {
  if (lastChangeMs === null) return true;
  return nowMs - lastChangeMs >= debounceMs;
}

/** 崩溃恢复：扫描未收口批次（error / interrupted / running 残留）→ 需接上。 */
export function needsRecovery(batchStates: string[]): string[] {
  return batchStates.filter((s) => s === 'error' || s === 'interrupted' || s === 'running');
}

export interface DirectoryChange {
  path: string;
  atMs: number;
}

/**
 * 目录事件防抖：相邻变更间隔 < debounceMs 合并成一批，只触发一次重跑。
 * 返回值是按窗口聚合后的文件路径组；空组不会出现。
 */
export function debounceClusters(changes: DirectoryChange[], debounceMs: number): string[][] {
  const sorted = [...changes].sort((a, b) => a.atMs - b.atMs);
  const clusters: DirectoryChange[][] = [];
  let current: DirectoryChange[] = [];
  for (const change of sorted) {
    const previous = current[current.length - 1];
    if (previous && change.atMs - previous.atMs >= debounceMs) {
      clusters.push(current);
      current = [];
    }
    current.push(change);
  }
  if (current.length > 0) clusters.push(current);
  return clusters.map((cluster) => [...new Set(cluster.map((c) => c.path))]);
}

/** 失败批次对界面可见：error / interrupted 原样列出，不被下一批覆盖。 */
export function visibleFailedBatches(batchStates: Array<{ batchRef: string; state: string }>): string[] {
  return batchStates
    .filter((b) => b.state === 'error' || b.state === 'interrupted')
    .map((b) => b.batchRef);
}
