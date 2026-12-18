/**
 * ITSM 写回与导出测试（task 11, 46-50）。
 * 真实协议 + 真实字段规范 + 凭据位；替身只在测试层。
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { idempotencyKey, IdempotencyLedger } from '../src/core/writeback/idempotency.ts';
import { submitTicket, buildTicketPayload, configFromEnv, type ItsMConfig } from '../src/core/writeback/itsmClient.ts';
import { parseReceipt, canClose } from '../src/core/writeback/receipt.ts';
import { preSubmitGate } from '../src/core/writeback/gate.ts';
import { submitPartial, resumeDrafts } from '../src/core/writeback/partial.ts';
import { toAttachmentRow, attachmentToCsv, attachmentToText, assertNoPlaintext, writeAttachmentCsv, type AttachmentRow } from '../src/core/export/ticketAttachment.ts';
import { buildCompareRows, compareToCsv } from '../src/core/export/compare.ts';
import type { DiffItem } from '../src/core/align/compare.ts';
import type { Classification } from '../src/core/classify/classifier.ts';
import type { ImpactMapping } from '../src/core/impact/impactMap.ts';

const cfg: ItsMConfig = { baseUrl: 'http://stub', token: 'tok', timeoutMs: 1000, maxRetries: 2 };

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
const impact: ImpactMapping = { system: 'HIS', interface: '医嘱接口', domain: '临床诊疗', owner: '医务科' };

// ── 幂等 ──────────────────────────────────────────────────
test('幂等键 = sha256(batch_ref|diff_id)，同键复用回执不产生第二张单', async () => {
  const key = idempotencyKey('B-1', 'D-1');
  assert.match(key, /^sha256:[0-9a-f]{64}$/);
  assert.equal(idempotencyKey('B-1', 'D-1'), key);
  assert.notEqual(idempotencyKey('B-2', 'D-1'), key);

  let calls = 0;
  const idem = new IdempotencyLedger();
  const fetchImpl = (async () => {
    calls += 1;
    return new Response(JSON.stringify({ receipt_no: `RCP-${calls}` }), { status: 201 });
  }) as typeof fetch;
  const payload = buildTicketPayload(sampleDiff(), '漏同步', impact, '同步主站配置');
  const first = await submitTicket(cfg, payload, idem, fetchImpl);
  const second = await submitTicket(cfg, payload, idem, fetchImpl);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.reused, true);
  assert.equal(calls, 1, '同批次重复提交只产生 1 张单');
  assert.equal(second.receipt_no, first.receipt_no);
});

// ── ITSM 客户端 ───────────────────────────────────────────
test('configFromEnv：缺失明确错误，凭据从环境变量读', () => {
  assert.throws(() => configFromEnv({ ITSM_BASE_URL: 'http://x' }), /ITSM 配置缺失/);
  const c = configFromEnv({ ITSM_BASE_URL: 'http://x/', ITSM_TOKEN: 't' });
  assert.equal(c.baseUrl, 'http://x');
  assert.equal(c.token, 't');
});

test('出站 body 字段规范齐全，请求头带 Idempotency-Key', async () => {
  const payload = buildTicketPayload(sampleDiff(), '漏同步', impact, '同步配置');
  for (const key of ['batch_ref', 'diff_id', 'site_pair', '归类', '依据行号', '影响面', '责任系统', '建议动作']) {
    assert.ok(key in payload, `body 缺字段 ${key}`);
  }
  let seenHeader = '';
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>;
    seenHeader = headers['Idempotency-Key'] ?? '';
    assert.equal(headers['Authorization'], 'Bearer tok');
    return new Response(JSON.stringify({ receipt_no: 'RCP-1' }), { status: 201 });
  }) as typeof fetch;
  const result = await submitTicket(cfg, payload, new IdempotencyLedger(), fetchImpl);
  assert.equal(result.ok, true);
  assert.match(seenHeader, /^sha256:/);
});

test('ITSM 失败路径：4xx 保留草稿标 rejected、5xx 退避、无回执失败', async () => {
  const payload = buildTicketPayload(sampleDiff(), '漏同步', impact, 'x');
  const r4xx = await submitTicket(cfg, payload, new IdempotencyLedger(), (async () => new Response('bad field', { status: 400 })) as typeof fetch);
  assert.equal(r4xx.error_code, 'E_ITSM_REJECTED');
  assert.match(r4xx.reason ?? '', /bad field/);

  let calls = 0;
  const r5xx = await submitTicket(cfg, payload, new IdempotencyLedger(), (async () => { calls += 1; return new Response('err', { status: 500 }); }) as typeof fetch);
  assert.equal(r5xx.error_code, 'E_ITSM_5XX');
  assert.ok(calls <= 3);

  const rNoReceipt = await submitTicket(cfg, payload, new IdempotencyLedger(), (async () => new Response(JSON.stringify({ ok: true }), { status: 200 })) as typeof fetch);
  assert.equal(rNoReceipt.error_code, 'E_ITSM_NO_RECEIPT');
});

// ── 回执 ──────────────────────────────────────────────────
test('回执解析：成功 / 失败保留原始片段；缺回执不得销号', () => {
  assert.equal(parseReceipt({ receipt_no: 'RCP-1', status: 'created' }).receipt_no, 'RCP-1');
  const bad = parseReceipt({ ok: true });
  assert.equal(bad.ok, false);
  assert.match(bad.rawFragment ?? '', /"ok"/);
  assert.equal(canClose('RCP-1', true), true);
  assert.equal(canClose('', true), false, '缺回执不得销号');
  assert.equal(canClose('RCP-1', false), false, '未复拍一致不得销号');
});

// ── 提交闸门 ──────────────────────────────────────────────
test('写回闸门：未确认条目不进 body，原因清单明确', () => {
  const diffs = [sampleDiff({ diff_id: 'D-1' }), sampleDiff({ diff_id: 'D-2', change_note: '有依据' })];
  const cls = new Map<string, Classification>([['D-1', '待确认'], ['D-2', '漏同步']]);
  const gate = preSubmitGate(diffs, cls);
  assert.deepEqual(gate.bodyDiffIds, ['D-2']);
  assert.equal(gate.blocked.length, 1);
  assert.match(gate.blocked[0]?.reasons[0] ?? '', /未人工确认/);

  const noBasis = preSubmitGate([sampleDiff({ basis: '' })], new Map([['D-1', '漏同步' as const]]));
  assert.equal(noBasis.passed.length, 0);
  assert.match(noBasis.blocked[0]?.reasons[0] ?? '', /依据行/);
});

// ── 部分成功 ──────────────────────────────────────────────
test('部分成功：逐条记账，草稿保留，断点续提', async () => {
  const payloads = [1, 2, 3].map((i) => buildTicketPayload(sampleDiff({ diff_id: `D-${i}` }), '漏同步', impact, 'x'));
  let call = 0;
  const fetchImpl = (async () => {
    call += 1;
    if (call === 2) return new Response('field rejected', { status: 400 });
    return new Response(JSON.stringify({ receipt_no: `RCP-${call}` }), { status: 201 });
  }) as typeof fetch;
  const result = await submitPartial(cfg, payloads, new IdempotencyLedger(), fetchImpl);
  assert.equal(result.successCount, 2);
  assert.equal(result.failedCount, 1);
  assert.equal(result.drafts.length, 1);
  const resumes = resumeDrafts(result);
  assert.deepEqual(resumes.map((p) => p.diff_id), ['D-2']);
});

// ── 导出 ──────────────────────────────────────────────────
test('整改单附件：列齐全、行数一致、同源正文、无明文', async () => {
  const diffs = [sampleDiff({ diff_id: 'D-1' }), sampleDiff({ diff_id: 'D-2', item_path: 'q' })];
  const rows: AttachmentRow[] = diffs.map((d) => toAttachmentRow(d, '漏同步', impact, '同步配置'));
  assert.equal(rows.length, diffs.length);
  assert.equal(attachmentToCsv(rows).trim().split('\n').length, rows.length + 1);
  assert.match(attachmentToText(rows), /共 2 条/);
  assert.equal(assertNoPlaintext(rows, ['plain-secret']), true);

  const dir = await mkdtemp(join(tmpdir(), 'msp-export-'));
  const csvPath = join(dir, 'attachment.csv');
  await writeAttachmentCsv(csvPath, rows);
  assert.ok((await readFile(csvPath, 'utf8')).includes('批次号'));
});

test('复拍对比表：四种状态分组，已销号单列，带批次号与规则集版本', () => {
  const items = [
    { diff_id: 'D-1', align_key: 'S::a', item_path: 'a', current: 'value_mismatch' },
    { diff_id: 'D-2', align_key: 'S::b', item_path: 'b', previous: 'value_mismatch' },
    { diff_id: 'D-3', align_key: 'S::c', item_path: 'c', previous: 'value_mismatch', current: 'value_mismatch' },
    { diff_id: 'D-4', align_key: 'S::d', item_path: 'd', closed: true, previous: 'v', current: '一致' },
  ];
  const { rows, groups } = buildCompareRows(items, 'B-OLD', 'B-NEW');
  assert.equal(groups['新增'].length, 1);
  assert.equal(groups['已修'].length, 1);
  assert.equal(groups['仍存在'].length, 1);
  assert.equal(groups['已销号'].length, 1);
  assert.equal(rows.at(-1)?.status, '已销号', '已销号排在最后');
  const csv = compareToCsv(rows, 'v2024-1');
  assert.match(csv, /规则集版本,v2024-1/);
  assert.match(csv, /B-OLD/);
  assert.match(csv, /B-NEW/);
});
