/**
 * 接口与账号授权齐套性（R5/R6，task 21）。
 *
 * R5：上报接口地址 / 报文版本 / 凭据位 / 白名单四项存在性齐套（国家医疗保障局令第 2 号）。
 * R6：服务账号授权不随配置转移，两侧凭据指纹必须不同（源代码规则）。
 * 凭据只算 sha256 指纹，明文不入库、不入产物、不进导出件。
 */

export const REQUIRED_ENTITLEMENTS = ['api_address', 'message_version', 'credential_slot', 'whitelist'] as const;
export type EntitlementKey = typeof REQUIRED_ENTITLEMENTS[number];

export interface EntitlementResult {
  complete: boolean;
  /** 缺项逐项报出（缺哪一项、依据哪条），不只给一个失败结论。 */
  missing: Array<{ key: EntitlementKey; clause: string }>;
  rule_id: string;
  basis: string;
}

/** 四项齐套性；缺项逐项报出。 */
export function checkEntitlement(
  present: Record<EntitlementKey, boolean>,
  ruleBasis: string,
): EntitlementResult {
  const missing = REQUIRED_ENTITLEMENTS
    .filter((key) => !present[key])
    .map((key) => ({ key, clause: `R5｜国家医疗保障局令第2号｜${key} 必备` }));
  return {
    complete: missing.length === 0,
    missing,
    rule_id: 'R5',
    basis: ruleBasis,
  };
}

/** R6：两侧凭据指纹相同 → 差异（凭据随配置转移）；不同 → 正常。 */
export function checkCredentialIndependence(
  mainFingerprint: string,
  standbyFingerprint: string,
  ruleBasis: string,
): { differ: boolean; rule_id: string; basis: string; reason: string } {
  const differ = mainFingerprint !== '' && mainFingerprint === standbyFingerprint;
  return {
    differ,
    rule_id: 'R6',
    basis: ruleBasis,
    reason: differ ? '两侧服务账号凭据指纹相同，凭据疑似随配置一同迁移' : '两侧凭据指纹各自独立',
  };
}
