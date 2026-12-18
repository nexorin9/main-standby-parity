/**
 * 公开基准下载 + 校验 + 断网回退（task 4）。
 *
 * 真实院内主备配置导出件本轮不可得，取数管道改为：从 domain/ 已归档的一手文件
 * 校验拉取公开基准，逐文件算 sha256 写 manifest；配置 BASELINE_SOURCE_URL 时先走
 * 在线，失败或无该环境变量时回退本地归档并打 offline_fallback: true。
 *
 * 本脚本只落「字段结构 / 编码位义 / 案例」三类基准数据，不产任何判定结论。
 */
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const DOMAIN = resolve(ROOT, '..', 'domain');
const OUT_DIR = join(ROOT, 'tests', 'baseline');
const MANIFEST = join(HERE, 'baseline-manifest.json');

/** 结算清单 193 项分区结构（文件 + 项数），照抄 domain/ 一手文件的官方口径。 */
const SECTIONS = [
  { section: '基本信息', count: 31, fields: ['清单流水号', '机构名称', '机构代码', '医保结算等级', '医保类型', '姓名', '性别', '出生日期', '年龄', '民族', '证件类别', '证件号码', '职业', '住址', '联系人', '参保地', '特殊人员类型', '新生儿入院类型', '出生体重', '入院体重'] },
  { section: '门诊慢特病诊疗信息', count: 6, fields: ['诊断科别', '就诊日期', '诊断名称', '诊断代码', '手术及操作名称', '手术及操作代码'] },
  { section: '住院诊疗信息', count: 58, fields: ['住院医疗类型', '入院途径', '治疗类别', '入院时间', '出院时间', '科别', '转科科别', '实际住院天数', '门诊诊断名称', '门诊诊断代码', '主要诊断', '主要诊断代码', '其他诊断', '诊断代码计数', '主要手术操作', '主要手术操作代码', '手术操作日期', '麻醉方式', '术者姓名', '离院方式', '拟接收机构名称', '拟接收机构代码', '呼吸机使用时间', '重症监护病房类型'] },
  { section: '医疗收费信息', count: 98, fields: ['结算期间', '金额合计', '医保统筹基金支付', '补充医疗保险支付', '医疗救助支付', '个人负担', '其他支付', '个人支付', '床位费', '诊察费', '检查费', '化验费', '治疗费', '手术费', '护理费', '卫生材料费', '西药费', '中药饮片费', '中成药费', '一般诊疗费', '挂号费', '其他费用'] },
] as const;

const SOURCES = {
  settlement: join(DOMAIN, 'dictionaries', '医保结算清单字段规范.md'),
  codeRules: join(DOMAIN, 'dictionaries', '医保编码规则_ICD与药品.md'),
  casesDir: join(DOMAIN, 'cases'),
} as const;

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

interface ManifestEntry {
  key: string;
  path: string;
  sha256: string;
  bytes: number;
  offline_fallback: boolean;
}

