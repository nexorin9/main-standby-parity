/**
 * 夹具生成：造两份脱敏的主 / 灾备配置导出件。
 *
 * 这里的行是**手写的固定数据**，不是按规则生成的样本 —— 它只用来验证读入与
 * 对拍链路是否跑得通，不参与任何准确率口径（准确率口径见 tests/gold/）。
 *
 * 导出件刻意带上四种真实脏形态：
 *   ① 多级合并表头（分组行 + 叶表头，末列纵向合并）
 *   ② 一列取值为空的脏行
 *   ③ GBK 可编码的生僻字（瀹）与 GB18030 四字节生僻字（𨭎）
 *   ④ 两侧版本号不一致
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import ExcelJS from 'exceljs';
import { encodeBytes, decodeBytes } from '../src/core/snapshot/encoding.ts';

/** 导出件列序：系统编码 / 系统名称 / 配置项路径 / 配置项名称 / 当前取值 / 版本号 / 生效时间 / 备注。 */
type Row = [string, string, string, string, string, string, string, string];

const MAIN_ROWS: Row[] = [
  ['HIS-CORE', '医院核心业务系统', 'order.entry.mode', '医嘱开立方式', 'module_order', '2024-1', '2024-01-15', '主备一致'],
  ['HIS-CORE', '医院核心业务系统', 'fee.price.version', '医疗服务价表版本', '2024-1', '2024-1', '2024-01-15', '价表版本随年度调整'],
  ['HIS-CORE', '医院核心业务系统', 'prescription.audit.mode', '处方审核时机', 'pre', '2024-1', '2024-01-15', ''],
  ['HIS-CORE', '医院核心业务系统', 'patient.id.source', '患者主索引来源', 'his_mpi', '2024-1', '2024-01-15', ''],
  ['HIS-CORE', '医院核心业务系统', 'db.replica.password', '库复制链路口令', 'main-replica-only-pw', '2024-1', '2024-01-15', '灾备侧另有口令'],
  ['HIS-CORE', '医院核心业务系统', 'settlement.his.adapter.url', '结算前置机地址', 'http://10.20.30.11:8080/settle', '2024-1', '2024-01-15', '两站点地址本就不同'],
  ['HIS-CORE', '医院核心业务系统', 'disaster.drill.note', '灾备切换演练说明', '演练时间窗含生僻字𨭎', '2024-1', '2024-01-15', '演练窗口按季度'],
  ['EMR-DOC', '电子病历文档服务', 'template.count', '病历模板数量', '128', '2024-1', '2024-01-15', ''],
  ['EMR-DOC', '电子病历文档服务', 'archive.retention.years', '病历归档保存年限', '15', '2024-1', '2024-01-15', '按电子病历应用水平分级评价要求设置'],
  ['EMR-DOC', '电子病历文档服务', 'sign.cert.subject', '电子签名证书主体', 'CN=emr-sign-service', '2024-1', '2024-01-15', '两侧同一 CA 签发的服务证书'],
  ['INS-SETTLE', '医保结算前置机', 'settle.field.count', '结算清单数据指标项数', '193', '2024-1', '2024-01-15', ''],
  ['INS-SETTLE', '医保结算前置机', 'settle.service.password', '医保服务账号口令', 'drift-shared-pw', '2024-1', '2024-01-15', '两站点沿用同一口令'],
  ['INS-SETTLE', '医保结算前置机', 'settle.endpoint', '医保上报接口地址', 'http://10.20.30.11:8080/settle', '2024-1', '2024-01-15', ''],
  ['INS-SETTLE', '医保结算前置机', 'settle.whitelist', '医保上报白名单', '10.20.30.0/24', '2024-1', '2024-01-15', ''],
  ['INS-SETTLE', '医保结算前置机', 'settle.notice.tpl', '结算提示语模板', '瀹水院区医保结算提示', '2024-1', '2024-01-15', '模板含生僻字（GBK 可编码）'],
  ['LIS-AUTO', '检验自动化流水线', 'analyzer.id', '生化分析仪设备号', 'BC-6800-001', '2024-1', '2024-01-15', ''],
  ['LIS-AUTO', '检验自动化流水线', 'analyzer.host', '生化分析仪主机', '10.20.41.21', '2024-1', '2024-01-15', ''],
  ['LIS-AUTO', '检验自动化流水线', 'report.push.mode', '报告推送方式', 'push', '2024-1', '2024-01-15', ''],
  ['LIS-AUTO', '检验自动化流水线', 'report.push.target', '报告推送目标地址', '', '2024-1', '2024-01-15', '灾备侧未登记推送目标'],
];

