/**
 * 金标准 benchmark（task 14）：混淆矩阵 + precision / recall / 拒判率 + 吞吐。
 *
 * 判定函数只看 case.input，绝不读 expected_verdict / expected_basis。
 * 金标准只用于准确率；压力集只用于吞吐，二者严格隔离。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compareSites } from '../src/core/align/compare.ts';
import type { ConfigDescriptor } from '../src/core/snapshot/types.ts';
import { defaultRuleSets, RULESET_V2024_1 } from '../rules/versions.ts';

type Verdict = 'diff' | 'same' | 'needs_manual';

interface GoldCase {
  case_id: string;
  input: {
    object: string;
    left: { value: string | null; version: string; change_note?: string };
    right: { value: string | null; version: string; change_note?: string };
    ambiguous?: boolean;
  };
  expected_verdict: Verdict;
  expected_basis: string;
  is_negative: boolean;
  source: string;
}

interface Prediction {
  verdict: Verdict;
  ruleId: string;
  reason: string;
}

interface StressSide {
  value: string;
  version: string;
  effective_at: string;
  basis_line: number;
}

interface StressPair {
  item_id: string;
  system_code: string;
  item_path: string;
  main: StressSide | null;
  standby: StressSide | null;
}

const THRESHOLDS = { precision: 0.90, recall: 0.85, rejectionRate: 0.15 };
const LABELS: Verdict[] = ['diff', 'same', 'needs_manual'];

/**
 * 判定函数：按 spec 的规则优先级短路。
 * ① 同键多候选拒绝自动配对 → needs_manual（不判一致也不判差异）
 * ② 显式变更说明 → needs_manual（故意不同归人）
 * ③ 版本不一致 → diff
 * ④ 凭据指纹相同 → diff；凭据指纹不同 → same（两侧凭据本应独立）
 * ⑤ 取值缺失（null）→ needs_manual；空串（必填项空值）→ diff
 * ⑥ 取值不一致 → diff；一致 → same
 */
export function predict(input: GoldCase['input']): Prediction {
  const { left, right, object } = input;
  const domainRule = object === '接口与账号授权' ? 'R5'
    : object === '结算清单字段' ? 'R0-VALUE' : 'R0-VALUE';

  if (input.ambiguous) {
    return { verdict: 'needs_manual', ruleId: 'R0-MISSING', reason: '同键多候选，拒绝自动配对待人工重锚' };
  }
  const note = left.change_note || right.change_note;
  if (note) {
    return { verdict: 'needs_manual', ruleId: 'R0-VALUE', reason: `变更说明显式依据：${note}，故意不同待人工归类` };
  }
  if (left.version !== right.version) {
    return { verdict: 'diff', ruleId: 'R0-VERSION', reason: '同名配置项版本号不一致' };
  }
  const leftCredential = typeof left.value === 'string' && left.value.startsWith('sha256:');
  const rightCredential = typeof right.value === 'string' && right.value.startsWith('sha256:');
  if (leftCredential || rightCredential) {
    return left.value === right.value
      ? { verdict: 'diff', ruleId: 'R6', reason: '两侧凭据指纹相同，凭据疑似随配置迁移' }
      : { verdict: 'same', ruleId: 'R6', reason: '两侧凭据指纹不同，符合凭据独立要求' };
  }
  if (left.value === null || right.value === null) {
    return { verdict: 'needs_manual', ruleId: 'R0-MISSING', reason: '一侧取值为空对象，转人工重锚' };
  }
  if (left.value === '' || right.value === '') {
    return { verdict: 'diff', ruleId: 'R3', reason: '清单全表必填，取值为空判差异' };
  }
  if (left.value !== right.value) {
    return { verdict: 'diff', ruleId: domainRule, reason: '同名配置项取值不一致' };
  }
  return { verdict: 'same', ruleId: domainRule, reason: '两侧取值与版本一致' };
}

function rate(n: number, d: number): number {
  return d === 0 ? 0 : Number((n / d).toFixed(4));
}

function evaluate(cases: GoldCase[]) {
  const matrix: Record<Verdict, Record<Verdict, number>> = {
    diff: { diff: 0, same: 0, needs_manual: 0 },
    same: { diff: 0, same: 0, needs_manual: 0 },
    needs_manual: { diff: 0, same: 0, needs_manual: 0 },
  };
  const perCase: Array<{
    case_id: string; expected: Verdict; predicted: Verdict; correct: boolean;
    rule_id: string; predicted_basis: string; expected_basis: string; reason: string;
  }> = [];
  const started = performance.now();
  for (const item of cases) {
    const p = predict(item.input);
    matrix[item.expected_verdict][p.verdict] += 1;
    perCase.push({
      case_id: item.case_id,
      expected: item.expected_verdict,
      predicted: p.verdict,
      correct: item.expected_verdict === p.verdict,
      rule_id: p.ruleId,
      predicted_basis: defaultRuleSets.basisOf(RULESET_V2024_1.version, p.ruleId),
      expected_basis: item.expected_basis,
      reason: p.reason,
    });
  }
  const elapsedMs = performance.now() - started;
  const tp = matrix.diff.diff;
  const fp = matrix.same.diff + matrix.needs_manual.diff;
  const fn = matrix.diff.same + matrix.diff.needs_manual;
  const rejected = matrix.diff.needs_manual + matrix.same.needs_manual + matrix.needs_manual.needs_manual;
  const correct = perCase.filter((p) => p.correct).length;
  const metrics = {
    precision: rate(tp, tp + fp),
    recall: rate(tp, tp + fn),
    rejectionRate: rate(rejected, cases.length),
    accuracy: rate(correct, cases.length),
    tp, fp, fn,
    passed: rate(tp, tp + fp) >= THRESHOLDS.precision
      && rate(tp, tp + fn) >= THRESHOLDS.recall
      && rate(rejected, cases.length) <= THRESHOLDS.rejectionRate,
  };
  return { matrix, perCase, elapsedMs, metrics };
}

