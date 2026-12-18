/**
 * 断点续跑与幂等重放（task 41）：只补 pending 项，不重复计账。
 * 强制重跑时 diff_id 保持稳定；跨重启从 SQLite 恢复批次状态。
 */
import type { DatabaseSync } from 'node:sqlite';
import type { Trajectory } from './trajectory.ts';

/** 从 SQLite 恢复某批次的轨迹。 */
export function loadTrajectories(db: DatabaseSync, batchRef: string): Map<string, Trajectory> {
  const rows = db.prepare('SELECT item_id, status, steps, duration_ms, error_code FROM trajectories WHERE batch_ref = ?').all(batchRef) as Array<{
    item_id: string; status: Trajectory['status']; steps: string; duration_ms: number; error_code: string;
  }>;
  const map = new Map<string, Trajectory>();
  for (const row of rows) {
    map.set(row.item_id, {
      item_id: row.item_id, status: row.status, steps: JSON.parse(row.steps) as string[],
      duration_ms: row.duration_ms, error_code: row.error_code,
    });
  }
  return map;
}

/** 保存轨迹（upsert，跨重启留存）。 */
export function saveTrajectory(db: DatabaseSync, batchRef: string, t: Trajectory): void {
  db.prepare(`INSERT INTO trajectories (batch_ref, item_id, status, steps, duration_ms, error_code)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(batch_ref, item_id) DO UPDATE SET
      status=excluded.status, steps=excluded.steps,
      duration_ms=excluded.duration_ms, error_code=excluded.error_code`).run(
    batchRef, t.item_id, t.status, JSON.stringify(t.steps), t.duration_ms, t.error_code,
  );
}

/** 续跑集：completed 跳过，只补未完成项。 */
export function resumeTargets(trajectories: Map<string, Trajectory>): string[] {
  return [...trajectories.entries()]
    .filter(([, t]) => t.status !== 'completed')
    .map(([id]) => id)
    .sort();
}

/** 幂等断言辅助：两次产出的 diff_id 集合是否完全一致。 */
export function sameIdSet(a: string[], b: string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((id) => sb.has(id));
}
