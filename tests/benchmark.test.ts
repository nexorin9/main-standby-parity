/**
 * 金标准门槛锁定（task 14）：防止后续改规则时悄悄放宽口径。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { predict } from '../scripts/benchmark.ts';

interface GoldCase {
  case_id: string;
  input: {
    object: string;
    left: { value: string | null; version: string; change_note?: string };
    right: { value: string | null; version: string; change_note?: string };
    ambiguous?: boolean;
  };
  expected_verdict: 'diff' | 'same' | 'needs_manual';
  expected_basis: string;
}

const goldPath = join(process.cwd(), 'tests', 'gold', 'gold-cases.json');

test('金标准 60 例逐条命中，三项门槛保持通过', async () => {
  const data = JSON.parse(await readFile(goldPath, 'utf8')) as { cases: GoldCase[] };
  const counts = { diff: 0, same: 0, needs_manual: 0 };
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let rejected = 0;
  for (const item of data.cases) {
    const p = predict(item.input);
    counts[item.expected_verdict] += 1;
    if (p.verdict === 'needs_manual') rejected += 1;
    if (item.expected_verdict === 'diff' && p.verdict === 'diff') tp += 1;
    if (item.expected_verdict !== 'diff' && p.verdict === 'diff') fp += 1;
    if (item.expected_verdict === 'diff' && p.verdict !== 'diff') fn += 1;
    assert.equal(p.verdict, item.expected_verdict, `${item.case_id} 判定与人工标注不一致`);
  }
  const precision = tp / (tp + fp);
  const recall = tp / (tp + fn);
  const rejectionRate = rejected / data.cases.length;
  assert.deepEqual(counts, { diff: 17, same: 34, needs_manual: 9 });
  assert.ok(precision >= 0.90, `precision ${precision} 低于门槛`);
  assert.ok(recall >= 0.85, `recall ${recall} 低于门槛`);
  assert.ok(rejectionRate <= 0.15, `拒判率 ${rejectionRate} 高于门槛`);
});

test('判定函数只读 input，翻转标注字段不改变预测', async () => {
  const data = JSON.parse(await readFile(goldPath, 'utf8')) as { cases: GoldCase[] };
  const sample = data.cases[0];
  assert.ok(sample);
  const before = predict(sample.input);
  const poisoned = {
    ...sample,
    expected_verdict: sample.expected_verdict === 'diff' ? 'same' : 'diff',
    expected_basis: '被篡改的标注依据',
  } as GoldCase;
  const after = predict(poisoned.input);
  assert.deepEqual(after, before);
});

test('拒判优先于差异检出：多候选与变更说明不进整改单', () => {
  const ambiguous = predict({
    object: '结算清单字段',
    left: { value: '1', version: 'v1' },
    right: { value: '2', version: 'v1' },
    ambiguous: true,
  });
  assert.equal(ambiguous.verdict, 'needs_manual');
  const noted = predict({
    object: '结算清单字段',
    left: { value: 'a', version: 'v1', change_note: '院区独立设置' },
    right: { value: 'b', version: 'v1' },
  });
  assert.equal(noted.verdict, 'needs_manual');
});
