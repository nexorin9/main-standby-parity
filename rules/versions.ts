/**
 * 规则集版本化与灰度开关（task 24）。
 *
 * 医保口径规则更新频繁，结论必须能说清「当时依据哪一版规则判的」——
 * 依据文件 + 文号 + 条款随规则集版本一起冻结。旧版规则集重跑同一份样例必须复现旧结论。
 */

export interface RuleMeta {
  rule_id: string;
  /** 依据文件（domain/ 一手文件路径或项目内规则文件）。 */
  file: string;
  /** 文号。 */
  doc_no: string;
  /** 条款号；写不出则「经验推断」。 */
  clause: string;
  /** 判定算子参数（版本阈值 / 空值率阈值等）。 */
  params: Record<string, string | number | boolean>;
  /** 生效说明。 */
  note: string;
  /** 经验推断标记：无官方文号。 */
  empirical?: boolean;
}

export interface RuleSet {
  version: string;
  effective_from: string;
  rules: RuleMeta[];
  /** 灰度开关：新规则只对指定来源 / 对象类型生效。 */
  rollout?: {
    enabled_rule_ids: string[];
    only_object_types?: string[];
  };
}

/** v2024-1：本轮基线规则集，依据全部冻结到文号与条款。 */
export const RULESET_V2024_1: RuleSet = {
  version: 'v2024-1',
  effective_from: '2024-01-01',
  rules: [
    { rule_id: 'R1', file: 'domain/dictionaries/医保结算清单字段规范.md', doc_no: '医保办发〔2021〕34号', clause: '数据指标项数 190/193', params: { allowed_counts: '190,193' }, note: '结算清单版本标识 + 指标项数集合相等判定' },
    { rule_id: 'R2', file: 'domain/corpus/settlement/settlement_list_js_江苏省贯彻结算清单修订通知含修订要点.html', doc_no: '苏医保办发〔2021〕38号', clause: '收费信息勾稽关系', params: { tolerance_cent: 1 }, note: '金额合计=统筹+补充+救助+个人负担；个人负担=其他支付+个人支付；按分取整' },
    { rule_id: 'R3', file: 'domain/corpus/settlement/settlement_list_js_江苏省贯彻结算清单修订通知含修订要点.html', doc_no: '苏医保办发〔2021〕38号', clause: '取消了选填项，清单全表均为必填项', params: { null_rate_delta_threshold: 0.05 }, note: '必填字段集合相等 + 空值率差值阈值' },
    { rule_id: 'R4', file: 'domain/dictionaries/医保编码规则_ICD与药品.md', doc_no: '医保发〔2019〕55号附件', clause: '15 项编码标准位义', params: { structure_checks: 'length,charset,chapter' }, note: '编码三层校验：结构层/字典层可判定，业务层待确认' },
    { rule_id: 'R5', file: 'domain/corpus/regulation/hosp_fixed_mgmt_no2_医疗机构医疗保障定点管理暂行办法医保局2号令.html', doc_no: '国家医疗保障局令第2号', clause: '实现与医保信息系统有效对接', params: { required: 'api_address,message_version,credential_slot,whitelist' }, note: '上报接口与报送能力四项齐套性' },
    { rule_id: 'R6', file: 'github_ref/lobe-chat/packages/database/src/utils/agentConnectors.ts', doc_no: '源代码规则', clause: 'rehomeAgentConnectorsForRecipient', params: { mode: 'fingerprint_must_differ' }, note: '凭据不随配置转移：两侧服务账号凭据指纹必须不同' },
    { rule_id: 'R7', file: 'github_ref/lobe-chat/packages/database/src/utils/agentConnectors.ts', doc_no: '源代码规则', clause: 'countAgentConnectorsAffected', params: { predicate: 'list_count_eq_body_count' }, note: '影响面清单与写回 body 同一谓词' },
    { rule_id: 'R8', file: 'github_ref/lobe-chat/packages/agent-runtime/src/loop/index.ts', doc_no: '源代码规则', clause: 'resolveStopReason', params: { consumer_count: 3 }, note: '停机原因单一函数产出，界面/导出/审计同源' },
  ],
};

/** 经验推断规则集（结构层，无官方文号）——进待确认清单。 */
export const RULESET_STRUCTURAL: RuleSet = {
  version: 'v2024-1-structural',
  effective_from: '2024-01-01',
  rules: ['R0-MISSING', 'R0-VERSION', 'R0-EMPTY', 'R0-VALUE', 'R0-CREDENTIAL'].map((id) => ({
    rule_id: id,
    file: '（主备配置导出规范未发布公开文号）',
    doc_no: '经验推断',
    clause: '待信息科与厂商确认',
    params: {},
    note: '结构层规则，标经验推断不冒充规范',
    empirical: true,
  })),
};

export class RuleSetRegistry {
  private sets = new Map<string, RuleSet>();

  constructor(sets: RuleSet[] = [RULESET_V2024_1, RULESET_STRUCTURAL]) {
    for (const set of sets) this.sets.set(set.version, set);
  }

  get(version: string): RuleSet {
    const set = this.sets.get(version);
    if (!set) throw new Error(`未知规则集版本：${version}`);
    return set;
  }

  /** 规则是否在当前版本启用（灰度开关）。 */
  isEnabled(version: string, ruleId: string, objectType?: string): boolean {
    const set = this.get(version);
    if (!set.rollout) return true;
    if (!set.rollout.enabled_rule_ids.includes(ruleId)) return false;
    if (set.rollout.only_object_types && objectType) {
      return set.rollout.only_object_types.includes(objectType);
    }
    return true;
  }

  /** 规则依据串：规则号 + 文号 + 条款（可溯源）。 */
  basisOf(version: string, ruleId: string): string {
    const set = this.get(version);
    const rule = set.rules.find((r) => r.rule_id === ruleId);
    if (!rule) return `${ruleId}｜经验推断｜条款未冻结`;
    return `${ruleId}｜${rule.doc_no}｜${rule.clause}`;
  }

  empiricalRules(version: string): RuleMeta[] {
    return this.get(version).rules.filter((r) => r.empirical);
  }
}

export const defaultRuleSets = new RuleSetRegistry();