const STANDBY_ROWS: Row[] = [
  ['HIS-CORE', '医院核心业务系统', 'order.entry.mode', '医嘱开立方式', 'module_order', '2024-1', '2024-01-15', '主备一致'],
  ['HIS-CORE', '医院核心业务系统', 'fee.price.version', '医疗服务价表版本', '2024-2', '2024-2', '2024-07-01', '价表版本随年度调整'],
  ['HIS-CORE', '医院核心业务系统', 'prescription.audit.mode', '处方审核时机', 'post', '2024-1', '2024-01-15', ''],
  ['HIS-CORE', '医院核心业务系统', 'patient.id.source', '患者主索引来源', 'his_mpi', '2024-1', '2024-01-15', ''],
  ['HIS-CORE', '医院核心业务系统', 'db.replica.password', '库复制链路口令', 'standby-replica-only-pw', '2024-1', '2024-01-15', '灾备侧另有口令'],
  ['HIS-CORE', '医院核心业务系统', 'settlement.his.adapter.url', '结算前置机地址', 'http://10.20.31.11:8080/settle', '2024-1', '2024-01-15', '两站点地址本就不同'],
  ['HIS-CORE', '医院核心业务系统', 'disaster.drill.note', '灾备切换演练说明', '演练时间窗含生僻字𨭎', '2024-1', '2024-01-15', '演练窗口按季度'],
  ['HIS-CORE', '医院核心业务系统', 'emergency.mode', '应急模式开关', 'standby_only', '2024-2', '2024-07-01', '灾备侧新增配置'],
  ['EMR-DOC', '电子病历文档服务', 'template.count', '病历模板数量', '128', '2024-1', '2024-01-15', ''],
  ['EMR-DOC', '电子病历文档服务', 'archive.retention.years', '病历归档保存年限', '30', '2024-1', '2024-01-15', '按电子病历应用水平分级评价要求设置'],
  ['EMR-DOC', '电子病历文档服务', 'sign.cert.subject', '电子签名证书主体', 'CN=emr-sign-service', '2024-1', '2024-01-15', '两侧同一 CA 签发的服务证书'],
  ['INS-SETTLE', '医保结算前置机', 'settle.field.count', '结算清单数据指标项数', '190', '2024-1', '2024-01-15', ''],
  ['INS-SETTLE', '医保结算前置机', 'settle.service.password', '医保服务账号口令', 'drift-shared-pw', '2024-1', '2024-01-15', '两站点沿用同一口令'],
  ['INS-SETTLE', '医保结算前置机', 'settle.endpoint', '医保上报接口地址', 'http://10.20.31.11:8080/settle', '2024-1', '2024-01-15', ''],
  ['INS-SETTLE', '医保结算前置机', 'settle.whitelist', '医保上报白名单', '10.20.31.0/24', '2024-1', '2024-01-15', ''],
  ['INS-SETTLE', '医保结算前置机', 'settle.notice.tpl', '结算提示语模板', '瀹水院区医保结算提示', '2024-1', '2024-01-15', '模板含生僻字（GBK 可编码）'],
  ['INS-SETTLE', '医保结算前置机', 'settle.old.protocol', '旧版结算协议开关', 'off', '2024-1', '2024-01-15', '主站保留未下线'],
  ['LIS-AUTO', '检验自动化流水线', 'analyzer.id', '生化分析仪设备号', 'BC-6800-001', '2024-1', '2024-01-15', ''],
  ['LIS-AUTO', '检验自动化流水线', 'analyzer.host', '生化分析仪主机', '10.20.41.22', '2024-1', '2024-01-15', ''],
  ['LIS-AUTO', '检验自动化流水线', 'report.push.mode', '报告推送方式', 'push', '2024-1', '2024-01-15', ''],
  ['LIS-AUTO', '检验自动化流水线', 'report.push.target', '报告推送目标地址', 'http://10.20.31.11:8080/lis/report', '2024-1', '2024-01-15', '灾备侧未登记推送目标'],
];

