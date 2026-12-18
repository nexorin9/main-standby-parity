/**
 * 医保编码三层校验（R4，task 20）：结构层与字典层可判定，业务层降级待确认。
 *
 * 依据医保发〔2019〕55 号附件的编码结构与位义。第三层需要诊断与患者字段，
 * 本轮数据不含，必须降级为「待人工确认」而不是硬判。
 */
import type { RuleSetRegistry } from '../../../rules/versions.ts';
import type { ConfigDescriptor } from '../snapshot/types.ts';

export interface CodeRule {
  code_id: string;
  /** 位数范围。 */
  lengths: number[];
  /** 首字符字符集（如 ICD-10 类目为 1 字母 + 2 数字）。 */
  pattern: string;
  /** 章节归属（前缀 → 章节名）。 */
  chapters?: Record<string, string>;
}

export type CodeLayerVerdict =
  | 'structure_pass' | 'structure_fail'
  | 'dictionary_hit' | 'dictionary_miss'
  | 'needs_manual';

export interface CodeVerdict {
  layer: 'structure' | 'dictionary' | 'business';
  verdict: CodeLayerVerdict;
  detail: string;
  rule_id: string;
  basis: string;
}

/** ICD-10 医保版结构：1 字母 + 2 数字类目，可带亚目与延拓码（3–6 位）。 */
const ICD10_PATTERN = /^[A-Za-z]\d{2}([.\d]{0,4})$/;

export function checkStructure(code: string, rule: CodeRule): CodeVerdict {
  const pass = rule.lengths.includes(code.length) && ICD10_PATTERN.test(code);
  return {
    layer: 'structure',
    verdict: pass ? 'structure_pass' : 'structure_fail',
    detail: pass ? `编码 ${code} 位数与字符集合规` : `编码 ${code} 位数(${code.length})或字符集不合规（期望位数 ${rule.lengths.join('/')}）`,
    rule_id: 'R4',
    basis: '',
  };
}

/** 字典层：用 code-rules.json 的官方字典命中；未命中给候选前缀，不猜。 */
export function checkDictionary(code: string, knownCodes: Set<string>): CodeVerdict {
  if (knownCodes.has(code)) {
    return { layer: 'dictionary', verdict: 'dictionary_hit', detail: `编码 ${code} 官方字典命中`, rule_id: 'R4', basis: '' };
  }
  const prefix = code.slice(0, 3);
  const candidates = [...knownCodes].filter((c) => c.startsWith(prefix)).slice(0, 3);
  return {
    layer: 'dictionary', verdict: 'dictionary_miss',
    detail: `编码 ${code} 字典未命中；候选前缀 ${prefix}${candidates.length ? `：${candidates.join('、')}` : ''}（不猜，转人工）`,
    rule_id: 'R4', basis: '',
  };
}

/** 业务层（性别年龄匹配）缺诊断与患者字段 → 待人工确认，写明为何不可判定。 */
export function checkBusiness(hasDiagnosisAndPatient: boolean): CodeVerdict {
  return hasDiagnosisAndPatient
    ? { layer: 'business', verdict: 'needs_manual', detail: '业务层需临床判断，本产品不判定', rule_id: 'R4', basis: '' }
    : { layer: 'business', verdict: 'needs_manual', detail: '缺诊断与患者字段（性别/年龄），业务层不可判定，转人工确认', rule_id: 'R4', basis: '' };
}

/** 三层结论写进 basis（rule_id + 条款号，可溯源到文号）。 */
export function attachBasis(verdicts: CodeVerdict[], registry: RuleSetRegistry, version: string): CodeVerdict[] {
  const basis = registry.basisOf(version, 'R4');
  return verdicts.map((v) => ({ ...v, basis }));
}

/** 从配置描述里识别是否编码项（供算子编排层调用）。 */
export function isCodeItem(descriptor: ConfigDescriptor): boolean {
  return /code|icd|诊断|编码/i.test(descriptor.item_path) || /^[A-Za-z]\d{2}/.test(descriptor.value);
}