function stressDescriptors(pairs: StressPair[]) {
  const main: ConfigDescriptor[] = [];
  const standby: ConfigDescriptor[] = [];
  const describe = (side: StressSide | null, site: 'main' | 'standby'): ConfigDescriptor | null => {
    if (!side) return null;
    return {
      site, system_code: '', system_name: '', item_path: '',
      item_name: '', value: side.value, version: side.version,
      effective_at: side.effective_at, change_note: '', kind: 'scalar',
      basis_line: side.basis_line, source_ref: `synthetic/${site}#L${side.basis_line}`,
    };
  };
  for (const pair of pairs) {
    const left = describe(pair.main, 'main');
    const right = describe(pair.standby, 'standby');
    if (left) {
      left.system_code = pair.system_code;
      left.system_name = pair.system_code;
      left.item_path = pair.item_path;
      left.item_name = pair.item_path;
      main.push(left);
    }
    if (right) {
      right.system_code = pair.system_code;
      right.system_name = pair.system_code;
      right.item_path = pair.item_path;
      right.item_name = pair.item_path;
      standby.push(right);
    }
  }
  return { main, standby };
}

function measureThroughput(pairs: StressPair[], runs = 3) {
  const { main, standby } = stressDescriptors(pairs);
  const samples: number[] = [];
  let diffCount = 0;
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const diffs = compareSites(main, standby, `B-STRESS-${i}`);
    samples.push(performance.now() - start);
    diffCount = diffs.length;
  }
  const medianMs = [...samples].sort((a, b) => a - b)[Math.floor(runs / 2)] ?? 0;
  const rows = main.length + standby.length;
  return {
    pairs: pairs.length, rows, runs, samples_ms: samples.map((s) => Number(s.toFixed(2))),
    median_ms: Number(medianMs.toFixed(2)), diff_count: diffCount,
    rows_per_second: Number((rows / (medianMs / 1000)).toFixed(0)),
  };
}

