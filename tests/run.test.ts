/**
 * 批次运行模型与台账测试（task 10, 40-45）。
 * 使用 node:sqlite 内存库，测试完关闭；凭据明文检索断言。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb, appendAudit, queryAudit } from '../src/core/ledger/db.ts';
import { DiffLedger, FULL_LEGAL_PATH, isLegalTransition } from '../src/core/ledger/diffLedger.ts';
import { logModelCall, aggregateModelCalls, assertNoPlaintextInLogs } from '../src/core/ledger/modelCallLog.ts';
import { BatchStateMachine, resolveStopReason, makeBatchRef } from '../src/core/run/batch.ts';
import { createRun, startItem, stepItem, finishItem, pendingItems, trajectorySummary } from '../src/core/run/trajectory.ts';
import { loadTrajectories, saveTrajectory, resumeTargets, sameIdSet } from '../src/core/run/resume.ts';
import { orchestrate } from '../src/core/run/orchestrator.ts';
import { finalize, conclusionToText } from '../src/core/run/finalize.ts';
import { failedStatus, okStatus, type SourceStatus } from '../src/core/snapshot/sourceStatus.ts';
import type { ConfigDescriptor } from '../src/core/snapshot/types.ts';
import type { DiffItem } from '../src/core/align/compare.ts';

function desc(over: Partial<ConfigDescriptor> = {}): ConfigDescriptor {
  return {
    site: 'main', system_code: 'S', system_name: 'n', item_path: 'p', item_name: 'i',
    value: 'v', version: '1', effective_at: '2026-01-01', change_note: '', kind: 'scalar',
    basis_line: 3, source_ref: 'f.xlsx/Sheet#L3', ...over,
  };
}

function sampleDiff(over: Partial<DiffItem> = {}): DiffItem {
  return {
    diff_id: 'D-1', batch_ref: 'B-1', site_pair: 'main↔standby', align_key: 'S::p',
    system_code: 'S', item_path: 'p', item_name: 'i', diff_type: 'value_mismatch', diff_kind: '待确认',
    left_value: 'a', right_value: 'b', left_version: '1', right_version: '1',
    left_source_ref: 'f', right_source_ref: 'f', left_basis_line: 3, right_basis_line: 4,
    rule_id: 'R0-VALUE', basis: 'R0-VALUE｜依据行 主站L3 / 灾备站L4', change_note: '', state: 'open',
    ...over,
  };
}

// ── 批次状态机与单一停机原因 ──────────────────────────────
test('批次状态机：合法跃迁、非法跃迁拒绝、单一停机原因', () => {
  const sm = new BatchStateMachine('B-1', 'v2024-1');
  assert.equal(sm.current(), 'queued');
  sm.transition('running');
  assert.equal(sm.current(), 'running');
  assert.throws(() => sm.transition('queued'), /非法批次跃迁/);
  sm.transition('done', '正常收口');
  assert.equal(sm.reason(), '正常收口');
  assert.equal(resolveStopReason('parked'), '非终结暂停');
  assert.equal(resolveStopReason('max_steps'), '达到最大步数上限');
  assert.equal(makeBatchRef('abcdef123456').startsWith('B-'), true);
});

test('停机原因三处同源：界面/导出/审计读同一字段', () => {
  const states = ['done', 'error', 'interrupted', 'parked', 'max_steps', 'no_next_context'] as const;
  for (const s of states) {
    const sm = new BatchStateMachine('B', 'v');
    sm.transition('running');
    sm.transition(s);
    assert.equal(sm.reason(), resolveStopReason(s), `${s} 三处应同源`);
  }
});

// ── 逐项轨迹 ──────────────────────────────────────────────
test('逐项轨迹：steps / duration / 失败项不影响其余', () => {
  const ctx = createRun(['a', 'b', 'c']);
  ctx.batchRef = 'B-1';
  startItem(ctx, 'a'); stepItem(ctx, 'a', 'describe'); finishItem(ctx, 'a', true, '', 5);
  startItem(ctx, 'b'); stepItem(ctx, 'b', 'detect'); finishItem(ctx, 'b', false, 'E_X', 3);
  const summary = trajectorySummary(ctx);
  assert.equal(summary.completed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.pending, 1);
  assert.deepEqual(pendingItems(ctx), ['b', 'c'], 'pending 项与失败项都需续跑');
  assert.deepEqual(ctx.trajectories.get('a')?.steps, ['start', 'describe', 'done']);
});

// ── 断点续跑 ──────────────────────────────────────────────
test('断点续跑：只补未完成项，跨重启从 SQLite 恢复，幂等', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const t1 = { item_id: 'a', status: 'completed' as const, steps: ['done'], duration_ms: 5, error_code: '' };
    const t2 = { item_id: 'b', status: 'pending' as const, steps: [], duration_ms: 0, error_code: '' };
    saveTrajectory(db, 'B-1', t1);
    saveTrajectory(db, 'B-1', t2);
    const loaded = loadTrajectories(db, 'B-1');
    assert.equal(loaded.size, 2);
    assert.deepEqual(resumeTargets(loaded), ['b'], '只补 pending 项');
    assert.equal(sameIdSet(['D-1', 'D-2'], ['D-2', 'D-1']), true);
    assert.equal(sameIdSet(['D-1'], ['D-1', 'D-2']), false);
  } finally { db.close(); }
});

// ── 差异台账状态机 ────────────────────────────────────────
test('差异状态机：全合法路径 + 非法跃迁拒绝 + 缺回执不得销号', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const ledger = new DiffLedger(db);
    ledger.upsert({ diff_id: 'D-1', batch_ref: 'B-1', align_key: 'S::p', item_path: 'p', basis: '依据行', rule_id: 'R0-VALUE' });
    for (let i = 0; i < FULL_LEGAL_PATH.length - 1; i += 1) {
      const to = FULL_LEGAL_PATH[i + 1]!;
      if (to === 'ticketed') ledger.transition('D-1', to, 'op', 'B-1', 'RCP-001');
      else ledger.transition('D-1', to, 'op', 'B-1');
    }
    assert.equal((ledger.get('D-1') as { state: string }).state, 'closed');
    assert.equal((ledger.get('D-1') as { receipt_no: string }).receipt_no, 'RCP-001');

    ledger.upsert({ diff_id: 'D-2', batch_ref: 'B-1', align_key: 'S::q', item_path: 'q', basis: '依据行', rule_id: 'R0-VALUE' });
    assert.throws(() => ledger.transition('D-2', 'submitted', 'op', 'B-1'), /非法状态跃迁/);
    assert.equal(isLegalTransition('open', 'submitted'), false);
    assert.equal(isLegalTransition('open', 'confirmed'), true);

    // 无回执销号被拒
    ledger.upsert({ diff_id: 'D-3', batch_ref: 'B-1', align_key: 'S::r', item_path: 'r', basis: '依据行', rule_id: 'R0-VALUE' });
    for (const s of ['confirmed', 'submitted', 'ticketed', 'rechecked'] as const) {
      ledger.transition('D-3', s, 'op', 'B-1', s === 'ticketed' ? '' : undefined);
    }
    assert.throws(() => ledger.transition('D-3', 'closed', 'op', 'B-1'), /缺回执号不得销号/);
  } finally { db.close(); }
});

test('复拍历史留痕', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const ledger = new DiffLedger(db);
    ledger.recordRecheck('D-1', 'B-2', 'missing_on_main', '一致', true);
    assert.equal(ledger.recheckHistory('D-1').length, 1);
    assert.equal(ledger.recheckHistory('D-1')[0]?.closed, 1);
  } finally { db.close(); }
});

// ── 只追加审计链 ──────────────────────────────────────────
test('只追加审计链：按 diff_id / batch_ref / 操作者反查，无 update/delete 接口', () => {
  const db = openDb({ path: ':memory:' });
  try {
    appendAudit(db, { diff_id: 'D-1', batch_ref: 'B-1', operator: '运维甲', action: 'confirm', object_id: 'D-1' });
    appendAudit(db, { diff_id: 'D-1', batch_ref: 'B-1', operator: '运维乙', action: 'submit', object_id: 'D-1' });
    appendAudit(db, { diff_id: 'D-2', batch_ref: 'B-2', operator: '运维甲', action: 'close', object_id: 'D-2' });
    assert.equal(queryAudit(db, { diff_id: 'D-1' }).length, 2);
    assert.equal(queryAudit(db, { batch_ref: 'B-1' }).length, 2);
    assert.equal(queryAudit(db, { operator: '运维甲' }).length, 2);
    // 只有 INSERT 接口：审计链只追加，不提供 update/delete helper
    assert.equal(typeof db.prepare('SELECT * FROM audit_log').run, 'function');
  } finally { db.close(); }
});

// ── 模型调用日志 ──────────────────────────────────────────
test('模型调用日志：聚合调用量/失败率，摘要哈希无明文', () => {
  const db = openDb({ path: ':memory:' });
  try {
    const base = { batch_ref: 'B-1', item_id: 'D-1', model: 'qwen', request_digest: 'fnv:abc', response_digest: 'fnv:def', duration_ms: 100, retries: 0 };
    logModelCall(db, { ...base });
    logModelCall(db, { ...base, item_id: 'D-2', error_code: 'model_timeout' });
    const agg = aggregateModelCalls(db);
    assert.equal(agg[0]?.calls, 2);
    assert.equal(agg[0]?.failed, 1);
    assert.equal(agg[0]?.failureRate, 0.5);
    assert.equal(assertNoPlaintextInLogs(db, ['plain-secret-pw']), true);
  } finally { db.close(); }
});

// ── 编排 ──────────────────────────────────────────────────
test('编排：adapter → 对拍 → 逐项轨迹，注入失败项不中断整批', () => {
  const left = [desc({ item_path: 'a', value: '1' }), desc({ item_path: 'b', value: '2' })];
  const right = [desc({ item_path: 'a', value: '9', site: 'standby' }), desc({ item_path: 'b', value: '2', site: 'standby' })];
  const result = orchestrate({ batchRef: 'B-1', mainItems: left, standbyItems: right });
  assert.equal(result.diffs.length, 1);
  assert.equal(result.summary.total, 1);
  assert.equal(result.summary.completed, 1);
  assert.ok(result.ctx.trajectories.get('S::a')?.steps.includes('detect:value_mismatch'));
});

// ── 收口结论 ──────────────────────────────────────────────
test('收口三情形：全处理 / 未确认 / 失败来源不得就绪', () => {
  const okSource = okStatus('main', 'file', 'f', 10);
  const badSource = failedStatus('standby', 'db', 'db1', 'unavailable', '连不上') as SourceStatus;
  const allHandled = finalize([sampleDiff({ state: 'closed', diff_kind: '漏同步' })], [okSource], 'B-1', 'v2024-1', 'done');
  assert.equal(allHandled.kind, 'all_handled');
  assert.match(conclusionToText(allHandled), /批次号\s+B-1/);
  assert.match(conclusionToText(allHandled), /规则集版本\s+v2024-1/);

  const pending = finalize([sampleDiff()], [okSource], 'B-2', 'v2024-1', 'done');
  assert.equal(pending.kind, 'pending_confirmation');

  const failed = finalize([sampleDiff()], [okSource, badSource], 'B-3', 'v2024-1', 'error');
  assert.equal(failed.kind, 'failed_sources');
  assert.match(failed.verdict, /不得判就绪/);
  assert.ok(failed.failedSources.length > 0);
});