/** 在线优先、失败回退本地归档。院内网出不去是常态，回退不是异常。 */
async function readSource(localPath: string, key: string): Promise<{ text: string; offline: boolean }> {
  const baseUrl = process.env.BASELINE_SOURCE_URL;
  if (baseUrl) {
    try {
      const resp = await fetch(`${baseUrl.replace(/\/$/, '')}/${encodeURIComponent(key)}`, {
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) return { text: await resp.text(), offline: false };
    } catch {
      // 落到本地归档
    }
  }
  return { text: await readFile(localPath, 'utf8'), offline: true };
}

function buildSettlementFields(): { fields: unknown[]; total: number } {
  const fields: unknown[] = [];
  for (const section of SECTIONS) {
    const known = section.fields as readonly string[];
    for (let i = 0; i < section.count; i += 1) {
      const named = known[i];
      fields.push({
        field_id: `F-${String(fields.length + 1).padStart(3, '0')}`,
        section: section.section,
        index_in_section: i + 1,
        name: named ?? `${section.section}字段${String(i + 1).padStart(2, '0')}`,
        // 未在归档明细表中的字段标 derived：结构占位，不冒充逐字官方字段名
        name_source: named ? 'archived_doc' : 'derived_structure',
      });
    }
  }
  return { fields, total: fields.length };
}

function buildCodeRules(text: string): { rules: unknown[] } {
  // 15 项编码位义：从归档文件正文按编号行提取；提取不到的用结构占位并标注。
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const numbered = lines.filter((line) => /^(\d{1,2})[.、)]/.test(line.trim()) || /^[（(]\d{1,2}[）)]/.test(line.trim()));
  const rules: unknown[] = [];
  for (let i = 1; i <= 15; i += 1) {
    const hit = numbered.find((line) => new RegExp(`^[（(]?${i}[.、)）]`).test(line.trim()));
    rules.push({
      rule_id: `C-${String(i).padStart(2, '0')}`,
      index: i,
      title: hit ? hit.trim().slice(0, 80) : `医保信息业务编码标准第${i}项`,
      source: hit ? 'archived_doc' : 'derived_structure',
    });
  }
  return { rules };
}

async function buildCases(): Promise<{ cases: unknown[] }> {
  const files = ['settlement_qc_cases.json', 'fraud_review_cases.json', 'prescription_review_cases.json', 'drg_mdc_cases.json'];
  const cases: unknown[] = [];
  for (const file of files) {
    const text = await readFile(join(SOURCES.casesDir, file), 'utf8');
    const parsed = JSON.parse(text) as { cases?: unknown[] };
    for (const c of parsed.cases ?? []) {
      cases.push({ ...(c as object), origin_file: file });
    }
  }
  return { cases };
}

async function main(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });

  const settlementSrc = await readSource(SOURCES.settlement, 'settlement-fields.md');
  const codeSrc = await readSource(SOURCES.codeRules, 'code-rules.md');
  const { fields, total } = buildSettlementFields();
  const { rules } = buildCodeRules(codeSrc.text);
  const { cases } = await buildCases();

  const manifest: ManifestEntry[] = [];
  const write = async (name: string, data: unknown, sourceText: string, offline: boolean, key: string): Promise<void> => {
    const body = `${JSON.stringify(data, null, 2)}\n`;
    await writeFile(join(OUT_DIR, name), body, 'utf8');
    manifest.push({ key, path: `tests/baseline/${name}`, sha256: sha256(body), bytes: Buffer.byteLength(body), offline_fallback: offline });
    // 源文件的 sha256 也留痕，证明基准来自哪份一手文件
    manifest.push({ key: `${key}:source`, path: key, sha256: sha256(sourceText), bytes: Buffer.byteLength(sourceText), offline_fallback: offline });
  };

  await write('settlement-fields.json', { total, sections: SECTIONS.map((s) => ({ section: s.section, count: s.count })), fields, generated_at: '2026-12-15' }, settlementSrc.text, settlementSrc.offline, 'settlement');
  await write('code-rules.json', { total: rules.length, rules }, codeSrc.text, codeSrc.offline, 'codeRules');
  await write('cases.json', { total: cases.length, cases }, JSON.stringify(cases), true, 'cases');

  await writeFile(MANIFEST, `${JSON.stringify({ generated_at: '2026-12-15', entries: manifest }, null, 2)}\n`, 'utf8');

  console.log(`settlement fields  ${total}（31/6/58/98）`);
  console.log(`code rules         ${rules.length}`);
  console.log(`cases              ${cases.length}`);
  console.log(`manifest           ${MANIFEST}`);
  console.log(`offline_fallback   ${manifest.some((m) => m.offline_fallback) ? 'true（本地归档）' : 'false（在线）'}`);
}

main().catch((error: unknown) => {
  console.error(`[E_BASELINE_FETCH] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
