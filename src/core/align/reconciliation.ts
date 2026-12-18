/**
 * 勾稽关系复算（R2，task 19）：两侧各复算一次，自身不平即差异。
 *
 * 依据苏医保办发〔2021〕38 号（转发医保办发〔2021〕34 号）：
 *   金额合计 = 医保统筹基金支付 + 补充医疗保险支付 + 医疗救助支付 + 个人负担
 *   个人负担 = 其他支付 + 个人支付
 * 金额按分取整后再比较，避免浮点误差造成假差异。
 */

export interface ReconciliationInput {
  amount_total: string;
  overall_fund: string;
  supplementary: string;
  medical_assistance: string;
  personal_burden: string;
  other_payment: string;
  personal_payment: string;
}

export interface ReconciliationResult {
  balanced: boolean;
  /** 每条等式的差额（分），0 表示平。 */
  equations: Array<{ name: string; expected: number; actual: number; deltaCent: number; balanced: boolean }>;
  /** 不平时的可读说明（不只说「对不上」）。 */
  explanation: string;
}

/** 元 → 分，四舍五入到分，避免浮点误差。 */
function toCent(value: string): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function reconcile(input: ReconciliationInput): ReconciliationResult {
  const total = toCent(input.amount_total);
  const sum1 = toCent(input.overall_fund) + toCent(input.supplementary) + toCent(input.medical_assistance) + toCent(input.personal_burden);
  const burden = toCent(input.personal_burden);
  const sum2 = toCent(input.other_payment) + toCent(input.personal_payment);

  const eq1 = { name: '金额合计=统筹+补充+救助+个人负担', expected: total, actual: sum1, deltaCent: total - sum1, balanced: total === sum1 };
  const eq2 = { name: '个人负担=其他支付+个人支付', expected: burden, actual: sum2, deltaCent: burden - sum2, balanced: burden === sum2 };
  const balanced = eq1.balanced && eq2.balanced;

  const explanation = balanced
    ? '两侧勾稽自身平'
    : [eq1, eq2].filter((e) => !e.balanced).map((e) => `${e.name}：差额 ${e.deltaCent} 分`).join('；');

  return { balanced, equations: [eq1, eq2], explanation };
}

/** 两侧复算结果：任一侧自身不平 → 该侧差异；两侧都平但结果不等 → 口径差异。 */
export function compareReconciliation(
  main: ReconciliationInput,
  standby: ReconciliationInput,
  ruleBasis: string,
): { differ: boolean; reason: string; rule_id: string; basis: string } {
  const m = reconcile(main);
  const s = reconcile(standby);
  let differ = false;
  let reason = '';
  if (!m.balanced) { differ = true; reason = `主站勾稽不平：${m.explanation}`; }
  if (!s.balanced) { differ = true; reason += ` 灾备站勾稽不平：${s.explanation}`; }
  if (m.balanced && s.balanced && toCent(main.amount_total) !== toCent(standby.amount_total)) {
    differ = true; reason = '两侧金额合计口径不一致';
  }
  return { differ, reason: reason.trim(), rule_id: 'R2', basis: ruleBasis };
}
