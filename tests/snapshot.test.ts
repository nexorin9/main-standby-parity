/**
 * 取数适配层测试（task 6 / 35–39）：三路 conformance + 各形态失败路径 + 失败不判差异。
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileAdapter, csvTextToDescriptors } from '../src/core/snapshot/fileAdapter.ts';
import { vendorAdapter } from '../src/core/snapshot/vendorAdapter.ts';
import { dbAdapter, assertReadOnly } from '../src/core/snapshot/dbAdapter.ts';
import { classifyDbError, isWriteStatement } from '../src/core/snapshot/dbErrors.ts';
import { analyzeHeader, truncateField, EXPECTED_COLUMNS } from '../src/core/snapshot/header.ts';
import { itemsEqual } from '../src/core/snapshot/adapterTypes.ts';
import { coverageHeader, isComparable, failedStatus, okStatus } from '../src/core/snapshot/sourceStatus.ts';
import { decodeBytes, encodeBytes } from '../src/core/snapshot/encoding.ts';

const fixtures = join(process.cwd(), 'tests', 'fixtures');

/** 一份样例数据走 db / file / vendor 三路，内部结构逐字段相等。 */
test('conformance：同一份样例走三路产出逐字段相等的 SnapshotItem[]', async () => {
  const csvBytes = await readFile(join(fixtures, 'gbk', 'export-main.csv'));
  const text = decodeBytes(csvBytes).text;
  const fileItems = csvTextToDescriptors(text, 'main', 'export-main.csv');

  // vendor 替身：把 CSV 行转成接口响应（仅测试层）
  const lines = text.split(/\r?\n/).filter(Boolean);
  const header = (lines[0] ?? '').split(',');
  const vendorRows = lines.slice(1).map((line) => {
    const cells = line.split(',');
    const obj: Record<string, string> = {};
    header.forEach((h, i) => { obj[h.trim()] = (cells[i] ?? '').trim(); });
    return {
      system_code: obj['系统编码'], system_name: obj['系统名称'],
      item_path: obj['配置项路径'], item_name: obj['配置项名称'],
      value: obj['当前取值'], version: obj['版本号'], effective_at: obj['生效时间'],
      change_note: obj['备注'],
    };
  });
  const fakeFetch = (async () => new Response(JSON.stringify({ items: vendorRows }), { status: 200 })) as typeof fetch;
  const vendorResult = await vendorAdapter(
    { baseUrl: 'http://stub', token: 'x', site: 'main' },
    { site: 'main', fetchImpl: fakeFetch },
  );

  // db 替身：同样把 CSV 行转成数据库视图行
  const dbRows = lines.slice(1).map((line) => {
    const cells = line.split(',');
    const obj: Record<string, string> = {};
    header.forEach((h, i) => { obj[h.trim()] = (cells[i] ?? '').trim(); });
    // 只读视图的列名与导出件叶标签一致（真实视图 schema），故用中文列名
    return {
      系统编码: obj['系统编码'], 系统名称: obj['系统名称'],
      配置项路径: obj['配置项路径'], 配置项名称: obj['配置项名称'],
      当前取值: obj['当前取值'], 版本号: obj['版本号'], 生效时间: obj['生效时间'],
      备注: obj['备注'],
    };
  });
  const dbResult = await dbAdapter(
    { host: 'stub', user: 'ro', password: '', viewName: 'v_config', site: 'main' },
    { site: 'main', queryFn: async () => dbRows },
  );

  assert.equal(fileItems.length, vendorResult.items.length);
  assert.equal(fileItems.length, dbResult.items.length);
  assert.ok(itemsEqual(fileItems, vendorResult.items), 'file 与 vendor 内部结构不等');
  assert.ok(itemsEqual(fileItems, dbResult.items), 'file 与 db 内部结构不等');
});

