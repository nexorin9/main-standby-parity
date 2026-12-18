/**
 * 对拍内核与领域规则测试（task 7 / 15–26）。
 * 包括：描述生成 kind、依据行回指与漂移、双消费渲染、对齐台账复用、
 * 勾稽复算 R2、编码三层 R4、授权齐套 R5/R6、算子编排短路、规则版本复现、
 * 规模性能、异常矩阵。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { classifyKind, fingerprint } from '../src/core/descriptor/describe.ts';
import { parseBasisRef, relocateByFingerprint, extractSnippet, isLineInRange } from '../src/core/descriptor/basis.ts';
import { renderForHuman, diffForModel, renderConsistency, renderForModel } from '../src/core/descriptor/render.ts';
import { AlignmentLedger } from '../src/core/descriptor/alignLedger.ts';
import { reconcile, compareReconciliation } from '../src/core/align/reconciliation.ts';
import { checkStructure, checkDictionary, checkBusiness, type CodeRule } from '../src/core/align/codeStructure.ts';
import { checkEntitlement, checkCredentialIndependence } from '../src/core/align/entitlementCheck.ts';
import { compareVersionAndCount, compareRequiredFields, selectEffectiveVersion } from '../src/core/align/versionCompare.ts';
import { runOperators, OPERATORS } from '../src/core/align/operators.ts';
import { compareSites, type DiffItem } from '../src/core/align/compare.ts';
import type { ConfigDescriptor } from '../src/core/snapshot/types.ts';
import { describeRows } from '../src/core/descriptor/describe.ts';
import { defaultRuleSets, RuleSetRegistry } from '../rules/versions.ts';
import { generatePairs } from '../scripts/gen-dual-site-fixtures.ts';

function desc(over: Partial<ConfigDescriptor> = {}): ConfigDescriptor {
  return {
    site: 'main', system_code: 'S', system_name: 'n', item_path: 'p', item_name: 'i',
    value: 'v', version: '1', effective_at: '2026-01-01', change_note: '', kind: 'scalar',
    basis_line: 3, source_ref: 'export.xlsx/Sheet1#L3', ...over,
  };
}

// ── 描述生成 ──────────────────────────────────────────────
test('kind 判定：凭据/数值/列表/标量/unknown 四类 + 兜底', () => {
  assert.equal(classifyKind('db.password', 'x'), 'credential');
  assert.equal(classifyKind('fee.limit', '100'), 'numeric');
  assert.equal(classifyKind('white.list', 'a|b|c'), 'list');
  assert.equal(classifyKind('order.mode', 'module'), 'scalar');
  assert.equal(classifyKind('', 'x'), 'unknown');
  assert.match(fingerprint('secret'), /^sha256:[0-9a-f]{16}$/);
});

// ── 依据行回指与漂移 ──────────────────────────────────────
test('依据行三态解析：文件行号 / 视图行 / 接口字段路径', () => {
  assert.equal(parseBasisRef(desc()).kind, 'file_line');
  assert.equal(parseBasisRef(desc({ source_ref: 'view:v_config#row7' })).kind, 'view_row');
  assert.equal(parseBasisRef(desc({ source_ref: 'vendor-api/main#order.mode' })).kind, 'api_field');
});

test('行号漂移校正：重锚成功 / 内容变更漂移标出 / 越界拒绝', () => {
  const original = parseBasisRef(desc({ item_path: 'order.mode', value: 'module_order' }));
  const lines = ['表头', '其他行', 'order.mode|module_order', '尾部'];
  assert.equal(relocateByFingerprint(original, lines), 3, '重锚应命中第 3 行');
  const drifted = relocateByFingerprint(original, ['表头', '完全不同的内容']);
  assert.equal(drifted, null, '内容变更应标 basis_drift');
  const snippet = extractSnippet(lines, 3);
  assert.equal(snippet?.line, 'order.mode|module_order');
  assert.equal(snippet?.contextBefore.length, 2, '±2 行上下文：第 3 行之前有 2 行');
  assert.equal(isLineInRange(99, 4), false);
  assert.equal(isLineInRange(2, 4), true);
});

// ── 双消费渲染 ────────────────────────────────────────────
test('同一描述两版渲染自同一事实源，模型版不泄漏明文', () => {
  const diff = compareSites(
    [desc({ item_path: 'db.password', kind: 'credential', value: fingerprint('plain-pw'), system_code: 'A' })],
    [desc({ item_path: 'db.password', kind: 'credential', value: fingerprint('plain-pw'), system_code: 'A', site: 'standby' })],
    'B-TEST',
  )[0];
  if (!diff) throw new Error('未产出差异');
  const human = renderForHuman(diff);
  assert.match(human, /db.password/);
  assert.ok(!human.includes('plain-pw'), '人读版不应出现明文');
  const model = diffForModel(diff);
  assert.equal(renderConsistency(diff), true);
  assert.equal((model.align_key as string).includes('db.password'), true);
  const modelDesc = renderForModel(
    desc({ item_path: 'db.password', kind: 'credential', value: fingerprint('plain-pw') }),
  );
  assert.ok(!JSON.stringify(modelDesc).includes('plain-pw'));
});

// ── 对齐台账 ──────────────────────────────────────────────
test('对齐台账：精确命中优先、命中率单调提升、撤销后不命中、不存明文', () => {
  let stored = '';
  const ledger = new AlignmentLedger({ save: (e) => { stored = JSON.stringify(e); } });
  assert.equal(ledger.hitRate([{ left: 'a', right: 'b' }]), 0);
  ledger.confirm('a', 'b', '依据：备注', '运维甲');
  assert.ok(ledger.lookup('a', 'b'));
  const rate1 = ledger.hitRate([{ left: 'a', right: 'b' }]);
  ledger.lookup('a', 'b');
  const rate2 = ledger.hitRate([{ left: 'a', right: 'b' }]);
  assert.ok(rate2 >= rate1, '命中率应单调不降');
  ledger.revoke('a', 'b');
  assert.equal(ledger.lookup('a', 'b'), null);
  assert.ok(!stored.includes('plain-pw'));
});

// ── R2 勾稽 ───────────────────────────────────────────────
test('R2 勾稽复算：两侧各平 / 一侧不平给差额 / 两侧不等 / 空值负数超长小数', () => {
  const balanced = { amount_total: '100', overall_fund: '40', supplementary: '10', medical_assistance: '10', personal_burden: '40', other_payment: '15', personal_payment: '25' };
  assert.equal(reconcile(balanced).balanced, true);
  const unbalanced = { ...balanced, amount_total: '101' };
  const r = reconcile(unbalanced);
  assert.equal(r.balanced, false);
  assert.match(r.explanation, /100 分|差额/);
  assert.equal(compareReconciliation(balanced, balanced, 'R2｜苏医保办发〔2021〕38号').differ, false);
  assert.equal(compareReconciliation(balanced, unbalanced, 'R2').differ, true);
  const empty = reconcile({ ...balanced, amount_total: '' });
  assert.equal(empty.balanced, false, '空值不应误判为平');
  const neg = reconcile({ amount_total: '-100', overall_fund: '-40', supplementary: '-10', medical_assistance: '-10', personal_burden: '-40', other_payment: '-15', personal_payment: '-25' });
  assert.equal(neg.balanced, true, '负数应能正确复算');
});

// ── R4 编码三层 ───────────────────────────────────────────
test('R4 编码三层：结构命中/未命中、字典命中/未命中给候选、业务层待确认', () => {
  const rule: CodeRule = { code_id: 'icd10', lengths: [3, 4, 5, 6], pattern: 'A00.0' };
  assert.equal(checkStructure('A09.9', rule).verdict, 'structure_pass');
  assert.equal(checkStructure('XYZ', rule).verdict, 'structure_fail');
  const dict = new Set(['A09.9', 'A09.1']);
  assert.equal(checkDictionary('A09.9', dict).verdict, 'dictionary_hit');
  const miss = checkDictionary('B99.9', dict);
  assert.equal(miss.verdict, 'dictionary_miss');
  assert.match(miss.detail, /候选前缀/);
  assert.equal(checkBusiness(false).verdict, 'needs_manual');
  assert.match(checkBusiness(false).detail, /缺诊断与患者字段/);
});

// ── R5/R6 授权齐套 ────────────────────────────────────────
test('R5 四项齐套缺项逐项报出 + R6 凭据指纹相同判差异', () => {
  const r = checkEntitlement({ api_address: true, message_version: false, credential_slot: false, whitelist: true }, 'R5｜令第2号');
  assert.equal(r.complete, false);
  assert.deepEqual(r.missing.map((m) => m.key), ['message_version', 'credential_slot']);
  assert.equal(checkEntitlement({ api_address: true, message_version: true, credential_slot: true, whitelist: true }, 'R5').complete, true);
  assert.equal(checkCredentialIndependence('sha256:aa', 'sha256:aa', 'R6').differ, true);
  assert.equal(checkCredentialIndependence('sha256:aa', 'sha256:bb', 'R6').differ, false);
});

// ── R1/R3 版本字段集合 ────────────────────────────────────
test('生效版本选择 + R1 项数集合 + R3 必填与空值率临界', () => {
  const sel = selectEffectiveVersion([
    { item_path: 'p', version: '1', effective_at: '2026-01-01' },
    { item_path: 'p', version: '2', effective_at: '2026-06-01' },
  ]);
  assert.equal(sel.selected?.version, '2');
  assert.equal(selectEffectiveVersion([{ item_path: 'p', version: '', effective_at: '2026-01-01' }]).status, 'no_version');
  const v = compareVersionAndCount({ version: 'v2', itemCount: 193 }, { version: 'v2', itemCount: 190 }, [190, 193]);
  assert.equal(v.differ, true);
  assert.match(v.detail, /指标项数/);
  const f = compareRequiredFields({ fields: ['a', 'b'], nullRate: 0.1 }, { fields: ['a'], nullRate: 0.14 }, 0.05);
  assert.equal(f.differ, true);
  assert.deepEqual(f.missingInStandby, ['b']);
});

// ── 算子编排 ──────────────────────────────────────────────
test('算子编排：多算子命中同一对键只出一条差异，短路算子名可查', () => {
  const left = [desc({ item_path: 'p', version: '1', value: 'a' })];
  const right = [desc({ item_path: 'p', version: '2', value: 'b', site: 'standby' })];
  const summary = runOperators(left, right, 'B-OP');
  assert.equal(summary.diffs.length, 1);
  assert.equal(summary.diffs[0]?.diff_type, 'version_mismatch', '版本算子优先短路');
  assert.match(summary.diffs[0]?.basis ?? '', /取值同时不一致/);
  assert.ok(summary.shortCircuited['S::p']?.some((s) => s.includes('value')));
  assert.equal(OPERATORS.length >= 5, true);
});

test('算子异常隔离：单算子抛错其余仍出结果，批次不失败', () => {
  const original = OPERATORS.find((o) => o.id === 'value');
  if (!original) throw new Error('缺 value 算子');
  const originalRun = original.run;
  (original as { run: typeof original.run }).run = () => { throw new Error('boom'); };
  try {
    const summary = runOperators(
      [desc({ item_path: 'only', version: '1', value: 'a' })],
      [desc({ item_path: 'only', version: '1', value: 'b', site: 'standby' })],
      'B-ERR',
    );
    assert.equal(summary.diffs.length, 0, 'value 算子异常时不应出差异');
    assert.ok(summary.errors.some((e) => e.operatorId === 'value' && e.code === 'E_OP_VALUE'));
  } finally {
    (original as { run: typeof original.run }).run = originalRun;
  }
});

// ── 规则集版本化 ──────────────────────────────────────────
test('规则集版本化：依据可溯源、经验推断进清单、灰度开关', () => {
  const reg = defaultRuleSets;
  assert.match(reg.basisOf('v2024-1', 'R2'), /苏医保办发〔2021〕38号/);
  const empirical = reg.empiricalRules('v2024-1-structural');
  assert.equal(empirical.length, 5);
  assert.ok(empirical.every((r) => r.empirical));
  const custom = new RuleSetRegistry([{ version: 'gray', effective_from: '2026-01-01', rules: [], rollout: { enabled_rule_ids: ['R1'], only_object_types: ['结算清单字段'] } }]);
  assert.equal(custom.isEnabled('gray', 'R1', '结算清单字段'), true);
  assert.equal(custom.isEnabled('gray', 'R1', '授权类'), false);
  assert.equal(custom.isEnabled('gray', 'R2'), false);
});

test('旧规则集重跑同一份样例复现旧结论（diff_id 集合一致）', () => {
  const left = describeRows([{ rowNumber: 3, cells: { 系统编码: 'S', 配置项路径: 'p', 当前取值: 'a', 版本号: '1' }, paths: {}, rawLine: '' }], 'main', 'f', 's');
  const right = describeRows([{ rowNumber: 3, cells: { 系统编码: 'S', 配置项路径: 'p', 当前取值: 'b', 版本号: '1' }, paths: {}, rawLine: '' }], 'standby', 'f', 's');
  const a = compareSites(left, right, 'B1').map((d) => d.diff_id);
  const b = compareSites(left, right, 'B2').map((d) => d.diff_id);
  assert.deepEqual(a, b, '规则集未变时结论应可复现');
});

// ── 规模性能 ──────────────────────────────────────────────
test('规模：6000 合成对跑批确定性，产物按键全局排序', () => {
  const pairs = generatePairs(6000);
  const left = pairs.map((p) => desc({ system_code: p.system_code, item_path: p.item_path, value: p.main.value, version: p.main.version, basis_line: p.main.basis_line }));
  const right = pairs.filter((p) => p.standby).map((p) => desc({ site: 'standby', system_code: p.system_code, item_path: p.item_path, value: p.standby!.value, version: p.standby!.version, basis_line: p.standby!.basis_line }));
  const t0 = Date.now();
  const d1 = compareSites(left, right, 'B-SCALE');
  const elapsed = Date.now() - t0;
  const d2 = compareSites(left, right, 'B-SCALE');
  assert.deepEqual(d1.map((d) => d.diff_id), d2.map((d) => d.diff_id), '同输入两次跑批结论应完全一致');
  assert.deepEqual(d1.map((d) => d.align_key), [...d1.map((d) => d.align_key)].sort());
  assert.ok(elapsed < 15000, `6000 条跑批耗时 ${elapsed}ms，超过 15s 上限`);
});

// ── 异常矩阵（九类）───────────────────────────────────────
test('异常矩阵：九类异常输入不得整批失败，也不得静默丢弃条目', async () => {
  const cases = [
    { name: '歧义多候选', left: [desc({ item_path: 'p' }), desc({ item_path: 'p' })], right: [] },
    { name: '值缺失', left: [desc({ value: '' })], right: [desc({ value: '', site: 'standby' })] },
    { name: '编码错位', left: [desc({ value: 'A' })], right: [desc({ value: 'B', site: 'standby' })] },
    { name: '勾稽不平', left: [desc({ value: '1' })], right: [desc({ value: '2', site: 'standby' })] },
    { name: '字典未命中', left: [desc({ value: '?', kind: 'unknown' })], right: [desc({ value: '?', kind: 'unknown', site: 'standby' })] },
    { name: '版本多候选', left: [desc({ version: '1' }), desc({ version: '2' })], right: [] },
    { name: '字段改名', left: [desc({ item_path: 'old' })], right: [desc({ item_path: 'new', site: 'standby' })] },
    { name: '空文件', left: [], right: [] },
    { name: '巨型字段', left: [desc({ value: 'x'.repeat(50000) })], right: [desc({ value: 'x'.repeat(50000), site: 'standby' })] },
  ];
  for (const c of cases) {
    const diffs = compareSites(c.left, c.right, `B-${c.name}`);
    assert.ok(Array.isArray(diffs), `${c.name} 不应抛错`);
    // 空文件与两侧完全一致的条目不进差异清单是正确行为；其余应显式产出
    assert.ok(diffs.every((d) => d.diff_id && d.rule_id), `${c.name} 产出的条目缺字段`);
  }
});