const WORKSHEET_NAME = '配置导出';

async function writeXlsx(filePath: string, rows: Row[]): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(WORKSHEET_NAME);
  sheet.columns = [
    { width: 14 },
    { width: 20 },
    { width: 30 },
    { width: 22 },
    { width: 34 },
    { width: 10 },
    { width: 13 },
    { width: 30 },
  ];

  // 分组表头行 + 叶表头行：多级合并表头
  sheet.addRow(['业务系统', null, '配置项', null, null, '版本与生效', null, '变更说明']);
  sheet.addRow(['系统编码', '系统名称', '配置项路径', '配置项名称', '当前取值', '版本号', '生效时间', null]);
  sheet.mergeCells('A1:B1');
  sheet.mergeCells('C1:E1');
  sheet.mergeCells('F1:G1');
  sheet.mergeCells('H1:H2');

  for (const row of rows) sheet.addRow(row);

  await mkdir(dirname(filePath), { recursive: true });
  await workbook.xlsx.writeFile(filePath);
}

/** 某段文本能否用 GBK 无损编码（往返字节一致）。 */
function isGbkEncodable(text: string): boolean {
  const encoded = encodeBytes(text, 'gbk');
  return decodeBytes(encoded).text === text;
}

/** 同源数据的编码投递件：给编码探测与逐级回退用（xlsx 容器内固定是 UTF-8 XML）。 */
async function writeEncodedCsv(filePath: string, rows: Row[], encoding: 'gbk' | 'gb18030'): Promise<void> {
  const header = [
    '系统编码',
    '系统名称',
    '配置项路径',
    '配置项名称',
    '当前取值',
    '版本号',
    '生效时间',
    '备注',
  ];
  const escape = (value: string) =>
    /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  // GBK 装不下的字（GB18030 四字节）硬转会变成 '?' —— 那是被改过的数据，
  // 所以 GBK 投递件里不收这些行，另出一份 GB18030 的完整件。
  const kept =
    encoding === 'gbk' ? rows.filter((row) => row.every((cell) => isGbkEncodable(cell))) : rows;
  const lines = [header.join(','), ...kept.map((row) => row.map(escape).join(','))];
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, encodeBytes(`${lines.join('\n')}\n`, encoding));
}

const fixturesDir = join(process.cwd(), 'tests', 'fixtures');
await writeXlsx(join(fixturesDir, 'export-main.xlsx'), MAIN_ROWS);
await writeXlsx(join(fixturesDir, 'export-standby.xlsx'), STANDBY_ROWS);
await writeEncodedCsv(join(fixturesDir, 'gbk', 'export-main.csv'), MAIN_ROWS, 'gbk');
await writeEncodedCsv(join(fixturesDir, 'gbk', 'export-standby.csv'), STANDBY_ROWS, 'gbk');
await writeEncodedCsv(join(fixturesDir, 'gb18030', 'export-main.csv'), MAIN_ROWS, 'gb18030');
await writeEncodedCsv(join(fixturesDir, 'gb18030', 'export-standby.csv'), STANDBY_ROWS, 'gb18030');

console.log(`夹具已生成：${fixturesDir}`);
console.log(`  主站   ${MAIN_ROWS.length} 行 → export-main.xlsx`);
console.log(`  灾备站 ${STANDBY_ROWS.length} 行 → export-standby.xlsx`);
console.log('  编码投递件 → gbk/*.csv（GBK 可编码行）、gb18030/*.csv（全量）');