test('fileAdapter 缺列报「缺哪几列」，标 unparseable', async () => {
  // 构造缺「版本号」「生效时间」两列的 csv 投递目录
  const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const dir = await mkdtemp(join(tmpdir(), 'msp-file-'));
  await mkdir(join(dir, 'main', '2026-12-15'), { recursive: true });
  await writeFile(
    join(dir, 'main', '2026-12-15', 'bad.csv'),
    '系统编码,系统名称,配置项路径,配置项名称,当前取值\nHIS,x,p,n,v\n',
    'utf8',
  );
  const result = await fileAdapter({ inboxDir: dir, dateDir: '2026-12-15' }, { site: 'main' });
  assert.equal(result.status.state, 'unparseable');
  assert.match(result.status.reason, /版本号/);
  assert.match(result.status.reason, /生效时间/);
  assert.equal(result.items.length, 0, '失败来源不得产出条目');
});

test('vendorAdapter：401 终止该来源、5xx 退避后 unavailable、未知字段保留片段', async () => {
  const base = { baseUrl: 'http://stub', token: 'x', site: 'main' as const };
  const r401 = await vendorAdapter(base, {
    site: 'main',
    fetchImpl: (async () => new Response('no', { status: 401 })) as typeof fetch,
  });
  assert.equal(r401.status.state, 'unavailable');
  assert.match(r401.status.reason, /401/);

  let calls = 0;
  const r500 = await vendorAdapter({ ...base, maxRetries: 2 }, {
    site: 'main',
    fetchImpl: (async () => { calls += 1; return new Response('err', { status: 500 }); }) as typeof fetch,
  });
  assert.equal(r500.status.state, 'unavailable');
  assert.ok(calls <= 3, '退避次数应 ≤2 次重试');

  const rOk = await vendorAdapter(base, {
    site: 'main',
    fetchImpl: (async () => new Response(JSON.stringify({
      items: [{ system_code: 'S', item_path: 'p', value: 'v', unexpected_field: 'keep-me' }],
    }), { status: 200 })) as typeof fetch,
  });
  assert.equal(rOk.status.state, 'ok');
  assert.ok(rOk.fragments?.some((f) => f.includes('unexpected_field')), '未知字段未保留片段');
});

test('dbAdapter 失败分类：权限 / 视图改名 / 超时 / 连不上 / 编码', () => {
  assert.equal(classifyDbError({ code: '42501', message: 'permission denied' }).className, 'permission');
  assert.equal(classifyDbError({ code: '42P01', message: 'relation v_x does not exist' }).className, 'view_missing');
  assert.equal(classifyDbError({ code: 'ETIMEDOUT', message: 'query timeout' }).className, 'timeout');
  assert.equal(classifyDbError({ code: 'ECONNREFUSED', message: 'connect refused' }).className, 'connection');
  assert.equal(classifyDbError({ code: '22021', message: 'invalid byte sequence for encoding' }).className, 'encoding');
});

test('只读账号执行写语句被拒', () => {
  assert.equal(isWriteStatement('UPDATE v SET x=1'), true);
  assert.equal(isWriteStatement('  DELETE FROM v'), true);
  assert.equal(isWriteStatement('SELECT * FROM v'), false);
  assert.throws(() => assertReadOnly('INSERT INTO v VALUES (1)'), /只读账号禁止/);
});

test('失败来源不判差异：isComparable 与覆盖度头部', () => {
  const ok = okStatus('main', 'file', 'f', 10);
  const bad = failedStatus('standby', 'db', 'db1', 'unavailable', '连不上');
  assert.equal(isComparable(ok), true);
  assert.equal(isComparable(bad), false);
  const header = coverageHeader([ok, bad]);
  assert.match(header, /可用来源 1 \/ 2/);
  assert.match(header, /失败来源清单/);
  assert.match(header, /不判一致也不判差异/);
});

test('表头缺列分析 + 超长字段截断留痕', () => {
  const analysis = analyzeHeader({ 系统编码: '业务系统|系统编码', 配置项路径: '配置项路径' }, 2);
  assert.ok(analysis.missingColumns.includes('版本号'));
  assert.ok(analysis.missingColumns.includes('当前取值'));
  const truncated = truncateField('x'.repeat(100), 10);
  assert.equal(truncated.text.length, 10);
  assert.equal(truncated.originalLength, 100);
  assert.equal(truncated.truncated, true);
});

test('GBK 生僻字往返无损', () => {
  const original = '瀹水院区结算提示';
  const bytes = encodeBytes(original, 'gbk');
  assert.equal(decodeBytes(bytes).text, original);
  assert.equal(decodeBytes(bytes).encoding, 'gbk');
});
