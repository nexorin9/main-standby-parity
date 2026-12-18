/**
 * 对拍规则注册表。
 *
 * 每条规则必须写清「依据（文件 + 文号 + 条款）」；写不出条款号的规则一律标
 * **经验推断** 并进待确认清单，不许拿经验冒充规范。
 *
 * 本轮这一档只放结构层规则（版本 / 取值 / 缺失）。领域规则 R1–R8（结算清单版本
 * 集合、勾稽关系、必填集、医保编码三层校验、接口齐套性等）各自有官方文号，
 * 在对应任务里按文号接入，不与结构层规则混在一起。
 */

export type RuleOperator = 'version' | 'value' | 'presence' | 'integrity' | 'credential';

export interface AlignRule {
  rule_id: string;
  title: string;
  /** 依据：文件 + 文号 + 条款；写不出条款号时写「经验推断」。 */
  basis: string;
  operator: RuleOperator;
  /** 优先级：小者先判，命中即短路，同一对键只产出一条差异。 */
  priority: number;
  /** 依据是否可溯源到官方文号。false → 进待确认清单。 */
  traceable: boolean;
}

export const ALIGN_RULES: AlignRule[] = [
  {
    rule_id: 'R0-MISSING',
    title: '单侧缺失配置项',
    basis: '经验推断：主备配置导出规范未发布公开文号，条款待信息科与厂商确认',
    operator: 'presence',
    priority: 10,
    traceable: false,
  },
  {
    rule_id: 'R0-VERSION',
    title: '同名配置项版本号不一致',
    basis: '经验推断：主备配置导出规范未发布公开文号，条款待信息科与厂商确认',
    operator: 'version',
    priority: 20,
    traceable: false,
  },
  {
    rule_id: 'R0-EMPTY',
    title: '配置项取值为空（导出件脏行）',
    basis: '经验推断：主备配置导出规范未发布公开文号，条款待信息科与厂商确认',
    operator: 'integrity',
    priority: 30,
    traceable: false,
  },
  {
    rule_id: 'R0-VALUE',
    title: '同名配置项取值不一致',
    basis: '经验推断：主备配置导出规范未发布公开文号，条款待信息科与厂商确认',
    operator: 'value',
    priority: 40,
    traceable: false,
  },
  {
    rule_id: 'R0-CREDENTIAL',
    title: '服务账号凭据随配置转移（两侧凭据指纹相同）',
    basis:
      '经验推断：服务账号授权应两侧独立，口令不随配置迁移；条款待信息科与厂商确认',
    operator: 'credential',
    priority: 35,
    traceable: false,
  },
];

export function ruleById(ruleId: string): AlignRule {
  const rule = ALIGN_RULES.find((item) => item.rule_id === ruleId);
  if (!rule) throw new Error(`未知规则号：${ruleId}`);
  return rule;
}

/** 写不出条款号的规则清单 —— 待确认清单，评审时逐条过。 */
export function untraceableRules(): AlignRule[] {
  return ALIGN_RULES.filter((rule) => !rule.traceable);
}
