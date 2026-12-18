/**
 * 影响面静态映射（task 30）：每条差异能回答影响哪个系统 / 接口 / 业务域。
 *
 * 映射未命中 → 归入「未覆盖」分组并显式列出，不静默填空。
 * 映射结果同时供影响面清单与整改单附件使用（单一数据源）。
 */
import type { DiffItem } from '../align/compare.ts';

export interface ImpactMapping {
  system: string;
  interface: string;
  domain: string;
  owner: string;
}

export interface ImpactRule {
  /** item_path 前缀。 */
  prefix: string;
  mapping: ImpactMapping;
}

/** 默认静态映射表（可配置，落在 config/；这里给内置默认）。 */
export const DEFAULT_IMPACT_RULES: ImpactRule[] = [
  { prefix: 'order.', mapping: { system: 'HIS 医嘱系统', interface: '医嘱开立接口', domain: '临床诊疗', owner: '医务科' } },
  { prefix: 'fee.', mapping: { system: 'HIS 收费系统', interface: '价表同步接口', domain: '医疗收费', owner: '财务科' } },
  { prefix: 'settle.', mapping: { system: '医保结算系统', interface: '医保结算上报接口', domain: '医保结算', owner: '医保办' } },
  { prefix: 'report.', mapping: { system: 'LIS 检验系统', interface: '报告推送接口', domain: '医技检验', owner: '检验科' } },
  { prefix: 'db.', mapping: { system: '数据库', interface: '主从复制通道', domain: '基础平台', owner: '信息科' } },
  { prefix: 'entitlement.', mapping: { system: '接口授权', interface: '医保上报接口', domain: '接口授权', owner: '信息科' } },
  { prefix: 'schedule.', mapping: { system: '调度服务', interface: '跑批调度', domain: '运行保障', owner: '信息科' } },
  { prefix: 'subscription.', mapping: { system: '消息订阅', interface: '订阅推送接口', domain: '集成接口', owner: '信息科' } },
];

export interface ImpactResult {
  mapped: Array<{ diff: DiffItem; impact: ImpactMapping }>;
  uncovered: DiffItem[];
  coverageRate: number;
}

export function mapImpacts(diffs: DiffItem[], rules: ImpactRule[] = DEFAULT_IMPACT_RULES): ImpactResult {
  const mapped: ImpactResult['mapped'] = [];
  const uncovered: DiffItem[] = [];
  for (const diff of diffs) {
    const hit = rules.find((rule) => diff.item_path.startsWith(rule.prefix));
    if (hit) mapped.push({ diff, impact: hit.mapping });
    else uncovered.push(diff);
  }
  const coverageRate = diffs.length === 0 ? 1 : mapped.length / diffs.length;
  return { mapped, uncovered, coverageRate };
}

/** 覆盖率变化可验证：补充映射后覆盖率上升。 */
export function coverageAfterAddingRule(
  diffs: DiffItem[],
  rules: ImpactRule[],
  newRule: ImpactRule,
): { before: number; after: number } {
  return { before: mapImpacts(diffs, rules).coverageRate, after: mapImpacts(diffs, [...rules, newRule]).coverageRate };
}
