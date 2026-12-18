/**
 * 模型网关 / 三分类 / 影响面测试（task 8,9,27-34）。
 * 协议替身只在测试层；断言业务代码不含厂商 SDK 语义。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ModelGateway, configFromEnv, type ModelGatewayConfig } from '../src/core/model/gateway.ts';
import { validateModelResponse, emptyModelResponse } from '../src/core/model/schema.ts';
import { callModelBatch } from '../src/core/model/batch.ts';
import { compareConclusions } from '../src/core/model/compare.ts';
import { classify, classifyAll } from '../src/core/classify/classifier.ts';
import { validateBasis, downgradeOnInvalidBasis } from '../src/core/classify/basis.ts';
import { ManualOverrideLedger, isConfirmed } from '../src/core/classify/manualOverride.ts';
import { mapImpacts, coverageAfterAddingRule, DEFAULT_IMPACT_RULES } from '../src/core/impact/impactMap.ts';
import { eligibleForSubmission, samePredicateCheck, aggregateImpacts } from '../src/core/impact/aggregate.ts';
import { defaultRuleSets } from '../rules/versions.ts';
import { compareSites } from '../src/core/align/compare.ts';
import type { ConfigDescriptor } from '../src/core/snapshot/types.ts';
import type { DiffItem } from '../src/core/align/compare.ts';

const cfg: ModelGatewayConfig = { baseUrl: 'http://stub/v1', apiKey: 'k', model: 'm', timeoutMs: 1000, maxRetries: 2 };

function okFetch(payload: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(payload) } }],
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  }), { status: 200 })) as typeof fetch;
}

function sampleDiff(over: Partial<DiffItem> = {}): DiffItem {
  return {
    diff_id: 'D-1', batch_ref: 'B-1', site_pair: 'main↔standby', align_key: 'S::p',
    system_code: 'S', item_path: 'order.entry.mode', item_name: '医嘱方式',
    diff_type: 'value_mismatch', diff_kind: '待确认',
    left_value: 'a', right_value: 'b', left_version: '1', right_version: '1',
    left_source_ref: 'main.xlsx/Sheet1', right_source_ref: 'standby.xlsx/Sheet1',
    left_basis_line: 3, right_basis_line: 4, rule_id: 'R0-VALUE',
    basis: 'R0-VALUE｜取值不一致｜依据行 主站L3 / 灾备站L4', change_note: '', state: 'open',
    ...over,
  };
}

// ── 配置与 schema ─────────────────────────────────────────
test('configFromEnv：缺失给明确错误，不静默用默认 key', () => {
  assert.throws(() => configFromEnv({}), /模型网关配置缺失/);
  const c = configFromEnv({ MODEL_BASE_URL: 'http://x/', MODEL_API_KEY: 'k', MODEL_NAME: 'm' });
  assert.equal(c.baseUrl, 'http://x');
  assert.equal(c.maxRetries, 2);
});

test('schema 校验：四字段齐全通过、缺字段/非法 kind 拒绝', () => {
  const ok = emptyModelResponse();
  assert.equal(validateModelResponse(ok).ok, true);
  assert.equal(validateModelResponse({ aligned_pairs: [] }).ok, false);
  assert.equal(validateModelResponse({ ...ok, classification: [{ diff_id: 'x', kind: '乱判', reason: '' }] }).ok, false);
});

test('业务源码不含厂商 SDK 语义（依赖清单与 import 扫描）', async () => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8')) as { dependencies: Record<string, string> };
  for (const name of Object.keys(pkg.dependencies)) {
    assert.ok(!/openai|anthropic|@langchain/i.test(name), `不应耦合厂商 SDK：${name}`);
  }
  const src = await readFile('src/core/model/gateway.ts', 'utf8');
  assert.ok(!/from ['"]openai|from ['"]@anthropic/.test(src));
});

// ── 网关五类路径 ──────────────────────────────────────────
test('ModelGateway：成功路径返回结构化响应 + 审计元数据', async () => {
  const gw = new ModelGateway(cfg, okFetch(emptyModelResponse()));
  const result = await gw.complete('prompt', 'B-1', 'D-1');
  assert.equal(result.ok, true);
  assert.equal(result.audit.batch_ref, 'B-1');
  assert.match(result.audit.request_digest, /^fnv:/);
  assert.equal(result.audit.tokens_in, 10);
});

test('ModelGateway：4xx 拒绝不重试 / 5xx 退避≤2 / 不可解析 / 超时降级', async () => {
  const r4xx = await new ModelGateway(cfg, (async () => new Response('no', { status: 400 })) as typeof fetch).complete('p', 'B', 'D');
  assert.equal(r4xx.errorCode, 'model_rejected');
  assert.equal(r4xx.retries, 0);

  let calls = 0;
  const r5xx = await new ModelGateway(cfg, (async () => { calls += 1; return new Response('err', { status: 500 }); }) as typeof fetch).complete('p', 'B', 'D');
  assert.equal(r5xx.errorCode, 'model_unavailable');
  assert.ok(calls <= 3, '5xx 退避 ≤2 次重试');

  const rBad = await new ModelGateway(cfg, (async () => new Response(JSON.stringify({
    choices: [{ message: { content: 'not json' } }],
  }), { status: 200 })) as typeof fetch).complete('p', 'B', 'D');
  assert.equal(rBad.errorCode, 'model_unparseable');

  const rTimeout = await new ModelGateway({ ...cfg, maxRetries: 0, timeoutMs: 1 }, (async () => {
    throw new DOMException('timeout', 'TimeoutError');
  }) as typeof fetch).complete('p', 'B', 'D');
  assert.equal(rTimeout.errorCode, 'model_timeout');
});

test('ModelGateway：schema 拒绝记 model_rejected，不重试', async () => {
  const r = await new ModelGateway(cfg, okFetch({ aligned_pairs: [] })).complete('p', 'B', 'D');
  assert.equal(r.errorCode, 'model_rejected');
  assert.match(r.rawError ?? '', /schema 校验失败/);
});

test('端点切换：同一网关对不同 base_url 生效（协议替身）', async () => {
  const gwA = new ModelGateway({ ...cfg, baseUrl: 'http://a/v1' }, okFetch(emptyModelResponse()));
  const gwB = new ModelGateway({ ...cfg, baseUrl: 'http://b/v1' }, okFetch(emptyModelResponse()));
  assert.equal((await gwA.complete('p', 'B', 'D')).ok, true);
  assert.equal((await gwB.complete('p', 'B', 'D')).ok, true);
  const health = await gwA.healthCheck();
  assert.equal(typeof health.ok, 'boolean');
});

// ── 批量并发：单项失败只降级该项 ──────────────────────────
test('模型批量：注入一个失败项，其余项仍产出结论', async () => {
  const gateway = new ModelGateway(cfg, (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { messages: Array<{ content: string }> };
    if (body.messages[1]?.content.includes('S::bad')) return new Response('no', { status: 400 });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(emptyModelResponse()) } }] }), { status: 200 });
  }) as typeof fetch);
  const diffs = [
    sampleDiff({ diff_id: 'D-good', align_key: 'S::good' }),
    sampleDiff({ diff_id: 'D-bad', align_key: 'S::bad' }),
    sampleDiff({ diff_id: 'D-good2', align_key: 'S::good2' }),
  ];
  const result = await callModelBatch(diffs, gateway, 'B-BATCH', { concurrency: 2, maxCalls: 10 });
  assert.equal(result.stats.requested, 3);
  assert.ok(result.stats.succeeded >= 2);
  const bad = result.results.get('D-bad');
  assert.equal(bad?.errorCode, 'model_rejected');
});

// ── 三分类：拒判优先 ──────────────────────────────────────
test('三分类：拒判优先 → 确定性证据 → 模型候选 → 待确认', () => {
  const diff = sampleDiff();
  const rejected = classify({ diff, modelOk: false });
  assert.equal(rejected.classification, 'needs_manual_alignment');
  assert.equal(rejected.needsManual, true);

  const withNote = classify({ diff: sampleDiff({ change_note: '灾备站独立设置，有变更说明' }), modelOk: true });
  assert.equal(withNote.classification, '故意不同');

  const withCandidate = classify({
    diff, modelOk: true,
    modelResponse: { ...emptyModelResponse(), classification: [{ diff_id: 'D-1', kind: '漏同步', reason: '疑似漏同步' }] },
  });
  assert.equal(withCandidate.classification, '漏同步');

  const noCandidate = classify({ diff, modelOk: true });
  assert.equal(noCandidate.classification, '待确认');
});

test('三分类：模型判故意不同但无显式依据 → 降级待确认', () => {
  const result = classify({
    diff: sampleDiff(), modelOk: true,
    modelResponse: { ...emptyModelResponse(), classification: [{ diff_id: 'D-1', kind: '故意不同', reason: '模型猜的' }] },
  });
  assert.equal(result.classification, '待确认');
  assert.match(result.reason, /无显式变更说明/);
});

test('批量分类单条失败只降级该条', () => {
  const diffs = [sampleDiff({ diff_id: 'D-1' }), sampleDiff({ diff_id: 'D-2' })];
  const map = new Map([['D-1', true], ['D-2', false]]);
  const results = classifyAll(diffs, map);
  assert.equal(results.get('D-1')?.classification, '待确认');
  assert.equal(results.get('D-2')?.classification, 'needs_manual_alignment');
});

// ── 依据校验 ──────────────────────────────────────────────
test('依据校验三查：行号越界 / 条款号不存在 / 依据行与值不符', () => {
  const known = new Set(['R0-VALUE']);
  const valid = validateBasis(sampleDiff(), defaultRuleSets, 'v2024-1', { 'main.xlsx': 10, 'standby.xlsx': 10 }, known);
  assert.equal(valid.valid, false, 'R0-VALUE 不在 v2024-1 冻结规则集 → 条款号检查失败');
  assert.equal(downgradeOnInvalidBasis(valid.valid), 'needs_manual');

  const badLine = validateBasis(sampleDiff({ left_basis_line: 999 }), defaultRuleSets, 'v2024-1-structural', { 'main.xlsx': 10, 'standby.xlsx': 10 }, new Set(['R0-VALUE']));
  assert.ok(badLine.checks.some((c) => !c.ok && c.name === '行号可定位'));

  const badValue = validateBasis(sampleDiff({ basis: '无依据行' }), defaultRuleSets, 'v2024-1-structural', {}, new Set(['R0-VALUE']));
  assert.ok(badValue.checks.some((c) => !c.ok && c.name === '依据行与值一致'));
});

// ── 人工改判 ──────────────────────────────────────────────
test('人工改判：理由必填、留痕可撤销、下批复用、未确认不提交', () => {
  const ledger = new ManualOverrideLedger();
  assert.throws(() => ledger.override('D-1', '待确认', '漏同步', '', '', 'op'), /理由类型必填/);
  ledger.override('D-1', '待确认', '漏同步', '书面说明', '厂商确认漏同步', '运维甲');
  assert.equal(ledger.history('D-1').length, 1);
  ledger.revoke('D-1', '运维乙');
  assert.equal(ledger.history('D-1').length, 2, '撤销也留痕');
  assert.equal(isConfirmed('待确认'), false);
  assert.equal(isConfirmed('needs_manual_alignment'), false);
  assert.equal(isConfirmed('漏同步'), true);
});

// ── 影响面映射与同谓词 ────────────────────────────────────
test('影响面映射：未覆盖显式列出，补规则后覆盖率上升', () => {
  const diffs = [
    sampleDiff({ diff_id: 'D-1', item_path: 'order.entry.mode' }),
    sampleDiff({ diff_id: 'D-2', item_path: 'unknown.path' }),
  ];
  const result = mapImpacts(diffs);
  assert.equal(result.uncovered.length, 1, '未覆盖显式列出');
  assert.equal(result.coverageRate, 0.5);
  const changed = coverageAfterAddingRule(diffs, DEFAULT_IMPACT_RULES, { prefix: 'unknown.', mapping: { system: 'x', interface: 'y', domain: 'z', owner: 'w' } });
  assert.ok(changed.after > changed.before);
});

test('同谓词自检 R7：清单与 body 不等即拒绝', () => {
  const diffs = [sampleDiff({ diff_id: 'D-1' }), sampleDiff({ diff_id: 'D-2', change_note: '有依据' })];
  const classifications = new Map([['D-1', '待确认' as const], ['D-2', '漏同步' as const]]);
  assert.equal(eligibleForSubmission(diffs[0]!, '待确认'), false);
  assert.equal(eligibleForSubmission(diffs[1]!, '漏同步'), true);
  const ok = samePredicateCheck(diffs, ['D-2'], classifications);
  assert.equal(ok.ok, true);
  const bad = samePredicateCheck(diffs, ['D-1', 'D-2'], classifications);
  assert.equal(bad.ok, false);
  assert.equal(bad.errorCode, 'E_R7_PREDICATE_MISMATCH');
});

test('影响面聚合：按域分组、覆盖率度量', () => {
  const diffs = [sampleDiff({ diff_id: 'D-1', item_path: 'order.a' }), sampleDiff({ diff_id: 'D-2', item_path: 'fee.b' })];
  const agg = aggregateImpacts(diffs);
  assert.equal(agg.rows.length, 2);
  assert.equal(agg.coverageRate, 1);
  assert.equal(agg.uncovered.length, 0);
});

// ── 模型结论对照 ──────────────────────────────────────────
test('模型与确定性结论冲突显式标注，冲突不自动提交', () => {
  const diffs = [sampleDiff({ diff_id: 'D-1', diff_type: 'version_mismatch' })];
  const model = new Map([['D-1', '待确认' as const]]);
  const result = compareConclusions(diffs, model);
  assert.equal(result.rows[0]?.conflict, true);
  assert.equal(result.rows[0]?.autoSubmit, false);
  assert.deepEqual(result.conflictIds, ['D-1']);
  assert.equal(result.conflictRate, 1);
});
