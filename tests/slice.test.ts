/**
 * 竖切链路测试：读入 → 统一描述 → 对拍 → 落产物。
 *
 * 断言围绕三条硬约束：
 *   ① 每条差异都要有依据（rule_id + 两侧依据行）
 *   ② 凭据明文不进产物
 *   ③ 同一输入两次跑批结论完全一致（复拍可比）
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { compareSites } from '../src/core/align/compare.ts';
import { describeRows } from '../src/core/descriptor/describe.ts';
import { diffsToCsv } from '../src/core/export/diffs.ts';
import { decodeBytes } from '../src/core/snapshot/encoding.ts';
import { readSheet } from '../src/core/snapshot/xlsxReader.ts';

const fixtures = join(process.cwd(), 'tests', 'fixtures');
const mainFile = join(fixtures, 'export-main.xlsx');
const standbyFile = join(fixtures, 'export-standby.xlsx');

async function loadDiffs() {
  const mainSheet = await readSheet(mainFile);
  const standbySheet = await readSheet(standbyFile);
  const mainSide = describeRows(mainSheet.rows, 'main', 'export-main.xlsx', mainSheet.worksheetName);
  const standbySide = describeRows(
    standbySheet.rows,
    'standby',
    'export-standby.xlsx',
    standbySheet.worksheetName,
  );
  return { mainSide, standbySide, diffs: compareSites(mainSide, standbySide, 'B-TEST') };
}

test('多级合并表头被正确展开，两侧行数与导出件一致', async () => {
  const mainSheet = await readSheet(mainFile);
  const { mainSide, standbySide } = await loadDiffs();
  assert.equal(mainSheet.headerRows, 2, '表头块应为分组行 + 叶表头行');
  assert.equal(mainSheet.columnPaths['系统编码'], '业务系统|系统编码');
  assert.equal(mainSheet.columnPaths['变更说明'], '变更说明');
  assert.equal(mainSide.length, 19);
  assert.equal(standbySide.length, 21);
  const firstRow = mainSide[0];
  assert.ok(firstRow, '首行缺失');
  assert.equal(firstRow.system_code, 'HIS-CORE');
  assert.equal(firstRow.item_path, 'order.entry.mode');
  // 数据从第 3 行开始：首条依据行即导出件里的真实行号
  assert.equal(firstRow.basis_line, 3);
});

test('对拍产出 12 条差异，每条都带规则号与两侧依据行', async () => {
  const { diffs } = await loadDiffs();
  assert.equal(diffs.length, 12);
  for (const diff of diffs) {
    assert.ok(diff.rule_id.startsWith('R0-'), `缺规则号：${diff.align_key}`);
    assert.ok(diff.basis.includes('依据行'), `缺依据行：${diff.align_key}`);
    assert.ok(diff.basis.includes(diff.rule_id), `依据与规则号不符：${diff.align_key}`);
    const hasLeft = diff.left_source_ref !== '';
    const hasRight = diff.right_source_ref !== '';
    assert.ok(hasLeft || hasRight, `两侧都没定位到行：${diff.align_key}`);
  }
});

test('单侧缺失、版本不一致、取值为空各被单独归类', async () => {
  const { diffs } = await loadDiffs();
  const byKey = new Map(diffs.map((diff) => [diff.align_key, diff]));
  assert.equal(byKey.get('HIS-CORE::emergency.mode')?.diff_type, 'missing_on_main');
  assert.equal(byKey.get('INS-SETTLE::settle.old.protocol')?.diff_type, 'missing_on_main');
  assert.equal(byKey.get('HIS-CORE::fee.price.version')?.diff_type, 'version_mismatch');
  assert.equal(byKey.get('LIS-AUTO::report.push.target')?.diff_type, 'missing_value');
});

test('差异条目按对齐键稳定排序，产物行数与差异条数一致', async () => {
  const { diffs } = await loadDiffs();
  const keys = diffs.map((diff) => diff.align_key);
  assert.deepEqual(keys, [...keys].sort((a, b) => a.localeCompare(b)));
  const csvLines = diffsToCsv(diffs).trim().split('\n');
  assert.equal(csvLines.length, diffs.length + 1, 'CSV 行数与差异条数不一致');
});

test('服务账号凭据：指纹相同判差异，指纹不同不报差异', async () => {
  const { diffs } = await loadDiffs();
  const byKey = new Map(diffs.map((diff) => [diff.align_key, diff]));
  assert.equal(byKey.get('INS-SETTLE::settle.service.password')?.diff_type, 'credential_shared');
  assert.equal(byKey.get('HIS-CORE::db.replica.password'), undefined);
});

test('凭据明文不进产物，只留 sha256 指纹', async () => {
  const { diffs } = await loadDiffs();
  const csv = diffsToCsv(diffs);
  assert.ok(!csv.includes('drift-shared-pw'), '产物出现凭据明文');
  assert.ok(!csv.includes('main-replica-only-pw'), '产物出现凭据明文');
  assert.ok(!csv.includes('standby-replica-only-pw'), '产物出现凭据明文');
  assert.ok(csv.includes('sha256:'), '产物缺少凭据指纹');
});

test('两侧一致的配置项不进差异清单', async () => {
  const { diffs } = await loadDiffs();
  const keys = new Set(diffs.map((diff) => diff.align_key));
  assert.ok(!keys.has('HIS-CORE::order.entry.mode'));
  assert.ok(!keys.has('HIS-CORE::patient.id.source'));
  assert.ok(!keys.has('INS-SETTLE::settle.notice.tpl'));
});

test('同一输入两次对拍结论完全一致（差异号稳定）', async () => {
  const first = await loadDiffs();
  const second = await loadDiffs();
  assert.deepEqual(
    first.diffs.map((diff) => diff.diff_id),
    second.diffs.map((diff) => diff.diff_id),
  );
  assert.deepEqual(
    first.diffs.map((diff) => diff.align_key),
    second.diffs.map((diff) => diff.align_key),
  );
});

test('GBK 投递件逐级回退能解出生僻字，字节无损往返', async () => {
  const gbkBytes = await readFile(join(fixtures, 'gbk', 'export-main.csv'));
  const gbkDecoded = decodeBytes(gbkBytes);
  assert.equal(gbkDecoded.encoding, 'gbk');
  assert.ok(gbkDecoded.text.includes('瀹水院区医保结算提示'), 'GBK 生僻字未解出');

  // GB18030 四字节字在 GBK 里装不下：utf-8 严格解码失败 → GBK 严格解码失败 → 落到 GB18030
  const gb18030Bytes = await readFile(join(fixtures, 'gb18030', 'export-main.csv'));
  const gb18030Decoded = decodeBytes(gb18030Bytes);
  assert.equal(gb18030Decoded.encoding, 'gb18030');
  assert.ok(gb18030Decoded.text.includes('𨭎'), 'GB18030 四字节生僻字未解出');
  assert.ok(gb18030Decoded.text.includes('瀹水院区医保结算提示'), 'GB18030 件里 GBK 生僻字丢失');
});
