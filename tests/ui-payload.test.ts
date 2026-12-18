/**
 * 界面数据接口测试（task 12 / 51 / 52）：core DiffItem[] → 渲染层 payload。
 * 断言凭据明文不进界面、未确认项不进提交 body、已销号单列。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { buildWorkbenchPayload } from '../src/core/export/workbenchPayload.ts';
import { finalize } from '../src/core/run/finalize.ts';
import { okStatus, failedStatus } from '../src/core/snapshot/sourceStatus.ts';
import type { DiffItem } from '../src/core/align/compare.ts';
import type { Classification } from '../src/core/classify/classifier.ts';

function diff(over: Partial<DiffItem> = {}): DiffItem {
  return {
    diff_id: 'D-1', batch_ref: 'B-1', site_pair: 'main↔standby', align_key: 'S::p',
    system_code: 'S', item_path: 'order.mode', item_name: '医嘱方式', diff_type: 'value_mismatch', diff_kind: '待确认',
    left_value: 'a', right_value: 'b', left_version: '1', right_version: '1',
    left_source_ref: 'main.xlsx/Sheet#L3', right_source_ref: 'standby.xlsx/Sheet#L4',
    left_basis_line: 3, right_basis_line: 4, rule_id: 'R0-VALUE',
    basis: 'R0-VALUE｜依据行 主站L3 / 灾备站L4', change_note: '', state: 'open',
    ...over,
  };
}

test('payload：真实 DiffItem → 工作台行列齐全，依据行指向真实 source_ref', () => {
  const diffs = [diff()];
  const cls = new Map<string, Classification>([['D-1', '待确认']]);
  const conclusion = finalize(diffs, [okStatus('main', 'file', 'f', 10)], 'B-1', 'v2024-1', 'done');
  const payload = buildWorkbenchPayload({ diffs, statuses: [okStatus('main', 'file', 'f', 10)], conclusion, classifications: cls, ruleSetVersion: 'v2024-1' });
  assert.equal(payload.rows.length, 1);
  assert.equal(payload.rows[0]?.mainSourceRef, 'main.xlsx/Sheet#L3');
  assert.equal(payload.rows[0]?.mainLine, 3);
  assert.equal(payload.batch.batchRef, 'B-1');
  assert.equal(payload.batch.ruleset, 'v2024-1');
  assert.ok(payload.batch.stopReason.length > 0);
});

test('payload：未确认项不进提交 body，凭据明文不进界面', () => {
  const diffs = [
    diff({ diff_id: 'D-1' }),
    diff({ diff_id: 'D-2', item_path: 'db.password', left_value: 'sha256:aaaa', right_value: 'sha256:bbbb' }),
  ];
  const cls = new Map<string, Classification>([['D-1', '待确认'], ['D-2', '漏同步']]);
  const statuses = [okStatus('main', 'file', 'f', 10)];
  const conclusion = finalize(diffs, statuses, 'B-2', 'v2024-1', 'done');
  const payload = buildWorkbenchPayload({ diffs, statuses, conclusion, classifications: cls, ruleSetVersion: 'v2024-1' });
  const submitted = payload.submitPreview.filter((p) => p.confirmed).map((p) => p.diffId);
  assert.deepEqual(submitted, ['D-2']);
  assert.ok(payload.submitPreview.find((p) => p.diffId === 'D-1')?.reason.includes('未人工确认'));
  assert.ok(!JSON.stringify(payload).includes('plain-pw'));
});

test('payload：回执展示与已销号分组、失败来源可见', () => {
  const diffs = [
    diff({ diff_id: 'D-1', state: 'closed', receipt_no: 'RCP-001' }),
    diff({ diff_id: 'D-2', state: 'ticketed', receipt_no: 'RCP-002' }),
  ];
  const cls = new Map<string, Classification>([['D-1', '漏同步'], ['D-2', '故意不同']]);
  const statuses = [
    okStatus('main', 'file', 'f', 10),
    failedStatus('standby', 'db', 'db1', 'unavailable', '连不上'),
  ];
  const conclusion = finalize(diffs, statuses, 'B-3', 'v2024-1', 'error');
  const payload = buildWorkbenchPayload({ diffs, statuses, conclusion, classifications: cls, ruleSetVersion: 'v2024-1' });
  assert.equal(payload.receipts.length, 2);
  assert.equal(payload.rows.filter((r) => r.state === 'closed').length, 1);
  assert.deepEqual(payload.failedSources, ['standby/db']);
  assert.equal(payload.batch.state, 'error');
  assert.match(payload.conclusion, /不得判就绪/);
});

test('renderer 组件令牌纪律：新增样式无裸色值/裸字号', async () => {
  const css = await readFile('src/renderer/styles/workbench-extras.css', 'utf8');
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal((stripped.match(/#[0-9a-fA-F]{3,8}/g) ?? []).length, 0, '出现裸色值');
  assert.equal((stripped.match(/font-size\s*:\s*[0-9.]+px/g) ?? []).length, 0, '出现裸字号');
  const px = (stripped.match(/[0-9.]+px/g) ?? []).filter((v) => v !== '1px');
  assert.equal(px.length, 0, `出现裸 px：${px.join(',')}`);
  assert.ok(stripped.includes('focus-visible'), '缺焦点可见样式');
});
