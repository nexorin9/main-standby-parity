/**
 * 批次运行模型（task 10）：batch_ref + 状态机 + 单一停机原因。
 *
 * queued → running → (done / error / interrupted / parked / max_steps / no_next_context)。
 * 非法状态跃迁被拒并记错误码。停机原因由 resolveStopReason 单一函数产出，
 * 界面 / 导出 / 审计三处读同一字段（R8）。
 */
export type BatchState = 'queued' | 'running' | 'done' | 'error' | 'interrupted' | 'parked' | 'max_steps' | 'no_next_context';

const TRANSITIONS: Record<BatchState, BatchState[]> = {
  queued: ['running', 'interrupted'],
  running: ['done', 'error', 'interrupted', 'parked', 'max_steps', 'no_next_context'],
  done: [], error: [], interrupted: ['running'], parked: ['running'],
  max_steps: [], no_next_context: [],
};

export function isLegalBatchTransition(from: BatchState, to: BatchState): boolean {
  return (TRANSITIONS[from] ?? []).includes(to);
}

export class BatchStateMachine {
  private state: BatchState = 'queued';
  private stopReason = '';
  readonly batchRef: string;
  readonly ruleSetVersion: string;

  constructor(batchRef: string, ruleSetVersion: string) {
    this.batchRef = batchRef;
    this.ruleSetVersion = ruleSetVersion;
  }

  current(): BatchState { return this.state; }
  reason(): string { return this.stopReason; }

  transition(to: BatchState, reason = ''): void {
    if (!isLegalBatchTransition(this.state, to)) {
      throw Object.assign(new Error(`非法批次跃迁 ${this.state}→${to}`), {
        code: `E_BATCH_TRANSITION_${this.state.toUpperCase()}_${to.toUpperCase()}`,
      });
    }
    this.state = to;
    if (['done', 'error', 'interrupted', 'parked', 'max_steps', 'no_next_context'].includes(to)) {
      this.stopReason = reason || resolveStopReason(to);
    }
  }
}

/** 单一停机原因函数（R8）：界面/导出/审计同源。 */
export function resolveStopReason(state: BatchState): string {
  const reasons: Record<BatchState, string> = {
    queued: '等待执行',
    running: '执行中',
    done: '正常收口',
    error: '存在错误项',
    interrupted: '被中断，可续跑',
    parked: '非终结暂停',
    max_steps: '达到最大步数上限',
    no_next_context: '无下一步上下文',
  };
  return reasons[state];
}

/** batch_ref 生成：日期 + 输入指纹（同输入同批次号，便于复跑对照）。 */
export function makeBatchRef(inputFingerprint: string, now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const short = inputFingerprint.replace(/[^0-9a-f]/gi, '').slice(0, 8) || '00000000';
  return `B-${y}${m}${d}-${short}`;
}
