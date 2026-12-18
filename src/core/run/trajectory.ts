/**
 * 逐项轨迹（task 40）：批次号 → 对拍项 → 轨迹 → 收口。
 * 轨迹结构 {item_id, status, steps[], duration_ms, error_code}，按批次可回看。
 * 逐项失败只标该项，不中断整批（与来源级失败区分）。
 */
export type ItemStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface Trajectory {
  item_id: string;
  status: ItemStatus;
  steps: string[];
  duration_ms: number;
  error_code: string;
}

export interface RunContext {
  batchRef: string;
  trajectories: Map<string, Trajectory>;
}

export function createRun(itemIds: string[]): RunContext {
  const trajectories = new Map<string, Trajectory>();
  for (const id of itemIds) {
    trajectories.set(id, { item_id: id, status: 'pending', steps: [], duration_ms: 0, error_code: '' });
  }
  return { batchRef: '', trajectories };
}

export function startItem(ctx: RunContext, itemId: string): void {
  const t = ctx.trajectories.get(itemId);
  if (t) { t.status = 'running'; t.steps.push('start'); }
}

export function stepItem(ctx: RunContext, itemId: string, step: string): void {
  ctx.trajectories.get(itemId)?.steps.push(step);
}

export function finishItem(ctx: RunContext, itemId: string, ok: boolean, errorCode = '', durationMs = 0): void {
  const t = ctx.trajectories.get(itemId);
  if (t) {
    t.status = ok ? 'completed' : 'failed';
    t.error_code = errorCode;
    t.duration_ms = durationMs;
    t.steps.push(ok ? 'done' : `error:${errorCode}`);
  }
}

/** 只补 pending 项：续跑处理条数 = 剩余 pending 数，不重复计账。 */
export function pendingItems(ctx: RunContext): string[] {
  return [...ctx.trajectories.entries()]
    .filter(([, t]) => t.status === 'pending' || t.status === 'running' || t.status === 'failed')
    .map(([id]) => id)
    .sort();
}

export function trajectorySummary(ctx: RunContext): {
  total: number; completed: number; failed: number; pending: number;
} {
  const values = [...ctx.trajectories.values()];
  return {
    total: values.length,
    completed: values.filter((t) => t.status === 'completed').length,
    failed: values.filter((t) => t.status === 'failed').length,
    pending: values.filter((t) => t.status === 'pending').length,
  };
}