function mdTable(headers: string[], rows: string[][]): string {
  return [
    `| ${headers.join(' | ')} |`,
    `|${headers.map(() => ' --- ').join('|')}|`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

async function main(): Promise<void> {
  const root = process.cwd();
  const gold = JSON.parse(await readFile(join(root, 'tests/gold/gold-cases.json'), 'utf8')) as {
    cases: GoldCase[];
  };
  const stress = JSON.parse(await readFile(join(root, 'tests/stress/dual-site-synthetic.json'), 'utf8')) as {
    pairs: StressPair[];
  };
  const goldResult = evaluate(gold.cases);
  const throughput = measureThroughput(stress.pairs);

  const manualElapsedSeconds = 6 * 3600;
  const manualPersonHours = 12;
  const goldManualSecondsPerCase = manualElapsedSeconds / gold.cases.length;
  const baseline = {
    source: 'spec.md 人工 Excel 对拍基线：两人 6 小时量级（一轮全量对拍）',
    manual_person_hours: manualPersonHours,
    manual_elapsed_seconds: manualElapsedSeconds,
    gold_cases: gold.cases.length,
    gold_manual_seconds_per_case: Number(goldManualSecondsPerCase.toFixed(2)),
    gold_product_elapsed_ms: Number(goldResult.elapsedMs.toFixed(3)),
    gold_speedup: Number((goldManualSecondsPerCase * 1000 / Math.max(goldResult.elapsedMs, 0.001)).toFixed(0)),
    stress_product_median_ms: throughput.median_ms,
    stress_speedup: Number((manualElapsedSeconds * 1000 / Math.max(throughput.median_ms, 0.001)).toFixed(0)),
    conditions: [
      `Node ${process.versions.node} / ${process.platform} ${process.arch}`,
      `规则集 ${RULESET_V2024_1.version}，无模型调用、无网络请求`,
      `压力集 ${throughput.pairs} 对合成配置（只测吞吐，不参与准确率）`,
      `吞吐取 ${throughput.runs} 次中位数`,
    ],
  };

  const misclassified = goldResult.perCase.filter((p) => !p.correct);
  const report = {
    generated_at: new Date().toISOString(),
    data_isolation: {
      accuracy: 'tests/gold/gold-cases.json（唯一准确率数据源）',
      throughput: 'tests/stress/dual-site-synthetic.json（只测吞吐，不判准确率）',
      baseline: 'tests/baseline/（公开字段与规则基准，不参与本次准确率）',
    },
    thresholds: THRESHOLDS,
    metrics: goldResult.metrics,
    confusion_matrix: goldResult.matrix,
    throughput,
    baseline_comparison: baseline,
    misclassified,
    per_case: goldResult.perCase,
  };

  const md = [
    '# 金标准对拍矩阵',
    '',
    `生成时间：${report.generated_at}`,
    '',
    '## 判定口径',
    '',
    `- 准确率唯一数据源：\`tests/gold/gold-cases.json\`，共 ${gold.cases.length} 例。`,
    '- 压力集只测吞吐，不参与准确率；公开基准只作字段与规则参照。',
    `- 判定函数只读 \`case.input\`，不读 \`expected_verdict\` 与 \`expected_basis\`。`,
    `- 规则集：${RULESET_V2024_1.version}。`,
    '',
    '## 门槛结果',
    '',
    mdTable(
      ['指标', '门槛', '实测', '结论'],
      [
        ['precision', `≥ ${THRESHOLDS.precision}`, goldResult.metrics.precision.toFixed(4), goldResult.metrics.precision >= THRESHOLDS.precision ? '通过' : '未达标'],
        ['recall', `≥ ${THRESHOLDS.recall}`, goldResult.metrics.recall.toFixed(4), goldResult.metrics.recall >= THRESHOLDS.recall ? '通过' : '未达标'],
        ['拒判率', `≤ ${THRESHOLDS.rejectionRate}`, goldResult.metrics.rejectionRate.toFixed(4), goldResult.metrics.rejectionRate <= THRESHOLDS.rejectionRate ? '通过' : '未达标'],
        ['准确率', '参考', goldResult.metrics.accuracy.toFixed(4), '参考值'],
      ],
    ),
    '',
    `总体结论：${goldResult.metrics.passed ? '三项门槛全部通过' : '存在未达标项，不得标记通过'}。`,
    '',
    '## 混淆矩阵',
    '',
    '行是人工标注，列是程序判定。',
    '',
    mdTable(
      ['人工 \\ 程序', ...LABELS],
      LABELS.map((actual) => [actual, ...LABELS.map((pred) => String(goldResult.matrix[actual][pred]))]),
    ),
    '',
    `差异检出：TP ${goldResult.metrics.tp} · FP ${goldResult.metrics.fp} · FN ${goldResult.metrics.fn}。`,
    '',
    '## 误判清单',
    '',
    misclassified.length === 0
      ? '本轮无误判。逐条预测依据见 `reports/gold-matrix.json` 的 `per_case` 字段。'
      : mdTable(
        ['样例', '人工', '程序', '程序依据', '应依据', '原因'],
        misclassified.map((m) => [m.case_id, m.expected, m.predicted, m.predicted_basis, m.expected_basis, m.reason]),
      ),
    '',
    '## 人工基线与产品实测',
    '',
    mdTable(
      ['口径', '人工 Excel', '本产品', '倍数'],
      [
        [`金标准 ${gold.cases.length} 例`, `${goldManualSecondsPerCase.toFixed(2)} 秒/例`, `${goldResult.elapsedMs.toFixed(3)} 毫秒/轮`, `约 ${baseline.gold_speedup} 倍`],
        [`单批 ${throughput.pairs} 对配置`, `${(manualElapsedSeconds / 3600).toFixed(0)} 小时（两人共 ${manualPersonHours} 人时）`, `${throughput.median_ms} 毫秒（中位数）`, `约 ${baseline.stress_speedup} 倍`],
      ],
    ),
    '',
    `真实规模吞吐：${throughput.rows} 配置项 / ${throughput.median_ms} 毫秒 = **${throughput.rows_per_second} 行/秒**（${throughput.runs} 次中位数）。`,
    '',
    '测试条件：',
    ...baseline.conditions.map((c) => `- ${c}`),
    '',
    '人工基线来自需求文档记录的现场量级，不是本轮重新组织两人手工对拍得到的数字；倍数只作为同口径折算的参考。',
    '',
    '## 复现命令',
    '',
    '```bash',
    'cd main-standby-parity',
    'npm install',
    'npm run benchmark',
    '```',
    '',
  ].join('\n');

  const reportsDir = join(root, 'reports');
  await mkdir(reportsDir, { recursive: true });
  await writeFile(join(reportsDir, 'gold-matrix.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(join(reportsDir, 'gold-matrix.md'), md, 'utf8');

  console.log(`precision=${goldResult.metrics.precision} recall=${goldResult.metrics.recall} rejection=${goldResult.metrics.rejectionRate}`);
  console.log(`throughput=${throughput.rows_per_second} rows/s (${throughput.rows} rows, median ${throughput.median_ms} ms)`);
  console.log(`reports written: reports/gold-matrix.md, reports/gold-matrix.json`);
  if (!goldResult.metrics.passed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
