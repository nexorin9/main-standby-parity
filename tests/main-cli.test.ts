/**
 * 托盘调度与 CLI 排障通道测试（task 13 / 53 / 54）。
 *
 * 关注两条不变量：
 *   ① 窗口 / 托盘 / CLI 三条入口对同一输入产出同一批 diff_id；
 *   ② 重叠拒绝、事件防抖、崩溃恢复、失败批次可见都不依赖 Electron 是否安装。
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { doctorExitCode, runDoctor, type DoctorCheck } from '../src/cli/doctor.ts';
import { parseExportArgs, runExportCommand } from '../src/cli/export.ts';
import { parseReplayArgs, runReplayCommand } from '../src/cli/replay.ts';
import { replayBatch } from '../src/core/run/replay.ts';
import { createRuntime } from '../src/main/index.ts';
import {
  debounceClusters, decideTrigger, needsRecovery, scheduleKey, visibleFailedBatches,
} from '../src/main/scheduler.ts';
import { TRAY_MENU, tooltipText } from '../src/main/tray.ts';

const fixtures = join(process.cwd(), 'tests', 'fixtures');
const mainFile = join(fixtures, 'export-main.xlsx');
const standbyFile = join(fixtures, 'export-standby.xlsx');

async function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'msp-cli-test-'));
}

test('三条入口共用批次内核：不同调用路径 diff_id 完全一致', async () => {
  const dir = await tempDir();
  try {
    const direct = await replayBatch({
      mainFile, standbyFile, outDir: join(dir, 'a'), dbPath: ':memory:',
    });
    const viaCli = await runReplayCommand({
      mainFile, standbyFile, outDir: join(dir, 'b'), dbPath: ':memory:',
    }, () => undefined);
    const ids = (r: { diffs: Array<{ diff_id: string }> }) => r.diffs.map((d) => d.diff_id);
    assert.deepEqual(ids(viaCli), ids(direct));
    assert.equal(viaCli.batchRef, direct.batchRef);
    assert.ok(direct.diffs.length > 0);
    const artifactText = await readFile(direct.outputs.batchJson, 'utf8');
    const artifact = JSON.parse(artifactText) as { main_file: string; standby_file: string };
    assert.equal(artifact.main_file, mainFile);

    // 只给 batch_ref 也能按原输入重放，且 diff_id 不变
    const byRef = await runReplayCommand({
      batchRef: direct.batchRef, outDir: join(dir, 'a'), dbPath: ':memory:',
    }, () => undefined);
    assert.deepEqual(ids(byRef), ids(direct));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('CLI 参数解析：replay / export 都支持 batch_ref 与产物目录', () => {
  const replay = parseReplayArgs(['--batch-ref', 'B-1', '--out-dir', '/tmp/o', '--item', 'K', '--db-path', ':memory:']);
  assert.equal(replay.batchRef, 'B-1');
  assert.equal(replay.outDir, '/tmp/o');
  assert.equal(replay.itemId, 'K');
  assert.equal(replay.dbPath, ':memory:');
  const exp = parseExportArgs(['--batch-ref', 'B-1', '--kind', 'ticket', '--previous', 'B-0']);
  assert.deepEqual(exp, { batchRef: 'B-1', kind: 'ticket', outDir: 'out', previousRef: 'B-0' });
});

test('导出三件套复用既有模块：差异清单 / 整改单附件 / 复拍对比表', async () => {
  const dir = await tempDir();
  try {
    const outDir = join(dir, 'out');
    const replay = await replayBatch({ mainFile, standbyFile, outDir, dbPath: ':memory:' });
    const files = await runExportCommand({
      batchRef: replay.batchRef, kind: 'all', outDir,
    });
    assert.equal(files.length, 5);
    const diffsCsv = await readFile(join(outDir, replay.batchRef, 'export-diffs.csv'), 'utf8');
    const ticketCsv = await readFile(join(outDir, replay.batchRef, 'export-ticket.csv'), 'utf8');
    const compareCsv = await readFile(join(outDir, replay.batchRef, 'export-compare.csv'), 'utf8');
    assert.ok(diffsCsv.includes('diff_id,batch_ref'));
    assert.ok(ticketCsv.includes('批次号,差异项,主站值,灾备站值'));
    assert.ok(compareCsv.includes('新增') === false || compareCsv.includes('状态'));
    assert.ok(compareCsv.includes(replay.batchRef));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('doctor 逐项给结论与处置建议，退出码反映失败项', async () => {
  const env = {
    MODEL_BASE_URL: 'http://model.local/v1',
    MODEL_API_KEY: 'not-a-real-key',
    MODEL_NAME: 'test-model',
    ITSM_BASE_URL: 'http://itsm.local',
    ITSM_TOKEN: 'token',
  };
  const okChecks = await runDoctor({
    env, inboxDir: fixtures, dbPath: ':memory:',
    modelHealth: async () => ({ ok: true, detail: 'HTTP 200' }),
  });
  assert.equal(doctorExitCode(okChecks), 0);
  assert.ok(okChecks.every((c) => c.ok));
  assert.ok(okChecks.some((c) => c.item === 'SQLite 台账' && c.detail.includes('可建表可查询')));

  const badChecks = await runDoctor({
    env: {}, inboxDir: join(fixtures, 'not-exist'), dbPath: join(mainFile, 'state.db'),
    modelHealth: async () => ({ ok: false, detail: 'HTTP 503' }),
  });
  assert.equal(doctorExitCode(badChecks), 1);
  const failed = badChecks.filter((c) => !c.ok).map((c) => c.item);
  assert.deepEqual(failed, ['凭据位', '投递目录', 'SQLite 台账', '模型端点握手']);
  assert.ok(badChecks.every((c: DoctorCheck) => c.ok || c.suggestion.length > 0));
});

test('调度幂等：重叠拒绝、同一时刻重复触发拒绝', () => {
  const overlap = decideTrigger('manual', true, '', 'K');
  assert.equal(overlap.accept, false);
  assert.equal(overlap.code, 'E_OVERLAP_RUN');
  const duplicate = decideTrigger('scheduled', false, '20261215@02:30', '20261215@02:30');
  assert.equal(duplicate.accept, false);
  assert.equal(duplicate.code, 'E_DUPLICATE_SCHEDULE');
  const accepted = decideTrigger('scheduled', false, '', scheduleKey(new Date(), '02:30'));
  assert.equal(accepted.accept, true);
});

test('目录事件防抖：短时间多次变更合并成一次触发', async () => {
  const calls: string[] = [];
  const logs: Array<{ code: string; detail: string }> = [];
  const runtime = createRuntime({
    config: { dailyAt: '02:30', debounceMs: 1000 },
    runBatch: async (reason) => { calls.push(reason); return { batchRef: 'B-EVENT', newDiffs: 1 }; },
    getTooltip: () => ({ state: 'idle' }),
    onLog: ({ code, detail }) => logs.push({ code, detail }),
  });
  try {
    runtime.noteDirectoryChange('/inbox/main/2026-11-22/a.xlsx', 100);
    runtime.noteDirectoryChange('/inbox/standby/2026-11-22/b.xlsx', 200);
    assert.equal(runtime.status().pendingEvents.length, 2);
    const result = await runtime.flushEvents();
    assert.equal(result?.ok, true);
    assert.deepEqual(calls, ['event']);
    assert.equal(runtime.status().pendingEvents.length, 0);
    assert.ok(logs.some((l) => l.code === 'I_DIR_EVENT' && l.detail.includes('2 个目录变更')));
  } finally {
    runtime.dispose();
  }
  const clusters = debounceClusters([
    { path: 'a', atMs: 0 }, { path: 'b', atMs: 50 }, { path: 'c', atMs: 2000 },
  ], 1000);
  assert.deepEqual(clusters, [['a', 'b'], ['c']]);
});

test('崩溃恢复接上未收口批次，失败批次在界面状态中可见', async () => {
  const calls: string[] = [];
  const runtime = createRuntime({
    config: { dailyAt: '02:30', debounceMs: 500 },
    runBatch: async (reason) => { calls.push(reason); return { batchRef: 'B-RECOVER', newDiffs: 2 }; },
    getTooltip: () => ({ state: 'error', failedSourceCount: 1 }),
    listBatches: () => [
      { batchRef: 'B-1', state: 'done' },
      { batchRef: 'B-2', state: 'error' },
      { batchRef: 'B-3', state: 'interrupted' },
    ],
  });
  assert.deepEqual(needsRecovery(['done', 'error', 'interrupted', 'running']), ['error', 'interrupted', 'running']);
  assert.deepEqual(visibleFailedBatches([
    { batchRef: 'B-1', state: 'done' },
    { batchRef: 'B-2', state: 'error' },
    { batchRef: 'B-3', state: 'interrupted' },
  ]), ['B-2', 'B-3']);
  assert.deepEqual(runtime.status().unfinished, ['B-2', 'B-3']);
  const results = await runtime.recover();
  assert.equal(results.length, 2);
  assert.deepEqual(calls, ['recovery', 'recovery']);
  assert.equal(runtime.trayMenu.length, 3);
  assert.match(tooltipText({ state: 'error', failedSourceCount: 2 }), /2 个来源未覆盖/);
  assert.equal(TRAY_MENU[0]?.ipcChannel, 'batch:run');
});
